"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { ARTIST_SEARCH_LIMIT, directoryHref, type directoryPage } from "@/lib/artist-pages";

export default function ArtistsDirectoryInteractive({
  artists, query, page, pageCount, total, offset,
}: ReturnType<typeof directoryPage>) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState(query);
  const [pending, startTransition] = useTransition();
  const timer = useRef<number | undefined>(undefined);
  const composing = useRef(false);

  useEffect(() => {
    const restore = () => {
      window.clearTimeout(timer.current);
      setSearchQuery(new URLSearchParams(location.search).get("q") ?? "");
    };
    window.addEventListener("popstate", restore);
    return () => {
      window.removeEventListener("popstate", restore);
      window.clearTimeout(timer.current);
    };
  }, []);

  function cancelPendingSearch() {
    window.clearTimeout(timer.current);
    setSearchQuery(query);
  }

  function search(value: string, immediate = false) {
    setSearchQuery(value);
    window.clearTimeout(timer.current);
    if (composing.current) return;
    const origin = location.href;
    const navigate = () => {
      if (location.href !== origin) return;
      startTransition(() => {
        router.replace(directoryHref(value), { scroll: false });
      });
    };
    if (immediate || !value.trim()) navigate();
    else timer.current = window.setTimeout(navigate, 300);
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="max-w-xl mx-auto">
        <div className="relative w-full">
          <input
            type="text"
            value={searchQuery}
            aria-label="Search makers and brands"
            autoComplete="off"
            enterKeyHint="search"
            maxLength={ARTIST_SEARCH_LIMIT}
            onCompositionStart={() => { composing.current = true; window.clearTimeout(timer.current); }}
            onCompositionEnd={event => { composing.current = false; search(event.currentTarget.value); }}
            onChange={event => search(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) search(event.currentTarget.value, true);
            }}
            placeholder="Search artist by studio name..."
            className="w-full pl-12 pr-10 py-3.5 rounded-full bg-white border-2 border-[#18181B] focus:border-[#C25E38] text-base sm:text-sm text-[#18181B] placeholder-[#9CA3AF] focus:outline-none transition-all shadow-2xs font-medium"
          />
          <svg
            className="absolute left-4 top-1/2 -translate-y-1/2 text-[#18181B]"
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          {searchQuery && (
            <button
              aria-label="Clear search"
              onClick={() => search("", true)}
              className="absolute right-1 top-1/2 -translate-y-1/2 size-11 text-xs font-bold text-stone-500 hover:text-[#18181B] cursor-pointer"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#6B7280] max-w-6xl mx-auto px-2">
        <span role="status">
          {pending ? "Searching…" : <>
            Showing <strong className="text-[#18181B]">
              {pageCount > 1 && <>{offset + 1}–{offset + artists.length} of </>}{total}
            </strong>{" "}
            <span className={searchQuery ? "sr-only sm:not-sr-only" : undefined}>
              {total === 1 ? "maker or brand" : "makers and brands"}
            </span>
          </>}
        </span>
        {searchQuery && (
          <button
            onClick={() => search("", true)}
            className="shrink-0 -my-3.5 min-h-11 text-[#A54827] hover:underline font-bold cursor-pointer"
          >
            Reset search
          </button>
        )}
      </div>

      {artists.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-3xl border border-[#E8DFC8] max-w-xl mx-auto">
          <span className="text-4xl mb-3 block">🔍</span>
          <h3 className="text-lg font-bold text-[#18181B]">No Makers or Brands Found</h3>
          <p className="text-xs text-[#6B7280] mt-1">
            Try searching with a different maker or brand name.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6 sm:gap-8 max-w-6xl mx-auto">
          {artists.map((profile) => (
            <Link
              key={profile.slug}
              href={`/artists/${profile.slug}`}
              prefetch={false}
              onNavigate={cancelPendingSearch}
              className="group flex min-w-0 flex-col items-center text-center p-2 sm:p-4 rounded-2xl hover:bg-white hover:shadow-lg transition-all duration-300 border border-transparent hover:border-[#E8DFC8]"
            >
              {/* Circular Profile Avatar */}
              <div className="relative w-20 h-20 min-[370px]:w-24 min-[370px]:h-24 sm:w-28 sm:h-28 rounded-full border-2 border-[#E8DFC8] group-hover:border-[#C25E38] p-1 bg-white shadow-2xs group-hover:shadow-md transition-all duration-300">
                <div className="relative w-full h-full rounded-full overflow-hidden bg-[#FAF8F5]">
                  <Image
                    src={profile.avatar}
                    alt={profile.name}
                    fill
                    sizes="(max-width: 640px) 96px, 112px"
                    className="object-cover transition-transform duration-500 group-hover:scale-110"
                  />
                </div>
              </div>

              <div className="mt-3 w-full">
                <h3
                  className="text-sm font-bold text-[#18181B] group-hover:text-[#C25E38] transition-colors truncate"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  {profile.name || profile.nameEn}
                </h3>
              </div>
            </Link>
          ))}
        </div>
      )}

      {pageCount > 1 && (
        <nav aria-label="Maker pages" className="flex items-center justify-center gap-3 sm:gap-6 text-sm">
          {page > 1 && (
            <Link href={directoryHref(query, page - 1)} prefetch={false} onNavigate={cancelPendingSearch}
              className="rounded-full border border-stone-300 bg-white px-4 py-3 font-semibold hover:border-stone-700">
              Previous
            </Link>
          )}
          <span className="tabular-nums text-stone-600" aria-current="page">{page} / {pageCount}</span>
          {page < pageCount && (
            <Link href={directoryHref(query, page + 1)} prefetch={false} onNavigate={cancelPendingSearch}
              className="rounded-full bg-[#1C3329] px-5 py-3 font-semibold text-white hover:bg-[#2D4A3E]">
              Next
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
