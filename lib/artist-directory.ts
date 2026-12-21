import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { supabaseAdmin } from './supabase/admin';
import { groupStudios, type ArtistAccount, type ArtistDirectory } from './artists';
import { SHOPIFY_CATALOG_CACHE_TAG } from './shopify/cache';

// Only cache public DB fields. Paging keeps large directories below Next's per-entry limit.
const pageSize = 500;
const profilePage = unstable_cache(async (offset: number): Promise<ArtistAccount[]> => {
  const { data, error, status } = await supabaseAdmin.from('artist_accounts')
    .select('artist_name, artist_name_en, avatar_url')
    .order('id').range(offset, offset + pageSize - 1).abortSignal(AbortSignal.timeout(5000));
  if (error || !data) throw new Error(`Unable to load artist profiles (HTTP ${status}, ${error?.code || 'no error code'})`);
  return data;
}, ['artist-profiles-v2', process.env.NEXT_PUBLIC_SUPABASE_URL || '', String(pageSize)],
{ revalidate: 300, tags: [SHOPIFY_CATALOG_CACHE_TAG] });

async function loadDirectory() {
  const profiles: ArtistAccount[] = [];
  for (;;) {
    const page = await profilePage(profiles.length);
    profiles.push(...page);
    if (page.length < pageSize) return groupStudios(profiles);
  }
}

// Metadata, page renders and concurrent visitors share the same public directory.
let pending: Promise<ArtistDirectory> | undefined;
export const artistDirectory = cache(async () => {
  try {
    pending ??= loadDirectory().finally(() => { pending = undefined; });
    return await pending;
  } catch (error) {
    console.error('[artist-directory] Could not load studios', error);
    return null;
  }
});
