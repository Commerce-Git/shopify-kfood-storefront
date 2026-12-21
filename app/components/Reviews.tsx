"use client";

import Image from "next/image";
import { useRef, useState, useEffect } from "react";
import type { Review, ReviewItem } from "@/lib/types/review";

export type { ReviewItem };

function StarRating({ rating }: { rating: number }) {
  return (
    <div className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <svg
          key={star}
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill={star <= rating ? "#FF1E56" : "none"}
          stroke={star <= rating ? "#FF1E56" : "#E5E5E5"}
          strokeWidth="2"
        >
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      ))}
    </div>
  );
}

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const days = Math.floor(diff / 86400000);
  if (days < 7) return days <= 1 ? "1 day ago" : `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return weeks === 1 ? "1 week ago" : `${weeks} weeks ago`;
  const months = Math.floor(days / 30);
  return months <= 1 ? "1 month ago" : `${months} months ago`;
}

interface ReviewsProps {
  initialReviews?: ReviewItem[];
  initialAvgRating?: number | null;
  title?: string;
  subtitle?: string;
}

export default function Reviews({ initialReviews, initialAvgRating, title, subtitle }: ReviewsProps = {}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [reviews, setReviews] = useState<Review[]>((initialReviews as Review[]) || []);
  const [averageRating, setAverageRating] = useState(initialAvgRating ?? 0);
  const [totalCount, setTotalCount] = useState(initialReviews?.length || 0);
  const [loaded, setLoaded] = useState(Boolean(initialReviews && initialReviews.length > 0));

  useEffect(() => {
    // If initialReviews already provided by server, skip redundant client-side fetch
    if (initialReviews && initialReviews.length > 0) {
      setReviews(initialReviews as Review[]);
      setAverageRating(initialAvgRating ?? 0);
      setTotalCount(initialReviews.length);
      setLoaded(true);
      return;
    }

    async function fetchReviews() {
      try {
        const res = await fetch("/api/review");
        if (!res.ok) return;
        const data = await res.json();

        if (data.reviews && data.reviews.length > 0) {
          setReviews(data.reviews);
          setAverageRating(data.averageRating);
          setTotalCount(data.totalCount);
        }
      } catch {
        // silently fail
      } finally {
        setLoaded(true);
      }
    }

    fetchReviews();
  }, [initialReviews, initialAvgRating]);

  const scroll = (direction: "left" | "right") => {
    if (!scrollRef.current) return;
    const amount = 360;
    scrollRef.current.scrollBy({
      left: direction === "left" ? -amount : amount,
      behavior: "smooth",
    });
  };

  // Don't render until loaded
  if (!loaded) return null;

  // Hide completely until we have a critical mass of social proof (10 reviews)
  // Weak social proof (e.g., only 1-3 reviews) hurts conversion rates.
  if (reviews.length < 10) {
    return null;
  }

  return (
    <section className="section bg-transparent text-white overflow-hidden" id="reviews">
      <div className="section-inner">
        {/* Section Header */}
        <div className="flex items-end justify-between mb-12">
          <div>
            <span className="text-primary-light text-sm font-semibold uppercase tracking-widest mb-3 block">
              {subtitle || "Reviews"}
            </span>
            <h2 className="heading-lg text-white">
              {title ? (
                title
              ) : (
                <>
                  Loved by{" "}
                  <span className="gradient-text">K-Culture Fans</span>
                </>
              )}
            </h2>
          </div>

          {/* Navigation Arrows (desktop) */}
          {reviews.length > 1 && (
            <div className="hidden sm:flex gap-2">
              <button
                onClick={() => scroll("left")}
                className="w-10 h-10 rounded-full border border-white/20 flex items-center justify-center hover:bg-white/10 text-white transition-colors"
                aria-label="Previous reviews"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </button>
              <button
                onClick={() => scroll("right")}
                className="w-10 h-10 rounded-full border border-white/20 flex items-center justify-center hover:bg-white/10 text-white transition-colors"
                aria-label="Next reviews"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M9 18l6-6-6-6" />
                </svg>
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Cards */}
        <div
          ref={scrollRef}
          className="flex gap-5 overflow-x-auto pb-4 snap-x snap-mandatory scrollbar-hide"
          style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
        >
          {reviews.map((review) => (
            <div
              key={review.id}
              className="flex-shrink-0 w-[320px] sm:w-[360px] bg-white/10 backdrop-blur-md rounded-2xl p-6 border border-white/15 shadow-xl hover:border-primary/50 transition-all duration-300 snap-start"
            >
              {/* Header */}
              <div className="flex items-center gap-3 mb-4">
                <div
                  className="w-10 h-10 rounded-full bg-white/10 text-white font-bold text-sm flex items-center justify-center border border-white/20"
                  style={{ fontFamily: "var(--font-heading)" }}
                >
                  {review.customer_name
                    .split(" ")
                    .map((n) => n[0])
                    .join("")
                    .toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-white">
                      {review.customer_name}
                    </p>
                    <span className="text-[10px] font-semibold text-primary-light bg-white/10 px-1.5 py-0.5 rounded border border-white/10">
                      ✓ Verified
                    </span>
                  </div>
                </div>
              </div>

              {/* Rating + Date */}
              <div className="flex items-center gap-2 mb-3">
                <StarRating rating={review.rating} />
                <span className="text-xs text-text-muted">
                  {timeAgo(review.submitted_at)}
                </span>
              </div>

              {/* Title */}
              {review.title && (
                <p className="text-sm font-semibold text-dark mb-1">
                  {review.title}
                </p>
              )}

              {/* Text */}
              <p className="text-sm text-white/80 leading-relaxed">
                {review.body}
              </p>

              {/* Photos */}
              {review.photo_urls && review.photo_urls.length > 0 && (
                <div className="flex gap-2 mt-3">
                  {review.photo_urls.map((url, i) => (
                    <div
                      key={i}
                      className="w-16 h-16 rounded-lg bg-black/30 overflow-hidden border border-white/10"
                    >
                      <Image width={64} height={64} unoptimized
                        src={url}
                        alt={`Review photo ${i + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Average Rating */}
        <div className="mt-10 text-center">
          <div className="inline-flex items-center gap-3 px-6 py-3 rounded-full bg-white/10 backdrop-blur-md border border-white/15 shadow-xl">
            <StarRating rating={Math.round(averageRating)} />
            <span className="text-sm font-medium text-white">
              {averageRating} out of 5
            </span>
            <span className="text-xs text-white/50">
              • Based on {totalCount} {totalCount === 1 ? "review" : "reviews"}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}

