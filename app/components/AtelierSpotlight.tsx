"use client";

import Image from "next/image";
import ShelfArrows from "./ShelfArrows";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { SpotlightPage } from "@/lib/artist-pages";

export default function AtelierSpotlight({ initial }: { initial: SpotlightPage }) {
  const [page, setPage] = useState(initial);
  const [status, setStatus] = useState<"idle" | "loading" | "error" | "changed">("idle");
  const strip = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function loadMore() {
    if (pending.current || !page.nextAfter) return;
    const controller = new AbortController();
    pending.current = controller;
    setStatus("loading");
    const restart = status === "changed";
    try {
      const query = restart ? "" : "?after=" + encodeURIComponent(page.nextAfter);
      const response = await fetch("/api/artists/spotlight" + query, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
      });
      if (response.status === 409) {
        setStatus("changed");
        return;
      }
      if (!response.ok) throw new Error("Unable to load makers");
      const next: SpotlightPage = await response.json();
      if (controller.signal.aborted) return;
      if (restart) {
        // Shrinking a scrolled strip at its previous end triggers another scroll event.
        strip.current?.scrollTo({ left: 0, behavior: "instant" });
        strip.current?.focus({ preventScroll: true });
        setPage(next);
      } else {
        const seen = new Set(page.artists.map(artist => artist.slug));
        setPage({
          artists: [...page.artists, ...next.artists.filter(artist => !seen.has(artist.slug))],
          nextAfter: next.nextAfter,
        });
      }
      setStatus("idle");
    } catch {
      if (!controller.signal.aborted) setStatus(restart ? "changed" : "error");
    } finally {
      pending.current = null;
    }
  }

  return (
    <section className="py-10 sm:py-14 bg-[#F5F0E6] border-y border-[#E8DFC8]" id="ateliers">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 sm:mb-10 gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-widest text-[#C77B4A] mb-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#C77B4A]" /> Korean Makers &amp; Brands
            </span>
            <h2
              className="text-2xl sm:text-3xl font-extrabold text-[#18181B] tracking-tight"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              Meet Our Makers &amp; Brands
            </h2>
            <p className="text-xs sm:text-sm text-[#6B7280] mt-0.5">
              Discover the people and brands behind our products made in Korea.
            </p>
          </div>

          <Link
            href="/artists"
            prefetch={false}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full border border-[#18181B] text-xs font-bold text-[#18181B] hover:bg-[#18181B] hover:text-white transition-all shadow-2xs self-start sm:self-end shrink-0"
          >
            <span>Explore Makers &amp; Brands</span>
            <span>→</span>
          </Link>
        </div>

        <div className="relative">
          <div className="hidden md:block">
            <ShelfArrows track={strip} itemCount={page.artists.length} label="Scroll makers" />
          </div>
          <div
            ref={strip}
            role="region"
            aria-label="Makers and brands"
            aria-busy={status === "loading"}
            tabIndex={0}
            onScroll={({ currentTarget: row }) => {
              if (status === "idle" && row.scrollLeft > 0 &&
                  row.scrollWidth - row.clientWidth - row.scrollLeft <= 200) void loadMore();
            }}
            className="flex items-center justify-center-safe gap-6 sm:gap-10 lg:gap-14 overflow-x-auto no-scrollbar py-2"
          >
            {page.artists.map((atelier) => (
              <Link
                key={atelier.slug}
                href={`/artists/${atelier.slug}`}
                prefetch={false}
                className="group flex flex-col items-center shrink-0 text-center"
              >
                {/* Circular Avatar Container */}
                <div className="relative w-20 h-20 sm:w-24 sm:h-24 md:w-28 md:h-28 rounded-full border-2 border-[#E8DFC8] group-hover:border-[#C25E38] p-1 bg-white shadow-2xs group-hover:shadow-lg transition-all duration-300">
                  <div className="relative w-full h-full rounded-full overflow-hidden bg-[#FAF8F5]">
                    <Image
                      src={atelier.avatar}
                      alt={atelier.name}
                      fill
                      sizes="(max-width: 640px) 80px, 112px"
                      className="object-cover transition-transform duration-500 group-hover:scale-110"
                    />
                  </div>
                </div>

                <div className="mt-2.5 max-w-[110px] sm:max-w-[130px]">
                  <h3
                    className="text-xs sm:text-sm font-bold text-[#18181B] group-hover:text-[#C25E38] transition-colors truncate"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {atelier.name || atelier.nameEn}
                  </h3>
                </div>
              </Link>
            ))}

            {page.nextAfter && (
              <button
                type="button"
                className="shrink-0 min-h-11 rounded-full border border-[#2D4A3E] px-4 text-sm font-semibold text-[#2D4A3E] hover:bg-white cursor-pointer disabled:opacity-60"
                disabled={status === "loading"}
                onClick={loadMore}
              >
                {status === "loading" ? "Loading…" : status === "error" ? "Try again" :
                  status === "changed" ? "Refresh makers" : "More makers"}
              </button>
            )}
            <Link
              href="/artists"
              prefetch={false}
              className="group flex flex-col items-center shrink-0 text-center"
            >
              <div className="relative w-20 h-20 sm:w-24 sm:h-24 md:w-28 md:h-28 rounded-full border-2 border-dashed border-[#C25E38]/60 group-hover:border-[#C25E38] p-1 bg-white/70 group-hover:bg-white shadow-2xs group-hover:shadow-lg transition-all duration-300 flex items-center justify-center">
                <div className="w-full h-full rounded-full bg-[#F5F0E6] group-hover:bg-[#C25E38] flex flex-col items-center justify-center transition-colors">
                  <span className="text-lg sm:text-xl text-[#C25E38] group-hover:text-white transition-colors">🏛️</span>
                  <span className="text-[10px] font-bold text-[#18181B] group-hover:text-white transition-colors mt-0.5">
                    View All
                  </span>
                </div>
              </div>

              <div className="mt-2.5 max-w-[110px] sm:max-w-[130px]">
                <h3 className="text-xs sm:text-sm font-bold text-[#18181B] group-hover:text-[#C25E38] transition-colors truncate">
                  All Makers
                </h3>
              </div>
            </Link>
          </div>
        </div>
        <p role="status" className={status === "error" || status === "changed" ? "mt-3 text-sm text-stone-600" : "sr-only"}>
          {status === "error" ? "Couldn’t load more makers. Try again." :
            status === "changed" ? "The list has changed. Refresh to see the latest makers." :
              page.artists.length + " makers shown"}
        </p>
      </div>
    </section>
  );
}
