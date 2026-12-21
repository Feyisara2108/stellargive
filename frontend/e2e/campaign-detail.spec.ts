import { test, expect, type Page } from "@playwright/test";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { type RpcRequestBody } from "./support/xdr";
import { mockSorobanRPC, type CampaignSeed } from "./support/rpc-mock";

/**
 * E2E: campaign detail sections fed by reads no other spec exercises —
 * `get_top_donors` (ProjectUpdates' sibling, TopDonors), `get_updates`
 * (ProjectUpdates), and donation events via `getEvents` (RecentDonations) —
 * plus the "fund the gap" banner that only CampaignDetailsClient's own
 * progress math gates (90%–100% funded, Active).
 */

const ALICE = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 41)).publicKey();
const BOB = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 42)).publicKey();
// Matches ZERO_ADDRESS (utils/format.ts) / ANONYMOUS_DONOR (lib/eventData.ts) — the contract's
// placeholder for an anonymous donor.
const ZERO_ADDRESS = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

const NEAR_GOAL_CAMPAIGN: CampaignSeed = {
  id: 1,
  title: "Detail Fixture Campaign",
  status: "Active",
  raised: 95_000_000n,
  target: 100_000_000n,
};

const HALF_FUNDED_CAMPAIGN: CampaignSeed = {
  id: 2,
  title: "Half Funded Campaign",
  status: "Active",
  raised: 50_000_000n,
  target: 100_000_000n,
};

function sym(s: string) {
  return nativeToScVal(s, { type: "symbol" });
}
function struct(fields: [string, xdr.ScVal][]): xdr.ScVal {
  return xdr.ScVal.scvMap(fields.map(([k, v]) => new xdr.ScMapEntry({ key: sym(k), val: v })));
}
const u64 = (n: number) => nativeToScVal(BigInt(n), { type: "u64" });

/** A contract donation event in the raw shape the `getEvents` RPC method returns. */
function donationEvent(opts: { ledger: number; hash: string; donor: string; campaignId: number; xlm: bigint }) {
  return {
    id: String(opts.ledger).padStart(10, "0"),
    type: "contract",
    ledger: opts.ledger,
    ledgerClosedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, opts.ledger % 60)).toISOString(),
    transactionIndex: 0,
    operationIndex: 0,
    inSuccessfulContractCall: true,
    txHash: opts.hash,
    contractId: "",
    topic: [sym("donation"), sym("received")].map((t) => t.toXDR("base64")),
    value: struct([
      ["campaign_id", u64(opts.campaignId)],
      ["donor", new Address(opts.donor).toScVal()],
      ["amount", nativeToScVal(opts.xlm * 10_000_000n, { type: "i128" })],
    ]).toXDR("base64"),
  };
}

const txHash = (n: number) => n.toString(16).padStart(2, "0").repeat(32);

const DONATION_EVENTS = [
  donationEvent({ ledger: 2002, hash: txHash(2), donor: ALICE, campaignId: 1, xlm: 50n }),
  donationEvent({ ledger: 2001, hash: txHash(1), donor: ZERO_ADDRESS, campaignId: 1, xlm: 15n }),
];

// Amounts are in stroops (1 XLM = 10^7 stroops, the default `decimals` TopDonors renders with).
const TOP_DONORS = [
  { address: ALICE, amount: 500_000_000n }, // 50 XLM
  { address: BOB, amount: 300_000_000n }, // 30 XLM
  { address: ZERO_ADDRESS, amount: 150_000_000n }, // 15 XLM
];

const UPDATES = [
  { content: "Kickoff: funds are being distributed to the first relief site.", timestamp: 1_767_000_000n },
  { content: "Second batch of supplies has shipped.", timestamp: 1_767_100_000n }, // newer
];

async function mockCampaignDetailRPC(page: Page) {
  await mockSorobanRPC(page, [NEAR_GOAL_CAMPAIGN, HALF_FUNDED_CAMPAIGN], {
    topDonorsByCampaign: { [NEAR_GOAL_CAMPAIGN.id]: TOP_DONORS },
    updatesByCampaign: { [NEAR_GOAL_CAMPAIGN.id]: UPDATES },
  });

  // Donor rows try to resolve a display name via Stellar Expert; keep it offline
  // so AddressLink falls back to its own truncated-address rendering.
  await page.route("**/api.stellar.expert/**", (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  );

  // getEvents isn't answered by the shared helper's default (empty list) — this
  // route is registered after mockSorobanRPC's, so it's tried first (Playwright
  // runs routes in reverse registration order) and falls back otherwise.
  await page.route("**/soroban/rpc*", async (route) => {
    let body: RpcRequestBody = {};
    try {
      body = JSON.parse(route.request().postData() || "{}");
    } catch {
      // not JSON
    }
    if (body.method === "getEvents") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: body.id ?? 0,
          result: {
            events: DONATION_EVENTS,
            latestLedger: 2010,
            oldestLedger: 1,
            latestLedgerCloseTime: "1767225600",
            oldestLedgerCloseTime: "1767225600",
            cursor: "",
          },
        }),
      });
      return;
    }
    await route.fallback();
  });
}

test.describe("Campaign detail: updates, top donors, recent donations, fund the gap", () => {
  test.beforeEach(async ({ page }) => {
    await mockCampaignDetailRPC(page);
  });

  test("project updates show the fixture updates newest-first", async ({ page }) => {
    await page.goto(`/campaign/${NEAR_GOAL_CAMPAIGN.id}`);

    // `div.rounded-xl` is the ui/Card root; only one such card on this page
    // contains "Project Updates" (its CardTitle).
    const updatesSection = page.locator("div.rounded-xl").filter({ hasText: "Project Updates" });
    const newer = updatesSection.getByText(/Second batch of supplies has shipped/i);
    const older = updatesSection.getByText(/Kickoff: funds are being distributed/i);
    await expect(newer).toBeVisible({ timeout: 15_000 });
    await expect(older).toBeVisible();

    const newerBox = await newer.boundingBox();
    const olderBox = await older.boundingBox();
    expect(newerBox?.y).toBeLessThan(olderBox?.y ?? Infinity);
  });

  test("project updates show the empty-state copy when there are none", async ({ page }) => {
    await page.goto(`/campaign/${HALF_FUNDED_CAMPAIGN.id}`);
    await expect(page.getByText(/No updates yet\./i)).toBeVisible({ timeout: 15_000 });
  });

  test("top donors list the fixture donors ranked by amount with formatted amounts", async ({
    page,
  }) => {
    await page.goto(`/campaign/${NEAR_GOAL_CAMPAIGN.id}`);

    await expect(page.getByRole("heading", { name: "Top Donors" })).toBeVisible({
      timeout: 15_000,
    });
    // `ol.space-y-3` is TopDonors' own donor list — the only `<ol>` on this page
    // with that class (Breadcrumbs and the campaign timeline use different ones).
    const items = page.locator("ol.space-y-3").getByRole("listitem");

    await expect(items).toHaveCount(3);
    // Ranked by amount: Alice (50 XLM) > Bob (30 XLM) > Anonymous (15 XLM).
    await expect(items.nth(0)).toContainText("50");
    await expect(items.nth(0)).toContainText("XLM");
    await expect(items.nth(1)).toContainText("30");
    await expect(items.nth(2)).toContainText("Anonymous");
    await expect(items.nth(2)).toContainText("15");
  });

  test("recent donations list the fixture donations, without exposing the anonymous donor's address", async ({
    page,
  }) => {
    await page.goto(`/campaign/${NEAR_GOAL_CAMPAIGN.id}`);

    // `div.rounded-xl` is the ui/Card root; only one such card on this page
    // contains "Recent Donations" (its CardTitle).
    const recentDonations = page.locator("div.rounded-xl").filter({ hasText: "Recent Donations" });
    await expect(recentDonations.getByText("Anonymous")).toBeVisible({ timeout: 15_000 });
    await expect(recentDonations.locator(`a[href*="${ALICE}"]`)).toBeVisible();
    await expect(recentDonations.locator(`a[href*="${ZERO_ADDRESS}"]`)).toHaveCount(0);
  });

  test('the "fund the gap" banner appears for a campaign at 95% funded', async ({ page }) => {
    await page.goto(`/campaign/${NEAR_GOAL_CAMPAIGN.id}`);
    await expect(page.getByText(/Only .* left — fund the gap!/i)).toBeVisible({ timeout: 15_000 });
  });

  test('the "fund the gap" banner is absent for a campaign at 50% funded', async ({ page }) => {
    await page.goto(`/campaign/${HALF_FUNDED_CAMPAIGN.id}`);
    await expect(
      page.getByRole("heading", { name: HALF_FUNDED_CAMPAIGN.title }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/fund the gap!/i)).toHaveCount(0);
  });
});
