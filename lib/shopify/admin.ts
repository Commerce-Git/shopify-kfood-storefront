import { SHOPIFY_API_VERSION } from './version.ts';
import { errorMessage } from "@/lib/errors";
/**
 * Shopify Admin API client (2026+ OAuth flow).
 *
 * Uses Client Credentials Grant for stores in our Shopify organization.
 * This module handles token acquisition, caching (in-memory + Supabase),
 * and auto-refresh.
 *
 * Server-side only — never import this from client components.
 */

import { createHash } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";

const SHOPIFY_STORE_DOMAIN =
  (process.env.NEXT_PUBLIC_SHOPIFY_STORE_DOMAIN || "").trim().toLowerCase().replace(/^https:\/\//, "").replace(/\/$/, "");
const SHOPIFY_CLIENT_ID =
  process.env.SHOPIFY_CLIENT_ID || "";
const SHOPIFY_CLIENT_SECRET =
  process.env.SHOPIFY_CLIENT_SECRET || "";

const ADMIN_API_URL = `https://${SHOPIFY_STORE_DOMAIN}/admin/api/${SHOPIFY_API_VERSION}`;
const TOKEN_URL = `https://${SHOPIFY_STORE_DOMAIN}/admin/oauth/access_token`;

// ---- Token Cache (in-memory for same-process reuse) ----

let cachedToken: string | null = null;
let tokenExpiresAt: number = 0;
let tokenRequest: Promise<string> | null = null;

/**
 * Get a valid Admin API access token.
 * Priority: in-memory cache → Supabase cache → fresh OAuth.
 */
export async function getAdminToken(): Promise<string> {
  if (!tokenRequest) tokenRequest = loadAdminToken().finally(() => { tokenRequest = null; });
  return tokenRequest;
}

async function loadAdminToken(): Promise<string> {
  // Validate before reading any cache; unscoped legacy rows are never trusted.
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(SHOPIFY_STORE_DOMAIN)
    || !SHOPIFY_CLIENT_ID.trim() || !SHOPIFY_CLIENT_SECRET.trim()) {
    throw new Error("[Admin API] Invalid Shopify domain or missing client credentials.");
  }
  const cacheId = "admin_token:" + createHash("sha256")
    .update(JSON.stringify([SHOPIFY_STORE_DOMAIN, SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET]))
    .digest("hex");
  // Module configuration is immutable; memory belongs to this same identity.
  // 1. In-memory cache (same serverless instance)
  if (cachedToken && Date.now() < tokenExpiresAt - 5 * 60 * 1000) {
    return cachedToken;
  }

  // 2. Supabase cache (shared across all instances)
  try {
    const { data: cached } = await supabaseAdmin
      .from("shopify_token_cache")
      .select("access_token, expires_at")
      .eq("id", cacheId)
      .single();

    if (cached && typeof cached.access_token === "string" && cached.access_token && new Date(cached.expires_at).getTime() > Date.now() + 5 * 60 * 1000) {
      // Valid token found in Supabase — save to in-memory too
      cachedToken = cached.access_token;
      tokenExpiresAt = new Date(cached.expires_at).getTime();
      return cachedToken!;
    }
  } catch {
    // Supabase cache miss or table doesn't exist — continue to OAuth
  }

  // 3. Fresh OAuth token
  const response = await fetch(TOKEN_URL, {
    signal: AbortSignal.timeout(10_000),
    method: "POST",
    redirect: "error",
    cache: "no-store",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: SHOPIFY_CLIENT_ID,
      client_secret: SHOPIFY_CLIENT_SECRET,
    }).toString(),
  });

  if (!response.ok) {
    console.error("[Admin API] Token error:", response.status);
    throw new Error(
      `[Admin API] Failed to get access token: HTTP ${response.status}`
    );
  }

  const data = await response.json();
  if (!data || typeof data.access_token !== "string" || !data.access_token
    || !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
    throw new Error("[Admin API] Invalid token response.");
  }
  cachedToken = data.access_token;
  tokenExpiresAt = Date.now() + data.expires_in * 1000;

  // Await persistence so the serverless invocation does not drop the write.
  try {
    await supabaseAdmin
    .from("shopify_token_cache")
    .upsert({
      id: cacheId,
      access_token: cachedToken,
      expires_at: new Date(tokenExpiresAt).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .then(({ error }) => {
      if (error) console.warn("[Admin API] Failed to cache token:", error.message);
    });
  } catch {
    console.warn("[Admin API] Token cache unavailable; using memory.");
  }

  return cachedToken!;
}

/**
 * Wrapper around fetch for Shopify Admin API calls.
 * Handles 429 rate limiting with automatic retry + exponential backoff.
 */
async function adminFetch(
  url: string,
  options: RequestInit,
  retries = 3
): Promise<Response> {
  for (let attempt = 0; attempt < retries; attempt++) {
    const response = await fetch(url, { ...options, cache: "no-store", redirect: "error", signal: options.signal || AbortSignal.timeout(15_000) });

    if (response.status === 429 && attempt < retries - 1) {
      const retryAfter = parseFloat(response.headers.get("Retry-After") || "2");
      const waitMs = Math.min(5000, Math.max(0, Number.isFinite(retryAfter) ? retryAfter * 1000 : 2000));
      console.warn(`[Admin API] Rate limited. Retrying in ${waitMs}ms (attempt ${attempt + 1}/${retries})`);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }

    return response;
  }

  // Should never reach here, but TypeScript needs it
  throw new Error("[Admin API] Max retries exceeded");
}

/**
 * Execute a GraphQL query against the Shopify Admin API.
 * Handles token acquisition, rate limiting, and retries automatically.
 * Use this for all Admin GraphQL operations (discounts, tags, orders, etc.).
 */
export async function adminGraphQL(
  query: string,
  variables?: Record<string, unknown>,
  maxRetries = 3
) {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const token = await getAdminToken();

    const response = await adminFetch(
      `https://${SHOPIFY_STORE_DOMAIN}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": token,
        },
        body: JSON.stringify({ query, variables }),
      }
    );

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`[Admin GraphQL] HTTP ${response.status}: ${text}`);
    }

    const data = await response.json();

    // Handle Shopify GraphQL cost limit throttling (10K CCU resilience)
    const isThrottled = data.errors?.some(
      (e: { message?: string; extensions?: { code?: string } }) =>
        e.extensions?.code === "THROTTLED" ||
        e.message?.toLowerCase().includes("throttled")
    );

    if (isThrottled && attempt < maxRetries - 1) {
      const jitter = Math.floor(Math.random() * 200);
      const waitMs = (attempt + 1) * 300 + jitter;
      console.warn(
        `[Admin GraphQL] Throttled by Shopify. Retrying in ${waitMs}ms (attempt ${attempt + 1}/${maxRetries})`
      );
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      continue;
    }

    if (data.errors?.length) throw new Error('[Admin GraphQL] Upstream query failed.');
    if (!data.data) throw new Error('[Admin GraphQL] Missing response data.');
    return data;
  }

  throw new Error("[Admin GraphQL] Max retries exceeded due to throttling");
}


// ---- Types (Admin REST API format) ----

interface AdminLineItem {
  id?: number;
  title: string;
  quantity: number;
  price: string;
  variant_id: number | null;
  variant_title?: string | null;
  vendor?: string | null;
}

export interface AdminFulfillmentLineItem {
  id: number;
  variant_id: number | null;
  quantity: number;
}

export interface AdminFulfillment {
  shipment_status?: string | null;
  id: number;
  status: string;
  tracking_number: string | null;
  tracking_url: string | null;
  tracking_company: string | null;
  line_items?: AdminFulfillmentLineItem[];
}

interface AdminOrder {
  email: string | null;
  id: number;
  admin_graphql_api_id: string;
  name: string;
  created_at: string;
  processed_at: string;
  cancelled_at: string | null;
  fulfillment_status: string | null;
  financial_status: string;
  order_status_url: string;
  total_price: string;
  currency: string;
  line_items: AdminLineItem[];
  fulfillments: AdminFulfillment[];
}

// ---- Mapped types (compatible with existing UI) ----

export interface OrderPackageItem {
  title: string;
  quantity: number;
  variantId: string | null;
  variantTitle: string | null;
  price: { amount: string; currencyCode: string };
  image: { url: string; altText: string | null } | null;
}

export interface OrderPackage {
  shipments?: { number: string; company: string; url: string | null; quantity: number; delivered: boolean }[];
  remainingQuantity?: number;
  packageId: string;
  vendor: string;
  vendorSlug: string;
  profileSlug?: string;
  artistAvatar?: string | null;
  items: OrderPackageItem[];
  step: number; // 0: Ordered, 1: Crafting, 2: Packaging, 3: In Transit, 4: Delivered
  wmsStatus: "placed" | "crafting" | "packaging" | "shipped" | "delivered";
  tracking: {
    number: string | null;
    url: string | null;
    company: string | null;
  } | null;
  deliveredAt?: string | null;
}

export interface MappedOrder {
  id: string;
  name: string;
  cancelUntil?: string | null;
  cancellationPending?: boolean;
  processedAt: string;
  cancelledAt: string | null;
  fulfillmentStatus: string;
  financialStatus: string;
  statusUrl: string;
  totalPrice: {
    amount: string;
    currencyCode: string;
  };
  lineItems: {
    edges: {
      lineItemId?: number;
      node: {
        title: string;
        quantity: number;
        variantId: string | null;
        vendor?: string;
        variant: {
          title: string | null;
          price: { amount: string; currencyCode: string };
          image: { url: string; altText: string | null } | null;
        } | null;
      };
    }[];
  };
  tracking: {
    number: string | null;
    url: string | null;
    company: string | null;
  } | null;
  fulfillments?: AdminFulfillment[];
  wmsStatus?: "placed" | "crafting" | "packaging" | "shipped" | "delivered";
  deliveredAt?: string | null;
  packages?: OrderPackage[];
}

// ---- API Functions ----
function emailSearch(email: string): string {
  return `email:${JSON.stringify(email.trim().toLowerCase())}`;
}


/**
 * Fetch orders by customer email using Shopify Admin REST API.
 * Server-side only — never call this from client components.
 */
export async function getOrdersByEmail(
  email: string
): Promise<MappedOrder[]> {
  const verifiedEmail = email.trim().toLowerCase();
  if (!verifiedEmail) return [];
  const token = await getAdminToken();
  const params = new URLSearchParams({ email: verifiedEmail, status: 'any', limit: '250', order: 'processed_at desc' });
  let next: string | null = `${ADMIN_API_URL}/orders.json?${params}`;
  const visited = new Set<string>();
  const orders = new Map<string, MappedOrder>();
  while (next) {
    const url = new URL(next);
    const expected = new URL(`${ADMIN_API_URL}/orders.json`);
    if (url.origin !== expected.origin || url.pathname !== expected.pathname || url.username || url.password || visited.has(next)) {
      throw new Error('[Admin API] Invalid order pagination link.');
    }
    visited.add(next);
    const response = await adminFetch(next, { method: 'GET', headers: { 'X-Shopify-Access-Token': token } });
    if (!response.ok) throw new Error(`[Admin API] Order lookup failed: HTTP ${response.status}`);
    const json = await response.json();
    if (!Array.isArray(json.orders)) throw new Error('[Admin API] Invalid order response.');
    for (const order of json.orders as AdminOrder[]) {
      // Email filters are not authorization. Verify every returned order before exposing status URLs.
      if (order.email?.trim().toLowerCase() === verifiedEmail) orders.set(order.admin_graphql_api_id, mapAdminOrder(order));
    }
    next = response.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/)?.[1] || null;
  }
  return [...orders.values()];
}

/**
 * Map Shopify Admin REST API order to our frontend format.
 * This keeps the existing UI components (OrderStatusBar, etc.) working
 * without any changes.
 */
function mapAdminOrder(order: AdminOrder): MappedOrder {
  const fulfillment = order.fulfillments?.[0] || null;

  return {
    id: order.admin_graphql_api_id,
    name: order.name,
    processedAt: order.processed_at,
    cancelledAt: order.cancelled_at || null,
    fulfillmentStatus: mapFulfillmentStatus(order.fulfillment_status),
    financialStatus: order.financial_status?.toUpperCase() || "PENDING",
    statusUrl: order.order_status_url,
    totalPrice: {
      amount: order.total_price,
      currencyCode: order.currency,
    },
    lineItems: {
      edges: order.line_items.map((item) => ({
        lineItemId: item.id,
        node: {
          title: item.title,
          quantity: item.quantity,
          variantId: item.variant_id
            ? `gid://shopify/ProductVariant/${item.variant_id}`
            : null,
          vendor: item.vendor || undefined,
          variant: {
            title: item.variant_title || "",
            price: {
              amount: item.price,
               currencyCode: order.currency,
            },
            image: null,
          },
        },
      })),
    },
    tracking: fulfillment
      ? {
        number: fulfillment.tracking_number,
        url: fulfillment.tracking_url,
        company: fulfillment.tracking_company,
      }
      : null,
    fulfillments: order.fulfillments || [],
  };
}

/**
 * Map Admin REST fulfillment_status to the Storefront API format
 * that our OrderStatusBar expects.
 */
function mapFulfillmentStatus(status: string | null): string {
  switch (status) {
    case "fulfilled":
      return "FULFILLED";
    case "partial":
      return "PARTIALLY_FULFILLED";
    case "restocked":
      return "RESTOCKED";
    case null:
    case "unfulfilled":
    default:
      return "UNFULFILLED";
  }
}

// ---- Order Cancellation + Full Refund ----

/**
 * Extract numeric order ID from Shopify GraphQL ID.
 * "gid://shopify/Order/6218047701302" → "6218047701302"
 */
function extractNumericId(gid: string): string {
  const match = gid.match(/\/(\d+)$/);
  if (!match) throw new Error(`Invalid Shopify GID: ${gid}`);
  return match[1];
}

/**
 * Cancel an order AND issue a full refund via Shopify Admin REST API.
 * Flow: calculate refund → execute refund → cancel order.
 * Server-side only.
 */
export async function cancelOrder(
  shopifyOrderGid: string,
  reason: string = "customer"
): Promise<{ success: boolean; refundAmount?: string; error?: string; status?: "completed" | "refund_completed_cancel_pending" | "review_required" | "failed" }> {
  let refundStarted = false;
  let refundCompleted = false;
  try {
    const token = await getAdminToken();
    const numericId = extractNumericId(shopifyOrderGid);
    const headers = {
      "X-Shopify-Access-Token": token,
      "Content-Type": "application/json",
    };

    // ---- Step 0: Get order details (need line_items for refund) ----
    const orderRes = await adminFetch(
      `${ADMIN_API_URL}/orders/${numericId}.json?fields=id,line_items,total_price,currency`,
      { method: "GET", headers }
    );

    if (!orderRes.ok) {
      const text = await orderRes.text();
      return { success: false, error: `Failed to fetch order: HTTP ${orderRes.status}: ${text}` };
    }

    const { order } = await orderRes.json();

    // ---- Step 1: Calculate refund (Shopify computes exact amounts) ----
    const calcBody = {
      refund: {
        shipping: { full_refund: true },
        refund_line_items: order.line_items.map((item: { id: number; quantity: number }) => ({
          line_item_id: item.id,
          quantity: item.quantity,
          restock_type: "cancel",
        })),
      },
    };

    const calcRes = await adminFetch(
      `${ADMIN_API_URL}/orders/${numericId}/refunds/calculate.json`,
      { method: "POST", headers, body: JSON.stringify(calcBody) }
    );

    if (!calcRes.ok) {
      const text = await calcRes.text();
      console.error("[Admin API] Refund calculate error:", calcRes.status, text);
      return { success: false, error: `Refund calculation failed: HTTP ${calcRes.status}` };
    }

    const calcData = await calcRes.json();
    const suggestedRefund = calcData.refund;

    // ---- Step 2: Execute refund (change "suggested_refund" → "refund") ----
    const transactions = (suggestedRefund.transactions || []).map(
      (tx: { parent_id: number; amount: string; kind: string; gateway: string }) => ({
        parent_id: tx.parent_id,
        amount: tx.amount,
        kind: "refund", // Must change from "suggested_refund" to "refund"
        gateway: tx.gateway,
      })
    );

    const refundBody = {
      refund: {
        notify: true,
        refund_line_items: suggestedRefund.refund_line_items,
        transactions,
      },
    };

    refundStarted = true;
    const refundRes = await adminFetch(
      `${ADMIN_API_URL}/orders/${numericId}/refunds.json`,
      { method: "POST", headers, body: JSON.stringify(refundBody) }
    );

    if (!refundRes.ok) {
      const text = await refundRes.text();
      console.error("[Admin API] Refund execute error:", refundRes.status, text);
      if (refundRes.status >= 500 || refundRes.status === 408) return { success: false, status: "review_required", error: "Shopify could not confirm the refund outcome." };
      return { success: false, error: `Refund failed: HTTP ${refundRes.status}: ${text}` };
    }

    refundCompleted = true;
    // ---- Step 3: Cancel the order ----
    const cancelRes = await adminFetch(
      `${ADMIN_API_URL}/orders/${numericId}/cancel.json`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ reason, email: true }), // Send cancellation email immediately
      }
    );

    if (!cancelRes.ok) {
      // A partial completion must not be reported as a cancelled order.
      return { success: false, status: "refund_completed_cancel_pending", error: "Refund completed; order cancellation requires reconciliation." };
    }

    return {
      success: true,
      status: "completed",
      refundAmount: transactions.reduce((sum: number, tx: { amount: string }) => sum + Number(tx.amount || 0), 0).toFixed(2),
    };
  } catch (err) {
    console.error("[Admin API] Cancel+Refund exception:", err);
    return {
      success: false,
      status: refundCompleted ? "refund_completed_cancel_pending" : refundStarted ? "review_required" : "failed",
      error: err instanceof Error ? errorMessage(err) : "Unknown error",
    };
  }
}

// ---- Marketing Consent Helpers ----

/**
 * Check if a customer is subscribed to email marketing.
 * Queries Shopify Admin API by email to get marketing consent state.
 * Returns true only if the customer exists and has explicitly subscribed.
 */
export async function isMarketingSubscribed(email: string): Promise<boolean> {
  try {
    const query = `
      query CheckMarketingConsent($query: String!) {
        customers(first: 1, query: $query) {
          edges {
            node {
              defaultEmailAddress { emailAddress marketingState }
            }
          }
        }
      }
    `;

    const result = await adminGraphQL(query, {
      query: emailSearch(email),
    });

    const customer = result?.data?.customers?.edges?.[0]?.node;
    if (!customer || customer.defaultEmailAddress?.emailAddress?.trim().toLowerCase() !== email.trim().toLowerCase()) return false;

    return customer.defaultEmailAddress?.marketingState === "SUBSCRIBED";
  } catch (err) {
    console.error("[Admin API] Marketing consent check failed:", err);
    return false; // Fail-safe: don't send if we can't verify
  }
}

/**
 * Update a customer's email marketing consent in Shopify.
 * Used when a customer clicks "Unsubscribe" in our emails.
 * This is the Single Source of Truth — no local DB needed.
 */
export async function updateMarketingConsent(
  email: string,
  state: "SUBSCRIBED" | "UNSUBSCRIBED"
): Promise<{ success: boolean; error?: string }> {
  try {
    // 1. Find customer by email
    const searchQuery = `
      query FindCustomer($query: String!) {
        customers(first: 1, query: $query) {
          edges {
            node {
              defaultEmailAddress { emailAddress }
              id
            }
          }
        }
      }
    `;

    const searchResult = await adminGraphQL(searchQuery, {
      query: emailSearch(email),
    });

    const matchedCustomer = searchResult?.data?.customers?.edges?.[0]?.node;
    const customerId = matchedCustomer?.defaultEmailAddress?.emailAddress?.trim().toLowerCase() === email.trim().toLowerCase() ? matchedCustomer.id : null;
    if (!customerId) {
      return { success: false, error: "Customer not found in Shopify." };
    }

    // 2. Update marketing consent
    const mutation = `
      mutation UpdateMarketingConsent($input: CustomerEmailMarketingConsentUpdateInput!) {
        customerEmailMarketingConsentUpdate(input: $input) {
          customer {
            id
            defaultEmailAddress { marketingState }
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    const result = await adminGraphQL(mutation, {
      input: {
        customerId,
        emailMarketingConsent: {
          marketingState: state,
          consentUpdatedAt: new Date().toISOString(),
        },
      },
    });

    const update = result?.data?.customerEmailMarketingConsentUpdate;
    const userErrors = update?.userErrors;
    if (userErrors?.length > 0) {
      return { success: false, error: userErrors[0].message };
    }

    if (update?.customer?.id !== customerId || update.customer.defaultEmailAddress?.marketingState !== state) {
      return { success: false, error: "Shopify did not confirm the marketing preference." };
    }
    return { success: true };
  } catch (err) {
    console.error("[Admin API] Marketing consent update failed:", err);
    return {
      success: false,
      error: err instanceof Error ? errorMessage(err) : "Unknown error",
    };
  }
}

/**
 * Check if a customer with the given email is subscribed to newsletter / marketing.
 */
export async function checkIsSubscribed(email: string): Promise<boolean> {
  if (!email || !email.trim()) return false;
  try {
    const result = await adminGraphQL(
      `query CheckSubscription($query: String!) {
        customers(first: 1, query: $query) {
          edges {
            node {
              defaultEmailAddress { emailAddress marketingState }
              tags
            }
          }
        }
      }`,
      { query: emailSearch(email) }
    );
    const node = result?.data?.customers?.edges?.[0]?.node;
    if (!node || node.defaultEmailAddress?.emailAddress?.trim().toLowerCase() !== email.trim().toLowerCase()) return false;

    const marketingState = node.defaultEmailAddress?.marketingState;
    if (marketingState === "UNSUBSCRIBED" || marketingState === "NOT_SUBSCRIBED") {
      return false;
    }

    const isSubscribedState = marketingState === "SUBSCRIBED";
    const hasTag = Array.isArray(node.tags) && node.tags.includes("newsletter");
    return isSubscribedState || (hasTag && marketingState !== "UNSUBSCRIBED");
  } catch (err) {
    console.error("[Admin API] checkIsSubscribed error:", err);
    return false;
  }
}

/**
 * Unified SSOT helper to add or remove artist follow tags on Shopify customers.
 * Handles customer search, tag mutation, artist-drop-subscriber rollup,
 * and customer creation for new follow signups.
 */
export async function updateArtistFollowStatus(
  email: string,
  artistSlug: string,
  action: "follow" | "unfollow",
  artistName: string = "Blank Seoul"
): Promise<{ success: boolean; message?: string; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  const normalizedSlug = artistSlug.trim().toLowerCase();
  const followTag = `follow-artist:${normalizedSlug}`;
  const subscriberTag = "artist-drop-subscriber";

  try {
    // 1. Search customer by email
    const searchResult = await adminGraphQL(
      `query FindCustomerForArtistFollow($query: String!) {
        customers(first: 1, query: $query) {
          edges {
            node {
              defaultEmailAddress { emailAddress }
              id
              tags
            }
          }
        }
      }`,
      { query: emailSearch(cleanEmail) }
    );

    const customerNode = searchResult?.data?.customers?.edges?.[0]?.node;
    if (customerNode && customerNode.defaultEmailAddress?.emailAddress?.trim().toLowerCase() !== cleanEmail) throw new Error("Customer email did not match.");
    const customerId = customerNode?.id;
    const existingTags: string[] = Array.isArray(customerNode?.tags) ? customerNode.tags : [];

    // 2. Action: UNFOLLOW
    if (action === "unfollow") {
      if (customerId) {
        const remainingTags = existingTags.filter((t: string) => t !== followTag);
        const hasOtherFollows = remainingTags.some((t: string) => t.startsWith("follow-artist:"));
        const finalTags = hasOtherFollows
          ? remainingTags
          : remainingTags.filter((t: string) => t !== subscriberTag);

        await adminGraphQL(
          `mutation RemoveArtistFollowTag($input: CustomerInput!) {
            customerUpdate(input: $input) {
              customer { id tags }
              userErrors { field message }
            }
          }`,
          {
            input: {
              id: customerId,
              tags: finalTags,
            },
          }
        );
      }
      return {
        success: true,
        message: `You have unfollowed ${artistName}.`,
      };
    }

    // 3. Action: FOLLOW (Existing Customer)
    if (customerId) {
      const tagsToAdd: string[] = [];
      if (!existingTags.includes(followTag)) tagsToAdd.push(followTag);
      if (!existingTags.includes(subscriberTag)) tagsToAdd.push(subscriberTag);

      if (tagsToAdd.length > 0) {
        await adminGraphQL(
          `mutation AddArtistFollowTags($input: CustomerInput!) {
            customerUpdate(input: $input) {
              customer { id tags }
              userErrors { field message }
            }
          }`,
          {
            input: {
              id: customerId,
              tags: Array.from(new Set([...existingTags, ...tagsToAdd])),
            },
          }
        );
      }

      // Ensure Shopify email marketing consent is synchronized to SUBSCRIBED
      await updateMarketingConsent(cleanEmail, "SUBSCRIBED").catch((e) => {
        console.warn("[Admin API] Failed to update marketing consent on follow:", e);
      });

      return {
        success: true,
        message: `You are now on the VIP priority list for ${artistName}'s upcoming studio releases.`,
      };
    }

    // 4. Action: FOLLOW (New Customer)
    await adminGraphQL(
      `mutation CreateArtistFollowCustomer($input: CustomerInput!) {
        customerCreate(input: $input) {
          customer { id tags }
          userErrors { field message }
        }
      }`,
      {
        input: {
          email: cleanEmail,
          tags: [followTag, subscriberTag],
          emailMarketingConsent: {
            marketingState: "SUBSCRIBED",
            marketingOptInLevel: "SINGLE_OPT_IN",
          },
        },
      }
    );

    return {
      success: true,
      message: `You are now on the VIP priority list for ${artistName}'s upcoming studio releases.`,
    };
  } catch (err: unknown) {
    console.error("[Admin API] updateArtistFollowStatus error:", err);
    return {
      success: false,
      error: errorMessage(err, "Failed to update artist follow status."),
    };
  }
}
