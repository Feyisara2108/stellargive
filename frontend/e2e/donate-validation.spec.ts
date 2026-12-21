import { test, expect, type Page } from "@playwright/test";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { type RpcRequestBody, decodeInvocation } from "./support/xdr";

/**
 * E2E: DonateModal's amount validation and the "Donate anonymously" checkbox.
 *
 * `donate.spec.ts` only drives one valid "5.0" amount through to submission;
 * this covers the validation messages that block submission, the Max button,
 * and that the anonymous flag actually reaches the `donate` contract call.
 *
 * Uses a non-native accepted token (same convention as donate.spec.ts), so the
 * spendable amount is exactly the mocked wallet balance — no account-reserve
 * or network-fee holdback applies (that only happens for native XLM).
 */

const MOCK_ADDRESS = "GTEST7SRIEMJXLK3LXKLS5RQ7JLDUZQUDVFNLWIM6DEDCZM5WLPSERV";
const MOCK_TX_HASH = "d1d2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";

const CREATOR = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 21)).publicKey();
const TOKEN = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 22)).publicKey();

// 100 XLM, so the Max button's fill is the easy-to-assert "100" (the remaining
// funding gap below is set far larger, so the wallet balance is the binding
// constraint, not the campaign's remaining goal).
const BALANCE_RAW = 1_000_000_000n;

function sym(s: string) {
  return nativeToScVal(s, { type: "symbol" });
}

function simOk(id: number, retvalXdr: string) {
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

/** Same shape as donate.spec.ts's campaignScVal — a large, mostly-unfunded campaign. */
function campaignScVal(): string {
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
    ["description", nativeToScVal("Help families recover.", { type: "string" })],
    ["id", nativeToScVal(1n, { type: "u64" })],
    ["metadata_uri", nativeToScVal("", { type: "string" })],
    ["raised_amount", nativeToScVal(0n, { type: "i128" })],
    ["status", xdr.ScVal.scvVec([sym("Active")])],
    ["target_amount", nativeToScVal(10_000_000_000_000n, { type: "i128" })], // 1,000,000 XLM
    ["title", nativeToScVal("Donation Validation Drive", { type: "string" })],
    ["twitter", nativeToScVal("", { type: "string" })],
    ["website", nativeToScVal("", { type: "string" })],
  ];
  return xdr.ScVal.scvMap(
    entries.map(([k, v]) => new xdr.ScMapEntry({ key: sym(k), val: v })),
  ).toXDR("base64");
}

interface SentCall {
  fn: string;
  args: unknown[];
}

async function mockSorobanRPC(page: Page): Promise<{ sent: SentCall[] }> {
  const state = { sent: [] as SentCall[] };

  await page.route("**/soroban/rpc*", async (route) => {
    const request = route.request();
    let body: RpcRequestBody = {};
    try {
      body = JSON.parse(request.postData() || "{}");
    } catch {
      // not JSON
    }
    const method = body.method || "";
    const id = body.id ?? 0;

    if (method === "simulateTransaction") {
      const call = decodeInvocation(body.params?.transaction ?? "");
      const fn = call?.fn ?? "";
      let retvalXdr: string;

      if (fn === "get_campaign") {
        retvalXdr = campaignScVal();
      } else if (fn === "balance") {
        retvalXdr = nativeToScVal(BALANCE_RAW, { type: "i128" }).toXDR("base64");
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
        body: JSON.stringify(simOk(id, retvalXdr)),
      });
      return;
    }

    if (method === "getAccount") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ jsonrpc: "2.0", id, result: { id: MOCK_ADDRESS, sequence: "100" } }),
      });
      return;
    }

    if (method === "sendTransaction") {
      const call = decodeInvocation(body.params?.transaction ?? "");
      if (call) state.sent.push(call);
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

  return state;
}

const amountInput = (page: Page) => page.locator("input#amount");
const confirmButton = (page: Page) => page.getByRole("button", { name: "Confirm Donation" });

/** Mocks the RPC, opens the campaign, and opens the Donate modal. */
async function openDonateModal(page: Page) {
  const rpc = await mockSorobanRPC(page);
  await page.goto("/campaign/1");
  await expect(page.getByRole("heading", { name: "Donation Validation Drive" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: "Donate Now" }).click();
  await expect(
    page.getByRole("heading", { name: "Donate to Donation Validation Drive" }),
  ).toBeVisible();
  return rpc;
}

test.describe("Donation amount validation and anonymous giving", () => {
  test("more decimals than the token allows shows the error and disables submit", async ({
    page,
  }) => {
    await openDonateModal(page);
    await amountInput(page).fill("5.12345678");
    await expect(page.getByText("Maximum 7 decimal places")).toBeVisible();
    await expect(confirmButton(page)).toBeDisabled();
  });

  test("an amount above the mocked balance shows the insufficient-balance error", async ({
    page,
  }) => {
    await openDonateModal(page);
    await amountInput(page).fill("150");
    await expect(page.getByText("Insufficient balance — you have 100 XLM")).toBeVisible();
    await expect(confirmButton(page)).toBeDisabled();
  });

  test("an amount below the on-chain minimum shows the minimum-amount error", async ({ page }) => {
    await openDonateModal(page);
    await amountInput(page).fill("0.05");
    await expect(page.getByText("Minimum donation is 0.1 XLM")).toBeVisible();
    await expect(confirmButton(page)).toBeDisabled();
  });

  test("the Max button fills the spendable amount described by the modal", async ({ page }) => {
    await openDonateModal(page);
    await page.getByRole("button", { name: "Max", exact: true }).click();
    await expect(amountInput(page)).toHaveValue("100");
    await expect(confirmButton(page)).toBeEnabled();
  });

  test("ticking Donate anonymously sends a donate call with is_anonymous true", async ({
    page,
  }) => {
    const rpc = await openDonateModal(page);
    await amountInput(page).fill("5.0");
    await page.getByLabel("Donate anonymously").check();
    await confirmButton(page).click();

    await expect(page.getByRole("heading", { name: "Donation Successful!" })).toBeVisible({
      timeout: 15_000,
    });

    const donateCall = rpc.sent.find((c) => c.fn === "donate");
    expect(donateCall).toBeDefined();
    expect(donateCall?.args[3]).toBe(true);
  });
});
