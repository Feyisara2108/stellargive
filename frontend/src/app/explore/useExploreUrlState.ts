"use client";

import { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { CategoryKey } from "@/components/CategorySelector";
import { SORT_OPTIONS, type SortKey } from "@/components/SortSelector";
import { isCategoryKey, isStatusFilter, type StatusFilter } from "./exploreUtils";

/**
 * Explore filter state that round-trips through the URL query string, so a
 * filtered view can be shared, bookmarked and restored with back/forward.
 *
 * Filter values are derived from the current search params during render, and
 * written back with `router.replace` on every edit. Only the in-progress
 * search text is kept in local state.
 */
export function useExploreUrlState() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlQuery = searchParams.get("q") ?? "";
  const [searchTerm, setSearchTermState] = useState(urlQuery);
  // URL values we wrote ourselves and expect to see come back, oldest first.
  const [pendingWrites, setPendingWrites] = useState<string[]>([]);
  const [seenUrlQuery, setSeenUrlQuery] = useState(urlQuery);
  // An external URL change (back/forward) replaces the typed text. The URL
  // updates we caused ourselves are skipped so they never clobber active typing.
  if (urlQuery !== seenUrlQuery) {
    setSeenUrlQuery(urlQuery);
    const own = pendingWrites.indexOf(urlQuery);
    if (own >= 0) {
      setPendingWrites(pendingWrites.slice(own + 1));
    } else {
      setPendingWrites([]);
      setSearchTermState(urlQuery);
    }
  }
  const setSearchTerm = (value: string) => {
    setSearchTermState(value);
    setPendingWrites((prev) => [...prev, value.trim() ? value : ""]);
  };

  const status = searchParams.get("status");
  const statusFilter: StatusFilter = isStatusFilter(status) ? status : "active";
  const category = searchParams.get("category");
  const categoryFilter: CategoryKey = isCategoryKey(category) ? category : "all";
  const sort = searchParams.get("sort");
  const sortBy: SortKey = SORT_OPTIONS.some((o) => o.key === sort) ? (sort as SortKey) : "newest";
  const tokenFilter = searchParams.get("token") ?? "";
  const savedOnly = searchParams.get("saved") === "1";
  const activeTagFilter = searchParams.get("tag") ?? "";

  const writeParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams.toString());
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
    const query = next.toString();
    if (query !== searchParams.toString()) {
      router.replace(query ? `/explore?${query}` : "/explore", { scroll: false });
    }
  };

  const setStatusFilter = (value: StatusFilter) =>
    writeParam("status", value !== "active" ? value : null);
  const setCategoryFilter = (value: CategoryKey) =>
    writeParam("category", value !== "all" ? value : null);
  const setSortBy = (value: SortKey) => writeParam("sort", value !== "newest" ? value : null);
  const setTokenFilter = (value: string) => writeParam("token", value || null);
  const setSavedOnly = (value: boolean) => writeParam("saved", value ? "1" : null);
  const setActiveTagFilter = (value: string) => writeParam("tag", value || null);

  // Mirror the typed search text into the URL.
  useEffect(() => {
    const next = new URLSearchParams(searchParams.toString());
    if (searchTerm.trim()) {
      next.set("q", searchTerm);
    } else {
      next.delete("q");
    }
    const query = next.toString();
    if (query !== searchParams.toString()) {
      router.replace(query ? `/explore?${query}` : "/explore", { scroll: false });
    }
  }, [router, searchParams, searchTerm]);

  return {
    /** Current query string, forwarded to campaign detail links so "back" restores filters. */
    detailHrefSearch: searchParams.toString(),
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    categoryFilter,
    setCategoryFilter,
    sortBy,
    setSortBy,
    tokenFilter,
    setTokenFilter,
    savedOnly,
    setSavedOnly,
    activeTagFilter,
    setActiveTagFilter,
  };
}

export type ExploreUrlState = ReturnType<typeof useExploreUrlState>;
