import { afterEach, describe, expect, it, vi } from "vitest";
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  CAMPAIGN_NOT_FOUND_ERROR_CODE,
  getCampaign,
  getCampaignsPage,
  getRecentCampaigns,
  isCampaignNotFoundError,
  CampaignNotFoundError,
import { Address, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  CAMPAIGN_NOT_FOUND_ERROR_CODE,
  getCampaignsByCreator,
  getCampaignsByIds,
  server as rpcServer,
} from "@/lib/soroban";
import { WALLET_ADDRESS } from "@/test/factories";

/**
 * #1502 — direct coverage for getCampaign, getRecentCampaigns and
 * getCampaignsPage. None of the other soroban.*.test.ts files describe
 * these, and the hook tests that touch them mock the module.
 * #1503 — direct coverage for getCampaignsByCreator and getCampaignsByIds.
 *
 * getOwner and getPlatformConfig (also named by this issue) already have
 * direct tests in hooks/useSoroban.test.ts ("getOwner"/"getPlatformConfig"
 * describe blocks) covering exactly the success/simulation-error/no-result
 * branches this issue asks for — not duplicated here.
 */

const CREATOR = WALLET_ADDRESS;

function campaignScVal(id: bigint): xdr.ScVal {
  const entry = (key: string, val: xdr.ScVal) =>
    new xdr.ScMapEntry({ key: nativeToScVal(key, { type: "symbol" }), val });
  return xdr.ScVal.scvMap([
    entry("accepted_token", new Address(CREATOR).toScVal()),
    entry(
      "beneficiaries",
      xdr.ScVal.scvVec([
        xdr.ScVal.scvVec([new Address(CREATOR).toScVal(), nativeToScVal(10_000, { type: "u32" })]),
      ]),
    ),
    entry("category", nativeToScVal("relief", { type: "symbol" })),
    entry("creator", new Address(CREATOR).toScVal()),
function campaignScVal(id: bigint, creator: string): xdr.ScVal {
  const entry = (key: string, val: xdr.ScVal) =>
    new xdr.ScMapEntry({ key: nativeToScVal(key, { type: "symbol" }), val });
  return xdr.ScVal.scvMap([
    entry("accepted_token", new Address(creator).toScVal()),
    entry(
      "beneficiaries",
      xdr.ScVal.scvVec([
        xdr.ScVal.scvVec([new Address(creator).toScVal(), nativeToScVal(10_000, { type: "u32" })]),
      ]),
    ),
    entry("category", nativeToScVal("relief", { type: "symbol" })),
    entry("creator", new Address(creator).toScVal()),
    entry("deadline", nativeToScVal(9_999_999_999n, { type: "u64" })),
    entry("description", nativeToScVal("A test campaign", { type: "string" })),
    entry("id", nativeToScVal(id, { type: "u64" })),
    entry("raised_amount", nativeToScVal(0n, { type: "i128" })),
    entry("status", nativeToScVal("Active", { type: "symbol" })),
    entry("target_amount", nativeToScVal(100_000_000n, { type: "i128" })),
    entry("title", nativeToScVal(`Campaign ${id}`, { type: "string" })),
  ]);
}

function functionNameOf(call: unknown[]): string {
  return (call[0] as any).operations[0].func.invokeContract.functionName.toString();
}

function argsOf(call: unknown[]): unknown[] {
  return (call[0] as any).operations[0].func.invokeContract.args;
}

function requestedId(tx: any): bigint {
  return BigInt(scValToNative(tx.operations[0].func.invokeContract.args[0]));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getCampaign", () => {
  it("decodes a campaign", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: campaignScVal(5n) },
    } as any);

    const campaign = await getCampaign(5n);

    expect(campaign.id).toBe(5n);
    expect(campaign.title).toBe("Campaign 5");
  });

  it("throws CampaignNotFoundError (and isCampaignNotFoundError is true) for the not-found simulation error", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      error: `HostError: Error(Contract, #${CAMPAIGN_NOT_FOUND_ERROR_CODE})`,
    } as any);

    await expect(getCampaign(5n)).rejects.toThrow(CampaignNotFoundError);
    try {
      await getCampaign(5n);
      throw new Error("expected getCampaign to reject");
    } catch (e) {
      expect(isCampaignNotFoundError(e)).toBe(true);
    }
  });

  it("throws a generic error for other simulation errors", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({ error: "boom" } as any);

    const error = await getCampaign(5n).catch((e) => e);
    expect(isCampaignNotFoundError(error)).toBe(false);
    expect(error.message).toBe("Simulation failed: boom");
describe("getCampaignsByCreator", () => {
  it("passes the creator as an Address argument and decodes the list", async () => {
    const simSpy = vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([campaignScVal(1n, CREATOR), campaignScVal(2n, CREATOR)]) },
    } as any);

    const campaigns = await getCampaignsByCreator(CREATOR);

    expect(campaigns.map((c) => c.id)).toEqual([1n, 2n]);
    expect(functionNameOf(simSpy.mock.calls[0])).toBe("get_campaigns_by_creator");
    const [creatorArg] = argsOf(simSpy.mock.calls[0]) as xdr.ScVal[];
    expect(Address.fromScVal(creatorArg).toString()).toBe(CREATOR);
  });

  it("throws on a simulation error", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({ error: "boom" } as any);

    await expect(getCampaignsByCreator(CREATOR)).rejects.toThrow("Simulation failed: boom");
  });

  it("throws when the simulation returns no result", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({} as any);

    await expect(getCampaign(5n)).rejects.toThrow("Failed to get campaign: no result");
  });

  it("throws when the payload fails isNativeCampaign", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: xdr.ScVal.scvMap([]) },
    } as any);

    await expect(getCampaign(5n)).rejects.toThrow("Invalid campaign result");
  });
});

describe("getRecentCampaigns", () => {
  it("requests the expected offset/limit per batch", async () => {
    const simSpy = vi.spyOn(rpcServer, "simulateTransaction").mockImplementation((async () => ({
      result: { retval: xdr.ScVal.scvVec([]) },
    })) as any);

    await getRecentCampaigns(20, 0);

    expect(functionNameOf(simSpy.mock.calls[0])).toBe("get_campaigns_paged");
    const [offsetArg, limitArg] = argsOf(simSpy.mock.calls[0]) as xdr.ScVal[];
    expect(BigInt(offsetArg.u64().toString())).toBe(0n);
    expect(limitArg.u32()).toBe(20);
  });

  it("stops after a short batch (fewer campaigns than requested)", async () => {
    const simSpy = vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([campaignScVal(1n), campaignScVal(2n)]) },
    } as any);

    const campaigns = await getRecentCampaigns(20, 0);

    expect(campaigns.map((c) => c.id)).toEqual([1n, 2n]);
    expect(simSpy).toHaveBeenCalledTimes(1);
  });

  it("returns partial results when a later batch errors", async () => {
    let call = 0;
    vi.spyOn(rpcServer, "simulateTransaction").mockImplementation((async () => {
      call += 1;
      if (call === 1) {
        // A full batch of 20 so the loop continues for a second batch.
        const batch = Array.from({ length: 20 }, (_, i) => campaignScVal(BigInt(i + 1)));
        return { result: { retval: xdr.ScVal.scvVec(batch) } };
      }
      return { error: "second batch boom" };
    }) as any);

    const campaigns = await getRecentCampaigns(40, 0);

    expect(campaigns).toHaveLength(20);
  });

  it("throws when the first batch errors", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({ error: "boom" } as any);

    await expect(getRecentCampaigns(20, 0)).rejects.toThrow("Simulation failed: boom");
  });

  it("throws when the first batch returns no result", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({} as any);

    await expect(getRecentCampaigns(20, 0)).rejects.toThrow("Failed to get campaigns: no result");
  });

  it("throws on an invalid batch shape", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([xdr.ScVal.scvMap([])]) },
    } as any);

    await expect(getRecentCampaigns(20, 0)).rejects.toThrow("Invalid campaign batch result");
  });
});

describe("getCampaignsPage", () => {
  it("hasMore is true only when limit + 1 items come back, and nextOffset accounts for the extra fetch", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: {
        retval: xdr.ScVal.scvVec([campaignScVal(1n), campaignScVal(2n), campaignScVal(3n)]),
      },
    } as any);

    const page = await getCampaignsPage(0, 2);

    expect(page.campaigns.map((c) => c.id)).toEqual([1n, 2n]);
    expect(page.hasMore).toBe(true);
    expect(page.nextOffset).toBe(2);
  });

  it("hasMore is false when exactly limit items come back", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([campaignScVal(1n), campaignScVal(2n)]) },
    } as any);

    const page = await getCampaignsPage(0, 2);

    expect(page.campaigns.map((c) => c.id)).toEqual([1n, 2n]);
    expect(page.hasMore).toBe(false);
    expect(page.nextOffset).toBe(2);
    await expect(getCampaignsByCreator(CREATOR)).rejects.toThrow(
      "Failed to get creator campaigns: no result",
    );
  });

  it("throws when the list contains a malformed campaign", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([xdr.ScVal.scvMap([])]) },
    } as any);

    await expect(getCampaignsByCreator(CREATOR)).rejects.toThrow("Invalid creator campaigns result");
  });
});

describe("getCampaignsByIds", () => {
  it("returns found campaigns in input order", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockImplementation((async (tx: any) => {
      const id = requestedId(tx);
      return { result: { retval: campaignScVal(id, CREATOR) } };
    }) as any);

    const campaigns = await getCampaignsByIds([3n, 1n, 2n]);

    expect(campaigns.map((c) => c.id)).toEqual([3n, 1n, 2n]);
  });

  it("skips ids the contract reports as not found, keeping the others", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockImplementation((async (tx: any) => {
      const id = requestedId(tx);
      if (id === 2n) {
        return { error: `HostError: Error(Contract, #${CAMPAIGN_NOT_FOUND_ERROR_CODE})` };
      }
      return { result: { retval: campaignScVal(id, CREATOR) } };
    }) as any);

    const campaigns = await getCampaignsByIds([1n, 2n, 3n]);

    expect(campaigns.map((c) => c.id)).toEqual([1n, 3n]);
  });

  it("rethrows the first non-not-found error", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockImplementation((async (tx: any) => {
      const id = requestedId(tx);
      if (id === 2n) {
        return { error: "boom" };
      }
      return { result: { retval: campaignScVal(id, CREATOR) } };
    }) as any);

    await expect(getCampaignsByIds([1n, 2n])).rejects.toThrow("Simulation failed: boom");
  });
});
