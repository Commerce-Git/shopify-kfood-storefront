"use client";

import { useRef } from "react";
import ShelfArrows from "./ShelfArrows";
import Image from "next/image";
import Link from "next/link";
import ProductLink from "@/app/components/ProductLink";
import WishlistHeartOverlay from "./WishlistHeartOverlay";
import type { ActiveShelfData } from "@/lib/config/collections";
import styles from "./productShelf.module.css";

export default function ProductShelf({
  id, title, subtitle, items, viewAllHref,
}: Omit<ActiveShelfData, "config">) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  return (
    <section className="py-6 sm:py-8 bg-[#FFFFFF]" id={id} aria-labelledby={`${id}-title`}>
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6">
        <div className="flex items-end justify-between mb-4 gap-4">
          <div>
            <h2
              id={`${id}-title`}
              className="text-xl sm:text-2xl font-bold text-[#18181B] tracking-tight"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-[#6B7280] mt-0.5">
                {subtitle}
              </p>
            )}
          </div>

          <Link
            href={viewAllHref}
            aria-label={`View all ${title}`}
            prefetch={false}
            className="group/btn inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full border border-[#E4E4E7] bg-white text-xs font-semibold text-[#18181B] hover:border-[#C25E38] hover:text-[#C25E38] hover:bg-[#FAF9F6] transition-all shadow-2xs shrink-0 mb-1"
          >
            <span>View all</span>
            <span className="group-hover/btn:translate-x-0.5 transition-transform text-sm leading-none font-bold">›</span>
          </Link>
        </div>

        {/* Carousel Container with Floating Left / Right Arrows */}
        <div className="relative group/carousel">
          <ShelfArrows track={scrollContainerRef} itemCount={items.length} label={`Scroll ${title}`} />
          <div
            ref={scrollContainerRef}
            className="flex items-start gap-4 sm:gap-5 overflow-x-auto no-scrollbar scroll-smooth snap-x snap-mandatory pb-2"
          >
            {items.map((item) => (
              <div className={`group ${styles.card}`} key={item.id}>
                <ProductLink handle={item.handle}>
                  <div className={styles.photo}>
                    <Image src={item.image} alt="" width={225} height={225} />
                  </div>
                  <h3 title={item.title}>{item.title}</h3>
                </ProductLink>
                <WishlistHeartOverlay productId={item.id} productHandle={item.handle} productTitle={item.title} size="sm" />
                {item.price && <p>{item.price}</p>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
