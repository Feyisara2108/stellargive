import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { Account, Keypair, rpc, StrKey } from "@stellar/stellar-sdk";

const mocks = vi.hoisted(() => ({
  getAccount: vi.fn(),
  simulateTransaction: vi.fn(),
  prepareTransaction: vi.fn(),
  sendTransaction: vi.fn(),
  getTransaction: vi.fn(),
}));

// Mock rpc.Server so the module-level `new rpc.Server(RPC_URL)` doesn't throw in tests
vi.mock("@stellar/stellar-sdk", async (importActual) => {
  const actual = await importActual<typeof import("@stellar/stellar-sdk")>();
  return {
    ...actual,
    rpc: {
      ...actual.rpc,
      // Must be a constructable function (not an arrow) — soroban.ts does `new rpc.Server(...)`
      Server: vi.fn(function () {
        return mocks;
      }),
    },
  };
});

import {
  fromStroops,
  toStroops,
  resolveAddressName,
  isValidStellarAddress,
  MIN_DONATION,
  computeMinimumReserve,
  submitTransactionWithKeypair,
  SEND_RETRY_ATTEMPTS,
  SEND_RETRY_DELAY_MS,
  isLocalRpcUrl,
  RPC_URL,
  getOwner,
} from "@/lib/soroban";
import { NETWORK_RETRY_EXHAUSTED_MESSAGE } from "@/lib/contractErrors";

describe("MIN_DONATION", () => {
  it("matches the contract's 1,000,000-stroop (0.1 XLM) minimum", () => {
    expect(MIN_DONATION).toBe(1_000_000n);
    expect(fromStroops(MIN_DONATION)).toBe("0.1");
  });
});

describe("computeMinimumReserve", () => {
  it("is two base reserves (1 XLM) for a bare account", () => {
    expect(computeMinimumReserve({ numSubEntries: 0 })).toBe(10_000_000n);
  });

  it("adds a base reserve per subentry and sponsorship, plus selling liabilities", () => {
    expect(
      computeMinimumReserve({
        numSubEntries: 3,
        numSponsoring: 2,
        numSponsored: 1,
        sellingLiabilities: 1_234n,
      }),
    ).toBe((2n + 3n + 2n - 1n) * 5_000_000n + 1_234n);
  });
});

describe("isLocalRpcUrl", () => {
  it.each([
    ["http://localhost:8000/rpc", true],
    ["http://127.0.0.1:8000/rpc", true],
    ["http://[::1]:8000/rpc", true],
    ["https://soroban-testnet.stellar.org", false],
    ["http://rpc.example.com", false],
  ])("identifies %s as local: %s", (url, expected) => {
    expect(isLocalRpcUrl(url)).toBe(expected);
  });

  it("allows HTTP only for local RPC URLs and logs remote HTTP configuration", async () => {
    expect(rpc.Server).toHaveBeenCalledWith(RPC_URL, expect.objectContaining({ allowHttp: true }));

    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NEXT_PUBLIC_SOROBAN_RPC_URL", "http://rpc.example.com");
    vi.resetModules();

    try {
      const sdk = await import("@stellar/stellar-sdk");
      await import("@/lib/soroban");

      expect(sdk.rpc.Server).toHaveBeenLastCalledWith(
        "http://rpc.example.com",
        expect.objectContaining({ allowHttp: false }),
      );
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining("NEXT_PUBLIC_SOROBAN_RPC_URL"),
      );
    } finally {
      consoleError.mockRestore();
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

describe("read simulation errors", () => {
  it("throws the existing simulation error when a read simulation fails", async () => {
    mocks.simulateTransaction.mockResolvedValue({ error: "read failed" });

    await expect(getOwner()).rejects.toThrow("Simulation failed: read failed");
  });
});

describe("fromStroops", () => {
  it("returns '0' for 0 stroops", () => {
    expect(fromStroops(0n)).toBe("0");
    expect(fromStroops(0)).toBe("0");
    expect(fromStroops("0")).toBe("0");
  });

  it("returns '0.0000001' for 1 stroop (minimum unit)", () => {
    expect(fromStroops(1n)).toBe("0.0000001");
  });

  it("displays 500_000 stroops as '0.05', not '.05'", () => {
    const result = fromStroops(500_000n);
    expect(result).toBe("0.05");
    expect(result.startsWith("0.")).toBe(true);
  });

  it("trims trailing zeros from decimal part", () => {
    expect(fromStroops(5_000_000n)).toBe("0.5");
    expect(fromStroops(10_100_000n)).toBe("1.01");
    expect(fromStroops(15_000_000n)).toBe("1.5");
  });

  it("returns whole number string when no fractional part", () => {
    expect(fromStroops(10_000_000n)).toBe("1");
    expect(fromStroops(100_000_000n)).toBe("10");
  });

  it("handles large value: 1_000_000_000 stroops = 100 XLM", () => {
    expect(fromStroops(1_000_000_000n)).toBe("100");
  });

  it("preserves all 7 significant decimal places when needed", () => {
    expect(fromStroops(1_234_567n)).toBe("0.1234567");
  });

  it("handles fractional values at various sub-decimal positions", () => {
    expect(fromStroops(50_000n)).toBe("0.005");
    expect(fromStroops(5_000n)).toBe("0.0005");
    expect(fromStroops(500n)).toBe("0.00005");
    expect(fromStroops(50n)).toBe("0.000005");
    expect(fromStroops(5n)).toBe("0.0000005");
  });

  it("accepts string and number inputs without floating-point artifacts", () => {
    expect(fromStroops("10000000")).toBe("1");
    expect(fromStroops(10_000_000)).toBe("1");
    expect(fromStroops("500000")).toBe("0.05");
  });
});

describe("toStroops", () => {
  it("converts whole XLM amounts", () => {
    expect(toStroops("1")).toBe(10_000_000n);
    expect(toStroops("100")).toBe(1_000_000_000n);
  });

  it("converts fractional XLM amounts", () => {
    expect(toStroops("0.5")).toBe(5_000_000n);
    expect(toStroops("0.05")).toBe(500_000n);
    expect(toStroops("0.0000001")).toBe(1n);
  });

  it("accepts number input", () => {
    expect(toStroops(1)).toBe(10_000_000n);
  });

  // --- Task 4: Exact conversion assertions ---

  it("converts '1.0' to exactly 10_000_000n stroops", () => {
    expect(toStroops("1.0")).toBe(10_000_000n);
  });

  it("converts '0.0000001' to exactly 1n stroop", () => {
    expect(toStroops("0.0000001")).toBe(1n);
  });

  it("converts '1000000.5' to exactly 10_000_005_000_000n stroops", () => {
    expect(toStroops("1000000.5")).toBe(10_000_005_000_000n);
  });

  // --- Task 4: Error-handling tests ---

  it("throws on non-numeric string input", () => {
    expect(() => toStroops("abc")).toThrow("Invalid amount: not a number");
  });

  it("throws on empty string", () => {
    expect(() => toStroops("")).toThrow("Invalid amount: not a number");
  });

  it("throws on negative values", () => {
    expect(() => toStroops("-1")).toThrow("Invalid amount: negative values not allowed");
  });

  it("throws on negative decimal values", () => {
    expect(() => toStroops("-0.5")).toThrow("Invalid amount: negative values not allowed");
  });

  it("throws on excessive decimals (more than 7 places)", () => {
    expect(() => toStroops("1.12345678")).toThrow("Invalid amount: exceeds 7 decimal places");
  });

  it("throws on mixed non-numeric content", () => {
    expect(() => toStroops("12abc")).toThrow("Invalid amount: not a number");
    expect(() => toStroops("1.2.3")).toThrow("Invalid amount: not a number");
  });

  // --- Task 4: Property-based round-trip test ---

  it("round-trips with fromStroops for known values", () => {
    const amounts = ["0.0000001", "0.05", "0.5", "1", "100", "1234.5678901"];
    for (const amount of amounts) {
      expect(fromStroops(toStroops(amount))).toBe(amount);
    }
  });

  it("round-trips with fromStroops for 100 random values", () => {
    for (let i = 0; i < 100; i++) {
      const val = Math.random() * 1000;
      const fixed = val.toFixed(7);
      expect(Number(fromStroops(toStroops(fixed)))).toBeCloseTo(val, 7);
    }
  });
});

describe("resolveAddressName", () => {
  it("returns null for invalid or short addresses without throwing", async () => {
    expect(await resolveAddressName("")).toBeNull();
    expect(await resolveAddressName("G123")).toBeNull();
  });

  it("resolves domain name from Stellar directory lookup when available", async () => {
    const validAddr = "G" + "A".repeat(55);
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        _embedded: { records: [{ name: "Test Foundation" }] },
      }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const name = await resolveAddressName(validAddr);
    expect(name).toBe("Test Foundation");

    vi.unstubAllGlobals();
  });

  it("gracefully returns null when address is not found without throwing network errors", async () => {
    const validAddr = "G" + "A".repeat(55);
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
    });
    vi.stubGlobal("fetch", mockFetch);

    const name = await resolveAddressName(validAddr);
    expect(name).toBeNull();

    vi.unstubAllGlobals();
  });
});

describe("isValidStellarAddress", () => {
  const G_ADDRESS = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 42));
  const SECRET = StrKey.encodeEd25519SecretSeed(Buffer.alloc(32, 3));
  const C_ADDRESS = StrKey.encodeContract(Buffer.alloc(32, 7));

  /** Swaps the final character so the length and alphabet stay valid but the CRC16 no longer matches. */
  function withBrokenChecksum(address: string): string {
    const last = address.slice(-1);
    return address.slice(0, -1) + (last === "A" ? "B" : "A");
  }

  it("accepts a valid G (ed25519 public key) address", () => {
    expect(G_ADDRESS).toMatch(/^G[A-Z2-7]{55}$/);
    expect(isValidStellarAddress(G_ADDRESS)).toBe(true);
  });

  it("accepts a well-known fixed G address", () => {
    expect(isValidStellarAddress("GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ")).toBe(
      true,
    );
  });

  it("rejects a valid C (contract) address, since beneficiaries must be G accounts", () => {
    expect(StrKey.isValidContract(C_ADDRESS)).toBe(true);
    expect(C_ADDRESS).toMatch(/^C[A-Z2-7]{55}$/);
    expect(isValidStellarAddress(C_ADDRESS)).toBe(false);
  });

  it("rejects a G address with a bad checksum", () => {
    const broken = withBrokenChecksum(G_ADDRESS);
    expect(broken).not.toBe(G_ADDRESS);
    expect(broken).toHaveLength(56);
    expect(broken.startsWith("G")).toBe(true);
    expect(isValidStellarAddress(broken)).toBe(false);
  });

  it("rejects a G address when any single character is altered", () => {
    const chars = G_ADDRESS.split("");
    for (const i of [1, 10, 28, 45, 54]) {
      const mutated = [...chars];
      mutated[i] = mutated[i] === "A" ? "B" : "A";
      expect(isValidStellarAddress(mutated.join(""))).toBe(false);
    }
  });

  it("rejects a C address with a bad checksum", () => {
    expect(isValidStellarAddress(withBrokenChecksum(C_ADDRESS))).toBe(false);
  });

  it("rejects wrong prefixes even when the rest is shaped like a key", () => {
    expect(isValidStellarAddress(SECRET)).toBe(false); // S... secret seed
    expect(isValidStellarAddress(`S${G_ADDRESS.slice(1)}`)).toBe(false);
    expect(isValidStellarAddress(`X${G_ADDRESS.slice(1)}`)).toBe(false);
    expect(isValidStellarAddress(`M${G_ADDRESS.slice(1)}`)).toBe(false);
    expect(isValidStellarAddress(`0x${G_ADDRESS.slice(2)}`)).toBe(false);
  });

  it("rejects empty and whitespace-only input", () => {
    expect(isValidStellarAddress("")).toBe(false);
    expect(isValidStellarAddress("   ")).toBe(false);
  });

  it("rejects wrong lengths, padding and lowercase", () => {
    expect(isValidStellarAddress(G_ADDRESS.slice(0, 55))).toBe(false);
    expect(isValidStellarAddress(`${G_ADDRESS}A`)).toBe(false);
    expect(isValidStellarAddress(` ${G_ADDRESS}`)).toBe(false);
    expect(isValidStellarAddress(`${G_ADDRESS} `)).toBe(false);
    expect(isValidStellarAddress(G_ADDRESS.toLowerCase())).toBe(false);
    expect(isValidStellarAddress("G")).toBe(false);
  });

  it("rejects characters outside the base32 alphabet", () => {
    expect(isValidStellarAddress(`${G_ADDRESS.slice(0, 55)}1`)).toBe(false);
    expect(isValidStellarAddress(`${G_ADDRESS.slice(0, 55)}!`)).toBe(false);
  });
});

describe("sendTransaction status handling", () => {
  let keypair: Keypair;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    keypair = Keypair.random();
    mocks.getAccount.mockResolvedValue(new Account(keypair.publicKey(), "0"));
    mocks.simulateTransaction.mockResolvedValue({ minResourceFee: "0" });
    mocks.prepareTransaction.mockImplementation(async (tx: unknown) => tx);
    mocks.getTransaction.mockResolvedValue({ status: "SUCCESS", resultMetaXdr: "result-meta" });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("retries TRY_AGAIN_LATER and succeeds once the node accepts the transaction", async () => {
    mocks.sendTransaction
      .mockResolvedValueOnce({ status: "TRY_AGAIN_LATER" })
      .mockResolvedValueOnce({ status: "PENDING", hash: "retry-success-hash" });

    const submission = submitTransactionWithKeypair(keypair, "donate", []);
    await vi.advanceTimersByTimeAsync(1);
    expect(mocks.sendTransaction).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(SEND_RETRY_DELAY_MS);
    await expect(submission).resolves.toMatchObject({
      status: "SUCCESS",
      hash: "retry-success-hash",
    });
    expect(mocks.sendTransaction).toHaveBeenCalledTimes(2);
    expect(mocks.getTransaction).toHaveBeenCalledWith("retry-success-hash");
  });

  it("throws after exhausting TRY_AGAIN_LATER retries without waiting for the deadline", async () => {
    mocks.sendTransaction.mockResolvedValue({ status: "TRY_AGAIN_LATER" });

    const submission = submitTransactionWithKeypair(keypair, "donate", []);
    const assertion = expect(submission).rejects.toThrow(NETWORK_RETRY_EXHAUSTED_MESSAGE);

    await vi.advanceTimersByTimeAsync(SEND_RETRY_DELAY_MS * (SEND_RETRY_ATTEMPTS + 1));
    await assertion;

    expect(mocks.sendTransaction).toHaveBeenCalledTimes(SEND_RETRY_ATTEMPTS);
    expect(mocks.getTransaction).not.toHaveBeenCalled();
  });

  it("polls by hash when the node reports DUPLICATE", async () => {
    mocks.sendTransaction.mockResolvedValue({ status: "DUPLICATE", hash: "duplicate-hash" });

    const submission = submitTransactionWithKeypair(keypair, "donate", []);
    await vi.advanceTimersByTimeAsync(1);

    await expect(submission).resolves.toMatchObject({
      status: "SUCCESS",
      hash: "duplicate-hash",
    });
    expect(mocks.sendTransaction).toHaveBeenCalledTimes(1);
    expect(mocks.getTransaction).toHaveBeenCalledWith("duplicate-hash");
  });
});
