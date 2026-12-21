import { test, expect } from "@playwright/test";
import { mockSorobanRPC, DEFAULT_CAMPAIGNS } from "./support/rpc-mock";

/**
 * E2E: the offline banner (components/OfflineBanner.tsx, mounted in
 * Providers) and recovery.
 *
 * Real network emulation via `context.setOffline`, not a stubbed
 * `navigator.onLine` — this exercises the actual browser `online`/`offline`
 * events the banner listens for. The mocked RPC route still answers via
 * `route.fulfill` while offline (that's synthetic, not real network
 * traffic), so the page content stays visible throughout; what toggling
 * offline actually changes is React Query's `onlineManager`, which pauses
 * new background refetches.
 */

const offlineBanner = (page: import("@playwright/test").Page) =>
  page.getByTestId("offline-banner");

test.describe("Offline banner and recovery", () => {
  test("shows the banner while offline, pauses refetches, and recovers when back online", async ({
    page,
    context,
  }) => {
    let rpcRequestCount = 0;
    await mockSorobanRPC(page, DEFAULT_CAMPAIGNS);
    await page.route("**/soroban/rpc*", async (route) => {
      rpcRequestCount++;
      await route.fallback();
    });

    await page.goto("/explore");
    await expect(page.getByText(DEFAULT_CAMPAIGNS[0].title)).toBeVisible({ timeout: 15_000 });
    await expect(offlineBanner(page)).toHaveCount(0);

    await context.setOffline(true);

    await expect(offlineBanner(page)).toBeVisible({ timeout: 15_000 });
    await expect(offlineBanner(page)).toHaveAttribute("role", "status");
    await expect(offlineBanner(page)).toContainText("You are currently offline");

    // Page content stays visible — this isn't an error state.
    await expect(page.getByText(DEFAULT_CAMPAIGNS[0].title)).toBeVisible();

    const countWhileOffline = rpcRequestCount;
    // Give any accidental background refetch a moment to fire before asserting none did.
    await page.waitForTimeout(500);
    expect(rpcRequestCount).toBe(countWhileOffline);

    await context.setOffline(false);

    await expect(offlineBanner(page)).toHaveCount(0, { timeout: 15_000 });
    // Coming back online triggers at least one re-sent campaign read.
    await expect
      .poll(() => rpcRequestCount, { timeout: 15_000 })
      .toBeGreaterThan(countWhileOffline);
    await expect(page.getByText(DEFAULT_CAMPAIGNS[0].title)).toBeVisible();
  });
});
