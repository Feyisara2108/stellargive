import { afterEach, describe, expect, it, vi } from "vitest";
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { getTopDonors, getUpdates, server as rpcServer } from "@/lib/soroban";
import { WALLET_ADDRESS } from "@/test/factories";

/**
 * #1504 — direct coverage for getTopDonors and getUpdates, only ever
 * exercised before through mocked hooks.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getTopDonors", () => {
  it("decodes Vec<(Address, i128)> into { address, amount } with bigint amounts", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: {
        retval: xdr.ScVal.scvVec([
          xdr.ScVal.scvVec([
            new Address(WALLET_ADDRESS).toScVal(),
            nativeToScVal(500_000_000n, { type: "i128" }),
          ]),
        ]),
      },
    } as any);

    const donors = await getTopDonors(1n);

    expect(donors).toEqual([{ address: WALLET_ADDRESS, amount: 500_000_000n }]);
  });

  it("returns [] for a missing result", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({} as any);

    await expect(getTopDonors(1n)).resolves.toEqual([]);
  });

  it("maps a malformed entry to { address: '', amount: 0n }", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      // A plain u32 instead of a (Address, i128) pair vec.
      result: { retval: xdr.ScVal.scvVec([nativeToScVal(7, { type: "u32" })]) },
    } as any);

    const donors = await getTopDonors(1n);

    expect(donors).toEqual([{ address: "", amount: 0n }]);
  });

  it("throws on a simulation error", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({ error: "boom" } as any);

    await expect(getTopDonors(1n)).rejects.toThrow("Simulation failed: boom");
  });
});

describe("getUpdates", () => {
  function updateScVal(content: string, timestamp: bigint): xdr.ScVal {
    const entry = (key: string, val: xdr.ScVal) =>
      new xdr.ScMapEntry({ key: nativeToScVal(key, { type: "symbol" }), val });
    return xdr.ScVal.scvMap([
      entry("content", nativeToScVal(content, { type: "string" })),
      entry("timestamp", nativeToScVal(timestamp, { type: "u64" })),
    ]);
  }

  it("decodes updates into { content, timestamp }", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([updateScVal("Milestone reached", 1_700_000_000n)]) },
    } as any);

    const updates = await getUpdates(1n);

    expect(updates).toEqual([{ content: "Milestone reached", timestamp: 1_700_000_000n }]);
  });

  it("returns [] for a missing result", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({} as any);

    await expect(getUpdates(1n)).resolves.toEqual([]);
  });

  it("throws 'Invalid updates result' for a malformed entry", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({
      result: { retval: xdr.ScVal.scvVec([xdr.ScVal.scvMap([])]) },
    } as any);

    await expect(getUpdates(1n)).rejects.toThrow("Invalid updates result");
  });

  it("throws on a simulation error", async () => {
    vi.spyOn(rpcServer, "simulateTransaction").mockResolvedValue({ error: "boom" } as any);

    await expect(getUpdates(1n)).rejects.toThrow("Simulation failed: boom");
  });
});
