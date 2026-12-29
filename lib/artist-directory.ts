import { createHash, randomUUID } from 'node:crypto';
import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { supabaseAdmin } from './supabase/admin';
import { groupStudios, type ArtistAccount, type ArtistDirectory } from './artists';
import { ARTIST_PROFILES_TAG } from './artist-cache';

// Keep individual cache entries small. Signatures are computed only on DB reads.
const pageSize = 500;
const revalidate = 300;
async function fetchPage(offset: number) {
  const started = Date.now();
  const { data, error, status } = await supabaseAdmin.from('artist_accounts')
    .select('artist_name, artist_name_en, avatar_url')
    .order('id').range(offset, offset + pageSize - 1)
    .abortSignal(AbortSignal.timeout(5000)).retry(false);
  if (error || !data) throw new Error(`Unable to load artist profiles (HTTP ${status}, ${error?.code || 'no error code'})`);
  return {
    rows: data as ArtistAccount[],
    revision: createHash('sha256').update(JSON.stringify(data)).digest('hex'),
    // A tag purge must be observable even if only the last page changed.
    generation: randomUUID(),
    expiresAt: started + revalidate * 1000,
  };
}

// Next can return a stale page while its callback is still reading Supabase.
// Coalesce those reads too, including simultaneous background refreshes.
const loading = new Map<number, ReturnType<typeof fetchPage>>();
const profilePage = unstable_cache((offset: number) => {
  const existing = loading.get(offset);
  if (existing) return existing;
  const request = fetchPage(offset).finally(() => loading.delete(offset));
  loading.set(offset, request);
  return request;
}, ['artist-profiles-v4', process.env.NEXT_PUBLIC_SUPABASE_URL || '', String(pageSize)],
{ revalidate, tags: [ARTIST_PROFILES_TAG] });

let previous: {
  generation: string;
  expiresAt: number;
  revision: string;
  directory: ArtistDirectory;
} | undefined;

async function loadDirectory() {
  // Every page shares the same invalidation tag. Check the first on every
  // request, and never skip a page past its own earliest possible refresh.
  const first = await profilePage(0);
  if (previous && first.generation === previous.generation && Date.now() < previous.expiresAt) {
    return previous.directory;
  }

  const pages = [first];
  let expiresAt = first.expiresAt;
  while (pages.at(-1)!.rows.length === pageSize) {
    const page = await profilePage(pages.length * pageSize);
    pages.push(page);
    expiresAt = Math.min(expiresAt, page.expiresAt);
  }
  // Keep the complete snapshot while Next replaces the expired pages.
  if (previous && loading.size) return previous.directory;
  const revision = pages.map(page => page.revision).join(':');
  const directory = previous?.revision === revision
    ? previous.directory
    : groupStudios(pages.flatMap(page => page.rows));
  previous = { generation: first.generation, expiresAt, revision, directory };
  return directory;
}

// Metadata, page renders and concurrent visitors share the same public directory.
let pending: Promise<ArtistDirectory> | undefined;
export const artistDirectory = cache(async () => {
  try {
    pending ??= loadDirectory().finally(() => {
      // Share the resolved snapshot until the background reads settle. A failed
      // refresh must also release the slot so a later visitor can try again.
      if (!loading.size) pending = undefined;
      else void Promise.allSettled(loading.values()).then(() => { pending = undefined; });
    });
    return await pending;
  } catch (error) {
    console.error('[artist-directory] Could not load studios', error);
    return null;
  }
});
