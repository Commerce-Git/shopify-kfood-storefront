// Supabase DB types for storefront tables

export interface StorefrontCustomer {
  id: string;
  first_name: string | null;
}

export interface CancelRequest {
  id: string;
  customer_id: string | null;
  customer_email: string;
  shopify_order_id: string;
  order_number: string;
  reason: string | null;
  status: "pending" | "approved" | "rejected" | "completed" | "failed"
    | "review_required" | "refund_completed_cancel_pending";
  requested_at: string | null;
  processed_at: string | null;
}

export interface CustomerWishlistItem {
  id: string;
  user_id: string;
  product_handle: string;
  created_at: string;
}

export interface CustomerFollowedArtist {
  id: string;
  user_id: string;
  artist_slug: string;
  artist_name: string;
  notify_drops: boolean;
  status: "active" | "unsubscribed";
  unfollowed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ActiveArtistDropSubscriber {
  artist_slug: string;
  artist_name: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  user_id: string;
  followed_at: string;
}

