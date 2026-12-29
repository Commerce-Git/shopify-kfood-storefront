"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useAuth } from "@/app/components/AuthProvider";
import {
  getFollowedArtists,
  getServerFollowedArtistsSnapshot,
  subscribeFollowedArtists,
  toggleFollowedArtist,
} from "@/lib/followed-artists";

export function useArtistFollow() {
  const { user, isLoading } = useAuth();
  const followedSlugs = useSyncExternalStore(
    subscribeFollowedArtists,
    getFollowedArtists,
    getServerFollowedArtistsSnapshot,
  );
  const isFollowed = useCallback(
    (slug: string) => followedSlugs.includes(slug.toLowerCase().trim()),
    [followedSlugs],
  );
  const toggleFollow = useCallback((slug: string, name: string) => {
    if (!isLoading) toggleFollowedArtist(slug, name, user);
  }, [isLoading, user]);

  return { followedSlugs, isFollowed, toggleFollow, isLoading };
}
