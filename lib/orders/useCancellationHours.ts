"use client";

import { useEffect, useState } from "react";

let inflight: Promise<number | null> | undefined;

function fetchHours() {
  inflight ??= fetch("/api/cancellation-policy", { cache: "no-store" })
    .then(async response => response.ok ? (await response.json()).hours as number : null)
    .catch(() => null)
    .finally(() => { inflight = undefined; });
  return inflight;
}

export function useCancellationHours(enabled = true) {
  const [hours, setHours] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const refresh = () => { void fetchHours().then(value => { if (active) setHours(value); }); };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, [enabled]);
  return hours;
}

export function cancellationTerms(hours: number | null) {
  return hours
    ? `For new orders, you can cancel the entire order from your account within ${hours} hour${hours === 1 ? "" : "s"} of purchase for a full refund. After the deadline, contact support.`
    : "Check your order page for available cancellation options or contact support.";
}
