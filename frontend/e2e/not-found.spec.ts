import { test, expect, type Page } from "@playwright/test";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { type RpcRequestBody, decodeInvocation } from "./support/xdr";

/**
 * E2E: 404 and campaign-load-error states.
 *
 *   - `/campaign/not-a-number` — a non-numeric id never reaches the contract
 *     (CampaignPage's own parseCampaignId check), rendering
 *     `app/campaign/[id]/not-found.tsx`.
 *   - an unmatched path — the global `app/not-found.tsx`.
 *   - `/campaign/999` with `get_campaign` simulation failing client-side —
 *     CampaignDetailsClient's own "Unable to load campaign" alert with Retry.
 */

const CREATOR = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 31)).publicKey();
const TOKEN = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 32)).publicKey();

function sym(s: string) {
  return nativeToScVal(s, { type: "symbol" });
}

function campaignScVal(id: number, title: string): string {
  const entries: [string, xdr.ScVal][] = [
    ["accepted_token", new Address(TOKEN).toScVal()],
    [
      "beneficiaries",
      xdr.ScVal.scvVec([
        xdr.ScVal.scvVec([new Address(CREATOR).toScVal(), nativeToScVal(10000, { type: "u32" })]),
      ]),
    ],
    ["category", sym("relief")],
    ["creator", new Address(CREATOR).toScVal()],
    ["deadline", nativeToScVal(9_999_999_999n, { type: "u64" })],
    ["description", nativeToScVal("Seeded after a retry.", { type: "string" })],
    ["id", nativeToScVal(BigInt(id), { type: "u64" })],
    ["metadata_uri", nativeToScVal("", { type: "string" })],
    ["raised_amount", nativeToScVal(0n, { type: "i128" })],
    ["status", xdr.ScVal.scvVec([sym("Active")])],
    ["target_amount", nativeToScVal(100_000_000n, { type: "i128" })],
    ["title", nativeToScVal(title, { type: "string" })],
    ["twitter", nativeToScVal("", { type: "string" })],
    ["website", nativeToScVal("", { type: "string" })],
  ];
  return xdr.ScVal.scvMap(
    entries.map(([k, v]) => new xdr.ScMapEntry({ key: sym(k), val: v })),
  ).toXDR("base64");
}

function ok(id: number, retvalXdr: string) {
  return {
    jsonrpc: "2.0",
    id,
    result: {
      transactionData: "",
      minResourceFee: "100",
      cost: { cpuInsns: "1000", memBytes: "1000" },
      results: [{ xdr: retvalXdr }],
      latestLedger: 1000,
    },
  };
}

function simError(id: number, message: string) {
  return { jsonrpc: "2.0", id, result: { error: message, events: [], latestLedger: 1000 } };
}

const RECOVERED_CAMPAIGN_ID = 999;
const RECOVERED_CAMPAIGN_TITLE = "Recovered After Retry";

/** `get_campaign` fails until `succeedAfter()` is called, then answers with a seeded campaign. */
function mockFlakyCampaignRPC(page: Page) {
  let shouldFail = true;

  page.route("**/soroban/rpc*", async (route) => {
    let body: RpcRequestBody = {};
    try {
      body = JSON.parse(route.request().postData() || "{}");
    } catch {
      // not JSON
    }
    const method = body.method || "";
    const id = body.id ?? 0;

    if (method === "simulateTransaction") {
      const call = decodeInvocation(body.params?.transaction ?? "");
      const fn = call?.fn ?? "";

      if (fn === "get_campaign") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            shouldFail
              ? simError(id, "Internal error")
              : ok(id, campaignScVal(RECOVERED_CAMPAIGN_ID, RECOVERED_CAMPAIGN_TITLE)),
          ),
        });
        return;
      }

      if (fn === "decimals") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(ok(id, nativeToScVal(7, { type: "u32" }).toXDR("base64"))),
        });
        return;
      }

      if (fn === "name" || fn === "symbol") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(ok(id, nativeToScVal("XLM", { type: "string" }).toXDR("base64"))),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(ok(id, xdr.ScVal.scvVoid().toXDR("base64"))),
      });
      return;
    }

    if (method === "getEvents") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ jsonrpc: "2.0", id, result: { events: [], latestLedger: 1000 } }),
      });
      return;
    }

    await route.continue();
  });

  return {
    succeedAfterThisPoint: () => {
      shouldFail = false;
    },
  };
}

test.describe("Not-found and campaign load-error states", () => {
  test("a non-numeric campaign id shows Campaign Not Found, with a 404 status and a working Browse link", async ({
    page,
  }) => {
    const response = await page.goto("/campaign/not-a-number");
    expect(response?.status()).toBe(404);

    await expect(page.getByRole("heading", { name: "Campaign Not Found" })).toBeVisible();

    await page.getByRole("link", { name: "Browse Campaigns" }).click();
    await expect(page).toHaveURL(/\/explore$/);
  });

  test("an unknown path shows Page Not Found, with a 404 status and working Home/Explore links", async ({
    page,
  }) => {
    const response = await page.goto("/this-route-does-not-exist");
    expect(response?.status()).toBe(404);

    await expect(page.getByRole("heading", { name: "Page Not Found" })).toBeVisible();

    await page.getByRole("link", { name: /Explore Campaigns/i }).click();
    await expect(page).toHaveURL(/\/explore$/);

    await page.goto("/this-route-does-not-exist");
    await page.getByRole("link", { name: /Go Home/i }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("a failed get_campaign read shows the load-error alert, and Retry renders the campaign once the read succeeds", async ({
    page,
  }) => {
    const rpc = mockFlakyCampaignRPC(page);
    await page.goto(`/campaign/${RECOVERED_CAMPAIGN_ID}`);

    const alert = page.getByRole("alert");
    await expect(alert.getByText("Unable to load campaign")).toBeVisible({ timeout: 15_000 });

    rpc.succeedAfterThisPoint();
    await alert.getByRole("button", { name: "Retry" }).click();

    await expect(
      page.getByRole("heading", { name: RECOVERED_CAMPAIGN_TITLE }),
    ).toBeVisible({ timeout: 15_000 });
  });
});
