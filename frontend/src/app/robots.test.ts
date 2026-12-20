import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("robots", () => {
  it("allows the site, disallows /admin and points at the configured sitemap", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://example.test");

    vi.resetModules();
    const { default: robots } = await import("./robots");

    expect(robots()).toEqual({
      rules: {
        userAgent: "*",
        allow: "/",
        disallow: "/admin",
      },
      sitemap: "https://example.test/sitemap.xml",
    });
  });

  it("uses https://stellargive.org when NEXT_PUBLIC_APP_URL is not configured", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);

    vi.resetModules();
    const { default: robots } = await import("./robots");

    expect(robots().sitemap).toBe("https://stellargive.org/sitemap.xml");
    expect(robots().rules).toEqual({
      userAgent: "*",
      allow: "/",
      disallow: "/admin",
    });
  });
});
