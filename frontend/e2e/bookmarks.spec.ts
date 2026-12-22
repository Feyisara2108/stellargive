import { test, expect, type Page } from "@playwright/test";
import { mockSorobanRPC, type CampaignSeed } from "./support/rpc-mock";

/**
 * E2E: campaign bookmarking and the Explore "saved only" filter.
 *
 * Exercises the full browser flow backed by localStorage (`stellargive:bookmarks`)
 * and URL state (`?saved=1`): bookmarking on `/campaign/1`, filtering `/explore`
 * to saved campaigns, surviving a reload, removing the last bookmark to reveal
 * the empty state, and recovering gracefully from corrupted localStorage.
 */

const BOOKMARKS_STORAGE_KEY = "stellargive:bookmarks";

const CAMPAIGNS: CampaignSeed[] = [
  {
    id: 1,
    title: "Flood Relief Kenya",
    status: "Active",
    raised: 20_000_000n,
    target: 100_000_000n,
  },
  {
    id: 2,
    title: "Earthquake Aid Nepal",
    status: "Active",
    raised: 50_000_000n,
    target: 100_000_000n,
  },
  {
    id: 3,
    title: "School Rebuild Project",
    status: "Active",
    raised: 10_000_000n,
    target: 100_000_000n,
  },
];

const cards = (page: Page) => page.locator('a[href^="/campaign/"]');
const cardWithTitle = (page: Page, title: string) => cards(page).filter({ hasText: title });
const savedToggle = (page: Page) => page.getByRole("button", { name: /^Saved(\s\(\d+\))?$/ });

test.describe("Bookmarks and Explore saved-only filter", () => {
  test.beforeEach(async ({ page }) => {
    await mockSorobanRPC(page, CAMPAIGNS);
  });

  test("toggles the bookmark button on the campaign detail page", async ({ page }) => {
    const title = CAMPAIGNS[0].title;
    await page.goto("/campaign/1");

    const addButton = page.getByRole("button", { name: `Bookmark ${title}` });
    await expect(addButton).toBeVisible();
    await expect(addButton).toHaveAttribute("aria-pressed", "false");

    await addButton.click();

    const removeButton = page.getByRole("button", { name: `Remove bookmark for ${title}` });
    await expect(removeButton).toBeVisible();
    await expect(removeButton).toHaveAttribute("aria-pressed", "true");

    const stored = await page.evaluate(
      (key) => window.localStorage.getItem(key),
      BOOKMARKS_STORAGE_KEY,
    );
    expect(stored).toBe(JSON.stringify(["1"]));
  });

  test("filters Explore to only the bookmarked campaign and sets saved=1 in the URL", async ({
    page,
  }) => {
    const bookmarkedTitle = CAMPAIGNS[0].title;
    await page.goto("/campaign/1");
    await page.getByRole("button", { name: `Bookmark ${bookmarkedTitle}` }).click();
    await expect(
      page.getByRole("button", { name: `Remove bookmark for ${bookmarkedTitle}` }),
    ).toBeVisible();

    await page.goto("/explore");
    await expect(cards(page)).toHaveCount(3);

    const toggle = savedToggle(page);
    await expect(toggle).toHaveText("Saved (1)");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    await toggle.click();

    await expect(page).toHaveURL(/[?&]saved=1(?:&|$)/);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(cards(page)).toHaveCount(1);
    await expect(cardWithTitle(page, bookmarkedTitle)).toBeVisible();
    await expect(cardWithTitle(page, CAMPAIGNS[1].title)).toHaveCount(0);
    await expect(cardWithTitle(page, CAMPAIGNS[2].title)).toHaveCount(0);
  });

  test("persists the bookmark and saved-only filter across a reload", async ({ page }) => {
    const bookmarkedTitle = CAMPAIGNS[0].title;
    await page.goto("/campaign/1");
    await page.getByRole("button", { name: `Bookmark ${bookmarkedTitle}` }).click();
    await expect(
      page.getByRole("button", { name: `Remove bookmark for ${bookmarkedTitle}` }),
    ).toBeVisible();

    await page.goto("/explore");
    await expect(cards(page)).toHaveCount(3);
    await savedToggle(page).click();
    await expect(page).toHaveURL(/[?&]saved=1(?:&|$)/);
    await expect(cards(page)).toHaveCount(1);

    await page.reload();

    await expect(page).toHaveURL(/[?&]saved=1(?:&|$)/);
    const toggle = savedToggle(page);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(toggle).toHaveText("Saved (1)");
    await expect(cards(page)).toHaveCount(1);
    await expect(cardWithTitle(page, bookmarkedTitle)).toBeVisible();
    await expect(
      page.getByRole("button", { name: `Remove bookmark for ${bookmarkedTitle}` }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  test("shows the saved-only empty state when the last bookmark is removed", async ({ page }) => {
    const bookmarkedTitle = CAMPAIGNS[0].title;
    await page.goto("/campaign/1");
    await page.getByRole("button", { name: `Bookmark ${bookmarkedTitle}` }).click();
    await expect(
      page.getByRole("button", { name: `Remove bookmark for ${bookmarkedTitle}` }),
    ).toBeVisible();

    await page.goto("/explore");
    await savedToggle(page).click();
    await expect(page).toHaveURL(/[?&]saved=1(?:&|$)/);
    await expect(cards(page)).toHaveCount(1);

    await page.getByRole("button", { name: `Remove bookmark for ${bookmarkedTitle}` }).click();

    await expect(page.getByTestId("saved-empty-state")).toBeVisible();
    await expect(page.getByText("No saved campaigns yet")).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    await expect(savedToggle(page)).toHaveAttribute("aria-pressed", "true");
    await expect(savedToggle(page)).toHaveText("Saved");
  });

  test("still loads cleanly with a corrupted localStorage bookmark value", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.addInitScript((key) => {
      window.localStorage.setItem(key, "{not-valid-json");
    }, BOOKMARKS_STORAGE_KEY);

    await page.goto("/explore");
    await expect(cards(page)).toHaveCount(3);

    const toggle = savedToggle(page);
    await expect(toggle).toHaveText("Saved");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    await toggle.click();

    await expect(page).toHaveURL(/[?&]saved=1(?:&|$)/);
    await expect(page.getByTestId("saved-empty-state")).toBeVisible();
    await expect(page.getByText("No saved campaigns yet")).toBeVisible();
    await expect(cards(page)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});
