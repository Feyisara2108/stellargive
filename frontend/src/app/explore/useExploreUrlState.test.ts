import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";

const replaceMock = vi.fn();
let currentParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: replaceMock }),
  useSearchParams: () => currentParams,
}));

import { useExploreUrlState } from "./useExploreUrlState";

beforeEach(() => {
  replaceMock.mockClear();
  currentParams = new URLSearchParams();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useExploreUrlState — reading from the URL", () => {
  it("falls back to defaults for invalid status/sort/category", () => {
    currentParams = new URLSearchParams("status=bogus&sort=bogus&category=bogus");
    const { result } = renderHook(() => useExploreUrlState());

    expect(result.current.statusFilter).toBe("active");
    expect(result.current.sortBy).toBe("newest");
    expect(result.current.categoryFilter).toBe("all");
  });

  it("reads valid status/sort/category values", () => {
    currentParams = new URLSearchParams("status=funded&sort=trending&category=medical");
    const { result } = renderHook(() => useExploreUrlState());

    expect(result.current.statusFilter).toBe("funded");
    expect(result.current.sortBy).toBe("trending");
    expect(result.current.categoryFilter).toBe("medical");
  });

  it("reads the token, saved and tag params", () => {
    currentParams = new URLSearchParams("token=USDC&saved=1&tag=urgent");
    const { result } = renderHook(() => useExploreUrlState());

    expect(result.current.tokenFilter).toBe("USDC");
    expect(result.current.savedOnly).toBe(true);
    expect(result.current.activeTagFilter).toBe("urgent");
  });

  it("detailHrefSearch mirrors the current query string", () => {
    currentParams = new URLSearchParams("status=funded&q=hello");
    const { result } = renderHook(() => useExploreUrlState());

    expect(result.current.detailHrefSearch).toBe(currentParams.toString());
  });
});

describe("useExploreUrlState — external URL changes (back/forward)", () => {
  it("updates every piece of state when searchParams changes, and resets to defaults when a param disappears", () => {
    currentParams = new URLSearchParams(
      "q=hello&status=funded&category=medical&sort=trending&token=USDC&saved=1&tag=urgent",
    );
    const { result, rerender } = renderHook(() => useExploreUrlState());

    expect(result.current.searchTerm).toBe("hello");
    expect(result.current.statusFilter).toBe("funded");
    expect(result.current.categoryFilter).toBe("medical");
    expect(result.current.sortBy).toBe("trending");
    expect(result.current.tokenFilter).toBe("USDC");
    expect(result.current.savedOnly).toBe(true);
    expect(result.current.activeTagFilter).toBe("urgent");

    currentParams = new URLSearchParams();
    rerender();

    expect(result.current.searchTerm).toBe("");
    expect(result.current.statusFilter).toBe("active");
    expect(result.current.categoryFilter).toBe("all");
    expect(result.current.sortBy).toBe("newest");
    expect(result.current.tokenFilter).toBe("");
    expect(result.current.savedOnly).toBe(false);
    expect(result.current.activeTagFilter).toBe("");
  });

  it("own writes tracked in pendingWrites aren't re-applied as an external change, so typing isn't clobbered", () => {
    const { result, rerender } = renderHook(() => useExploreUrlState());

    act(() => result.current.setSearchTerm("ab"));
    expect(result.current.searchTerm).toBe("ab");

    // The user keeps typing before the URL echoes the first write back.
    act(() => result.current.setSearchTerm("abc"));
    expect(result.current.searchTerm).toBe("abc");

    // Simulate the browser reflecting the first write ("ab") via router.replace.
    currentParams = new URLSearchParams("q=ab");
    rerender();

    expect(result.current.searchTerm).toBe("abc");
  });

  it("a genuinely external change still updates searchTerm even with unrelated pending writes", () => {
    const { result, rerender } = renderHook(() => useExploreUrlState());

    act(() => result.current.setSearchTerm("mine"));
    expect(result.current.searchTerm).toBe("mine");

    // The URL changes to something this hook never wrote (e.g. a back navigation
    // to an older history entry) — not found in pendingWrites.
    currentParams = new URLSearchParams("q=someone-elses-value");
    rerender();

    expect(result.current.searchTerm).toBe("someone-elses-value");
  });
});

describe("useExploreUrlState — writing to the URL", () => {
  it("setStatusFilter writes a non-default value and removes the param for the default", () => {
    const { result } = renderHook(() => useExploreUrlState());

    act(() => result.current.setStatusFilter("funded"));
    expect(replaceMock).toHaveBeenLastCalledWith("/explore?status=funded", { scroll: false });

    replaceMock.mockClear();
    currentParams = new URLSearchParams("status=funded");
    const { result: result2 } = renderHook(() => useExploreUrlState());
    act(() => result2.current.setStatusFilter("active"));
    expect(replaceMock).toHaveBeenLastCalledWith("/explore", { scroll: false });
  });

  it("setCategoryFilter writes a non-default value and removes the param for the default", () => {
    const { result } = renderHook(() => useExploreUrlState());
    act(() => result.current.setCategoryFilter("medical"));
    expect(replaceMock).toHaveBeenLastCalledWith("/explore?category=medical", { scroll: false });
  });

  it("setSortBy writes a non-default value and removes the param for the default", () => {
    const { result } = renderHook(() => useExploreUrlState());
    act(() => result.current.setSortBy("trending"));
    expect(replaceMock).toHaveBeenLastCalledWith("/explore?sort=trending", { scroll: false });
  });

  it("setTokenFilter writes a value and removes the param when cleared", () => {
    const { result } = renderHook(() => useExploreUrlState());
    act(() => result.current.setTokenFilter("USDC"));
    expect(replaceMock).toHaveBeenLastCalledWith("/explore?token=USDC", { scroll: false });

    replaceMock.mockClear();
    currentParams = new URLSearchParams("token=USDC");
    const { result: result2 } = renderHook(() => useExploreUrlState());
    act(() => result2.current.setTokenFilter(""));
    expect(replaceMock).toHaveBeenLastCalledWith("/explore", { scroll: false });
  });

  it("setSavedOnly writes saved=1 and removes the param when turned off", () => {
    const { result } = renderHook(() => useExploreUrlState());
    act(() => result.current.setSavedOnly(true));
    expect(replaceMock).toHaveBeenLastCalledWith("/explore?saved=1", { scroll: false });
  });

  it("setActiveTagFilter writes a value and removes the param when cleared", () => {
    const { result } = renderHook(() => useExploreUrlState());
    act(() => result.current.setActiveTagFilter("urgent"));
    expect(replaceMock).toHaveBeenLastCalledWith("/explore?tag=urgent", { scroll: false });
  });

  it("does not call router.replace when the computed query already matches the current one", () => {
    const { result } = renderHook(() => useExploreUrlState());
    replaceMock.mockClear();

    act(() => result.current.setStatusFilter("active"));

    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("mirrors the typed search text into the URL via the q param", () => {
    const { result } = renderHook(() => useExploreUrlState());
    act(() => result.current.setSearchTerm("flood relief"));
    expect(replaceMock).toHaveBeenLastCalledWith("/explore?q=flood+relief", { scroll: false });
  });
});
