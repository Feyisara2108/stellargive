import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ActivityFeed } from "./ActivityFeed";
import { makeDonationEvent, makeCreatedEvent, makeClaimedEvent } from "@/test/factories";

vi.mock("@/components/AddressLink", () => ({
  AddressLink: ({ address }: { address: string }) => <span>{address}</span>,
}));

vi.mock("@/components/RelativeTime", () => ({
  RelativeTime: ({ fallback }: { fallback?: string }) => <span>{fallback ?? "recently"}</span>,
}));

const DONOR = "G" + "B".repeat(55);
const BENEFICIARY = "G" + "C".repeat(55);
const TX_HASH = "abcdefghijklmnopqrstuvwxyz0123456789";

describe("ActivityFeed - event labels and bodies", () => {
  it("renders donation, creation, claim and unknown-topic rows in both layouts", () => {
    const events = [
      makeDonationEvent("d1", DONOR, 5_000_000_000n, 3n, 10),
      makeCreatedEvent("c1", { id: 4n, creator: DONOR, target_amount: 2_000_000_000n }, 11),
      makeClaimedEvent(
        "l1",
        { campaign_id: 5n, amount: 1_000_000_000n, beneficiary: BENEFICIARY },
        12,
      ),
      { id: "u1", topic: "unknown-topic", ledger: 13 },
    ] as any[];

    render(<ActivityFeed visible={events} showIndicator={false} />);

    // Labels and bodies appear once in the desktop table and once in the mobile list.
    expect(screen.getAllByText("Donated")).toHaveLength(2);
    const donationAmounts = screen.getAllByText("500 XLM");
    expect(donationAmounts).toHaveLength(2);
    donationAmounts.forEach((amount) =>
      expect(amount.parentElement).toHaveTextContent(/500 XLM\s+donated\s+by/),
    );
    donationAmounts.forEach((amount) =>
      expect(amount.parentElement).toHaveTextContent("Campaign #3"),
    );

    expect(screen.getAllByText("Created")).toHaveLength(2);
    expect(screen.getAllByText(/#4/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("200 XLM")).toHaveLength(2);

    expect(screen.getAllByText("Claimed")).toHaveLength(2);
    const claimAmounts = screen.getAllByText("100 XLM");
    expect(claimAmounts).toHaveLength(2);
    claimAmounts.forEach((amount) =>
      expect(amount.parentElement).toHaveTextContent(/100 XLM\s+claimed/),
    );
    expect(screen.getAllByText(/#5/).length).toBeGreaterThanOrEqual(2);

    expect(screen.getAllByText("unknown-topic").length).toBeGreaterThanOrEqual(2);
  });

  it("shows a raw topic label for an event with no recognised payload", () => {
    render(
      <ActivityFeed
        visible={[{ id: "raw", topic: "refunded", ledger: 1 }] as any[]}
        showIndicator={false}
      />,
    );

    expect(screen.getAllByText("refunded").length).toBeGreaterThanOrEqual(2);
  });
});

describe("ActivityFeed - malformed payloads", () => {
  const payloads = [
    // Missing amount entirely.
    { id: "bad-1", topic: "received", ledger: 10, data: { campaign_id: 1n, donor: DONOR } },
    { ...makeDonationEvent("bad-2", DONOR, 0n, 1n, 10), data: ["array", "data"] },
    // Missing fields / non-numeric amounts.
    { id: "bad-3", topic: "received", ledger: 10, data: { donor: DONOR, amount: "oops" } },
    { id: "bad-4", topic: "created", ledger: 10, data: { id: 2n, target_amount: "oops" } },
    { id: "bad-5", topic: "claimed", ledger: 10 },
  ] as any[];

  it("renders placeholders instead of throwing on short or garbage payloads", () => {
    expect(() => render(<ActivityFeed visible={payloads} showIndicator={false} />)).not.toThrow();

    // Each of the five events is rendered twice (desktop table + mobile list).
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(10);
    expect(screen.queryByText(/NaN XLM/)).not.toBeInTheDocument();
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
  });

  it("uses a ledger placeholder when the ledger is missing", () => {
    render(
      <ActivityFeed
        visible={[{ id: "no-ledger", topic: "received", data: { donor: DONOR } }] as any[]}
        showIndicator={false}
      />,
    );

    expect(screen.getAllByText(/Ledger —/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Ledger undefined/)).not.toBeInTheDocument();
  });
});

describe("ActivityFeed - transaction hashes", () => {
  it("links a valid hash to stellar.expert and shows the truncated value in both layouts", () => {
    const event = { ...makeDonationEvent("tx-1", DONOR, 1_000_000n, 1n, 10), txHash: TX_HASH };

    render(<ActivityFeed visible={[event] as any[]} showIndicator={false} />);

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${TX_HASH}`);
      expect(link).toHaveTextContent("abcdefgh...6789");
    }
  });

  it("renders N/A and no link when the hash is missing or too short", () => {
    render(
      <ActivityFeed
        visible={
          [
            { id: "no-hash", topic: "received", ledger: 10 },
            { id: "short-hash", topic: "received", ledger: 11, txHash: "short" },
          ] as any[]
        }
        showIndicator={false}
      />,
    );

    expect(screen.getAllByText("N/A")).toHaveLength(4);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("ActivityFeed - new activity indicator", () => {
  it("shows the indicator in both layouts when requested", () => {
    render(
      <ActivityFeed
        visible={[{ id: "new", topic: "received", ledger: 10 }] as any[]}
        showIndicator
      />,
    );

    expect(screen.getAllByText("New activity")).toHaveLength(2);
  });
});
