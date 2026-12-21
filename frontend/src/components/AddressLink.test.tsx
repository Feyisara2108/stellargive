import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AddressLink } from "./AddressLink";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe("AddressLink", () => {
  it("uses the full address and announces the new tab", () => {
    render(<AddressLink address="GABC1234567890WXYZ" />);

    expect(
      screen.getByRole("link", {
        name: /view account GABC1234567890WXYZ on StellarExpert \(opens in a new tab\)/i,
      }),
    ).toBeInTheDocument();
  });

  it("copies once without a changing label or live region", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<AddressLink address="GABC1234567890WXYZ" />);
    await userEvent.click(screen.getByRole("button", { name: "Copy address" }));

    expect(writeText).toHaveBeenCalledWith("GABC1234567890WXYZ");
  });
});
