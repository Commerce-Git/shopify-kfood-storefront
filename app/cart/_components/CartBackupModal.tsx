"use client";

import { useMemo, useState } from "react";
import { BACKUP_STORAGE_KEY, finishBackup, readBackup } from "@/lib/cart/backup";
import { notifyStorageChanged, useStoredValue } from "@/lib/hooks/useStoredValue";

export default function CartBackupModal() {
  const snapshot = useStoredValue(BACKUP_STORAGE_KEY);
  const items = useMemo(() => readBackup(snapshot), [snapshot]);
  const [failed, setFailed] = useState(false);
  if (!snapshot || !items) return null;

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
    <div className="bg-[#FDF9F3] border border-[#E8DFC8] rounded-2xl p-5 mb-8 text-left shadow-xs">
      <p className="text-sm font-bold text-[#18181B] mb-1">
        Didn&apos;t complete your purchase?
      </p>
      <p className="text-xs text-[#71717A] mb-4">
        Your previous cart ({items.length}{" "}
        {items.length === 1 ? "item" : "items"}) is saved.
      </p>
      {failed && <p role="alert" className="mb-3 text-sm text-red-700">Check your browser storage and try again.</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => finish(true)}
          className="flex-1 text-xs font-bold bg-[#C25E38] text-white px-4 py-2.5 rounded-xl hover:bg-[#A74B28] transition-all shadow-xs cursor-pointer"
        >
          Restore My Cart ⚡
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
