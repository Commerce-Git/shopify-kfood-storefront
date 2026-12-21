import Image from 'next/image';
import { useEffect, useState } from 'react';

function catalogImage(raw?: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw, 'https://blankseoul.com');
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (['cdn.shopify.com', 'blankseoul.com'].includes(url.hostname)) return url.href;
    if (url.hostname === process.env.NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN && url.pathname.startsWith('/cdn/shop/')) return url.href;
    if (url.origin === process.env.NEXT_PUBLIC_SUPABASE_URL && url.pathname.startsWith('/storage/v1/object/public/')) return url.href;
  } catch { /* Incomplete image URLs can occur in older conversations. */ }
  return null;
}

export default function InquiryThumbnail({ imageUrl, savedHandle, isProduct }: { imageUrl?: string; savedHandle?: string; isProduct: boolean }) {
  const snapshot = catalogImage(imageUrl);
  const [snapshotFailed, setSnapshotFailed] = useState(false);
  const [catalogUrl, setCatalogUrl] = useState<string | null>(null);
  const useSnapshot = Boolean(snapshot) && !snapshotFailed;
  useEffect(() => {
    if (useSnapshot || !savedHandle) return;
    const controller = new AbortController();
    async function restoreImage(handle: string) {
      const response = await fetch('/api/wishlist-products?handles=' + encodeURIComponent(handle), { signal: controller.signal });
      if (!response.ok) return;
      const { products } = await response.json();
      const product = Array.isArray(products) && products.find(item => item.handle === handle);
      const next = catalogImage(product?.image?.url);
      if (!controller.signal.aborted && next !== snapshot) setCatalogUrl(next);
    }
    void restoreImage(savedHandle).catch(() => { /* The product link remains available offline. */ });
    return () => controller.abort();
  }, [savedHandle, snapshot, useSnapshot]);

  const src = useSnapshot ? snapshot : catalogUrl;
  const className = "h-12 w-12 shrink-0 rounded-lg border border-zinc-200 object-cover";
  if (!src) return isProduct ? <Image src="/assets/blank_seoul_symbol.png" alt="" width={48} height={48} className={className} /> : null;
  return <Image unoptimized src={src} alt="" referrerPolicy="no-referrer" width={48} height={48}
    onError={() => useSnapshot ? setSnapshotFailed(true) : setCatalogUrl(null)}
    className={className} />;
}
