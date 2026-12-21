import { test, expect, type Page } from "@playwright/test";
import { Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { type RpcRequestBody, decodeInvocation } from "./support/xdr";
import { campaignScVal, ok, type CampaignSeed } from "./support/rpc-mock";

/**
 * E2E: `useCampaignDraft`'s sessionStorage persistence on `/create`.
 *
 * Unit-tested with fake timers already; this confirms a real browser reload
 * actually restores the draft (title/description/category/tags — never the
 * beneficiary, which the hook deliberately excludes), that a successful
 * submit clears it, and that it never crosses into a new browser context
 * (sessionStorage, not localStorage).
 */

const DRAFT_STORAGE_KEY = "create_campaign_draft";

const WALLET = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 5)).publicKey();
const BENEFICIARY = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 6)).publicKey();
const MOCK_TX_HASH = "c1d2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";
const NEW_CAMPAIGN_ID = 9;

const CREATED_CAMPAIGN: CampaignSeed = {
  id: NEW_CAMPAIGN_ID,
  title: "Draft Restore Drive",
  status: "Active",
  raised: 0n,
  target: 100_000_000n,
  creator: WALLET,
  beneficiaries: [{ address: BENEFICIARY, share: 10_000 }],
};

const CREATE_RETURN_XDR = nativeToScVal(BigInt(NEW_CAMPAIGN_ID), { type: "u64" }).toXDR("base64");

/** Same RPC routing `create.spec.ts` uses to drive the create flow to a real submit. */
async function mockSorobanRPC(page: Page) {
  await page.route("**/soroban/rpc*", async (route) => {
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

      let retvalXdr: string;
      if (fn === "create_campaign") {
        retvalXdr = CREATE_RETURN_XDR;
      } else if (fn === "get_campaign") {
        const wanted = Number(call?.args?.[0] ?? 0);
        retvalXdr =
          wanted === NEW_CAMPAIGN_ID
            ? campaignScVal(CREATED_CAMPAIGN)
            : xdr.ScVal.scvVoid().toXDR("base64");
      } else if (fn === "decimals") {
        retvalXdr = nativeToScVal(7, { type: "u32" }).toXDR("base64");
      } else if (fn === "name" || fn === "symbol") {
        retvalXdr = nativeToScVal("XLM", { type: "string" }).toXDR("base64");
      } else {
        retvalXdr = xdr.ScVal.scvVoid().toXDR("base64");
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(ok(id, retvalXdr)),
      });
      return;
    }

    if (method === "getAccount") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ jsonrpc: "2.0", id, result: { id: WALLET, sequence: "100" } }),
      });
      return;
    }

    if (method === "sendTransaction") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          result: { status: "PENDING", hash: MOCK_TX_HASH, latestLedger: 1000 },
        }),
      });
      return;
    }

    if (method === "getTransaction") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          result: {
            status: "SUCCESS",
            latestLedger: 1001,
            resultMetaXdr: "AAAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAA==",
            returnValue: CREATE_RETURN_XDR,
            hash: MOCK_TX_HASH,
          },
        }),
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
}

const TITLE = "Draft Restore Drive";
const DESCRIPTION = "Confirming the in-progress draft survives a reload of the create page.";

async function fillStepOne(page: Page) {
  await page.getByLabel(/Campaign Title/i).fill(TITLE);
  await page.getByLabel(/Campaign Description/i).fill(DESCRIPTION);
  await page.getByLabel("Category (Optional)").selectOption("medical");
  await page.getByLabel(/Tags/i).fill("relief");
  await page.getByLabel(/Tags/i).press("Enter");
}

test.describe("Create-campaign draft persistence", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((addr) => {
      window.__mockWalletAddress = addr;
    }, WALLET);
    await mockSorobanRPC(page);
  });

  test("restores title, description, category and tags on reload, but never the beneficiary", async ({
    page,
  }) => {
    await page.goto("/create");
    await fillStepOne(page);
    await page.getByRole("button", { name: /Continue/i }).click();

    await expect(page.getByText(/Step 2 of 3/i)).toBeVisible();
    await page.getByLabel(/Beneficiary Address/i).fill(BENEFICIARY);

    // The hook debounces its save 500ms; wait for the key rather than a fixed sleep.
    await page.waitForFunction(
      (key) => {
        const raw = window.sessionStorage.getItem(key);
        return !!raw && JSON.parse(raw).title === "Draft Restore Drive";
      },
      DRAFT_STORAGE_KEY,
      { timeout: 15_000 },
    );

    await page.reload();

    // The wizard itself doesn't persist which step was active, so a reload
    // lands back on Step 1 — with its fields (and tags) restored.
    await expect(page.getByText(/Step 1 of 3/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel(/Campaign Title/i)).toHaveValue(TITLE);
    await expect(page.getByLabel(/Campaign Description/i)).toHaveValue(DESCRIPTION);
    await expect(page.getByLabel("Category (Optional)")).toHaveValue("medical");
    await expect(page.getByRole("button", { name: "Remove tag relief" })).toBeVisible();

    // Beneficiary was deliberately excluded from the saved draft.
    await page.getByRole("button", { name: /Continue/i }).click();
    await expect(page.getByText(/Step 2 of 3/i)).toBeVisible();
    await expect(page.getByLabel(/Beneficiary Address/i)).toHaveValue("");
  });

  test("a successful submit clears the draft for the next /create visit", async ({ page }) => {
    await page.goto("/create");
    await fillStepOne(page);
    await page.getByRole("button", { name: /Continue/i }).click();

    await expect(page.getByText(/Step 2 of 3/i)).toBeVisible();
    await page.getByLabel(/Beneficiary Address/i).fill(BENEFICIARY);
    await page.getByLabel("Target (XLM)", { exact: true }).fill("10");
    await page.getByLabel(/Duration/i).fill("30");
    await page.getByRole("button", { name: /Continue/i }).click();

    await expect(page.getByText(/Step 3 of 3/i)).toBeVisible();
    await page.getByRole("button", { name: /Launch Campaign/i }).click();

    await expect(page).toHaveURL(new RegExp(`/campaign/${NEW_CAMPAIGN_ID}$`), { timeout: 15_000 });

    await page.goto("/create");
    await expect(page.getByLabel(/Campaign Title/i)).toHaveValue("");
    const draft = await page.evaluate(
      (key) => window.sessionStorage.getItem(key),
      DRAFT_STORAGE_KEY,
    );
    expect(draft).toBeNull();
  });

  test("the draft does not survive into a new browser context", async ({ page, browser }) => {
    await page.goto("/create");
    await fillStepOne(page);

    await page.waitForFunction(
      (key) => {
        const raw = window.sessionStorage.getItem(key);
        return !!raw && JSON.parse(raw).title === "Draft Restore Drive";
      },
      DRAFT_STORAGE_KEY,
      { timeout: 15_000 },
    );

    // sessionStorage is scoped per browser context (roughly, per tab/session) —
    // a brand new context never shares it, unlike localStorage.
    const freshContext = await browser.newContext();
    try {
      const freshPage = await freshContext.newPage();
      await freshPage.addInitScript((addr) => {
        window.__mockWalletAddress = addr;
      }, WALLET);
      await mockSorobanRPC(freshPage);
      await freshPage.goto("/create");

      await expect(freshPage.getByLabel(/Campaign Title/i)).toHaveValue("");
      const draft = await freshPage.evaluate(
        (key) => window.sessionStorage.getItem(key),
        DRAFT_STORAGE_KEY,
      );
      expect(draft).toBeNull();
    } finally {
      await freshContext.close();
    }
  });
});
