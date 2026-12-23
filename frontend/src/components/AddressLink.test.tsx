import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, screen, waitFor, render } from "@/test/render";
import userEvent from "@testing-library/user-event";
import { AddressLink } from "./AddressLink";
import * as useSorobanModule from "@/hooks/useSoroban";
import { getStellarExpertAccountUrl } from "@/lib/utils";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const FULL_ADDRESS = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
// formatAddress slices first 4 + last 4: "GA7Q...VSGZ"
const TRUNCATED = "GA7Q...VSGZ";
const RESOLVED_NAME = "myname.stellar";

beforeEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn() },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AddressLink — truncation", () => {
  it("renders the truncated form of the address when no name is resolved", () => {
    vi.spyOn(useSorobanModule, "useResolvedName").mockReturnValue({
      data: null,
      isLoading: false,
      isError: false,
      error: null,
      status: "success",
    } as any);
    render(<AddressLink address={FULL_ADDRESS} />);
    expect(screen.getByText(TRUNCATED)).toBeInTheDocument();
  });

  it("renders the resolved name when available", () => {
    vi.spyOn(useSorobanModule, "useResolvedName").mockReturnValue({
      data: RESOLVED_NAME,
      isLoading: false,
      isError: false,
      error: null,
      status: "success",
    } as any);
    render(<AddressLink address={FULL_ADDRESS} />);
    expect(screen.getByText(RESOLVED_NAME)).toBeInTheDocument();
  });

  it("does not render the full address as visible text", () => {
    vi.spyOn(useSorobanModule, "useResolvedName").mockReturnValue({
      data: null,
      isLoading: false,
      isError: false,
      error: null,
      status: "success",
    } as any);
    render(<AddressLink address={FULL_ADDRESS} />);
    // The full address appears only on the title attribute, not as text
    expect(screen.queryByText(FULL_ADDRESS)).not.toBeInTheDocument();
  });

  it("keeps a short address (< 10 chars) unchanged", () => {
    vi.spyOn(useSorobanModule, "useResolvedName").mockReturnValue({
      data: null,
      isLoading: false,
      isError: false,
      error: null,
      status: "success",
    } as any);
    render(<AddressLink address="GABCD" />);
    expect(screen.getByText("GABCD")).toBeInTheDocument();
  });
});

describe("AddressLink — href / explorer URL", () => {
  beforeEach(() => {
    vi.spyOn(useSorobanModule, "useResolvedName").mockReturnValue({
      data: null,
      isLoading: false,
      isError: false,
      error: null,
      status: "success",
    } as any);
  });

  it("defaults to the testnet explorer URL", () => {
    render(<AddressLink address={FULL_ADDRESS} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute(
      "href",
      `https://stellar.expert/explorer/testnet/account/${FULL_ADDRESS}`,
    );
  });

  it("follows the configured network when no network prop is passed", () => {
    vi.spyOn(useSorobanModule, "useResolvedName").mockReturnValue({
      data: null,
      isLoading: false,
      isError: false,
      error: null,
      status: "success",
    } as any);
    render(<AddressLink address={FULL_ADDRESS} />);
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      getStellarExpertAccountUrl(FULL_ADDRESS),
    );
  });

  it("uses the public network explorer URL when network='public'", () => {
    render(<AddressLink address={FULL_ADDRESS} network="public" />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute(
      "href",
      `https://stellar.expert/explorer/public/account/${FULL_ADDRESS}`,
    );
  });

  it("opens the link in a new tab", () => {
    render(<AddressLink address={FULL_ADDRESS} />);
    expect(screen.getByRole("link")).toHaveAttribute("target", "_blank");
  });

  it("sets rel='noopener noreferrer' for security", () => {
    render(<AddressLink address={FULL_ADDRESS} />);
    expect(screen.getByRole("link")).toHaveAttribute("rel", "noopener noreferrer");
  });
});

describe("AddressLink — accessible label", () => {
  beforeEach(() => {
    vi.spyOn(useSorobanModule, "useResolvedName").mockReturnValue({
      data: null,
      isLoading: false,
      isError: false,
      error: null,
      status: "success",
    } as any);
  });

  it("exposes the full address via the title attribute for tooltip/screen readers", () => {
    render(<AddressLink address={FULL_ADDRESS} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("title", FULL_ADDRESS);
  });

  it("announces the full address and new tab in the accessible name", () => {
    render(<AddressLink address={FULL_ADDRESS} />);
    expect(
      screen.getByRole("link", {
        name: `View account ${FULL_ADDRESS} on StellarExpert (opens in a new tab)`,
      }),
    ).toBeInTheDocument();
  });
});

describe("AddressLink — copy interaction", () => {
  beforeEach(() => {
    vi.spyOn(useSorobanModule, "useResolvedName").mockReturnValue({
      data: null,
      isLoading: false,
      isError: false,
      error: null,
      status: "success",
    } as any);
  });

  it("writes the address to the clipboard when the copy button is clicked", async () => {
    const { toast } = await import("sonner");
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    render(<AddressLink address={FULL_ADDRESS} />);

    fireEvent.click(screen.getByRole("button", { name: /copy address/i }));

    // On success the handler resolves and flips into the "copied" (Check) state.
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(FULL_ADDRESS));
    expect(toast.success).toHaveBeenCalledWith("Address copied to clipboard");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /address copied/i })).toBeInTheDocument(),
    );
    expect(screen.getByText("Copied")).toBeInTheDocument();
  });

  it("handles a failed clipboard write without throwing", async () => {
    const { toast } = await import("sonner");
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValue(new Error("denied"));
    render(<AddressLink address={FULL_ADDRESS} />);

    fireEvent.click(screen.getByRole("button", { name: /copy address/i }));

    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(toast.error).toHaveBeenCalledWith("Failed to copy address");
  });

  it("copies exactly once when Enter is pressed on the copy button", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    render(<AddressLink address={FULL_ADDRESS} />);

    screen.getByRole("button", { name: /copy address/i }).focus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(FULL_ADDRESS));
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it("copies exactly once when Space is pressed on the copy button", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    render(<AddressLink address={FULL_ADDRESS} />);

    screen.getByRole("button", { name: /copy address/i }).focus();
    await user.keyboard(" ");

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(FULL_ADDRESS));
    expect(writeText).toHaveBeenCalledTimes(1);
  });

  it("ignores unrelated keys on the copy button", async () => {
    // userEvent.setup() installs navigator.clipboard as a getter-only stub, so
    // spy on it (as the Enter/Space tests do) rather than reassigning it.
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    render(<AddressLink address={FULL_ADDRESS} />);

    screen.getByRole("button", { name: /copy address/i }).focus();
    await user.keyboard("a");

    expect(writeText).not.toHaveBeenCalled();
  });

  it("applies a custom className to the wrapper", () => {
    render(<AddressLink address={FULL_ADDRESS} className="my-custom-class" />);
    expect(document.querySelector(".my-custom-class")).not.toBeNull();
  });
});

it("uses the full address and announces the new tab", () => {
  render(<AddressLink address="GABC1234567890WXYZ" />);

  expect(
    screen.getByRole("link", {
      name: /view account GABC1234567890WXYZ on StellarExpert \(opens in a new tab\)/i,
    }),
  ).toBeInTheDocument();
});
