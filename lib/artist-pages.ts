import type { ArtistDirectory, Studio, StudioProfile } from './artists.ts';

export const SPOTLIGHT_SIZE = 12;
export const DIRECTORY_PAGE_SIZE = 48;
export const ARTIST_SEARCH_LIMIT = 100;

export interface SpotlightPage {
  artists: StudioProfile[];
  nextAfter: string | null;
}

// Always page after resolving canonical slugs and sorting the entire directory.
// The last visible slug is stable when another maker is inserted earlier.
export function spotlightPage(directory: ArtistDirectory, after: string | null = null): SpotlightPage | null {
  const { studios, bySlug } = directory;
  const anchor = after === null ? undefined : bySlug.get(after);
  if (after !== null && (!anchor || anchor.profile.slug !== after)) return null;
  const start = anchor ? studios.indexOf(anchor) + 1 : 0;
  const artists = studios.slice(start, start + SPOTLIGHT_SIZE).map(studio => studio.profile);
  return {
    artists,
    nextAfter: start + artists.length < studios.length ? artists.at(-1)!.slug : null,
  };
}

// Start after this studio and wrap in directory order, so every registered
// studio can appear in the same number of other profiles' discovery grids.
export function otherMakers({ studios }: ArtistDirectory, current: Studio): StudioProfile[] {
  const index = studios.indexOf(current);
  if (index < 0) return [];
  const count = Math.min(SPOTLIGHT_SIZE, studios.length - 1);
  return Array.from({ length: count }, (_, i) => studios[(index + i + 1) % studios.length].profile);
}

export function directoryHref(query: string, page = 1) {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim().slice(0, ARTIST_SEARCH_LIMIT));
  if (page > 1) params.set('page', String(page));
  return params.size ? '/artists?' + params : '/artists';
}

const searchIndexes = new WeakMap<ArtistDirectory, string[]>();

export function directoryPage(directory: ArtistDirectory, search: {
  q?: string | string[];
  page?: string | string[];
}) {
  const query = typeof search.q === 'string' ? search.q.trim().slice(0, ARTIST_SEARCH_LIMIT) : '';
  const requested = typeof search.page === 'string' && /^[1-9]\d*$/.test(search.page) ? Number(search.page) : 1;
  let matches = directory.studios;
  if (query) {
    let index = searchIndexes.get(directory);
    if (!index) {
      index = directory.studios.map(({ profile }) =>
        [profile.name, profile.nameEn, profile.location].join('\0').toLowerCase());
      searchIndexes.set(directory, index);
    }
    const term = query.toLowerCase();
    matches = directory.studios.filter((_, i) => index[i].includes(term));
  }

  const pageCount = Math.max(1, Math.ceil(matches.length / DIRECTORY_PAGE_SIZE));
  const page = Number.isSafeInteger(requested) ? Math.min(requested, pageCount) : 1;
  const offset = (page - 1) * DIRECTORY_PAGE_SIZE;
  return {
    artists: matches.slice(offset, offset + DIRECTORY_PAGE_SIZE).map(studio => studio.profile),
    query, page, pageCount, total: matches.length, offset,
  };
}
