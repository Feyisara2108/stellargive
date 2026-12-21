import { test, expect, type Page } from "@playwright/test";
import { mockSorobanRPC, DEFAULT_CAMPAIGNS } from "./support/rpc-mock";

/**
 * E2E: the command palette (Ctrl+K / Cmd+K), mounted app-wide via Providers.
 *
 * Note on `navigationItems` (CommandPalette.tsx): the palette's own Navigation
 * group is Home / Explore Campaigns / Create Campaign / Profile — a separate,
 * smaller list than Navbar's NAV_LINKS (which does include Leaderboard). The
 * palette has no Leaderboard entry, so "Explore Campaigns" → /explore stands
 * in for the issue's "navigates to /leaderboard" example; nothing is added to
 * `navigationItems` since this issue's own "Files to touch" is this spec only.
 */

const palette = (page: Page) => page.getByRole("dialog", { name: "Command Palette" });
const searchInput = (page: Page) => page.getByRole("combobox", { name: "Search commands" });

test.describe("Command palette", () => {
  test.beforeEach(async ({ page }) => {
    await mockSorobanRPC(page, DEFAULT_CAMPAIGNS);
    await page.goto("/");
  });

  test("Ctrl+K opens the palette focused on its search input; Escape closes it and restores focus", async ({
    page,
  }) => {
    // A known, stable focus target to restore to.
    const trigger = page.getByRole("button", { name: /Search campaigns/i }).first();
    await trigger.focus();

    await page.keyboard.press("Control+k");
    await expect(palette(page)).toBeVisible();
    await expect(searchInput(page)).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(palette(page)).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("the Navbar search button opens the same palette", async ({ page }) => {
    const trigger = page.getByRole("button", { name: /Search campaigns/i }).first();
    await trigger.click();

    await expect(palette(page)).toBeVisible();
    await expect(searchInput(page)).toBeFocused();
  });

  test("typing a page name filters the Navigation group; arrow keys move the active item and Enter navigates, closing the palette", async ({
    page,
  }) => {
    await page.keyboard.press("Control+k");
    await expect(palette(page)).toBeVisible();

    await searchInput(page).fill("explore");

    const navGroup = page.getByRole("group", { name: "Navigation" });
    await expect(navGroup.getByRole("option")).toHaveCount(1);
    const exploreOption = navGroup.getByRole("option", { name: "Explore Campaigns" });
    await expect(exploreOption).toBeVisible();
    await expect(exploreOption).toHaveAttribute("aria-selected", "true");

    // Only one match, so ArrowDown/ArrowUp wrap back onto it rather than moving off it.
    await page.keyboard.press("ArrowDown");
    await expect(exploreOption).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp");
    await expect(exploreOption).toHaveAttribute("aria-selected", "true");

    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("/explore");
    await expect(palette(page)).toBeHidden();
  });

  test("reopening after visiting a campaign lists it under Recent Campaigns and navigates back to it", async ({
    page,
  }) => {
    const campaign = DEFAULT_CAMPAIGNS[0];
    await page.goto(`/campaign/${campaign.id}`);
    await expect(page.getByRole("heading", { name: campaign.title })).toBeVisible({
      timeout: 15_000,
    });

    await page.keyboard.press("Control+k");
    await expect(palette(page)).toBeVisible();

    const recentGroup = page.getByRole("group", { name: "Recent Campaigns" });
    const recentOption = recentGroup.getByRole("option", { name: campaign.title });
    await expect(recentOption).toBeVisible();
    await recentOption.click();

    await expect(page).toHaveURL(`/campaign/${campaign.id}`);
    await expect(palette(page)).toBeHidden();
  });

  test("a query with no matches shows the empty state and arrow keys do not throw", async ({
    page,
  }) => {
    await page.keyboard.press("Control+k");
    await expect(palette(page)).toBeVisible();

    await searchInput(page).fill("zzz-no-such-command-zzz");
    await expect(page.getByText("No results found")).toBeVisible();
    await expect(page.getByRole("option")).toHaveCount(0);

    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    // The palette is still open and usable — no uncaught exception tore it down.
    await expect(palette(page)).toBeVisible();
    await expect(page.getByText("No results found")).toBeVisible();
  });
});
