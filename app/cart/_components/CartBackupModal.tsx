"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BACKUP_STORAGE_KEY, finishBackup, readBackup } from "@/lib/cart/backup";
import { countCartItems } from "@/lib/cart/items";
import { notifyStorageChanged, useStoredValue } from "@/lib/hooks/useStoredValue";

export default function CartBackupModal({ reveal = false }: { reveal?: boolean }) {
  const snapshot = useStoredValue(BACKUP_STORAGE_KEY);
  const items = useMemo(() => readBackup(snapshot), [snapshot]);
  const [failed, setFailed] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  // Back navigation can restore the old, longer cart's scroll position over the footer.
  useEffect(() => {
    if (!reveal || !items) return;
    const frame = requestAnimationFrame(() => {
      panel.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal, items]);

  if (!snapshot || !items) return null;
  const itemCount = countCartItems(items);

  const finish = (restore: boolean) => {
    try {
      finishBackup(localStorage, snapshot, restore);
      setFailed(false);
      notifyStorageChanged();
    } catch {
      setFailed(true);
    }
  };

  return (
    <div ref={panel} className="bg-[#FDF9F3] border border-[#E8DFC8] rounded-2xl p-5 mb-8 text-left shadow-xs">
      <p className="text-sm font-bold text-[#18181B] mb-1">
        Didn&apos;t complete your purchase?
      </p>
      <p className="text-xs text-[#71717A] mb-4">
        Your previous cart ({itemCount} {itemCount === 1 ? "item" : "items"}) is saved.
      </p>
      {failed && <p role="alert" className="mb-3 text-sm text-red-700">Check your browser storage and try again.</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => finish(true)}
          className="min-h-11 flex-1 text-xs font-bold bg-[#C25E38] text-white px-3 py-2.5 rounded-xl hover:bg-[#A74B28] transition-all shadow-xs cursor-pointer"
        >
          Restore My Cart
        </button>
        <button
          type="button"
          onClick={() => finish(false)}
          className="text-xs font-medium text-[#71717A] hover:text-[#18181B] px-4 py-2.5 rounded-xl border border-[#E8DFC8] hover:bg-white transition-all cursor-pointer"
        >
          No Thanks
        </button>
      </div>
    </div>
  );
}
