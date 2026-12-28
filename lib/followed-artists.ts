/**
 * Shared Followed Artists SSOT Utility
 * Manages localStorage synchronization, Supabase cloud sync on login (Lossless Auto-Merge),
 * and cross-component reactive events.
 */

import type { StudioProfile } from "./artists";
import { ARTIST_FOLLOW_STORAGE_KEY } from "./security/account-storage";

export { ARTIST_FOLLOW_STORAGE_KEY };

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
    cachedFollowedRaw = raw;
    const parsed = JSON.parse(raw);
    cachedFollowed = Array.isArray(parsed) ? parsed.filter((slug): slug is string => typeof slug === "string") : [];
    return cachedFollowed;
  } catch {
    return cachedFollowed;
  }
}

export function getServerFollowedArtistsSnapshot(): string[] {
  return SERVER_EMPTY_LIST;
}

export function getFollowedArtistsSnapshot(): string[] {
  return getFollowedArtists();
}

export function isArtistFollowed(slug?: string): boolean {
  if (!slug || typeof window === "undefined") return false;
  return getFollowedArtists().includes(slug.toLowerCase().trim());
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
    const rawUpdated = JSON.stringify(merged);
    localStorage.setItem(ARTIST_FOLLOW_STORAGE_KEY, rawUpdated);
    cachedFollowedRaw = rawUpdated;
    cachedFollowed = merged;

    window.dispatchEvent(new Event("storage"));
    window.dispatchEvent(new Event("artist-follow-change"));

    return merged;
  } catch (err) {
    console.warn("[Followed Artists] Supabase sync exception:", err);
    return getFollowedArtists();
  }
}

/**
 * Direct Supabase Cloud Sync helper for active login sessions
 */
export async function addFollowedArtistSupabase(
  userId: string,
  artistSlug: string,
  artistName: string = ""
): Promise<void> {
  if (!userId || !artistSlug) return;
  try {
    const cleanSlug = artistSlug.toLowerCase().trim();
    let cleanName = artistName.trim();
    if (!cleanName) {
      const { getArtistBySlug } = await import("@/lib/artists");
      cleanName = getArtistBySlug(cleanSlug)?.name || cleanSlug;
    }
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    await supabase.from("customer_followed_artists").upsert(
      {
        user_id: userId,
        artist_slug: cleanSlug,
        artist_name: cleanName,
        notify_drops: true,
        status: "active",
        unfollowed_at: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,artist_slug" }
    );
  } catch (err) {
    console.warn("[Followed Artists] Failed to upsert to Supabase:", err);
  }
}

/**
 * Soft Unfollow: updates status to 'unsubscribed' with timestamp
 * preserves audit trail for CAN-SPAM compliance while instantly removing from UI
 */
export async function removeFollowedArtistSupabase(
  userId: string,
  artistSlug: string
): Promise<void> {
  if (!userId || !artistSlug) return;
  try {
    const { createClient } = await import("@/lib/supabase/client");
    const supabase = createClient();
    await supabase
      .from("customer_followed_artists")
      .update({
        status: "unsubscribed",
        unfollowed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .eq("artist_slug", artistSlug.toLowerCase().trim());
  } catch (err) {
    console.warn("[Followed Artists] Failed to soft-unfollow in Supabase:", err);
  }
}
