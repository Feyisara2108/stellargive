import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FeaturedCarousel } from "./page";

const refetch = vi.fn();

vi.mock("@/hooks/useSoroban", () => ({
  useRecentCampaigns: vi.fn(),
}));

vi.mock("@/components/Navbar", () => ({ Navbar: () => null }));
vi.mock("@/components/CampaignList", () => ({ CampaignList: () => null }));
vi.mock("@/components/EventFeed", () => ({ EventFeed: () => null }));
vi.mock("@/components/CampaignCard", () => ({
  CampaignCard: ({ campaign }: { campaign: { title: string } }) => (
    <div>{campaign.title}</div>
  ),
}));

import { useRecentCampaigns } from "@/hooks/useSoroban";

describe("FeaturedCarousel", () => {
  it("shows an error and retries", async () => {
    vi.mocked(useRecentCampaigns).mockReturnValue({
      data: undefined,
      isError: true,
      refetch,
    } as unknown as ReturnType<typeof useRecentCampaigns>);

    render(<FeaturedCarousel />);
    expect(
      screen.getByRole("heading", { name: "Featured Campaigns" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalled();
  });

  it("hides the section when no campaigns qualify", () => {
    vi.mocked(useRecentCampaigns).mockReturnValue({
      data: [],
      isError: false,
      refetch,
    } as unknown as ReturnType<typeof useRecentCampaigns>);

    render(<FeaturedCarousel />);
    expect(
      screen.queryByRole("heading", { name: "Featured Campaigns" }),
    ).not.toBeInTheDocument();
  });
});
