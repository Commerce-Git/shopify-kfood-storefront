import type { StudioProfile } from "./artists";
import { ACCOUNT_STORAGE_OWNER, ARTIST_FOLLOW_STORAGE_KEY } from "./security/account-storage";

let cachedFollowedRaw: string | null = null;
let cachedFollowed: string[] = [];
const SERVER_EMPTY_LIST: string[] = [];

export function getFollowedArtists(): string[] {
  if (typeof window === "undefined") return SERVER_EMPTY_LIST;
  try {
    const raw = localStorage.getItem(ARTIST_FOLLOW_STORAGE_KEY) || "[]";
    if (raw === cachedFollowedRaw) {
      return cachedFollowed;
    }
    const parsed = JSON.parse(raw);
    cachedFollowedRaw = raw;
    cachedFollowed = Array.isArray(parsed) ? parsed.filter((slug): slug is string => typeof slug === "string") : [];
    return cachedFollowed;
  } catch {
    return SERVER_EMPTY_LIST;
  }
}

export function getServerFollowedArtistsSnapshot(): string[] {
  return SERVER_EMPTY_LIST;
}

export function subscribeFollowedArtists(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("storage", callback);
  window.addEventListener("artist-follow-change", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("artist-follow-change", callback);
  };
}

export async function registeredProfiles(slugs: string[]): Promise<Record<string, StudioProfile>> {
  const params = new URLSearchParams({ artistSlugs: slugs.join(","), profilesOnly: "1" });
  const response = await fetch(`/api/wishlist-products?${params}`);
  if (!response.ok) throw new Error("Failed to load studio profiles");
  return (await response.json()).studioProfiles;
}

/**
 * Lossless Auto-Merge on Login:
 * Fetches user's followed studios from Supabase, merges with local items,
 * syncs registered studios and leaves older unmatched preferences in localStorage.
 */
export async function syncFollowedArtistsWithSupabase(userId: string, isCurrent: () => boolean = () => true): Promise<string[]> {
  if (typeof window === "undefined" || !userId) return getFollowedArtists();

  try {
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();

    // 1. Fetch remote items from Supabase (only active followers)
    const { data: remoteRows, error } = await supabase
      .from("customer_followed_artists")
      .select("artist_slug, status")
      .eq("user_id", userId);

    if (error) {
      // Table may not exist yet if migration pending; log warning and return local
      console.warn("[Followed Artists] Supabase select notice:", error.message);
      return getFollowedArtists();
    }

    const remoteSlugs: string[] = (remoteRows || [])
      .filter((r) => r.status !== "unsubscribed")
      .map((r) => r.artist_slug.toLowerCase());

    if (!isCurrent()) return getFollowedArtists();

    // 2. Current local items
    const localList = getFollowedArtists().map((s) => s.toLowerCase());

    // Only the public directory can identify a studio. Keep legacy preferences
    // locally so an unavailable or renamed account never causes data loss.
    const remote = new Set(remoteSlugs);
    const missing = [...new Set(localList.filter(slug => !remote.has(slug)))];
    if (missing.length) {
      const profiles = await registeredProfiles(missing).catch(() => null);
      if (!isCurrent()) return getFollowedArtists();
      const current = new Set(getFollowedArtists());
      const rows = missing.flatMap(slug => {
        if (!profiles || !Object.hasOwn(profiles, slug) || !current.has(slug)) return [];
        return [{
          user_id: userId,
          artist_slug: slug,
          artist_name: profiles[slug].name,
          notify_drops: true,
          status: "active" as const,
          unfollowed_at: null,
          updated_at: new Date().toISOString(),
        }];
      });
      if (rows.length) {
        await supabase.from("customer_followed_artists").upsert(rows, {
          onConflict: "user_id,artist_slug",
        });
      }
    }

    if (!isCurrent()) return getFollowedArtists();

    const merged = Array.from(new Set([...getFollowedArtists(), ...remoteSlugs]));
    saveFollowedArtists(merged);
    return merged;
  } catch (err) {
    console.warn("[Followed Artists] Supabase sync exception:", err);
    return getFollowedArtists();
  }
}

function saveFollowedArtists(slugs: string[]) {
  const raw = JSON.stringify(slugs);
  localStorage.setItem(ARTIST_FOLLOW_STORAGE_KEY, raw);
  cachedFollowedRaw = raw;
  cachedFollowed = slugs;
  window.dispatchEvent(new Event("storage"));
  window.dispatchEvent(new Event("artist-follow-change"));
}

type FollowAccount = { id: string; email?: string };
const pending = new Map<string, ReturnType<typeof setTimeout>>();

function isCurrentAccount(userId: string | null) {
  try { return localStorage.getItem(ACCOUNT_STORAGE_OWNER) === userId; }
  catch { return false; }
}

export function toggleFollowedArtist(slug: string, name: string, account: FollowAccount | null) {
  const artistSlug = slug.toLowerCase().trim();
  if (!artistSlug || !isCurrentAccount(account?.id ?? null)) return;

  const current = getFollowedArtists();
  const follow = !current.includes(artistSlug);
  try {
    saveFollowedArtists(follow ? [...current, artistSlug] : current.filter(value => value !== artistSlug));
  } catch {
    return;
  }

  // Guests keep their selection locally. Never reuse another visitor's cached email.
  if (!account) return;
  const { id, email } = account;
  const key = `${id}:${artistSlug}`;
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => {
    pending.delete(key);
    if (!isCurrentAccount(id)) return;
    const artistName = name.trim() || artistSlug;
    syncFollow(id, artistSlug, artistName, follow).catch(error => {
      console.warn("[Artist Follow] Could not sync preference:", error);
    });
    if (email?.trim()) {
      fetch("/api/artists/follow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(), artistSlug, artistName,
          action: follow ? "follow" : "unfollow",
        }),
        keepalive: true,
      }).catch(error => console.warn("[Artist Follow] Shopify sync failed:", error));
    }
  }, 250));
}

async function syncFollow(userId: string, slug: string, name: string, follow: boolean) {
  const { createClient } = await import("@/lib/supabase/client");
  if (!isCurrentAccount(userId)) return;
  const table = createClient().from("customer_followed_artists");
  const now = new Date().toISOString();
  const { error } = follow
    ? await table.upsert({
        user_id: userId, artist_slug: slug, artist_name: name,
        notify_drops: true, status: "active", unfollowed_at: null, updated_at: now,
      }, { onConflict: "user_id,artist_slug" })
    : await table.update({ status: "unsubscribed", unfollowed_at: now, updated_at: now })
        .eq("user_id", userId).eq("artist_slug", slug);
  if (error) throw error;
}
