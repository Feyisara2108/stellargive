import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const loggerMocks = vi.hoisted(() => ({ error: vi.fn() }));

vi.mock("./logger", () => ({
  logger: { error: loggerMocks.error, debug: vi.fn(), warn: vi.fn() },
}));

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("NEXT_PUBLIC_CONTRACT_ID", undefined);
  vi.stubEnv("NEXT_PUBLIC_SOROBAN_RPC_URL", undefined);
  loggerMocks.error.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function loadConfig() {
  return import("./config");
}

describe("Soroban deployment configuration", () => {
  it("uses a valid configured contract id and RPC URL", async () => {
    const contractId = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
    vi.stubEnv("NEXT_PUBLIC_CONTRACT_ID", contractId);
    vi.stubEnv("NEXT_PUBLIC_SOROBAN_RPC_URL", "https://soroban-testnet.stellar.org");

    await expect(loadConfig()).resolves.toMatchObject({
      CONTRACT_ID: contractId,
      RPC_URL: "https://soroban-testnet.stellar.org",
    });
    expect(loggerMocks.error).not.toHaveBeenCalled();
  });

  it("logs missing contract ID and RPC URL in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    await loadConfig();

    expect(loggerMocks.error).toHaveBeenCalledWith(
      expect.stringContaining("NEXT_PUBLIC_CONTRACT_ID"),
    );
    expect(loggerMocks.error).toHaveBeenCalledWith(
      expect.stringContaining("NEXT_PUBLIC_SOROBAN_RPC_URL"),
    );
  });

  it("logs an invalid contract ID in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_CONTRACT_ID", "not-a-contract");
    vi.stubEnv("NEXT_PUBLIC_SOROBAN_RPC_URL", "https://soroban-testnet.stellar.org");

    await loadConfig();

    expect(loggerMocks.error).toHaveBeenCalledWith(
      expect.stringContaining("NEXT_PUBLIC_CONTRACT_ID"),
    );
    expect(loggerMocks.error).not.toHaveBeenCalledWith(
      expect.stringContaining("NEXT_PUBLIC_SOROBAN_RPC_URL"),
    );
  });

  it("logs an invalid RPC URL in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv(
      "NEXT_PUBLIC_CONTRACT_ID",
      "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    );
    vi.stubEnv("NEXT_PUBLIC_SOROBAN_RPC_URL", "not-a-url");

    await loadConfig();

    expect(loggerMocks.error).toHaveBeenCalledWith(
      expect.stringContaining("NEXT_PUBLIC_SOROBAN_RPC_URL"),
    );
    expect(loggerMocks.error).not.toHaveBeenCalledWith(
      expect.stringContaining("NEXT_PUBLIC_CONTRACT_ID"),
    );
  });

  it("does not log missing defaults in development or tests", async () => {
    await expect(loadConfig()).resolves.toMatchObject({
      CONTRACT_ID: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
      RPC_URL: "http://localhost:8000/rpc",
    });
    expect(loggerMocks.error).not.toHaveBeenCalled();
  });
});
