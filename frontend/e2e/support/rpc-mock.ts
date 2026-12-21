import type { Page } from "@playwright/test";
import { Address, Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { type RpcRequestBody, decodeInvocation } from "./xdr";

export { decodeInvocation };

/**
 * Shared Soroban RPC mocking for e2e specs that read campaigns off the
 * `/explore` page (and anything that reuses its seeded fixtures, like the
 * campaign detail page). Routes `simulateTransaction` calls for
 * `get_campaign`, `get_campaigns_paged`, `get_total_campaigns`, and token
 * metadata reads (`decimals`/`name`/`symbol`) against an in-memory seed list,
 * decoding the invoked contract function straight out of the transaction XDR
 * so no real RPC endpoint is needed.
 *
 * This file is the shared campaign encoder for e2e specs: `campaignScVal` and
 * `campaignsPagedScVal` return the same `Campaign` struct shape the contract
 * uses, so other specs should import and reuse them rather than hand-building
 * ScVals.
 */

export const DEFAULT_CREATOR = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
export const DEFAULT_TOKEN = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();

export type CampaignStatus = "Active" | "Funded" | "Claimed" | "Refunded" | "Expired" | "Cancelled";

export interface CampaignSeed {
  id: number;
  title: string;
  status: CampaignStatus;
  raised: bigint;
  target: bigint;
  creator?: string;
  /** Split-payout recipients; defaults to the creator receiving 100% (10_000 bps). */
  beneficiaries?: { address: string; share: number }[];
  acceptedToken?: string;
  category?: string;
  description?: string;
  deadline?: bigint;
  /** Per-donor cap in token base units; omitted from the struct when absent. */
  maxPerDonor?: bigint;
  metadataUri?: string;
  website?: string;
  twitter?: string;
}

function sym(s: string) {
  return nativeToScVal(s, { type: "symbol" });
}

/** Build the raw ScVal (a map) representing one campaign. */
function campaignToScVal(c: CampaignSeed): xdr.ScVal {
  const creator = c.creator ?? DEFAULT_CREATOR;
  const acceptedToken = c.acceptedToken ?? DEFAULT_TOKEN;
  const beneficiaries = c.beneficiaries ?? [{ address: creator, share: 10_000 }];

  const entries: [string, xdr.ScVal][] = [
    ["accepted_token", new Address(acceptedToken).toScVal()],
    [
      "beneficiaries",
      // The contract stores each (address, share) pair as a two-item vec.
      xdr.ScVal.scvVec(
        beneficiaries.map((b) =>
          xdr.ScVal.scvVec([
            new Address(b.address).toScVal(),
            nativeToScVal(b.share, { type: "u32" }),
          ]),
        ),
      ),
    ],
    ["category", sym(c.category ?? "Disaster")],
    ["creator", new Address(creator).toScVal()],
    ["deadline", nativeToScVal(c.deadline ?? 9_999_999_999n, { type: "u64" })],
    ["description", nativeToScVal(c.description ?? "Seeded campaign", { type: "string" })],
    ["id", nativeToScVal(BigInt(c.id), { type: "u64" })],
    ["is_private", nativeToScVal(false, { type: "bool" })],
    [
      "max_per_donor",
      c.maxPerDonor === undefined
        ? xdr.ScVal.scvVoid()
        : nativeToScVal(c.maxPerDonor, { type: "i128" }),
    ],
    ["metadata_uri", nativeToScVal(c.metadataUri ?? "", { type: "string" })],
    ["raised_amount", nativeToScVal(c.raised, { type: "i128" })],
    // A unit-variant contract enum decodes from a vec holding its symbol.
    ["status", xdr.ScVal.scvVec([sym(c.status)])],
    ["target_amount", nativeToScVal(c.target, { type: "i128" })],
    ["title", nativeToScVal(c.title, { type: "string" })],
    ["twitter", nativeToScVal(c.twitter ?? "", { type: "string" })],
    ["was_extended", nativeToScVal(false, { type: "bool" })],
    ["website", nativeToScVal(c.website ?? "", { type: "string" })],
  ];
  return xdr.ScVal.scvMap(entries.map(([k, v]) => new xdr.ScMapEntry({ key: sym(k), val: v })));
}

/** Base64 XDR of a single campaign map — the `get_campaign` retval shape. */
export function campaignScVal(c: CampaignSeed): string {
  return campaignToScVal(c).toXDR("base64");
}

/** Base64 XDR of a vec of campaign maps — the `get_campaigns_paged` retval shape. */
export function campaignsPagedScVal(campaigns: CampaignSeed[]): string {
  return xdr.ScVal.scvVec(campaigns.map(campaignToScVal)).toXDR("base64");
}

export function ok(id: number, retvalXdr: string) {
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

export function simError(id: number, message: string) {
  return {
    jsonrpc: "2.0",
    id,
    result: { error: message, events: [], latestLedger: 1000 },
  };
}

// A deterministic, seeded catalogue shared by every spec that just needs
// *some* campaigns to render (explore, keyboard navigation, …). Four are
// "active" (raised < target, status Active); one is fully "funded".
export const DEFAULT_CAMPAIGNS: CampaignSeed[] = [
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
  {
    id: 4,
    title: "Clean Water Wells",
    status: "Active",
    raised: 80_000_000n,
    target: 100_000_000n,
  },
  {
    id: 5,
    title: "Medical Fund Complete",
    status: "Funded",
    raised: 100_000_000n,
    target: 100_000_000n,
  },
];

export interface TopDonorSeed {
  address: string;
  amount: bigint;
}

export interface CampaignUpdateSeed {
  content: string;
  timestamp: bigint;
}

export interface MockSorobanRPCOptions {
  tokenSymbol?: string;
  tokenDecimals?: number;
  /** Opt-in `get_top_donors` fixtures, keyed by campaign id. Omitted ids answer with an empty list. */
  topDonorsByCampaign?: Record<number, TopDonorSeed[]>;
  /** Opt-in `get_updates` fixtures, keyed by campaign id. Omitted ids answer with an empty list. */
  updatesByCampaign?: Record<number, CampaignUpdateSeed[]>;
}

function topDonorScVal(donor: TopDonorSeed): xdr.ScVal {
  return xdr.ScVal.scvVec([new Address(donor.address).toScVal(), nativeToScVal(donor.amount, { type: "i128" })]);
}

function campaignUpdateScVal(update: CampaignUpdateSeed): xdr.ScVal {
  const entries: [string, xdr.ScVal][] = [
    ["content", nativeToScVal(update.content, { type: "string" })],
    ["timestamp", nativeToScVal(update.timestamp, { type: "u64" })],
  ];
  return xdr.ScVal.scvMap(entries.map(([k, v]) => new xdr.ScMapEntry({ key: sym(k), val: v })));
}

/**
 * Route `**\/soroban/rpc*` against an in-memory seed list, answering every
 * read the Explore page and campaign detail page make: `get_campaign`,
 * `get_campaigns_paged`, `get_total_campaigns`, and token metadata reads.
 */
export async function mockSorobanRPC(
  page: Page,
  campaigns: CampaignSeed[],
  options: MockSorobanRPCOptions = {},
) {
  const { tokenSymbol = "XLM", tokenDecimals = 7, topDonorsByCampaign = {}, updatesByCampaign = {} } =
    options;

  await page.route("**/soroban/rpc*", async (route) => {
    const request = route.request();
    let body: RpcRequestBody = {};
    try {
      body = JSON.parse(request.postData() || "{}");
    } catch {
      // not JSON — pass through
    }
    const method = body.method || "";
    const id = body.id ?? 0;

    if (method === "simulateTransaction") {
      const txXdr = body.params?.transaction ?? "";
      const call = decodeInvocation(txXdr);
      const fn = call?.fn ?? "";

      if (fn === "get_campaign") {
        const wanted = Number(call?.args?.[0] ?? 0);
        const seed = campaigns.find((c) => c.id === wanted);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            seed ? ok(id, campaignScVal(seed)) : simError(id, "Campaign not found"),
          ),
        });
        return;
      }

      if (fn === "get_campaigns_paged") {
        const offset = Number(call?.args?.[0] ?? 0);
        const limit = Number(call?.args?.[1] ?? campaigns.length);
        const page = campaigns.slice(offset, offset + limit);
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(ok(id, campaignsPagedScVal(page))),
        });
        return;
      }

      if (fn === "get_total_campaigns") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            ok(id, nativeToScVal(campaigns.length, { type: "u32" }).toXDR("base64")),
          ),
        });
        return;
      }

      if (fn === "get_top_donors") {
        const wanted = Number(call?.args?.[0] ?? 0);
        const donors = topDonorsByCampaign[wanted] ?? [];
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            ok(id, xdr.ScVal.scvVec(donors.map(topDonorScVal)).toXDR("base64")),
          ),
        });
        return;
      }

      if (fn === "get_updates") {
        const wanted = Number(call?.args?.[0] ?? 0);
        const updates = updatesByCampaign[wanted] ?? [];
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            ok(id, xdr.ScVal.scvVec(updates.map(campaignUpdateScVal)).toXDR("base64")),
          ),
        });
        return;
      }

      if (fn === "decimals") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            ok(id, nativeToScVal(tokenDecimals, { type: "u32" }).toXDR("base64")),
          ),
        });
        return;
      }

      if (fn === "name" || fn === "symbol") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(
            ok(id, nativeToScVal(tokenSymbol, { type: "string" }).toXDR("base64")),
          ),
        });
        return;
      }

      // Unknown read — return an empty void result.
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
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          result: { events: [], latestLedger: 1000 },
        }),
      });
      return;
    }

    await route.continue();
  });
}
