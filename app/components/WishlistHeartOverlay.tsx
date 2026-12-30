"use client";

import { useState, useSyncExternalStore } from "react";
import styles from "./wishlistHeart.module.css";
import {
  subscribeWishlist,
  getWishlist,
  getServerWishlistSnapshot,
  toggleWishlist,
} from "@/lib/wishlist";

interface WishlistHeartOverlayProps {
  productId: string;
  productHandle?: string;
  productTitle?: string;
  size?: "sm" | "md";
}

export default function WishlistHeartOverlay({
  productId,
  productHandle,
  productTitle,
  size = "md",
}: WishlistHeartOverlayProps) {
  const wishlist = useSyncExternalStore(
    subscribeWishlist,
    getWishlist,
    getServerWishlistSnapshot
  );

  const [isPopping, setIsPopping] = useState(false);

  const isSaved =
    wishlist.includes(productId) ||
    Boolean(productHandle && wishlist.includes(productHandle));

  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsPopping(true);
    setTimeout(() => setIsPopping(false), 350);
    toggleWishlist(productId, productHandle);
  };

  const action = isSaved ? "Remove from wishlist" : "Save to wishlist";
  const buttonSizeClasses = size === "sm" ? "w-7 h-7" : "w-8 h-8";
  const iconSize = size === "sm" ? 14 : 16;

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={`${styles.heart} ${buttonSizeClasses} ${isSaved ? styles.saved : ""} ${isPopping ? "animate-heart-pop" : ""}`}
      aria-label={productTitle ? `${action}, ${productTitle}` : action}
      title={action}
    >
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 24 24"
        fill={isSaved ? "#C25E38" : "none"}
        stroke={isSaved ? "#C25E38" : "currentColor"}
        strokeWidth="2.5"
        aria-hidden="true"
      >
        <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
      </svg>
    </button>
  );
}
