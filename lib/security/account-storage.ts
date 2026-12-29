// Old browsers can still write to the unversioned keys. Never import those lists
// into the new catalog, even if a component reads them before auth is ready.
export const ACCOUNT_STORAGE_OWNER = 'blank_seoul_storage_owner';
const LEGACY_WISHLIST = 'blank_seoul_wishlist';
const LEGACY_FOLLOWS = 'blank_seoul_followed_artists';
export const WISHLIST_STORAGE_KEY = `${LEGACY_WISHLIST}:v2`;
export const ARTIST_FOLLOW_STORAGE_KEY = `${LEGACY_FOLLOWS}:v2`;

export const WAITLIST_STORAGE_KEY = 'blank_seoul_waitlist:v2';

/** Remove private order caches and prevent one account's saved items merging into another. */
export function prepareAccountStorage(storage: Storage, userId: string | null) {
  try {
    // Legacy order and newsletter cache keys contain the customer's email.
    for (const key of Object.keys(storage)) {
      if (key.startsWith('orders_') || key.startsWith('blank_seoul_subscribed_')) storage.removeItem(key);
    }
    storage.removeItem(LEGACY_WISHLIST);
    storage.removeItem(LEGACY_FOLLOWS);
    storage.removeItem('blank_seoul_follow_email');
    storage.removeItem('blank_seoul_waitlist_registered');
    storage.removeItem('blank_seoul_waitlist_email');
    const previous = storage.getItem(ACCOUNT_STORAGE_OWNER);
    // A waitlist entry contains an address. Never merge a guest's address on login.
    if (previous !== userId) storage.removeItem(WAITLIST_STORAGE_KEY);
    if (previous && previous !== userId) {
      storage.removeItem(WISHLIST_STORAGE_KEY);
      storage.removeItem(ARTIST_FOLLOW_STORAGE_KEY);
    }
    if (userId) storage.setItem(ACCOUNT_STORAGE_OWNER, userId);
    else storage.removeItem(ACCOUNT_STORAGE_OWNER);
  } catch { /* Storage access may be disabled; authentication must still work. */ }
}
