import type { CartItem } from '../shopify/types.ts';
import { CartChangedError, CheckoutError } from './checkout.ts';
import { mergeCartItems, parseCart, sameCartSelection } from './items.ts';

export const CART_STORAGE_KEY = 'blank-seoul-cart';
export const BACKUP_STORAGE_KEY = 'blank-seoul-checkout-backup';
const BACKUP_EXPIRY_MS = 60 * 60 * 1000;
type BagStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readBackup(raw: string | null) {
  if (!raw) return null;
  try {
    const backup = JSON.parse(raw);
    const saved = Date.parse(backup.timestamp);
    if (!Number.isFinite(saved) || Date.now() - saved > BACKUP_EXPIRY_MS) return null;
    const items = parseCart(JSON.stringify(backup.items));
    return items.length ? items : null;
  } catch { return null; }
}

// Run synchronously, after all remote checks and while the checkout lock is held.
export function redirectWithBackup(storage: BagStorage, expected: CartItem[], redirect: () => void) {
  const current = storage.getItem(CART_STORAGE_KEY);
  const items = parseCart(current);
  if (!current || !items.length || !sameCartSelection(items, expected)) {
    throw new CartChangedError('Your bag changed. Review it before checking out.');
  }
  const previous = storage.getItem(BACKUP_STORAGE_KEY);
  const backup = JSON.stringify({ timestamp: new Date().toISOString(), items });
  try {
    storage.setItem(BACKUP_STORAGE_KEY, backup);
    storage.setItem(CART_STORAGE_KEY, '[]');
  } catch {
    // A failed clear must not leave a second, restorable copy of the same bag.
    if (storage.getItem(BACKUP_STORAGE_KEY) === backup) replaceBackup(storage, previous);
    throw new CheckoutError('We couldn’t save your bag. Check your browser storage and try again.');
  }
  try {
    redirect();
  } catch (error) {
    if (storage.getItem(CART_STORAGE_KEY) === '[]') storage.setItem(CART_STORAGE_KEY, current);
    if (storage.getItem(BACKUP_STORAGE_KEY) === backup) replaceBackup(storage, previous);
    throw error;
  }
}

function replaceBackup(storage: BagStorage, value: string | null) {
  if (value === null) storage.removeItem(BACKUP_STORAGE_KEY);
  else storage.setItem(BACKUP_STORAGE_KEY, value);
}

export function finishBackup(storage: BagStorage, snapshot: string, restore: boolean) {
  // A stale prompt must never consume a newer backup or apply the same one twice.
  if (storage.getItem(BACKUP_STORAGE_KEY) !== snapshot) return;
  const items = restore ? readBackup(snapshot) : null;
  if (!items) return storage.removeItem(BACKUP_STORAGE_KEY);
  const previous = storage.getItem(CART_STORAGE_KEY);
  // Saved limits are stale. The restored selection will be priced again.
  const restored = items.map(item => ({ ...item, stockLimit: null }));
  const next = JSON.stringify(mergeCartItems(parseCart(previous), restored));
  storage.setItem(CART_STORAGE_KEY, next);
  try {
    storage.removeItem(BACKUP_STORAGE_KEY);
  } catch (error) {
    if (storage.getItem(CART_STORAGE_KEY) === next) storage.setItem(CART_STORAGE_KEY, previous ?? '[]');
    throw error;
  }
}
