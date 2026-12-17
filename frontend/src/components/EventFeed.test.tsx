import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { EventFeed } from "./EventFeed";

vi.mock("@/hooks/useSoroban", async () =>
  (await import("@/test/mockSoroban")).createSorobanMock({
    useEvents: vi.fn(),
  }),
);

vi.mock("@/lib/soroban", () => ({
  fromStroops: (stroops: bigint | string | number): string => {
    return (BigInt(stroops) / 10_000_000n).toString();
  },
}));

vi.mock("@/lib/utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/utils")>()),
  getStellarExpertTxUrl: (txHash: string) => `https://explorer.example/tx/${txHash}`,
}));

vi.mock("sonner", () => ({
  toast: { info: vi.fn() },
}));

import { useEvents } from "@/hooks/useSoroban";

import { makeClaimedEvent, makeCreatedEvent, makeDonationEvent } from "@/test/factories";

beforeEach(() => {
  vi.mocked(useEvents).mockReset();
});

describe("EventFeed — loading state", () => {
  it("renders skeleton placeholders while events are loading", () => {
    vi.mocked(useEvents).mockReturnValue({ data: undefined, isLoading: true } as any);
    const { container } = render(<EventFeed />);
    // Skeleton uses the `animate-pulse` utility; presence of any node with it
    // is sufficient evidence we rendered placeholder bars rather than a spinner.
    expect(container.querySelector(".animate-pulse")).toBeInTheDocument();
  });

  it("renders the card heading and an aria-busy region in the loading state", () => {
    vi.mocked(useEvents).mockReturnValue({ data: undefined, isLoading: true } as any);
    render(<EventFeed />);
    expect(screen.getByText(/Recent Activity/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Loading recent activity/i)).toHaveAttribute("aria-busy", "true");
  });

  it("does not render the empty-state copy in the loading state", () => {
    vi.mocked(useEvents).mockReturnValue({ data: undefined, isLoading: true } as any);
    render(<EventFeed />);
    expect(screen.queryByText(/No activity yet/i)).not.toBeInTheDocument();
  });
});

describe("EventFeed — empty state", () => {
  it("shows 'No activity yet' when events array is empty", () => {
    vi.mocked(useEvents).mockReturnValue({ data: [], isLoading: false } as any);
    render(<EventFeed />);
    expect(screen.getByText(/No activity yet/i)).toBeInTheDocument();
  });

  it("shows 'No activity yet' when events data is undefined", () => {
    vi.mocked(useEvents).mockReturnValue({ data: undefined, isLoading: false } as any);
    render(<EventFeed />);
    expect(screen.getByText(/No activity yet/i)).toBeInTheDocument();
  });

  it("renders the card heading in the empty state", () => {
    vi.mocked(useEvents).mockReturnValue({ data: [], isLoading: false } as any);
    render(<EventFeed />);
    expect(screen.getByText(/Recent Activity/i)).toBeInTheDocument();
  });

  it("announces the empty state via aria-live=polite for screen readers", () => {
    vi.mocked(useEvents).mockReturnValue({ data: [], isLoading: false } as any);
    render(<EventFeed />);
    // The feed also has an sr-only announcer for new events (#833); target the empty state.
    const status = screen.getByText(/No activity yet/i).closest('[role="status"]');
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent(/New donations, campaigns, and claims/i);
  });
});

describe("EventFeed — error state", () => {
  it("shows an alert with a Retry button instead of the empty state when the request fails", () => {
    vi.mocked(useEvents).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    } as any);
    render(<EventFeed />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Unable to load recent activity/i);
    expect(screen.getByRole("button", { name: /Retry/i })).toBeInTheDocument();
    // The alert text also says "recent activity", so match the card heading.
    expect(screen.getByRole("heading", { name: /Recent Activity/i })).toBeInTheDocument();
    expect(screen.queryByText(/No activity yet/i)).not.toBeInTheDocument();
  });

  it("calls refetch when Retry is clicked", () => {
    const refetch = vi.fn();
    vi.mocked(useEvents).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch,
    } as any);
    render(<EventFeed />);
    fireEvent.click(screen.getByRole("button", { name: /Retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("keeps showing stale events with an inline notice when a refetch fails", () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [makeDonationEvent("0-1", "GABC", 10_000_000n, 1n)],
      isLoading: false,
      isError: true,
      refetch: vi.fn(),
    } as any);
    render(<EventFeed />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Couldn.t refresh activity/i);
    expect(screen.getAllByText(/donated to/i)[0]).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Retry/i })).not.toBeInTheDocument();
  });

  it("does not render an alert when the request succeeds", () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [makeDonationEvent("0-1", "GABC", 10_000_000n, 1n)],
      isLoading: false,
      isError: false,
    } as any);
    render(<EventFeed />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("EventFeed — populated state", () => {
  it("renders a 'received' donation event with amount and campaign id", () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [makeDonationEvent("0-1", "GABC", 10_000_000n, 1n)],
      isLoading: false,
    } as any);
    render(<EventFeed />);
    // "1 XLM donated to Campaign #1"
    expect(screen.getAllByText(/donated to/i)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/1 XLM/)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/Campaign #1/)[0]).toBeInTheDocument();
  });

  it("renders a 'created' campaign event with target amount", () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [makeCreatedEvent("0-2", { id: 2n, target_amount: 100_000_000n })],
      isLoading: false,
    } as any);
    render(<EventFeed />);
    // "New campaign created with a target of 10 XLM"
    expect(screen.getAllByText(/New campaign created/i)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/10 XLM/)[0]).toBeInTheDocument();
  });

  it("renders a 'claimed' event with claimed amount", () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [makeClaimedEvent("0-3", { campaign_id: 3n, amount: 50_000_000n })],
      isLoading: false,
    } as any);
    render(<EventFeed />);
    // "5 XLM claimed by beneficiary"
    expect(screen.getAllByText(/claimed by/i)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/5 XLM/)[0]).toBeInTheDocument();
  });

  it("renders the ledger number for each event", () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [makeDonationEvent("0-1", "GABC", 10_000_000n, 1n, 123456)],
      isLoading: false,
    } as any);
    render(<EventFeed />);
    expect(screen.getAllByText(/Ledger 123456/i)[0]).toBeInTheDocument();
  });

  it("renders multiple events without deduplication", () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [
        makeDonationEvent("0-1", "GABC", 10_000_000n),
        makeCreatedEvent("0-2", { id: 2n, target_amount: 100_000_000n }),
        makeClaimedEvent("0-3", { campaign_id: 3n, amount: 50_000_000n }),
      ],
      isLoading: false,
    } as any);
    render(<EventFeed />);
    expect(screen.getAllByText(/donated to/i)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/New campaign created/i)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/claimed by/i)[0]).toBeInTheDocument();
  });

  it("does not show the empty-state message when events are present", () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [makeDonationEvent("0-1", "GABC", 10_000_000n)],
      isLoading: false,
    } as any);
    render(<EventFeed />);
    expect(screen.queryByText(/No activity yet/i)).not.toBeInTheDocument();
  });
});

describe("EventFeed — transaction links", () => {
  const TX_HASH = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";

  function renderWithTx() {
    const event = { ...makeDonationEvent("0-1", "GABC", 10_000_000n, 1n), txHash: TX_HASH };
    vi.mocked(useEvents).mockReturnValue({ data: [event], isLoading: false } as any);
    return render(<EventFeed />);
  }

  it("builds both the desktop and mobile links from getStellarExpertTxUrl", () => {
    const { container } = renderWithTx();
    const links = container.querySelectorAll(`a[href$="/tx/${TX_HASH}"]`);
    expect(links).toHaveLength(2);
    links.forEach((link) => {
      expect(link).toHaveAttribute("href", `https://explorer.example/tx/${TX_HASH}`);
    });
  });

  it("never hard-codes the testnet explorer", () => {
    const { container } = renderWithTx();
    expect(container.querySelector('a[href*="explorer/testnet"]')).not.toBeInTheDocument();
  });

  it("opens in a new tab safely and announces it to screen readers", () => {
    const { container } = renderWithTx();
    const links = container.querySelectorAll(`a[href$="/tx/${TX_HASH}"]`);
    links.forEach((link) => {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link).toHaveTextContent(/\(opens in a new tab\)/i);
    });
  });
});

describe("EventFeed — icons and legend", () => {
  it("renders a distinct icon accent and text label per event type", () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [
        makeDonationEvent("0-1", "GABC", 10_000_000n),
        makeCreatedEvent("0-2", { id: 1n, target_amount: 10_000_000n }),
        makeClaimedEvent("0-3", { campaign_id: 1n, amount: 10_000_000n }),
      ],
      isLoading: false,
    } as any);
    const { container } = render(<EventFeed />);
    for (const topic of ["received", "created", "claimed"]) {
      expect(container.querySelector(`[data-event-type="${topic}"]`)).toBeInTheDocument();
    }
    expect(screen.getAllByText("Donation").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Created").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Claimed").length).toBeGreaterThan(0);
  });

  it("has a collapsible legend documenting each event type", () => {
    vi.mocked(useEvents).mockReturnValue({ data: [], isLoading: false } as any);
    render(<EventFeed />);
    const toggle = screen.getByRole("button", { name: /Legend/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/A donor contributed funds/i)).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/A donor contributed funds/i)).toBeInTheDocument();
    expect(screen.getByText(/A new campaign was launched/i)).toBeInTheDocument();
    expect(screen.getByText(/beneficiary claimed the raised funds/i)).toBeInTheDocument();
  });
});
