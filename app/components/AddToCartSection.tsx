"use client";

import { canBuy, type BagQuote } from "@/lib/cart/market-prices";
import { useSyncExternalStore } from "react";
import { blockedLabel, SaleStatus } from "./SaleStatus";
import QuantitySelector from "./QuantitySelector";
import BuyButton from "./BuyButton";
import { isWishlisted, toggleWishlist, subscribeWishlist } from "@/lib/wishlist";

interface AddToCartSectionProps {
  quote: BagQuote;
  quantity: number;
  setQuantity: (quantity: number) => void;
  productId?: string;
  variantId: string;
  productTitle: string;
  productHandle: string;
  variantTitle?: string;
  image?: { url: string; altText?: string | null } | null;
}

export default function AddToCartSection({
  quote, quantity, setQuantity,
  productId,
  variantId,
  productTitle,
  productHandle,
  variantTitle = "",
  image = null,
}: AddToCartSectionProps) {
  const stockCount = quote.maxQuantity ?? 0;
  const disabled = !canBuy(quote);
  const isSaved = useSyncExternalStore(
    subscribeWishlist,
    () => isWishlisted(productId, productHandle),
    () => false
  );

  const handleToggleWishlist = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleWishlist(productId, productHandle);
  };

  return (
    <div className="mt-2 space-y-4">
      {/* Real-time Stock Badge */}
      <div className="min-h-7 flex items-center"><SaleStatus quote={quote} /></div>

      <div className="grid grid-cols-[1fr_auto] items-center gap-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
        <QuantitySelector
          quantity={quantity}
          onChange={setQuantity}
          min={1}
          max={stockCount}
        />
        <div className="col-span-2 row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
          <BuyButton
            variantId={variantId}
            productTitle={productTitle}
            productHandle={productHandle}
            price={quote.amount}
            quantity={quantity}
            label={disabled ? blockedLabel(quote) : "Add to Cart"}
            size="lg"
            className="w-full min-h-14 whitespace-nowrap rounded-xl! px-4! text-base! shadow-none!"
            disabled={disabled}
            variantTitle={variantTitle}
            image={image}
            showSecureBadge={false}
          />
        </div>

        {/* Quiet Luxury Wishlist Heart Button */}
        <button
          type="button"
          onClick={handleToggleWishlist}
          className={`col-start-2 row-start-1 sm:col-start-3 h-12 w-12 sm:h-14 sm:w-14 rounded-2xl flex items-center justify-center border transition-all duration-200 shrink-0 shadow-2xs active:scale-95 cursor-pointer ${
            isSaved
              ? "bg-[#FBF6F0] border-[#C25E38] text-[#C25E38]"
              : "bg-white border-[#E8DFC8] text-[#18181B]/70 hover:text-[#C25E38] hover:border-[#C25E38]/60"
          }`}
          aria-label={isSaved ? "Remove from wishlist" : "Save to wishlist"}
          title={isSaved ? "Saved to Wishlist" : "Save to Wishlist"}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill={isSaved ? "#C25E38" : "none"}
            stroke={isSaved ? "#C25E38" : "currentColor"}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`transition-transform duration-200 ${isSaved ? "scale-110" : ""}`}
          >
            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          </svg>
        </button>
      </div>
    </div>
  );
}
