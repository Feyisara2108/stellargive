import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import ActivityPage from "./page";
import { makeDonationEvent } from "@/test/factories";

const replaceMock = vi.fn();
let currentParams = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
  useSearchParams: () => currentParams,
}));

vi.mock("@/hooks/useSoroban", async () =>
  (await import("@/test/mockSoroban")).createSorobanMock({
    useEvents: vi.fn(() => ({ data: [], isLoading: false, isError: false })),
  }),
);

vi.mock("@/components/Navbar", () => ({ Navbar: () => <div /> }));
vi.mock("@/components/AddressLink", () => ({
  AddressLink: ({ address }: { address: string }) => <span>{address}</span>,
}));
vi.mock("./ActivityFeed", () => ({
  ActivityFeed: ({ visible }: { visible: Array<{ id: string; data?: { amount?: bigint } }> }) => (
    <div>
      {visible.map((event) => (
        <span key={event.id}>
          {event.data?.amount
            ? `${event.data.amount / 10_000_000n}.${(event.data.amount % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "")} XLM`
            : ""}
        </span>
      ))}
    </div>
  ),
}));

import { useEvents } from "@/hooks/useSoroban";

const DONOR = "G" + "B".repeat(55);
const OTHER = "G" + "C".repeat(55);

beforeEach(() => {
  replaceMock.mockReset();
  currentParams = new URLSearchParams();
});

describe("ActivityPage - search filtering", () => {
  it("filters the activity list when a donor address is typed", async () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [
        makeDonationEvent("s1", DONOR, 1_000_000n, 3n, 30),
        makeDonationEvent("s2", OTHER, 2_000_000n, 3n, 31),
      ],
      isLoading: false,
      isError: false,
    } as any);

    render(<ActivityPage />);

    await waitFor(() => {
      expect(screen.getAllByText("0.1 XLM").length).toBeGreaterThanOrEqual(1);
    });

    const searchInput = screen.getByPlaceholderText(/Search by donor address/i);
    fireEvent.change(searchInput, { target: { value: DONOR } });

    await waitFor(
      () => {
        expect(screen.queryByText("0.2 XLM")).not.toBeInTheDocument();
        expect(screen.getAllByText("0.1 XLM").length).toBeGreaterThanOrEqual(1);
      },
      { timeout: 1000 },
    );
  });

  it("filters the activity list when a campaign id is typed", async () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [
        makeDonationEvent("c1", DONOR, 1_000_000n, 3n, 40),
        makeDonationEvent("c2", DONOR, 2_000_000n, 9n, 41),
      ],
      isLoading: false,
      isError: false,
    } as any);

    render(<ActivityPage />);

    await waitFor(() => {
      expect(screen.getAllByText("0.1 XLM").length).toBeGreaterThanOrEqual(1);
    });

    const searchInput = screen.getByPlaceholderText(/Search by donor address/i);
    fireEvent.change(searchInput, { target: { value: "9" } });

    await waitFor(
      () => {
        expect(screen.queryByText("0.1 XLM")).not.toBeInTheDocument();
        expect(screen.getAllByText("0.2 XLM").length).toBeGreaterThanOrEqual(1);
      },
      { timeout: 1000 },
    );
  });

  it("shows a helpful empty state with a clear action when nothing matches", async () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [makeDonationEvent("e6", DONOR, 1_000_000n, 3n, 50)],
      isLoading: false,
      isError: false,
    } as any);

    render(<ActivityPage />);

    await waitFor(() => {
      expect(screen.getAllByText("0.1 XLM").length).toBeGreaterThanOrEqual(1);
    });

    const searchInput = screen.getByPlaceholderText(/Search by donor address/i);
    fireEvent.change(searchInput, { target: { value: "nonexistent" } });

    await waitFor(
      () => {
        expect(screen.getByText(/No activity matches your search/i)).toBeInTheDocument();
      },
      { timeout: 1000 },
    );

    fireEvent.click(screen.getByRole("button", { name: /Clear search input/i }));

    await waitFor(() => {
      expect(screen.getAllByText("0.1 XLM").length).toBeGreaterThanOrEqual(1);
    });
  });

  it("syncs the search term to the ?search= URL parameter", async () => {
    vi.mocked(useEvents).mockReturnValue({
      data: [makeDonationEvent("e7", DONOR, 1_000_000n, 3n, 60)],
      isLoading: false,
      isError: false,
    } as any);

    render(<ActivityPage />);

    await waitFor(() => {
      expect(screen.getAllByText("0.1 XLM").length).toBeGreaterThanOrEqual(1);
    });

    const searchInput = screen.getByPlaceholderText(/Search by donor address/i);
    fireEvent.change(searchInput, { target: { value: DONOR } });

    await waitFor(
      () => {
        expect(replaceMock).toHaveBeenCalledWith(
          expect.stringContaining("search="),
          expect.objectContaining({ scroll: false }),
        );
      },
      { timeout: 1000 },
    );
  });

  it("hydrates the search term from ?search= on mount", async () => {
    currentParams = new URLSearchParams("search=abc123");
    vi.mocked(useEvents).mockReturnValue({
      data: [makeDonationEvent("e8", DONOR, 1_000_000n, 3n, 70)],
      isLoading: false,
      isError: false,
    } as any);

    render(<ActivityPage />);

    await waitFor(() => {
      const input = screen.getByPlaceholderText(/Search by donor address/i) as HTMLInputElement;
      expect(input.value).toBe("abc123");
    });
  });
});

describe("ActivityPage - landmark structure", () => {
  it("renders no main landmark of its own, leaving layout.tsx as the only one", () => {
    render(<ActivityPage />);
    expect(screen.queryAllByRole("main")).toHaveLength(0);
  });
});
