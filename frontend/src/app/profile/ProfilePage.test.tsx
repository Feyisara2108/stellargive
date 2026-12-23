import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import ProfilePage from "./page";
import { NATIVE_XLM_CONTRACT_ID } from "@/lib/tokens";

// Valid 56-char G-address so the page's donor matching accepts it.
const { TEST_ADDRESS } = vi.hoisted(() => ({ TEST_ADDRESS: "G" + "B".repeat(55) }));

// Mock @stellar/stellar-sdk
vi.mock("@stellar/stellar-sdk", async (importActual) => {
  const actual = await importActual<typeof import("@stellar/stellar-sdk")>();
  return {
    ...actual,
    rpc: {
      ...actual.rpc,
      Server: vi.fn(() => ({})),
    },
  };
});

// Mock @/lib/soroban
vi.mock("@/lib/soroban", () => ({
  fromStroops: (stroops: bigint | string | number): string => "0",
}));

// Mock useWallet
vi.mock("@/lib/WalletProvider", () => ({
  useWallet: () => ({
    address: TEST_ADDRESS,
    isConnected: true,
  }),
}));

// Mock hooks
vi.mock("@/hooks/useSoroban", async () =>
  (await import("@/test/mockSoroban")).createSorobanMock({
    useRecentCampaigns: vi.fn(() => ({ data: [], isLoading: false })),
    useEvents: vi.fn(() => ({ data: [], isLoading: false })),
  }),
);

// Mock components
vi.mock("@/components/Navbar", () => ({ Navbar: () => <div /> }));
vi.mock("@/components/CampaignCard", () => ({
  CampaignCard: ({ campaign }: { campaign: { title: string } }) => (
    <div data-testid="campaign-card">{campaign.title}</div>
  ),
}));
vi.mock("@/components/WalletConnect", () => ({ WalletConnect: () => <div /> }));

import {
  useCampaignsByCreator,
  useRecentCampaigns,
  useEvents,
  useTokenMetadataBatch,
} from "@/hooks/useSoroban";

describe("ProfilePage - Empty States", () => {
  it("displays empty state messages and action buttons when no campaigns created or supported", () => {
    vi.mocked(useRecentCampaigns).mockReturnValue({ data: [], isLoading: false } as any);
    vi.mocked(useEvents).mockReturnValue({ data: [], isLoading: false } as any);

    render(<ProfilePage />);

    expect(screen.getByText(/You haven't created any campaigns yet/i)).toBeInTheDocument();
    expect(screen.getByText(/Create your first campaign/i)).toBeInTheDocument();

    expect(screen.getByText(/You haven't donated to any campaigns yet/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Explore campaigns/i)[0]).toBeInTheDocument();
  });
});

describe("ProfilePage - malformed event payloads", () => {
  it("renders placeholders for missing fields and ignores non-event entries", () => {
    vi.mocked(useRecentCampaigns).mockReturnValue({ data: [], isLoading: false } as any);
    vi.mocked(useEvents).mockReturnValue({
      data: [
        // Donor present but no campaign_id / amount
        {
          id: "d1",
          topic: "received",
          data: {
            donor: TEST_ADDRESS,
            total_raised: 0n,
            accepted_token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
            comment: null,
          },
        },
        // Garbage campaign_id, still no amount
        {
          id: "d2",
          topic: "received",
          data: {
            campaign_id: "oops",
            donor: TEST_ADDRESS,
            total_raised: 0n,
            accepted_token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
            comment: null,
          },
        },
        null,
        "garbage",
      ],
      isLoading: false,
    } as any);

    render(<ProfilePage />);

    fireEvent.click(screen.getByRole("tab", { name: /My Donations/i }));

    expect(screen.getAllByText(/— Donated/)).toHaveLength(2);
    expect(screen.getAllByText(/To campaign ID: —/)).toHaveLength(2);
  });

  it("does not crash when the events payload is not an array", () => {
    vi.mocked(useRecentCampaigns).mockReturnValue({ data: [], isLoading: false } as any);
    vi.mocked(useEvents).mockReturnValue({ data: { nope: true }, isLoading: false } as any);

    render(<ProfilePage />);

    fireEvent.click(screen.getByRole("tab", { name: /My Donations/i }));

    expect(screen.getByText(/You haven't made any donations yet/i)).toBeInTheDocument();
  });
});

describe("ProfilePage - donation rows", () => {
  const USDC_TOKEN = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
  const donationTo = (campaignId: bigint, amount: bigint, acceptedToken: string) => ({
    id: `d-${campaignId}`,
    topic: "received",
    data: {
      campaign_id: campaignId,
      donor: TEST_ADDRESS,
      amount,
      total_raised: amount,
      accepted_token: acceptedToken,
      comment: null,
    },
  });

  it("links an unlisted campaign to its campaign page, not to an account explorer", () => {
    vi.mocked(useRecentCampaigns).mockReturnValue({ data: [], isLoading: false } as any);
    vi.mocked(useEvents).mockReturnValue({
      data: [donationTo(7n, 50_000_000n, NATIVE_XLM_CONTRACT_ID)],
      isLoading: false,
    } as any);

    render(<ProfilePage />);
    fireEvent.click(screen.getByRole("tab", { name: /My Donations/i }));

    const link = screen.getByRole("link", { name: "Campaign #7" });
    expect(link).toHaveAttribute("href", "/campaign/7");
    expect(screen.queryByText(/To campaign ID: 7/)).not.toBeInTheDocument();
    expect(screen.getByText("5 XLM Donated")).toBeInTheDocument();
  });

  it("formats the amount with the donation's own token decimals and symbol", () => {
    vi.mocked(useRecentCampaigns).mockReturnValue({ data: [], isLoading: false } as any);
    vi.mocked(useEvents).mockReturnValue({
      data: [donationTo(3n, 2_500_000n, USDC_TOKEN)],
      isLoading: false,
    } as any);
    vi.mocked(useTokenMetadataBatch).mockReturnValue({
      data: { [USDC_TOKEN]: { symbol: "USDC", decimals: 6 } },
    } as any);

    render(<ProfilePage />);
    fireEvent.click(screen.getByRole("tab", { name: /My Donations/i }));

    expect(screen.getByText("2.5 USDC Donated")).toBeInTheDocument();
    expect(useTokenMetadataBatch).toHaveBeenCalledWith([USDC_TOKEN]);
  });
});

describe("ProfilePage - My Campaigns status filter", () => {
  const campaign = (id: number, status: string) => ({
    id: BigInt(id),
    title: `${status} campaign ${id}`,
    status,
    raised_amount: 0n,
  });

  const renderWith = (created: ReturnType<typeof campaign>[]) => {
    vi.mocked(useCampaignsByCreator).mockReturnValue({ data: created, isLoading: false } as any);
    vi.mocked(useRecentCampaigns).mockReturnValue({ data: [], isLoading: false } as any);
    vi.mocked(useEvents).mockReturnValue({ data: [], isLoading: false } as any);
    render(<ProfilePage />);
  };

  it("counts each chip by the campaigns that selecting it shows", () => {
    renderWith([
      campaign(1, "Active"),
      campaign(2, "Funded"),
      campaign(3, "Cancelled"),
      campaign(4, "Expired"),
      campaign(5, "Claimed"),
    ]);

    const funded = screen.getByRole("button", { name: /Funded/ });
    expect(screen.getByRole("button", { name: /Active/ })).toHaveTextContent("(1)");
    expect(funded).toHaveTextContent("(1)");

    fireEvent.click(funded);
    expect(screen.getAllByTestId("campaign-card")).toHaveLength(1);
    expect(screen.getByText("Funded campaign 2")).toBeInTheDocument();
  });

  it("marks the selected chip with aria-pressed", () => {
    renderWith([campaign(1, "Active")]);

    const all = screen.getByRole("button", { name: "All" });
    const active = screen.getByRole("button", { name: /Active/ });
    expect(screen.getByRole("group", { name: /Status/ })).toBeInTheDocument();
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(active).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(active);
    expect(all).toHaveAttribute("aria-pressed", "false");
    expect(active).toHaveAttribute("aria-pressed", "true");
  });

  it("explains an empty filter instead of claiming no campaigns exist", () => {
    renderWith([campaign(1, "Active")]);

    fireEvent.click(screen.getByRole("button", { name: /Funded/ }));
    expect(screen.queryByText(/You haven't created any campaigns yet/i)).not.toBeInTheDocument();
    expect(screen.getByText("None of your campaigns are Funded.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show all campaigns" }));
    expect(screen.getByText("Active campaign 1")).toBeInTheDocument();
  });
});

describe("ProfilePage - landmark structure", () => {
  it("renders no main landmark of its own when connected, leaving layout.tsx as the only one", () => {
    render(<ProfilePage />);
    expect(screen.queryAllByRole("main")).toHaveLength(0);
  });

  it("renders no main landmark of its own when disconnected, leaving layout.tsx as the only one", async () => {
    vi.resetModules();
    vi.doMock("@/lib/WalletProvider", () => ({
      useWallet: () => ({ address: null, isConnected: false }),
    }));
    vi.doMock("@/components/Navbar", () => ({ Navbar: () => <div /> }));
    vi.doMock("@/components/WalletConnect", () => ({ WalletConnect: () => <div /> }));

    const { default: DynamicProfilePage } = await import("./page");
    render(<DynamicProfilePage />);

    expect(screen.getByText(/Connect your wallet/i)).toBeInTheDocument();
    expect(screen.queryAllByRole("main")).toHaveLength(0);
  });
});

describe("ProfilePage - summary and error states", () => {
  const campaign = (overrides: Record<string, unknown>) => ({
    id: 1n,
    creator: TEST_ADDRESS,
    beneficiary: TEST_ADDRESS,
    beneficiaries: [{ address: TEST_ADDRESS, share: 10000 }],
    title: "Campaign",
    description: "desc",
    category: "relief",
    target_amount: 100_000_000n,
    raised_amount: 0n,
    deadline: 9999999999n,
    accepted_token: NATIVE_XLM_CONTRACT_ID,
    status: "Active",
    ...overrides,
  });

  const donationEvent = (overrides: Record<string, unknown>) => ({
    id: `evt-${String(overrides.campaign_id ?? "x")}-${String(overrides.donor ?? "d")}`,
    topic: "received",
    data: {
      campaign_id: 1n,
      donor: TEST_ADDRESS,
      amount: 10_000_000n,
      total_raised: 10_000_000n,
      accepted_token: NATIVE_XLM_CONTRACT_ID,
      comment: null,
      ...overrides,
    },
  });

  it("computes summary values from created campaigns and only the connected wallet's valid donations", () => {
    const created = [
      campaign({ id: 1n, title: "Created Active", status: "Active", raised_amount: 100_000_000n }),
      campaign({ id: 2n, title: "Created Funded", status: "Funded", raised_amount: 50_000_000n }),
      campaign({
        id: 3n,
        title: "Created Cancelled",
        status: "Cancelled",
        raised_amount: 25_000_000n,
      }),
    ];
    const supportedCampaign = campaign({
      id: 9n,
      title: "Supported Campaign",
      creator: "G" + "C".repeat(55),
      status: "Active",
    });
    const otherDonor = "G" + "D".repeat(55);

    vi.mocked(useCampaignsByCreator).mockReturnValue({
      data: created,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as any);
    vi.mocked(useRecentCampaigns).mockReturnValue({
      data: [...created, supportedCampaign],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as any);
    vi.mocked(useEvents).mockReturnValue({
      data: [
        donationEvent({ campaign_id: 9n, donor: TEST_ADDRESS, amount: 15_000_000n }),
        donationEvent({ campaign_id: 1n, donor: TEST_ADDRESS, amount: 5_000_000n }),
        // other address - excluded from totals and supported list
        donationEvent({ campaign_id: 77n, donor: otherDonor, amount: 999_000_000n }),
        // malformed / unusable - excluded
        { id: "bad-1", topic: "received", data: { donor: TEST_ADDRESS, amount: "oops" } },
        { id: "bad-2", topic: "received", data: { campaign_id: 1n, donor: TEST_ADDRESS } },
        { id: "bad-3", topic: "created", data: { id: 1n } },
        null,
      ],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as any);

    render(<ProfilePage />);

    expect(screen.getByText("17.5 XLM")).toBeInTheDocument(); // total raised 175_000_000 stroops
    expect(screen.getByText("2 XLM")).toBeInTheDocument(); // total donated 20_000_000 stroops
    expect(screen.getByText("1")).toBeInTheDocument(); // active campaigns count

    // Supported list only includes campaign 9 (donated by connected wallet), not 77.
    expect(screen.getAllByText("Supported Campaign").length).toBeGreaterThan(0);
    expect(screen.queryByText("Campaign #77")).not.toBeInTheDocument();

    // Donation history excludes other donors from the list; unusable amounts render placeholders.
    fireEvent.click(screen.getByRole("tab", { name: /My Donations/i }));
    expect(screen.getByText("1.5 XLM Donated")).toBeInTheDocument();
    expect(screen.getByText("0.5 XLM Donated")).toBeInTheDocument();
    expect(screen.getAllByText("— Donated")).toHaveLength(2);
    expect(screen.queryByText("99.9 XLM Donated")).not.toBeInTheDocument();
  });

  it("shows skeleton while both campaigns and events are loading", () => {
    vi.mocked(useCampaignsByCreator).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch: vi.fn(),
    } as any);
    vi.mocked(useRecentCampaigns).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch: vi.fn(),
    } as any);
    vi.mocked(useEvents).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch: vi.fn(),
    } as any);

    const { container } = render(<ProfilePage />);

    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);
    expect(screen.queryByText("Failed to load data")).not.toBeInTheDocument();
    expect(screen.queryByText("Total Raised (created)")).not.toBeInTheDocument();
  });

  it("shows combined error and retries all three refetch functions when both campaigns and events fail", () => {
    const refetchCreated = vi.fn();
    const refetchRecent = vi.fn();
    const refetchEvents = vi.fn();
    vi.mocked(useCampaignsByCreator).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: refetchCreated,
    } as any);
    vi.mocked(useRecentCampaigns).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      refetch: refetchRecent,
    } as any);
    vi.mocked(useEvents).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: refetchEvents,
    } as any);

    render(<ProfilePage />);

    expect(screen.getByText("Failed to load data")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(refetchCreated).toHaveBeenCalledTimes(1);
    expect(refetchRecent).toHaveBeenCalledTimes(1);
    expect(refetchEvents).toHaveBeenCalledTimes(1);
  });

  it("shows campaigns-only error banner and retries only campaign refetches", () => {
    const refetchCreated = vi.fn();
    const refetchRecent = vi.fn();
    const refetchEvents = vi.fn();
    vi.mocked(useCampaignsByCreator).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: refetchCreated,
    } as any);
    vi.mocked(useRecentCampaigns).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      refetch: refetchRecent,
    } as any);
    vi.mocked(useEvents).mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: refetchEvents,
    } as any);

    render(<ProfilePage />);

    expect(screen.getByText("Failed to load campaigns")).toBeInTheDocument();
    expect(screen.queryByText("Failed to load donation history")).not.toBeInTheDocument();
    expect(screen.queryByText("Failed to load data")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry Campaigns" }));

    expect(refetchCreated).toHaveBeenCalledTimes(1);
    expect(refetchRecent).toHaveBeenCalledTimes(1);
    expect(refetchEvents).not.toHaveBeenCalled();
  });

  it("shows events-only error banner and retries only events refetch", () => {
    const refetchCreated = vi.fn();
    const refetchRecent = vi.fn();
    const refetchEvents = vi.fn();
    vi.mocked(useCampaignsByCreator).mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: refetchCreated,
    } as any);
    vi.mocked(useRecentCampaigns).mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: refetchRecent,
    } as any);
    vi.mocked(useEvents).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: refetchEvents,
    } as any);

    render(<ProfilePage />);

    expect(screen.getByText("Failed to load donation history")).toBeInTheDocument();
    expect(screen.queryByText("Failed to load campaigns")).not.toBeInTheDocument();
    expect(screen.queryByText("Failed to load data")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry Donations" }));

    expect(refetchEvents).toHaveBeenCalledTimes(1);
    expect(refetchCreated).not.toHaveBeenCalled();
    expect(refetchRecent).not.toHaveBeenCalled();
  });
});
