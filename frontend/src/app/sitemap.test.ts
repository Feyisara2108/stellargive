import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getRecentCampaignsMock } = vi.hoisted(() => ({
  getRecentCampaignsMock: vi.fn(),
}));

vi.mock("@/lib/soroban", () => ({
  getRecentCampaigns: getRecentCampaignsMock,
}));

const STATIC_ROUTES = ["", "/explore", "/activity", "/leaderboard", "/faq"];
const staticUrls = (site: string) => STATIC_ROUTES.map((path) => new URL(path, site).toString());

beforeEach(() => {
  getRecentCampaignsMock.mockReset();
  getRecentCampaignsMock.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sitemap", () => {
  it("lists the five static routes plus one URL per recent campaign and asks for 100 campaigns from offset 0", async () => {
    getRecentCampaignsMock.mockResolvedValue([{ id: 1n }, { id: 42n }, { id: 900n }]);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://example.test");

    vi.resetModules();
    const { default: sitemap } = await import("./sitemap");
    const routes = await sitemap();

    expect(getRecentCampaignsMock).toHaveBeenCalledWith(100, 0);
    expect(routes.map((route) => route.url)).toEqual([
      ...staticUrls("https://example.test"),
      "https://example.test/campaign/1",
      "https://example.test/campaign/42",
      "https://example.test/campaign/900",
    ]);
    expect(routes.every((route) => route.lastModified instanceof Date)).toBe(true);
  });

  it("returns only the static routes when the campaign query rejects", async () => {
    getRecentCampaignsMock.mockRejectedValue(new Error("RPC unavailable"));

    vi.resetModules();
    const { default: sitemap } = await import("./sitemap");

    await expect(sitemap()).resolves.toEqual(
      staticUrls("https://stellargive.org").map((url) => ({
        url,
        lastModified: expect.any(Date),
      })),
    );
  });

  it("falls back to https://stellargive.org when NEXT_PUBLIC_APP_URL is not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);

    vi.resetModules();
    const { default: sitemap } = await import("./sitemap");
    const routes = await sitemap();

    expect(routes.map((route) => route.url)).toEqual(staticUrls("https://stellargive.org"));
  });
});
