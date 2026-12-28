// Old browsers can still write to the unversioned keys. Never import those lists
// into the new catalog, even if a component reads them before auth is ready.
const LEGACY_WISHLIST = 'blank_seoul_wishlist';
const LEGACY_FOLLOWS = 'blank_seoul_followed_artists';
export const WISHLIST_STORAGE_KEY = `${LEGACY_WISHLIST}:v2`;
export const ARTIST_FOLLOW_STORAGE_KEY = `${LEGACY_FOLLOWS}:v2`;

/** Remove private order caches and prevent one account's saved items merging into another. */
export function prepareAccountStorage(storage: Storage, userId: string | null) {
  try {
    for (const key of Object.keys(storage)) if (key.startsWith('orders_')) storage.removeItem(key);
    storage.removeItem(LEGACY_WISHLIST);
    storage.removeItem(LEGACY_FOLLOWS);
    const previous = storage.getItem('blank_seoul_storage_owner');
    if (previous && previous !== userId) {
      storage.removeItem(WISHLIST_STORAGE_KEY);
      storage.removeItem(ARTIST_FOLLOW_STORAGE_KEY);
    }
    if (userId) storage.setItem('blank_seoul_storage_owner', userId);
    else storage.removeItem('blank_seoul_storage_owner');
  } catch { /* Storage access may be disabled; authentication must still work. */ }
}
