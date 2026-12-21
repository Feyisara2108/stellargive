import { test, expect } from "@playwright/test";
import { mockSorobanRPC, type CampaignSeed } from "./support/rpc-mock";

/**
 * E2E: the home page's carousel, "How it works" links, and platform stats.
 *
 * `curateHighlights` (app/page.tsx) picks "Near Goal" campaigns (50%–99%
 * funded) first, then "Trending" ones (highest progress/time-left) from
 * whatever's left. Two campaigns below give one of each, in a fixed
 * [nearGoal, trending] order, so the carousel's first slide is deterministic.
 */
const NOW = Math.floor(Date.now() / 1000);

const NEAR_GOAL_CAMPAIGN: CampaignSeed = {
  id: 1,
  title: "Near Goal Relief Fund",
  status: "Active",
  raised: 60_000_000n,
  target: 100_000_000n,
};

const TRENDING_CAMPAIGN: CampaignSeed = {
  id: 2,
  title: "Trending Rapid Response",
  status: "Active",
  raised: 10_000_000n,
  target: 100_000_000n,
  deadline: BigInt(NOW + 86_400), // 1 day left — maximizes progress/daysLeft.
};

const HOME_CAMPAIGNS = [NEAR_GOAL_CAMPAIGN, TRENDING_CAMPAIGN];

const carousel = (page: import("@playwright/test").Page) =>
  page.getByRole("region", { name: "Featured campaigns" });

test.describe("Home page sections", () => {
  test.beforeEach(async ({ page }) => {
    await mockSorobanRPC(page, HOME_CAMPAIGNS);
    await page.goto("/");
  });

  test("featured carousel shows a highlighted campaign and next/prev buttons and arrow keys change it", async ({
    page,
  }) => {
    const region = carousel(page);
    await expect(region).toBeVisible({ timeout: 15_000 });

    await expect(region.getByText(NEAR_GOAL_CAMPAIGN.title)).toBeVisible();
    await expect(region.getByText(/Near Goal/i)).toBeVisible();

    await region.getByRole("button", { name: "Next featured campaign" }).click();
    await expect(region.getByText(TRENDING_CAMPAIGN.title)).toBeVisible();
    await expect(region.getByText(/Trending/i)).toBeVisible();

    await region.getByRole("button", { name: "Previous featured campaign" }).click();
    await expect(region.getByText(NEAR_GOAL_CAMPAIGN.title)).toBeVisible();

    await region.focus();
    await page.keyboard.press("ArrowRight");
    await expect(region.getByText(TRENDING_CAMPAIGN.title)).toBeVisible();

    await page.keyboard.press("ArrowLeft");
    await expect(region.getByText(NEAR_GOAL_CAMPAIGN.title)).toBeVisible();
  });

  test("clicking the featured card navigates to its campaign detail page", async ({ page }) => {
    const region = carousel(page);
    await region.getByRole("link", { name: NEAR_GOAL_CAMPAIGN.title }).click();
    await expect(page).toHaveURL(`/campaign/${NEAR_GOAL_CAMPAIGN.id}`);
  });

  test("each How it works step link points at its documented route and navigates there", async ({
    page,
  }) => {
    const section = page.locator("#how-it-works");
    await expect(section.getByRole("heading", { name: "How It Works" })).toBeVisible();

    // Only the "Claim" step links anywhere (into the create flow); "Create" and
    // "Fund" are descriptive-only steps with no href, per HOW_IT_WORKS in page.tsx.
    const claimLink = section.getByRole("link", { name: /Start your own campaign/i });
    await expect(claimLink).toHaveAttribute("href", "/create");
    await claimLink.click();
    await expect(page).toHaveURL("/create");
  });

  test("platform stats render numbers derived from the seeded campaigns", async ({ page }) => {
    // `div.rounded-xl` is the StatCard's own root (Card); only one such div per
    // card contains both its title and its value text.
    const totalCard = page.locator("div.rounded-xl").filter({ hasText: "Total Campaigns" });
    await expect(totalCard).toContainText(String(HOME_CAMPAIGNS.length), { timeout: 15_000 });

    const activeCard = page.locator("div.rounded-xl").filter({ hasText: "Active Campaigns" });
    await expect(activeCard).toContainText(String(HOME_CAMPAIGNS.length));

    // Both seeded campaigns use the default XLM token, so raised amounts combine
    // into a single total: (60_000_000 + 10_000_000) stroops / 10^7 = 7 XLM.
    const raisedCard = page.locator("div.rounded-xl").filter({ hasText: "Total Raised" });
    await expect(raisedCard).toContainText("7");
    await expect(raisedCard).toContainText("XLM");
  });

  test("under the mobile project, a horizontal swipe on the carousel advances it", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "touch gestures only apply on a touch device");

    const region = carousel(page);
    await expect(region).toBeVisible({ timeout: 15_000 });
    await expect(region.getByText(NEAR_GOAL_CAMPAIGN.title)).toBeVisible();

    await region.dispatchEvent("touchstart", { touches: [{ clientX: 300, clientY: 300 }] });
    await region.dispatchEvent("touchend", { changedTouches: [{ clientX: 100, clientY: 300 }] });

    await expect(region.getByText(TRENDING_CAMPAIGN.title)).toBeVisible();
  });
});
