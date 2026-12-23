import { afterEach, describe, expect, it, vi } from "vitest";
import { Address, nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  CAMPAIGN_NOT_FOUND_ERROR_CODE,
  CampaignNotFoundError,
  getCampaign,
  getCampaignsByCreator,
  getCampaignsByIds,
  getCampaignsPage,
  getRecentCampaigns,
  isCampaignNotFoundError,
  server as rpcServer,
} from "@/lib/soroban";
import { WALLET_ADDRESS } from "@/test/factories";

const CREATOR = WALLET_ADDRESS;

function campaignScVal(id: bigint, creator = CREATOR): xdr.ScVal {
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

function invoke(tx: unknown) {
  return (
    tx as {
      operations: Array<{
        func: { invokeContract: { functionName: { toString(): string }; args: xdr.ScVal[] } };
      }>;
    }
  ).operations[0].func.invokeContract;
}

function requestedId(tx: unknown): bigint {
  return BigInt(scValToNative(invoke(tx).args[0]));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getCampaign", () => {
  it("decodes a campaign", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: campaignScVal(5n) },
    } as never);

    await expect(getCampaign(5n)).resolves.toMatchObject({
      id: 5n,
      creator: CREATOR,
      title: "Campaign 5",
    });
  });

  it("preserves the campaign-not-found error type", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      error: `HostError: Error(Contract, #${CAMPAIGN_NOT_FOUND_ERROR_CODE})`,
    } as never);

    await expect(getCampaign(5n)).rejects.toBeInstanceOf(CampaignNotFoundError);
    expect(isCampaignNotFoundError(await getCampaign(5n).catch((error: unknown) => error))).toBe(
      true,
    );
  });

  it("throws simulation and invalid-result errors", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({ error: "boom" } as never);
    await expect(getCampaign(5n)).rejects.toThrow("Simulation failed: boom");

    vi.mocked(rpcServer.simulateTransaction).mockResolvedValue({} as never);
    await expect(getCampaign(5n)).rejects.toThrow("Failed to get campaign: no result");

    vi.mocked(rpcServer.simulateTransaction).mockResolvedValue({
      result: { retval: xdr.ScVal.scvMap([]) },
    } as never);
    await expect(getCampaign(5n)).rejects.toThrow("Invalid campaign result");
  });
});

describe("getRecentCampaigns", () => {
  it("invokes the paged method with the requested offset and limit", async () => {
    const simulate = vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([]) },
    } as never);

    await getRecentCampaigns(12, 4);

    const call = invoke(simulate.mock.calls[0][0]);
    expect(call.functionName.toString()).toBe("get_campaigns_paged");
    expect(BigInt(scValToNative(call.args[0]))).toBe(4n);
    expect(scValToNative(call.args[1])).toBe(12);
  });

  it("returns a short batch and stops paging", async () => {
    const simulate = vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([campaignScVal(1n), campaignScVal(2n)]) },
    } as never);

    await expect(getRecentCampaigns(20)).resolves.toMatchObject([{ id: 1n }, { id: 2n }]);
    expect(simulate).toHaveBeenCalledOnce();
  });

  it("returns prior batches if a later page fails", async () => {
    let calls = 0;
    vi.spyOn(rpcServer, "simulateTransaction").mockImplementation((async () => {
      calls += 1;
      if (calls > 1) return { error: "later page failed" };
      return {
        result: {
          retval: xdr.ScVal.scvVec(
            Array.from({ length: 20 }, (_, i) => campaignScVal(BigInt(i + 1))),
          ),
        },
      };
    }) as never);

    await expect(getRecentCampaigns(40)).resolves.toHaveLength(20);
  });

  it("throws for a first-page simulation or decoding error", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({ error: "boom" } as never);
    await expect(getRecentCampaigns(20)).rejects.toThrow("Simulation failed: boom");

    vi.mocked(rpcServer.simulateTransaction).mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([xdr.ScVal.scvMap([])]) },
    } as never);
    await expect(getRecentCampaigns(20)).rejects.toThrow("Invalid campaign batch result");
  });
});

describe("getCampaignsPage", () => {
  it("detects an extra campaign and calculates the next offset", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: {
        retval: xdr.ScVal.scvVec([campaignScVal(1n), campaignScVal(2n), campaignScVal(3n)]),
      },
    } as never);

    await expect(getCampaignsPage(4, 2)).resolves.toEqual({
      campaigns: expect.arrayContaining([
        expect.objectContaining({ id: 1n }),
        expect.objectContaining({ id: 2n }),
      ]),
      hasMore: true,
      nextOffset: 6,
    });
  });
});

describe("getCampaignsByCreator", () => {
  it("passes the creator as an Address and decodes campaigns", async () => {
    const simulate = vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([campaignScVal(1n), campaignScVal(2n)]) },
    } as never);

    await expect(getCampaignsByCreator(CREATOR)).resolves.toMatchObject([{ id: 1n }, { id: 2n }]);
    const call = invoke(simulate.mock.calls[0][0]);
    expect(call.functionName.toString()).toBe("get_campaigns_by_creator");
    expect(Address.fromScVal(call.args[0]).toString()).toBe(CREATOR);
  });

  it("throws for simulation and invalid campaign responses", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({ error: "boom" } as never);
    await expect(getCampaignsByCreator(CREATOR)).rejects.toThrow("Simulation failed: boom");

    vi.mocked(rpcServer.simulateTransaction).mockResolvedValue({} as never);
    await expect(getCampaignsByCreator(CREATOR)).rejects.toThrow(
      "Failed to get creator campaigns: no result",
    );

    vi.mocked(rpcServer.simulateTransaction).mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([xdr.ScVal.scvMap([])]) },
    } as never);
    await expect(getCampaignsByCreator(CREATOR)).rejects.toThrow(
      "Invalid creator campaigns result",
    );
  });
});

describe("getCampaignsByIds", () => {
  it("returns found campaigns in input order and skips not-found IDs", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockImplementation((async (tx: unknown) => {
      const id = requestedId(tx);
      if (id === 2n) {
        return { error: `HostError: Error(Contract, #${CAMPAIGN_NOT_FOUND_ERROR_CODE})` };
      }
      return { result: { retval: campaignScVal(id) } };
    }) as never);

    await expect(getCampaignsByIds([3n, 2n, 1n])).resolves.toMatchObject([{ id: 3n }, { id: 1n }]);
  });

  it("rethrows non-not-found failures", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockImplementation((async (tx: unknown) => {
      if (requestedId(tx) === 2n) return { error: "boom" };
      return { result: { retval: campaignScVal(requestedId(tx)) } };
    }) as never);

    await expect(getCampaignsByIds([1n, 2n])).rejects.toThrow("Simulation failed: boom");
  });
});
