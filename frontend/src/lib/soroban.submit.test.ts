import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Account, Keypair } from "@stellar/stellar-sdk";

const mocks = vi.hoisted(() => ({
  getAccount: vi.fn(),
  simulateTransaction: vi.fn(),
  prepareTransaction: vi.fn(),
  sendTransaction: vi.fn(),
  getTransaction: vi.fn(),
}));

// Mock rpc.Server so the module-level `new rpc.Server(RPC_URL)` doesn't throw in tests.
vi.mock("@stellar/stellar-sdk", async (importActual) => {
  const actual = await importActual<typeof import("@stellar/stellar-sdk")>();
  return {
    ...actual,
    rpc: {
      ...actual.rpc,
      Server: vi.fn(function () {
        return mocks;
      }),
    },
  };
});

vi.mock("./wallet", () => ({
  signTransaction: vi.fn(),
}));

import { estimateFee, submitTransactionWithKeypair } from "@/lib/soroban";
import { signTransaction } from "@/lib/wallet";

/**
 * #1505 — estimateFee, simulateAndWarn's onHighGasWarning, and
 * submitTransactionWithKeypair. These were only ever exercised indirectly
 * (mocked by hook/flow tests) or in the live local-network suite, which is
 * skipped by default.
 */

describe("estimateFee", () => {
  const sender = Keypair.random().publicKey();

  beforeEach(() => {
    mocks.getAccount.mockResolvedValue(new Account(sender, "0"));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("returns the simulated minResourceFee as a number on success", async () => {
    mocks.simulateTransaction.mockResolvedValue({ minResourceFee: "54321" });

    await expect(estimateFee(sender, "donate", [])).resolves.toBe(54321);
  });

  it("returns null on a simulation error", async () => {
    mocks.simulateTransaction.mockResolvedValue({ error: "boom" });

    await expect(estimateFee(sender, "donate", [])).resolves.toBeNull();
  });

  it("returns null when getAccount rejects", async () => {
    mocks.getAccount.mockRejectedValue(new Error("account not found"));

    await expect(estimateFee(sender, "donate", [])).resolves.toBeNull();
  });
});

describe("submitTransactionWithKeypair", () => {
  let keypair: Keypair;

  beforeEach(() => {
    keypair = Keypair.random();
    mocks.getAccount.mockResolvedValue(new Account(keypair.publicKey(), "0"));
    mocks.prepareTransaction.mockImplementation(async (tx: unknown) => tx);
    mocks.sendTransaction.mockResolvedValue({ status: "PENDING", hash: "tx-hash" });
    mocks.getTransaction.mockResolvedValue({ status: "SUCCESS", resultMetaXdr: "result-meta" });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("signs the prepared transaction with the given keypair and never calls the wallet signTransaction", async () => {
    mocks.simulateTransaction.mockResolvedValue({ minResourceFee: "0" });

    await submitTransactionWithKeypair(keypair, "donate", []);

    expect(signTransaction).not.toHaveBeenCalled();

    // sendAndConfirm re-parses the signed XDR into a Transaction before handing
    // it to server.sendTransaction — verify its signature is really the given
    // keypair's, over that exact transaction.
    const signedTx = mocks.sendTransaction.mock.calls[0][0];
    expect(signedTx.signatures).toHaveLength(1);
    const signature = signedTx.signatures[0];
    expect(keypair.verify(signedTx.hash(), signature.signature())).toBe(true);
  });

  it("invokes onHighGasWarning with the fee when it exceeds the threshold", async () => {
    mocks.simulateTransaction.mockResolvedValue({ minResourceFee: "10000001" });
    const onHighGasWarning = vi.fn();

    await submitTransactionWithKeypair(keypair, "donate", [], { onHighGasWarning });

    expect(onHighGasWarning).toHaveBeenCalledWith(10_000_001);
  });

  it("does not invoke onHighGasWarning when the fee is at or below the threshold", async () => {
    const onHighGasWarning = vi.fn();

    mocks.simulateTransaction.mockResolvedValue({ minResourceFee: "10000000" });
    await submitTransactionWithKeypair(keypair, "donate", [], { onHighGasWarning });
    expect(onHighGasWarning).not.toHaveBeenCalled();

    mocks.simulateTransaction.mockResolvedValue({ minResourceFee: "9999999" });
    await submitTransactionWithKeypair(keypair, "donate", [], { onHighGasWarning });
    expect(onHighGasWarning).not.toHaveBeenCalled();
  });

  it("throws on a simulation error without sending anything", async () => {
    mocks.simulateTransaction.mockResolvedValue({ error: "boom" });

    await expect(submitTransactionWithKeypair(keypair, "donate", [])).rejects.toThrow(
      "Simulation failed: boom",
    );
    expect(mocks.sendTransaction).not.toHaveBeenCalled();
  });
});
