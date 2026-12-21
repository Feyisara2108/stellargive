import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ClaimButton } from "./ClaimButton";
import type { Campaign } from "@/lib/soroban";

// Prevent module-level `new rpc.Server(...)` from throwing in tests
vi.mock("@stellar/stellar-sdk", async (importActual) => {
  const actual = await importActual<typeof import("@stellar/stellar-sdk")>();
  return {
    ...actual,
    rpc: {
      ...actual.rpc,
      Server: vi.fn(function () {
        return {};
      }),
    },
  };
});

vi.mock("@/lib/soroban", () => ({
  MAX_SIMULATION_FEE_STROOPS: 10_000_000,
}));

vi.mock("@/hooks/useSoroban", async () =>
  (await import("@/test/mockSoroban")).createSorobanMock({
    useClaimFunds: vi.fn(),
  }),
);

vi.mock("@/lib/WalletProvider", () => ({
  useWallet: vi.fn(),
}));

const confettiMock = vi.hoisted(() => vi.fn());
vi.mock("canvas-confetti", () => ({ default: confettiMock }));

import { useClaimFunds } from "@/hooks/useSoroban";
import { useWallet } from "@/lib/WalletProvider";

const CREATOR = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
const BENEFICIARY = "GCDEMOBENEFICIARYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const STRANGER = "GCSTRANGERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

const baseCampaign: Campaign = {
  id: 1n,
  creator: CREATOR,
  beneficiary: BENEFICIARY,
  beneficiaries: [{ address: BENEFICIARY, share: 10000 }],
  title: "Test Campaign",
  description: "Test description",
  category: "relief",
  target_amount: 1_000_000_000n,
  raised_amount: 500_000_000n,
  deadline: BigInt(Math.floor(Date.now() / 1000) + 86400),
  accepted_token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  status: "Funded",
};

type MockClaimReturn = {
  mutateAsync: ReturnType<typeof vi.fn>;
  isPending: boolean;
  isSuccess: boolean;
};

const mockClaim = (overrides: Partial<MockClaimReturn> = {}): MockClaimReturn => ({
  mutateAsync: vi.fn().mockResolvedValue({}),
  isPending: false,
  isSuccess: false,
  ...overrides,
});

beforeEach(() => {
  // Default to the beneficiary: only the beneficiary sees the interactive
  // claim button. Creators get a disabled "only the beneficiary can claim"
  // variant, so creator-specific tests set the wallet explicitly.
  vi.mocked(useWallet).mockReturnValue({ address: BENEFICIARY } as any);
  vi.mocked(useClaimFunds).mockReturnValue(mockClaim() as any);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ClaimButton — visibility", () => {
  it("renders 'Claim Funds' button for the campaign creator", () => {
    vi.mocked(useWallet).mockReturnValue({ address: CREATOR } as any);
    render(<ClaimButton campaign={baseCampaign} />);
    expect(screen.getByRole("button", { name: /Claim Funds/i })).toBeInTheDocument();
  });

  it("renders 'Claim Funds' button for the campaign beneficiary", () => {
    vi.mocked(useWallet).mockReturnValue({ address: BENEFICIARY } as any);
    render(<ClaimButton campaign={baseCampaign} />);
    expect(screen.getByRole("button", { name: /Claim Funds/i })).toBeInTheDocument();
  });

  it("renders nothing for a wallet that is neither creator nor beneficiary", () => {
    vi.mocked(useWallet).mockReturnValue({ address: STRANGER } as any);
    const { container } = render(<ClaimButton campaign={baseCampaign} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when wallet is not connected (address is null)", () => {
    vi.mocked(useWallet).mockReturnValue({ address: null } as any);
    const { container } = render(<ClaimButton campaign={baseCampaign} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("ClaimButton — tooltip rendering", () => {
  it("shows the disabled-reason tooltip on hover for an Active campaign", async () => {
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Active" }} />);

    const button = screen.getByRole("button", { name: /Claim Funds/i });
    fireEvent.mouseEnter(button.parentElement as HTMLElement);

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      /Campaign must be fully funded or expired before claiming/i,
    );
  });

  it("shows the 'nothing to claim' tooltip when raised_amount is 0", async () => {
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Funded", raised_amount: 0n }} />);

    const button = screen.getByRole("button", { name: /Claim Funds/i });
    fireEvent.mouseEnter(button.parentElement as HTMLElement);

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      /Nothing to claim — no funds have been raised/i,
    );
  });

  it("shows the 'already claimed' tooltip for a Claimed campaign", async () => {
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Claimed" }} />);

    const button = screen.getByRole("button", { name: /Claimed/i });
    fireEvent.mouseEnter(button.parentElement as HTMLElement);

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      /Funds have already been claimed/i,
    );
  });

  it("opens the tooltip when the focusable wrapper receives keyboard focus", async () => {
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Active" }} />);
    const anchor = screen
      .getByRole("button", { name: /Claim Funds/i })
      .closest("[tabindex]") as HTMLElement;
    expect(anchor).toHaveAttribute("tabindex", "0");
    fireEvent.focus(anchor);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/must be fully funded/i);
  });

  it("describes the wrapper with an always-present hidden reason (no tooltip open)", () => {
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Active" }} />);
    const anchor = screen
      .getByRole("button", { name: /Claim Funds/i })
      .closest("[tabindex]") as HTMLElement;
    const reason = document.getElementById(anchor.getAttribute("aria-describedby")!);
    expect(reason).toHaveTextContent(/must be fully funded or expired/i);
    expect(reason).toHaveClass("sr-only");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("does not nest buttons in the Claimed and creator-only branches", () => {
    const { unmount } = render(<ClaimButton campaign={{ ...baseCampaign, status: "Claimed" }} />);
    expect(document.querySelector("button button")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    unmount();

    vi.mocked(useWallet).mockReturnValue({ address: CREATOR } as any);
    render(<ClaimButton campaign={baseCampaign} />);
    expect(document.querySelector("button button")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("uses an accessible green pair for the Claimed label", () => {
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Claimed" }} />);
    const button = screen.getByRole("button", { name: /Claimed/i });
    expect(button.className).toContain("text-green-700");
    expect(button.className).toContain("dark:text-green-400");
  });

  it("gives each card its own reason id", () => {
    render(
      <>
        <ClaimButton campaign={{ ...baseCampaign, id: 1n, status: "Active" }} />
        <ClaimButton campaign={{ ...baseCampaign, id: 2n, status: "Active" }} />
      </>,
    );
    const ids = screen
      .getAllByRole("button", { name: /Claim Funds/i })
      .map((b) => (b.closest("[tabindex]") as HTMLElement).getAttribute("aria-describedby"));
    expect(new Set(ids).size).toBe(2);
  });

  it("renders no tooltip content when the button is enabled", () => {
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Funded" }} />);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });
});

describe("ClaimButton — canClaim logic", () => {
  it("enables the button for a Funded campaign with raised_amount > 0", () => {
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Funded" }} />);
    expect(screen.getByRole("button", { name: /Claim Funds/i })).not.toBeDisabled();
  });

  it("enables the button for an Expired campaign with raised_amount > 0", () => {
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Expired" }} />);
    expect(screen.getByRole("button", { name: /Claim Funds/i })).not.toBeDisabled();
  });

  it("disables the button for an Active campaign (not yet claimable)", () => {
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Active" }} />);
    expect(screen.getByRole("button", { name: /Claim Funds/i })).toBeDisabled();
  });

  it("disables the button when raised_amount is 0 even if status is Funded", () => {
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Funded", raised_amount: 0n }} />);
    expect(screen.getByRole("button", { name: /Claim Funds/i })).toBeDisabled();
  });
});

describe("ClaimButton — pending state", () => {
  it("disables the button while the claim mutation is pending", () => {
    vi.mocked(useClaimFunds).mockReturnValue(mockClaim({ isPending: true }) as any);
    render(<ClaimButton campaign={baseCampaign} />);
    expect(screen.getByRole("button", { name: /Claim Funds/i })).toBeDisabled();
  });

  it("shows a spinner icon while pending", () => {
    vi.mocked(useClaimFunds).mockReturnValue(mockClaim({ isPending: true }) as any);
    const { container } = render(<ClaimButton campaign={baseCampaign} />);
    expect(container.querySelector(".animate-spin")).toBeInTheDocument();
  });

  it("hides the spinner when not pending", () => {
    vi.mocked(useClaimFunds).mockReturnValue(mockClaim({ isPending: false }) as any);
    const { container } = render(<ClaimButton campaign={baseCampaign} />);
    expect(container.querySelector(".animate-spin")).not.toBeInTheDocument();
  });
});

describe("ClaimButton — mutation success flag", () => {
  it("replaces the button with a claimed indicator once the mutation reports isSuccess", () => {
    vi.mocked(useClaimFunds).mockReturnValue(mockClaim({ isSuccess: true }) as any);
    render(<ClaimButton campaign={baseCampaign} />);

    expect(screen.getByRole("status")).toHaveTextContent(/Claimed/);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("ClaimButton — success path", () => {
  it("calls mutateAsync with the campaign id on click", async () => {
    const mutateAsync = vi.fn().mockResolvedValue({});
    vi.mocked(useClaimFunds).mockReturnValue(mockClaim({ mutateAsync }) as any);

    render(<ClaimButton campaign={baseCampaign} />);
    fireEvent.click(screen.getByRole("button", { name: /Claim Funds/i }));

    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith(baseCampaign.id);
    });
  });

  it("double-claim is prevented: Claimed status renders a locked disabled button", () => {
    // After a successful claim, the campaign status transitions to "Claimed",
    // rendering a ghost disabled button that prevents re-clicking.
    render(<ClaimButton campaign={{ ...baseCampaign, status: "Claimed" }} />);
    const claimedBtn = screen.getByRole("button", { name: /Claimed/i });
    expect(claimedBtn).toBeInTheDocument();
    expect(claimedBtn).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Claim Funds/i })).not.toBeInTheDocument();
  });
});

describe("ClaimButton — celebration and receipt", () => {
  const HASH = "abc123def456abc123def456abc123def456abc123def456abc123def456abcd";

  it("fires confetti, shows a Stellar Expert receipt link and a permanent claimed state", async () => {
    confettiMock.mockClear();
    const mutateAsync = vi.fn().mockResolvedValue({ hash: HASH });
    vi.mocked(useClaimFunds).mockReturnValue(mockClaim({ mutateAsync }) as any);

    render(<ClaimButton campaign={baseCampaign} />);
    fireEvent.click(screen.getByRole("button", { name: /Claim Funds/i }));

    const link = await screen.findByRole("link", { name: /View receipt on Stellar Expert/i });
    expect(link).toHaveAttribute("href", expect.stringContaining(`/tx/${HASH}`));
    expect(link).toHaveAttribute("href", expect.stringContaining("stellar.expert"));
    expect(screen.getByRole("status")).toHaveTextContent(/Claimed/);
    expect(screen.queryByRole("button", { name: /Claim Funds/i })).not.toBeInTheDocument();
    await waitFor(() => expect(confettiMock).toHaveBeenCalled());
  });

  it("skips confetti when the user prefers reduced motion", async () => {
    confettiMock.mockClear();
    const original = window.matchMedia;
    window.matchMedia = ((q: string) => ({
      matches: true,
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
      onchange: null,
    })) as any;
    try {
      const mutateAsync = vi.fn().mockResolvedValue({ hash: HASH });
      vi.mocked(useClaimFunds).mockReturnValue(mockClaim({ mutateAsync }) as any);

      render(<ClaimButton campaign={baseCampaign} />);
      fireEvent.click(screen.getByRole("button", { name: /Claim Funds/i }));
      await screen.findByRole("status");
      expect(confettiMock).not.toHaveBeenCalled();
    } finally {
      window.matchMedia = original;
    }
  });
});

describe("ClaimButton — error path", () => {
  it("logs the error via console.error when mutateAsync rejects", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const mutateAsync = vi.fn().mockRejectedValue(new Error("claim failed"));
    vi.mocked(useClaimFunds).mockReturnValue(mockClaim({ mutateAsync }) as any);

    render(<ClaimButton campaign={baseCampaign} />);
    fireEvent.click(screen.getByRole("button", { name: /Claim Funds/i }));

    await waitFor(() => {
      expect(consoleSpy).toHaveBeenCalled();
    });
    expect(consoleSpy).toHaveBeenCalledWith(expect.anything());
  });
});
