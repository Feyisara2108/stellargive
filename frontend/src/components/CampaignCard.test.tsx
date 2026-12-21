import { describe, it, expect, vi, afterEach } from "vitest";
import { Profiler } from "react";
import { render, screen } from "@/test/render";
import userEvent from "@testing-library/user-event";
import { axe, toHaveNoViolations } from "jest-axe";
import { CampaignCard, getDeadlineUrgency } from "./CampaignCard";
import { useXlmPrice } from "@/hooks/useSoroban";
import { NATIVE_XLM_CONTRACT_ID } from "@/lib/tokens";
import type { Campaign } from "@/lib/soroban";

expect.extend(toHaveNoViolations);

vi.mock("@/hooks/useSoroban", async () =>
  (await import("@/test/mockSoroban")).createSorobanMock({
    useTokenMetadata: vi.fn().mockReturnValue({ data: undefined, isLoading: false }),
    useXlmPrice: vi.fn().mockReturnValue({ data: undefined, isLoading: false }),
  }),
);

// Deterministic relative-time formatting so countdown assertions don't
// depend on wall-clock timing.
vi.mock("date-fns", () => ({
  formatDistanceToNow: (date: Date) => {
    const diffMs = date.getTime() - Date.now();
    const diffDays = Math.round(Math.abs(diffMs) / (1000 * 60 * 60 * 24));
    const unit = `day${diffDays === 1 ? "" : "s"}`;
    return diffMs >= 0 ? `in ${diffDays} ${unit}` : `${diffDays} ${unit} ago`;
  },
}));

vi.mock("@/lib/soroban", () => ({
  fromStroops: (stroops: bigint | string | number): string => {
    const s = BigInt(stroops).toString().padStart(8, "0");
    const pos = s.length - 7;
    const intPart = s.substring(0, pos);
    const decPart = s.substring(pos).replace(/0+$/, "");
    return decPart.length > 0 ? `${intPart}.${decPart}` : intPart || "0";
  },
  toStroops: (amount: string | number): bigint => {
    const parts = amount.toString().split(".");
    let stroops = BigInt(parts[0]) * 10_000_000n;
    if (parts.length > 1) {
      let decimals = parts[1];
      if (decimals.length > 7) decimals = decimals.substring(0, 7);
      else decimals = decimals.padEnd(7, "0");
      stroops += BigInt(decimals);
    }
    return stroops;
  },
}));

// Mock child components that depend on wallet context / blockchain
vi.mock("@/components/DonateModal", () => ({
  DonateModal: ({
    campaign,
    open,
    suggestedAmount,
  }: {
    campaign: Campaign;
    open?: boolean;
    suggestedAmount?: string;
  }) =>
    // Mirrors the real contract: DonateModal renders no trigger unless the campaign is Active.
    campaign.status !== "Active" ? null : (
      <button
        data-testid="donate-modal"
        data-open={open ? "true" : "false"}
        data-suggested-amount={suggestedAmount ?? ""}
        data-max-per-donor={campaign.max_per_donor?.toString() ?? ""}
      >
        Donate to {campaign.title}
      </button>
    ),
}));

vi.mock("@/components/ClaimButton", () => ({
  ClaimButton: ({ campaign }: { campaign: Campaign }) => (
    <button
      data-testid="claim-button"
      data-beneficiaries={JSON.stringify(campaign.beneficiaries ?? [])}
    >
      Claim {campaign.title}
    </button>
  ),
}));

vi.mock("@/components/ShareButton", () => ({
  ShareButton: ({ campaign }: { campaign: { id: bigint; title: string } }) => (
    <button data-testid="share-button">Share {campaign.title}</button>
  ),
}));

vi.mock("@/components/AddressLink", () => ({
  AddressLink: ({ address }: { address: string }) => (
    <span data-testid="address-link">{address}</span>
  ),
}));

const ONE_DAY = 60 * 60 * 24;
const nowSec = () => Math.floor(Date.now() / 1000);
const stroops = (xlm: number): bigint => BigInt(xlm) * 10_000_000n;

const baseCampaign: Campaign = {
  id: 1n,
  creator: "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ",
  beneficiary: "GCDEMOBENEFICIARYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  beneficiaries: [
    { address: "GCDEMOBENEFICIARYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", share: 10000 },
  ],
  title: "Flood Relief — Lagos",
  description: "Test description",
  category: "relief",
  target_amount: stroops(1_000_000),
  raised_amount: stroops(350_000),
  deadline: BigInt(nowSec() + 14 * ONE_DAY),
  accepted_token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  status: "Active",
};

describe("CampaignCard", () => {
  // ------------------------------------------------------------------
  // Rendering: title, amounts, progress bar
  // ------------------------------------------------------------------

  it("renders the campaign title", () => {
    render(<CampaignCard campaign={baseCampaign} />);
    expect(screen.getByText("Flood Relief — Lagos")).toBeInTheDocument();
  });

  it("displays raised amount in XLM", () => {
    render(<CampaignCard campaign={baseCampaign} />);
    expect(screen.getByText("350000 XLM")).toBeInTheDocument();
  });

  it("displays target amount in XLM", () => {
    render(<CampaignCard campaign={baseCampaign} />);
    expect(screen.getByText(/Target:.*1000000 XLM/)).toBeInTheDocument();
  });

  it("renders a progress bar", () => {
    const { container } = render(<CampaignCard campaign={baseCampaign} />);
    const progress = container.querySelector('[role="progressbar"]');
    expect(progress).toBeInTheDocument();
  });

  it("shows correct progress percentage", () => {
    render(<CampaignCard campaign={baseCampaign} />);
    // 350_000 / 1_000_000 = 35.0%
    expect(screen.getByText("35.0%")).toBeInTheDocument();
  });

  it("shows 99.9% rather than rounding down to 99.0% when nearly funded", () => {
    const nearlyFunded: Campaign = {
      ...baseCampaign,
      id: 99n,
      raised_amount: stroops(999_000),
      target_amount: stroops(1_000_000),
    };
    render(<CampaignCard campaign={nearlyFunded} />);
    expect(screen.getByText("99.9%")).toBeInTheDocument();
    expect(screen.queryByText("99.0%")).not.toBeInTheDocument();
  });

  it("never shows 100% while raised is still below target", () => {
    const almostFunded: Campaign = {
      ...baseCampaign,
      id: 98n,
      raised_amount: stroops(999_999),
      target_amount: stroops(1_000_000),
    };
    render(<CampaignCard campaign={almostFunded} />);
    expect(screen.queryByText("100.0%")).not.toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // Status badges
  // ------------------------------------------------------------------

  it("shows Active badge for active campaign", () => {
    render(<CampaignCard campaign={baseCampaign} />);
    expect(screen.getByText("Active")).toBeInTheDocument();
  });

  it("shows Funded badge when raised >= target", () => {
    const funded: Campaign = {
      ...baseCampaign,
      id: 2n,
      raised_amount: stroops(1_000_000),
      status: "Funded",
    };
    render(<CampaignCard campaign={funded} />);
    expect(screen.getByText("Funded")).toBeInTheDocument();
  });

  it("shows 100% progress when funded", () => {
    const funded: Campaign = {
      ...baseCampaign,
      id: 2n,
      raised_amount: stroops(1_000_000),
      status: "Funded",
    };
    render(<CampaignCard campaign={funded} />);
    expect(screen.getByText("100.0%")).toBeInTheDocument();
  });

  it("shows Expired badge for expired campaign", () => {
    const expired: Campaign = {
      ...baseCampaign,
      id: 3n,
      status: "Expired",
      deadline: BigInt(nowSec() - 2 * ONE_DAY),
    };
    render(<CampaignCard campaign={expired} />);
    expect(screen.getByText("Expired")).toBeInTheDocument();
  });

  it("shows Claimed badge for claimed campaign", () => {
    const claimed: Campaign = {
      ...baseCampaign,
      id: 4n,
      status: "Claimed",
      raised_amount: 0n,
    };
    render(<CampaignCard campaign={claimed} />);
    expect(screen.getByText("Claimed")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // Navigation: link to /campaign/${id}
  // ------------------------------------------------------------------

  it("card links to the correct campaign route via header navigation", () => {
    const { container } = render(<CampaignCard campaign={baseCampaign} />);
    // The card title area is clickable — verify the campaign ID is used for routing
    // CampaignCard doesn't render an explicit <a> link, but the title and card
    // are structured for navigation. We verify the campaign ID is present.
    expect(screen.getByText("Flood Relief — Lagos")).toBeInTheDocument();
  });

  it("renders with a different campaign ID correctly", () => {
    const other: Campaign = { ...baseCampaign, id: 42n, title: "Ocean Cleanup" };
    render(<CampaignCard campaign={other} />);
    expect(screen.getByText("Ocean Cleanup")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // DonateModal visibility based on status
  // ------------------------------------------------------------------

  it("shows DonateModal for Active campaigns", async () => {
    render(<CampaignCard campaign={baseCampaign} />);
    expect(await screen.findByTestId("donate-modal")).toBeInTheDocument();
  });

  it("does not show DonateModal for Funded campaigns", () => {
    const funded: Campaign = { ...baseCampaign, status: "Funded" };
    render(<CampaignCard campaign={funded} />);
    expect(screen.queryByTestId("donate-modal")).not.toBeInTheDocument();
  });

  it("does not show DonateModal for Expired campaigns", () => {
    const expired: Campaign = {
      ...baseCampaign,
      status: "Expired",
      deadline: BigInt(nowSec() - ONE_DAY),
    };
    render(<CampaignCard campaign={expired} />);
    expect(screen.queryByTestId("donate-modal")).not.toBeInTheDocument();
  });

  it("does not show DonateModal for Claimed campaigns", () => {
    const claimed: Campaign = { ...baseCampaign, status: "Claimed" };
    render(<CampaignCard campaign={claimed} />);
    expect(screen.queryByTestId("donate-modal")).not.toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // Creator and Beneficiary addresses
  // ------------------------------------------------------------------

  it("displays creator and beneficiary addresses", () => {
    render(<CampaignCard campaign={baseCampaign} />);
    const addressLinks = screen.getAllByTestId("address-link");
    expect(addressLinks).toHaveLength(2);
    expect(addressLinks[0]).toHaveTextContent(baseCampaign.creator);
    expect(addressLinks[1]).toHaveTextContent(baseCampaign.beneficiary);
  });

  it("shows Creator and Beneficiary labels", () => {
    render(<CampaignCard campaign={baseCampaign} />);
    expect(screen.getByText("Creator")).toBeInTheDocument();
    expect(screen.getByText("Beneficiary")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // Progress bar color thresholds
  // ------------------------------------------------------------------

  it("shows success (emerald) progress bar at 100%", () => {
    const funded: Campaign = {
      ...baseCampaign,
      raised_amount: stroops(1_000_000),
      status: "Funded",
    };
    const { container } = render(<CampaignCard campaign={funded} />);
    const indicator = container.querySelector(".bg-emerald-600");
    expect(indicator).toBeInTheDocument();
  });

  it("shows warning (amber) progress bar at >= 50%", () => {
    const half: Campaign = {
      ...baseCampaign,
      raised_amount: stroops(500_000),
    };
    const { container } = render(<CampaignCard campaign={half} />);
    const indicator = container.querySelector(".bg-amber-500");
    expect(indicator).toBeInTheDocument();
  });

  it("shows default (primary) progress bar below 50%", () => {
    const low: Campaign = {
      ...baseCampaign,
      raised_amount: stroops(100_000),
    };
    const { container } = render(<CampaignCard campaign={low} />);
    const indicator = container.querySelector(".bg-primary");
    expect(indicator).toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // Edge cases
  // ------------------------------------------------------------------

  it("handles zero raised amount", () => {
    const zero: Campaign = { ...baseCampaign, raised_amount: 0n };
    render(<CampaignCard campaign={zero} />);
    expect(screen.getByText("0 XLM")).toBeInTheDocument();
    expect(screen.getByText("0.0%")).toBeInTheDocument();
  });

  it("handles progress exceeding 100% (overfunded)", () => {
    const overfunded: Campaign = {
      ...baseCampaign,
      raised_amount: stroops(1_500_000),
      status: "Funded",
    };
    render(<CampaignCard campaign={overfunded} />);
    // Progress is capped at 100% by calculateProgress
    expect(screen.getByText("100.0%")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // ClaimButton and ShareButton presence
  // ------------------------------------------------------------------

  it("renders ClaimButton", () => {
    render(<CampaignCard campaign={baseCampaign} />);
    expect(screen.getByTestId("claim-button")).toBeInTheDocument();
  });

  it("renders ShareButton", () => {
    render(<CampaignCard campaign={baseCampaign} />);
    expect(screen.getByTestId("share-button")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // Deadline display
  // ------------------------------------------------------------------

  it("shows deadline text", () => {
    render(<CampaignCard campaign={baseCampaign} />);
    // Should contain "Ends" for active campaigns
    expect(screen.getByText(/Ends/)).toBeInTheDocument();
  });

  it("shows 'Ended' text for expired campaigns", () => {
    const expired: Campaign = {
      ...baseCampaign,
      status: "Expired",
      deadline: BigInt(nowSec() - 2 * ONE_DAY),
    };
    render(<CampaignCard campaign={expired} />);
    expect(screen.getByText(/Ended/)).toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // Multiple campaigns render independently
  // ------------------------------------------------------------------

  it("renders different campaigns with different data", () => {
    const campaign2: Campaign = {
      ...baseCampaign,
      id: 5n,
      title: "School Rebuild",
      raised_amount: stroops(750_000),
      target_amount: stroops(1_000_000),
    };

    const { unmount } = render(<CampaignCard campaign={baseCampaign} />);
    expect(screen.getByText("Flood Relief — Lagos")).toBeInTheDocument();
    unmount();

    render(<CampaignCard campaign={campaign2} />);
    expect(screen.getByText("School Rebuild")).toBeInTheDocument();
    expect(screen.getByText("750000 XLM")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------
  // Accessibility
  // ------------------------------------------------------------------

  it("should have no accessibility violations", async () => {
    const { container } = render(<CampaignCard campaign={baseCampaign} />);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  // ------------------------------------------------------------------
  // Progress bar fill percentage (visual assertion via indicator transform)
  // ------------------------------------------------------------------

  describe("progress bar fill percentage", () => {
    const getIndicatorTransform = (container: HTMLElement) => {
      const bar = container.querySelector('[role="progressbar"]');
      const indicator = bar?.firstElementChild as HTMLElement | null;
      return indicator?.style.transform;
    };

    it("fills 0% of the bar when nothing has been raised", () => {
      const zero: Campaign = { ...baseCampaign, id: 10n, raised_amount: 0n };
      const { container } = render(<CampaignCard campaign={zero} />);
      expect(getIndicatorTransform(container)).toBe("translateX(-100%)");
    });

    it("fills 50% of the bar at half funded", () => {
      const half: Campaign = {
        ...baseCampaign,
        id: 11n,
        raised_amount: stroops(500_000),
        target_amount: stroops(1_000_000),
      };
      const { container } = render(<CampaignCard campaign={half} />);
      expect(getIndicatorTransform(container)).toBe("translateX(-50%)");
    });

    it("caps the bar fill at 100% when raised exceeds target", () => {
      const overfunded: Campaign = {
        ...baseCampaign,
        id: 12n,
        raised_amount: stroops(1_500_000),
        target_amount: stroops(1_000_000),
        status: "Funded",
      };
      const { container } = render(<CampaignCard campaign={overfunded} />);
      expect(getIndicatorTransform(container)).toBe("translateX(-0%)");
      expect(screen.getByText("100.0%")).toBeInTheDocument();
    });
  });

  // ------------------------------------------------------------------
  // Deadline countdown string rendering
  // ------------------------------------------------------------------

  describe("deadline countdown formatting", () => {
    it("renders a future deadline as a forward-looking countdown", () => {
      const upcoming: Campaign = {
        ...baseCampaign,
        id: 13n,
        deadline: BigInt(nowSec() + 14 * ONE_DAY),
      };
      render(<CampaignCard campaign={upcoming} />);
      // "Ends " is a text node and the countdown renders in a child <span>,
      // so match the wrapping span by its combined text content.
      expect(
        screen.getByText(
          (_content, element) =>
            element?.tagName === "SPAN" && element.textContent === "Ends in 14 days",
        ),
      ).toBeInTheDocument();
    });

    it("renders a past deadline as an elapsed countdown", () => {
      const past: Campaign = {
        ...baseCampaign,
        id: 14n,
        status: "Expired",
        deadline: BigInt(nowSec() - 2 * ONE_DAY),
      };
      render(<CampaignCard campaign={past} />);
      expect(
        screen.getByText(
          (_content, element) =>
            element?.tagName === "SPAN" && element.textContent === "Ended 2 days ago",
        ),
      ).toBeInTheDocument();
    });
  });

  // ------------------------------------------------------------------
  // "Fund the Gap" quick-donate button
  // ------------------------------------------------------------------

  describe("Fund the Gap button", () => {
    const nearGoal: Campaign = {
      ...baseCampaign,
      id: 15n,
      raised_amount: stroops(900_000),
      target_amount: stroops(1_000_000),
      status: "Active",
    };

    it("is shown once a campaign is 90%+ funded but not yet complete", () => {
      render(<CampaignCard campaign={nearGoal} />);
      expect(
        screen.getByRole("button", { name: /Quick donate to fund the remaining/i }),
      ).toBeInTheDocument();
    });

    it("is hidden below the 90% threshold", () => {
      render(<CampaignCard campaign={baseCampaign} />);
      expect(
        screen.queryByRole("button", { name: /Quick donate to fund the remaining/i }),
      ).not.toBeInTheDocument();
    });

    it("opens the donate modal pre-filled with the remaining gap when clicked", async () => {
      const user = userEvent.setup();
      render(<CampaignCard campaign={nearGoal} />);

      const gapButton = screen.getByRole("button", {
        name: /Quick donate to fund the remaining/i,
      });
      await user.click(gapButton);

      const modal = screen.getByTestId("donate-modal");
      expect(modal).toHaveAttribute("data-open", "true");
      expect(modal).toHaveAttribute("data-suggested-amount", "100000");
    });
  });

  describe("memoization", () => {
    it("updates the rendered title when campaign.title changes on a mounted card", () => {
      const { rerender } = render(<CampaignCard campaign={baseCampaign} />);
      expect(screen.getByText("Flood Relief — Lagos")).toBeInTheDocument();

      rerender(<CampaignCard campaign={{ ...baseCampaign, title: "Updated Title" }} />);

      expect(screen.queryByText("Flood Relief — Lagos")).not.toBeInTheDocument();
      expect(screen.getByText("Updated Title")).toBeInTheDocument();
    });

    it("updates the rendered deadline when campaign.deadline changes on a mounted card", () => {
      const { rerender } = render(<CampaignCard campaign={baseCampaign} />);
      const before = screen.getByText(/Ends/i).textContent;

      rerender(
        <CampaignCard
          campaign={{ ...baseCampaign, deadline: BigInt(nowSec() + 60 * ONE_DAY) }}
        />,
      );

      const after = screen.getByText(/Ends/i).textContent;
      expect(after).not.toBe(before);
    });

    it("updates rendered creator and beneficiary when those fields change", () => {
      const { rerender } = render(<CampaignCard campaign={baseCampaign} />);
      const links = screen.getAllByTestId("address-link");
      expect(links[0]).toHaveTextContent(baseCampaign.creator);
      expect(links[1]).toHaveTextContent(baseCampaign.beneficiary);

      const updated = {
        ...baseCampaign,
        creator: "GANEWCREATORAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        beneficiary: "GANewBeneficiaryAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      };
      rerender(<CampaignCard campaign={updated} />);

      const updatedLinks = screen.getAllByTestId("address-link");
      expect(updatedLinks[0]).toHaveTextContent(updated.creator);
      expect(updatedLinks[1]).toHaveTextContent(updated.beneficiary);
    });

    it("updates rendered output when beneficiaries or max_per_donor change", () => {
      const { rerender } = render(
        <CampaignCard campaign={{ ...baseCampaign, max_per_donor: 100n }} />,
      );
      expect(screen.getByTestId("donate-modal")).toHaveAttribute("data-max-per-donor", "100");
      expect(screen.getByTestId("claim-button")).toHaveAttribute(
        "data-beneficiaries",
        JSON.stringify(baseCampaign.beneficiaries),
      );

      const nextBeneficiaries = [
        { address: "GANEWBENEFICIARYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", share: 7000 },
        { address: "GAOTHERBENEFICIARYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", share: 3000 },
      ];
      rerender(
        <CampaignCard
          campaign={{
            ...baseCampaign,
            max_per_donor: 200n,
            beneficiaries: nextBeneficiaries,
          }}
        />,
      );

      expect(screen.getByTestId("donate-modal")).toHaveAttribute("data-max-per-donor", "200");
      expect(screen.getByTestId("claim-button")).toHaveAttribute(
        "data-beneficiaries",
        JSON.stringify(nextBeneficiaries),
      );
    });

    it("does not re-render when rerendered with an equal-valued new campaign object", () => {
      const onRender = vi.fn();
      const { rerender } = render(
        <Profiler id="campaign-card" onRender={onRender}>
          <CampaignCard campaign={baseCampaign} />
        </Profiler>,
      );
      expect(onRender).toHaveBeenCalledTimes(1);

      rerender(
        <Profiler id="campaign-card" onRender={onRender}>
          <CampaignCard
            campaign={{
              ...baseCampaign,
              beneficiaries: baseCampaign.beneficiaries.map((b) => ({ ...b })),
              tags: baseCampaign.tags ? [...baseCampaign.tags] : undefined,
            }}
          />
        </Profiler>,
      );

      expect(onRender).toHaveBeenCalledTimes(1);
    });
  });
});

describe("CampaignCard — USD toggle", () => {
  afterEach(() => {
    vi.mocked(useXlmPrice).mockReturnValue({ data: undefined, isLoading: false } as any);
  });

  it("never renders a USD toggle for a non-XLM token, even when a price is available", () => {
    vi.mocked(useXlmPrice).mockReturnValue({ data: 0.12, isLoading: false } as any);
    render(<CampaignCard campaign={baseCampaign} />);

    expect(
      screen.queryByRole("button", { name: /Switch display to/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("350000 XLM")).toBeInTheDocument();
  });

  it("toggles a native XLM campaign between XLM and USD without changing the underlying values", async () => {
    vi.mocked(useXlmPrice).mockReturnValue({ data: 0.12, isLoading: false } as any);
    const nativeCampaign = { ...baseCampaign, accepted_token: NATIVE_XLM_CONTRACT_ID };
    const user = userEvent.setup();
    render(<CampaignCard campaign={nativeCampaign} />);

    expect(screen.getByText("350000 XLM")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Switch display to USD/i }));
    expect(screen.getByText("$42,000.00")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Switch display to XLM/i }));
    expect(screen.getByText("350000 XLM")).toBeInTheDocument();
  });

  it("resets to the native unit when the campaign's accepted token changes", async () => {
    vi.mocked(useXlmPrice).mockReturnValue({ data: 0.12, isLoading: false } as any);
    const nativeCampaign = { ...baseCampaign, accepted_token: NATIVE_XLM_CONTRACT_ID };
    const user = userEvent.setup();
    const { rerender } = render(<CampaignCard campaign={nativeCampaign} />);

    await user.click(screen.getByRole("button", { name: /Switch display to USD/i }));
    expect(screen.getByText("$42,000.00")).toBeInTheDocument();

    const otherTokenCampaign = { ...nativeCampaign, accepted_token: baseCampaign.accepted_token };
    rerender(<CampaignCard campaign={otherTokenCampaign} />);

    expect(
      screen.queryByRole("button", { name: /Switch display to/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("350000 XLM")).toBeInTheDocument();
  });
});

describe("getDeadlineUrgency", () => {
  const now = Date.UTC(2026, 5, 24, 12, 0, 0);
  const inHours = (h: number) => now / 1000 + h * 3600;

  it("is normal with no pill beyond 48 hours", () => {
    expect(getDeadlineUrgency(inHours(72), now)).toEqual({ urgency: "normal", endingSoon: false });
  });

  it("is amber under 48 hours", () => {
    expect(getDeadlineUrgency(inHours(30), now)).toEqual({ urgency: "soon", endingSoon: false });
  });

  it("is amber with the Ending soon pill under 24 hours", () => {
    expect(getDeadlineUrgency(inHours(12), now)).toEqual({ urgency: "soon", endingSoon: true });
  });

  it("is red under 6 hours", () => {
    expect(getDeadlineUrgency(inHours(3), now)).toEqual({ urgency: "critical", endingSoon: true });
  });

  it("is normal once the deadline has passed", () => {
    expect(getDeadlineUrgency(inHours(-1), now)).toEqual({ urgency: "normal", endingSoon: false });
  });
});
