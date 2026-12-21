import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { captureUnexpectedErrorMock } = vi.hoisted(() => ({
  captureUnexpectedErrorMock: vi.fn(),
}));

vi.mock("@/lib/sentry", () => ({
  captureUnexpectedError: captureUnexpectedErrorMock,
}));

describe("logger", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;
  let debugSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    captureUnexpectedErrorMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  const loadLogger = async () => {
    vi.resetModules();
    const { logger } = await import("./logger");
    return logger;
  };

  describe("logger.error", () => {
    it("forwards an Error passed directly and keeps only stringified details", async () => {
      vi.stubEnv("NODE_ENV", "test");
      const logger = await loadLogger();

      const error = new Error("x");
      logger.error(error, "context", 123);

      expect(captureUnexpectedErrorMock).toHaveBeenCalledWith(error, {
        message: undefined,
        details: ["context", "123"],
      });
    });

    it("uses an Error found in later arguments with the string message", async () => {
      const logger = await loadLogger();

      const error = new Error("nested");
      logger.error("msg", "before", error, { extra: true });

      expect(captureUnexpectedErrorMock).toHaveBeenCalledWith(error, {
        message: "msg",
        details: ["before", "[object Object]"],
      });
    });

    it("creates an Error from a string message", async () => {
      const logger = await loadLogger();

      logger.error("msg");

      const [error, context] = captureUnexpectedErrorMock.mock.calls[0];
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe("msg");
      expect(context).toEqual({ message: "msg", details: [] });
    });

    it("falls back to Unknown error for undefined messages", async () => {
      const logger = await loadLogger();

      logger.error(undefined);

      const [error, context] = captureUnexpectedErrorMock.mock.calls[0];
      expect((error as Error).message).toBe("Unknown error");
      expect(context).toEqual({ message: undefined, details: [] });
    });
  });

  it("writes to the console outside production", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const logger = await loadLogger();

    logger.debug("debug");
    logger.warn("warn");
    logger.error("error");

    expect(debugSpy).toHaveBeenCalledWith("debug");
    expect(warnSpy).toHaveBeenCalledWith("warn");
    expect(errorSpy).toHaveBeenCalledWith("error");
  });

  it("stays silent in production while still reporting errors", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const logger = await loadLogger();

    logger.debug("debug");
    logger.warn("warn");
    logger.error("error");

    expect(debugSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(captureUnexpectedErrorMock).toHaveBeenCalledTimes(1);
  });
});
