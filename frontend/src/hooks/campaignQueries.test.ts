import { describe, expect, it, vi } from "vitest";
import { makeCampaign } from "@/test/factories";
import {
  areArraysShallowEqual,
  createMemoizedSelector,
  getSelectCampaignsByCategory,
  getSelectFilteredAndSortedCampaigns,
  getSelectUserCampaigns,
  parseQueryOptions,
  selectActiveCampaigns,
  sortCampaignsList,
} from "./campaignQueries";

const CREATOR_A = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const CREATOR_B = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
const BENEFICIARY_A = "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBWBB";
const BENEFICIARY_B = "GCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCWCC";

describe("parseQueryOptions", () => {
  it("wraps a function argument as the select option", () => {
    const select = (value: number) => value + 1;
    expect(parseQueryOptions(select)).toEqual({ select });
  });

  it("returns the options object unchanged or an empty object when omitted", () => {
    const options = { enabled: false, staleTime: 5_000 };
    expect(parseQueryOptions(options)).toBe(options);
    expect(parseQueryOptions(undefined)).toEqual({});
  });
});

describe("areArraysShallowEqual", () => {
  it("returns true for the same reference (including both undefined)", () => {
    const items = [1, 2, 3];
    expect(areArraysShallowEqual(items, items)).toBe(true);
    expect(areArraysShallowEqual(undefined, undefined)).toBe(true);
  });

  it("returns false when only one side is undefined", () => {
    expect(areArraysShallowEqual([1], undefined)).toBe(false);
    expect(areArraysShallowEqual(undefined, [1])).toBe(false);
  });

  it("returns false for arrays with different lengths", () => {
    expect(areArraysShallowEqual([1, 2], [1, 2, 3])).toBe(false);
  });

  it("returns true for distinct arrays with the same item references", () => {
    const c1 = makeCampaign({ id: 1n });
    const c2 = makeCampaign({ id: 2n });
    expect(areArraysShallowEqual([c1, c2], [c1, c2])).toBe(true);
  });

  it("returns false for same-length arrays with a different item", () => {
    const c1 = makeCampaign({ id: 1n });
    const c2 = makeCampaign({ id: 2n });
    const c3 = makeCampaign({ id: 3n });
    expect(areArraysShallowEqual([c1, c2], [c1, c3])).toBe(false);
  });
});

describe("createMemoizedSelector", () => {
  it("returns the cached array when called again with the same input reference", () => {
    const selectorFn = vi.fn((items: number[]) => items.filter((n) => n > 1));
    const selector = createMemoizedSelector(selectorFn);
    const input = [1, 2, 3];

    const first = selector(input);
    const second = selector(input);

    expect(second).toBe(first);
    expect(first).toEqual([2, 3]);
    expect(selectorFn).toHaveBeenCalledTimes(1);
  });

  it("preserves the previous array reference when a new input produces a shallow-equal result", () => {
    const c1 = makeCampaign({ id: 1n, status: "Active" });
    const c2 = makeCampaign({ id: 2n, status: "Funded" });
    const selectorFn = vi.fn((campaigns: (typeof c1)[]) =>
      campaigns.filter((c) => c.status === "Active"),
    );
    const selector = createMemoizedSelector(selectorFn);

    const first = selector([c1, c2]);
    const second = selector([c1]);

    expect(second).toBe(first);
    expect(selectorFn).toHaveBeenCalledTimes(2);
  });

  it("returns the new array when the output differs from the previous result", () => {
    const c1 = makeCampaign({ id: 1n, status: "Active" });
    const c2 = makeCampaign({ id: 2n, status: "Active" });
    const selector = createMemoizedSelector((campaigns: (typeof c1)[]) =>
      campaigns.filter((c) => c.status === "Active"),
    );

    const first = selector([c1]);
    const second = selector([c1, c2]);

    expect(second).not.toBe(first);
    expect(second).toEqual([c1, c2]);
  });
});

describe("selectActiveCampaigns", () => {
  it("keeps only active campaigns", () => {
    const active = makeCampaign({ id: 1n, status: "Active" });
    const funded = makeCampaign({ id: 2n, status: "Funded" });
    expect(selectActiveCampaigns([active, funded])).toEqual([active]);
  });
});

describe("getSelectUserCampaigns", () => {
  it("matches creator addresses case-insensitively", () => {
    const mine = makeCampaign({ id: 1n, creator: CREATOR_A });
    const other = makeCampaign({ id: 2n, creator: CREATOR_B });

    const select = getSelectUserCampaigns(CREATOR_A.toLowerCase());
    expect(select([mine, other])).toEqual([mine]);
  });

  it("returns an empty array when the address is null", () => {
    const c1 = makeCampaign({ id: 1n, creator: CREATOR_A });
    expect(getSelectUserCampaigns(null)([c1])).toEqual([]);
  });

  it("returns the same selector instance for the same address (case-insensitively)", () => {
    const first = getSelectUserCampaigns("GUserCacheTestAddress111");
    const second = getSelectUserCampaigns("gusercachetestaddress111");
    const nullFirst = getSelectUserCampaigns(null);
    const nullSecond = getSelectUserCampaigns(null);

    expect(second).toBe(first);
    expect(nullSecond).toBe(nullFirst);
  });
});

describe("getSelectCampaignsByCategory", () => {
  const medical = makeCampaign({ id: 1n, category: "Medical" });
  const relief = makeCampaign({ id: 2n, category: "relief" });
  const campaigns = [medical, relief];

  it("returns all campaigns for 'all' and empty or whitespace strings", () => {
    expect(getSelectCampaignsByCategory("all")(campaigns)).toEqual(campaigns);
    expect(getSelectCampaignsByCategory("")(campaigns)).toEqual(campaigns);
    expect(getSelectCampaignsByCategory("   ")(campaigns)).toEqual(campaigns);
  });

  it("matches mixed-case and padded category names and caches the selector", () => {
    const first = getSelectCampaignsByCategory("  MeDiCaL  ");
    const second = getSelectCampaignsByCategory("medical");

    expect(second).toBe(first);
    expect(first(campaigns)).toEqual([medical]);
  });
});

describe("sortCampaignsList", () => {
  const soon = makeCampaign({
    id: 1n,
    deadline: 100n,
    raised_amount: 900n,
    target_amount: 1_000n,
  });
  const middle = makeCampaign({
    id: 2n,
    deadline: 200n,
    raised_amount: 1_500n,
    target_amount: 3_000n,
  });
  const later = makeCampaign({
    id: 3n,
    deadline: 300n,
    raised_amount: 100n,
    target_amount: 0n,
  });
  const campaigns = [middle, later, soon];

  it("returns the exact input array untouched when sortBy is undefined", () => {
    expect(sortCampaignsList(campaigns, undefined)).toBe(campaigns);
  });

  it("sorts by newest (latest deadline first) without mutating input", () => {
    const result = sortCampaignsList(campaigns, "newest");
    expect(result.map((c) => c.id)).toEqual([3n, 2n, 1n]);
    expect(campaigns.map((c) => c.id)).toEqual([2n, 3n, 1n]);
  });

  it("sorts by ending-soon and oldest (earliest deadline first)", () => {
    expect(sortCampaignsList(campaigns, "ending-soon").map((c) => c.id)).toEqual([1n, 2n, 3n]);
    expect(sortCampaignsList(campaigns, "oldest").map((c) => c.id)).toEqual([1n, 2n, 3n]);
  });

  it("sorts by near-goal progress ratio and treats target_amount === 0n as 0", () => {
    // Progress: id 1 = 9000 bps (90%), id 2 = 5000 bps (50%), id 3 = 0 (target 0n).
    expect(sortCampaignsList(campaigns, "near-goal").map((c) => c.id)).toEqual([1n, 2n, 3n]);
  });

  it("sorts by most-raised (highest raised_amount first)", () => {
    expect(sortCampaignsList(campaigns, "most-raised").map((c) => c.id)).toEqual([2n, 1n, 3n]);
  });
});

describe("getSelectFilteredAndSortedCampaigns", () => {
  const c1 = makeCampaign({
    id: 1n,
    title: "Flood Relief Kenya",
    description: "Emergency shelters for displaced families",
    category: "Disaster",
    status: "Active",
    creator: CREATOR_A,
    beneficiary: BENEFICIARY_A,
    raised_amount: 200n,
    target_amount: 1_000n,
    deadline: 300n,
  });
  const c2 = makeCampaign({
    id: 2n,
    title: "Clinic Solar Upgrade",
    description: "Reliable power for rural nurses",
    category: "Medical",
    status: "Active",
    creator: CREATOR_B,
    beneficiary: BENEFICIARY_B,
    raised_amount: 800n,
    target_amount: 1_000n,
    deadline: 100n,
  });
  const c3 = makeCampaign({
    id: 3n,
    title: "Completed Water Well",
    description: "Clean borehole for village school",
    category: "Disaster",
    status: "Funded",
    creator: CREATOR_A,
    beneficiary: BENEFICIARY_A,
    raised_amount: 1_000n,
    target_amount: 1_000n,
    deadline: 200n,
  });
  const campaigns = [c1, c2, c3];

  it("applies combined status, category, creator, beneficiary, searchTerm and sortBy filters", () => {
    const select = getSelectFilteredAndSortedCampaigns({
      status: "Active",
      category: "Disaster",
      creator: CREATOR_A.toLowerCase(),
      beneficiary: BENEFICIARY_A.toLowerCase(),
      searchTerm: "  SHELTERS ",
      sortBy: "most-raised",
    });

    expect(select(campaigns)).toEqual([c1]);
  });

  it("matches searchTerm across title, description, category, creator and beneficiary", () => {
    expect(getSelectFilteredAndSortedCampaigns({ searchTerm: "solar" })(campaigns)).toEqual([c2]);
    expect(getSelectFilteredAndSortedCampaigns({ searchTerm: "borehole" })(campaigns)).toEqual([
      c3,
    ]);
    expect(getSelectFilteredAndSortedCampaigns({ searchTerm: "medical" })(campaigns)).toEqual([c2]);
    expect(
      getSelectFilteredAndSortedCampaigns({ searchTerm: CREATOR_B.slice(0, 12).toLowerCase() })(
        campaigns,
      ),
    ).toEqual([c2]);
    expect(
      getSelectFilteredAndSortedCampaigns({ searchTerm: BENEFICIARY_B.slice(-10).toLowerCase() })(
        campaigns,
      ),
    ).toEqual([c2]);
  });

  it("treats 'all' status and category as wildcards and sorts the matching campaigns", () => {
    const select = getSelectFilteredAndSortedCampaigns({
      status: "all",
      category: "all",
      sortBy: "most-raised",
    });

    expect(select(campaigns).map((c) => c.id)).toEqual([3n, 2n, 1n]);
  });

  it("reuses the cached selector for equivalent normalized options", () => {
    const first = getSelectFilteredAndSortedCampaigns({
      category: "  MEDICAL ",
      status: "ACTIVE",
      searchTerm: "Clinic",
      sortBy: "newest",
    });
    const second = getSelectFilteredAndSortedCampaigns({
      category: "medical",
      status: "active",
      searchTerm: "  clinic  ",
      sortBy: "newest",
    });

    expect(second).toBe(first);
  });
});
