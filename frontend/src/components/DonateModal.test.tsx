import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DonateModal } from "./DonateModal";
import type { Campaign } from "@/lib/soroban";

vi.mock("canvas-confetti", () => ({ default: vi.fn() }));
vi.mock("@/lib/soroban", () => ({
  fromStroops: (value: bigint) => (Number(value) / 10_000_000).toString(),
}));
vi.mock("@/hooks/useSoroban", () => ({
  useDonate: () => ({
    isPending: false,
    isSuccess: false,
    mutateAsync: vi.fn(),
  }),
}));

const nativeCampaign = {
  id: 1n,
  creator: "GCREATOR",
  beneficiary: "GBENEFICIARY",
  title: "Native Relief",
  category: "relief",
  target_amount: 100_000_000n,
  raised_amount: 25_000_000n,
  deadline: 2_000_000_000n,
  accepted_token: "CDLZS3ZCDY7SF3SIVR6Y7I6SN636O27T7G5MKSUIU22ZS76E55WJIPZ4",
  status: "Active",
  donorCap: 100,
} as Campaign & { donorCap: number };

describe("DonateModal", () => {
  it("describes the amount input with balance and donor cap hints", async () => {
    render(<DonateModal campaign={nativeCampaign} />);
    await userEvent.click(screen.getByRole("button", { name: "Donate Now" }));

    const amount = screen.getByRole("spinbutton", { name: "Amount" });
    expect(amount).toHaveAttribute("aria-describedby");
    const describedIds =
      amount.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(describedIds).toHaveLength(3);
    expect(screen.getByText(/spendable balance/i)).toBeInTheDocument();
    expect(screen.getByText(/per-donor limit/i)).toBeInTheDocument();
  });

  it("includes the amount error in the description", async () => {
    render(<DonateModal campaign={nativeCampaign} />);
    await userEvent.click(screen.getByRole("button", { name: "Donate Now" }));

    await userEvent.click(
      screen.getByRole("button", { name: "Confirm Donation" }),
    );
    const amount = screen.getByRole("spinbutton", { name: "Amount" });
    expect(amount.getAttribute("aria-describedby")).toMatch(/amount-error$/);
  });
});
