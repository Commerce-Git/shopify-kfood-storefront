"use client";

import { useEffect, useState, type RefObject } from "react";

interface ShelfArrowsProps {
  track: RefObject<HTMLDivElement | null>;
  itemCount: number;
  label?: string;
}

export default function ShelfArrows({ track, itemCount, label = "Scroll" }: ShelfArrowsProps) {
  const [showLeft, setShowLeft] = useState(false);
  const [showRight, setShowRight] = useState(false);

  useEffect(() => {
    const row = track.current;
    if (!row) return;
    const measure = () => {
      setShowLeft(row.scrollLeft > 2);
      setShowRight(row.scrollWidth - row.clientWidth - row.scrollLeft > 2);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    row.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      row.removeEventListener("scroll", measure);
    };
  }, [track, itemCount]);

  function arrow(direction: "left" | "right") {
    const left = direction === "left";
    return (
      <button
        type="button"
        aria-label={`${label} ${direction}`}
        onClick={() => {
          const row = track.current;
          row?.scrollBy({
            left: row.clientWidth * (left ? -0.75 : 0.75),
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
          });
        }}
        className={`absolute ${left ? "-left-3 sm:-left-4" : "-right-3 sm:-right-4"} top-1/3 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-[#18181B]/90 hover:bg-[#18181B] text-white flex items-center justify-center shadow-xl transition-all cursor-pointer`}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
          <polyline points={left ? "15 18 9 12 15 6" : "9 18 15 12 9 6"} />
        </svg>
      </button>
    );
  }

  return <>{showLeft && arrow("left")}{showRight && arrow("right")}</>;
}
