"use client";

import { useState } from "react";
import type { OrderParcel as Parcel } from "@/lib/shopify/admin";
import { KOREA_POST_TRACKING, trackingPage } from "@/lib/orders/shipments";

const statuses = {
  delivered: "Delivered",
  dispatched: "Shipped",
  in_transit: "In transit",
  exception: "Delivery update needed",
  returned: "Returning to sender",
};

function ParcelRow({ parcel, index, showItems }: { parcel: Parcel; index: number; showItems: boolean }) {
  const [copy, setCopy] = useState<"idle" | "success" | "manual">("idle");
  const url = trackingPage(parcel.number, parcel.company);
  const status = parcel.status ?? (parcel.delivered ? "delivered" : "dispatched");
  const day = parcel.deliveredOn;
  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(parcel.number);
      setCopy("success");
    } catch {
      setCopy("manual");
    }
  }

  return (
    <div className="min-w-0 border-t border-current/10 py-3 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="font-semibold">
          Parcel {index + 1} · {parcel.quantity} {parcel.quantity === 1 ? "item" : "items"}
        </span>
        <span className="font-medium">
          {statuses[status]}
          {status === "delivered" && day && (
            <time dateTime={day}>
              {" "}
              ·{" "}
              {new Date(day + "T00:00:00Z").toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
                timeZone: "UTC",
              })}
            </time>
          )}
        </span>
      </div>
      {showItems &&
        parcel.items?.map((item, i) => (
          <p key={i} className="mt-1 break-words text-xs leading-5 opacity-80">
            {item.title}
            {item.variantTitle && item.variantTitle !== "Default Title" && " · " + item.variantTitle} ×{" "}
            {item.quantity}
          </p>
        ))}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="select-all break-all font-mono text-sm">{parcel.number}</span>
        <button
          type="button"
          onClick={copyNumber}
          onBlur={() => setCopy("idle")}
          className="inline-flex min-h-11 min-w-11 items-center justify-center text-sm font-medium underline underline-offset-4"
          aria-label={"Copy tracking number " + parcel.number}
        >
          <span role="status">{copy === "success" ? "Copied" : "Copy"}</span>
        </button>
        {url && (
          <a
            href={url}
            rel="noopener noreferrer"
            target="_blank"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-current/25 px-4 text-sm font-semibold hover:bg-current/5 sm:ml-auto"
          >
            {url === KOREA_POST_TRACKING ? "Track at Korea Post" : "Track at USPS"}{" "}
            <span aria-hidden="true" className="ml-1">
              ↗
            </span>
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
      {copy === "manual" && (
        <p role="status" className="mt-1 text-sm">
          Select the tracking number and copy it manually.
        </p>
      )}
      {(status === "exception" || status === "returned") && (
        <p className="mt-2 text-sm">
          Check the carrier’s update or contact support for help with this parcel.
        </p>
      )}
    </div>
  );
}

export default function ParcelTracking({
  parcels,
  remaining = 0,
}: {
  parcels: Parcel[];
  remaining?: number;
}) {
  if (!parcels.length) return null;
  return (
    <section aria-label="Shipment tracking" className="mt-3 text-sm">
      {parcels.map((parcel, index) => (
        <ParcelRow
          key={parcel.number}
          parcel={parcel}
          index={index}
          showItems={parcels.length > 1 || remaining > 0}
        />
      ))}
      {remaining > 0 && (
        <p className="mt-3 font-medium">
          {remaining} {remaining === 1 ? "item" : "items"} awaiting shipment
        </p>
      )}
      {parcels.some((p) => trackingPage(p.number, p.company) === KOREA_POST_TRACKING) && (
        <p className="mt-3 text-xs leading-5 opacity-80">
          Copy the number and paste it into Korea Post’s international tracking form. Updates can take time to
          appear.
        </p>
      )}
    </section>
  );
}
