import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { WalletPicker } from "./WalletPicker";
import * as wallet from "@/lib/wallet";

/**
 * #1508 — WalletPicker had no test file at all.
 *
 * `Dialog` is mocked minimally (rendering `children` only while `open`, and
 * exposing two buttons that call the real `onOpenChange` prop directly) so
 * "the error clears on reopen" behaviour (WalletPicker.tsx's
 * `onOpenChange={(next) => { if (next) setError(null); ... }}`) can be
 * exercised deterministically. The real caller, WalletProvider.tsx, always
 * keeps WalletPicker mounted and drives `open` as a plain controlled prop —
 * there's no `DialogTrigger` in WalletPicker's own markup, so nothing in a
 * real browser ever asks Radix to re-open it from the inside. Mocking the
 * callback invocation directly tests the application logic without
 * depending on exactly how (or whether) a real Dialog would call it.
 */

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    open,
    onOpenChange,
    children,
  }: {
    open: boolean;
    onOpenChange: (next: boolean) => void;
    children: React.ReactNode;
  }) => (
    <div>
      <button type="button" onClick={() => onOpenChange(true)}>
        simulate-open-change-true
      </button>
      <button type="button" onClick={() => onOpenChange(false)}>
        simulate-open-change-false
      </button>
      {open ? children : null}
    </div>
  ),
  DialogContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}));

vi.mock("@/lib/wallet", () => ({
  WALLETS: [
    { id: "freighter", name: "Freighter", url: "https://www.freighter.app", kind: "extension" },
    { id: "albedo", name: "Albedo", url: "https://albedo.link", kind: "web" },
  ],
  isWalletAvailable: vi.fn(),
}));

beforeEach(() => {
  vi.mocked(wallet.isWalletAvailable).mockResolvedValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WalletPicker", () => {
  it("enables available wallets and disables unavailable ones with an Install link", async () => {
    vi.mocked(wallet.isWalletAvailable).mockImplementation(async (id) => id !== "freighter");

    render(<WalletPicker open onSelect={vi.fn()} onClose={vi.fn()} />);

    const freighterButton = await screen.findByRole("button", { name: /Freighter/i });
    await waitFor(() => expect(freighterButton).toBeDisabled());

    const installLink = screen.getByRole("link", { name: "Install Freighter" });
    expect(installLink).toHaveAttribute("href", "https://www.freighter.app");
    expect(installLink).toHaveAttribute("target", "_blank");
    expect(installLink).toHaveAttribute("rel", "noopener noreferrer");

    const albedoButton = screen.getByRole("button", { name: /Albedo/i });
    expect(albedoButton).toBeEnabled();
    expect(screen.queryByRole("link", { name: "Install Albedo" })).not.toBeInTheDocument();
  });

  it("re-probes availability each time open goes from false to true, and a stale probe resolved after close does not update state", async () => {
    let resolveRound1Freighter!: (value: boolean) => void;
    const round1Freighter = new Promise<boolean>((resolve) => {
      resolveRound1Freighter = resolve;
    });

    const isAvailable = vi.mocked(wallet.isWalletAvailable);
    isAvailable.mockImplementation(async (id) => (id === "freighter" ? round1Freighter : true));

    const { rerender } = render(<WalletPicker open onSelect={vi.fn()} onClose={vi.fn()} />);
    await waitFor(() => expect(isAvailable).toHaveBeenCalledWith("freighter"));
    const round1Calls = isAvailable.mock.calls.length;

    // Close while the slow probe is still pending.
    rerender(<WalletPicker open={false} onSelect={vi.fn()} onClose={vi.fn()} />);

    // Reopen: a fresh round starts, this time resolving freighter to false.
    isAvailable.mockImplementation(async (id) => id !== "freighter");
    rerender(<WalletPicker open onSelect={vi.fn()} onClose={vi.fn()} />);

    const freighterButton = await screen.findByRole("button", { name: /Freighter/i });
    await waitFor(() => expect(freighterButton).toBeDisabled());
    expect(isAvailable.mock.calls.length).toBeGreaterThan(round1Calls);

    // The stale round-1 probe finally settles (true) — it must not override round 2's result.
    await act(async () => {
      resolveRound1Freighter(true);
    });
    expect(freighterButton).toBeDisabled();
  });

  it("clicking a wallet calls onSelect with its id and disables all options while pending", async () => {
    const user = userEvent.setup();
    let resolveSelect!: () => void;
    const onSelect = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSelect = resolve;
        }),
    );

    render(<WalletPicker open onSelect={onSelect} onClose={vi.fn()} />);

    const freighterButton = await screen.findByRole("button", { name: /Freighter/i });
    const albedoButton = screen.getByRole("button", { name: /Albedo/i });

    await user.click(freighterButton);

    expect(onSelect).toHaveBeenCalledWith("freighter");
    expect(freighterButton).toBeDisabled();
    expect(albedoButton).toBeDisabled();

    await act(async () => {
      resolveSelect();
    });
    await waitFor(() => expect(albedoButton).toBeEnabled());
  });

  it('a rejection with a message shows "<name>: <message>" in a role="alert"', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn().mockRejectedValue(new Error("User declined the request"));

    render(<WalletPicker open onSelect={onSelect} onClose={vi.fn()} />);
    const freighterButton = await screen.findByRole("button", { name: /Freighter/i });
    await user.click(freighterButton);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Freighter: User declined the request");
  });

  it('a rejection without a message shows the "didn\'t connect" fallback', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn().mockRejectedValue(new Error());

    render(<WalletPicker open onSelect={onSelect} onClose={vi.fn()} />);
    const freighterButton = await screen.findByRole("button", { name: /Freighter/i });
    await user.click(freighterButton);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Freighter didn't connect. Please try again.");
  });

  it("the error clears when the dialog reports reopening (onOpenChange(true))", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn().mockRejectedValue(new Error("nope"));

    render(<WalletPicker open onSelect={onSelect} onClose={vi.fn()} />);
    const freighterButton = await screen.findByRole("button", { name: /Freighter/i });
    await user.click(freighterButton);
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "simulate-open-change-true" }));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("closing the dialog calls onClose", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<WalletPicker open onSelect={vi.fn()} onClose={onClose} />);
    await screen.findByRole("button", { name: /Freighter/i });

    await user.click(screen.getByRole("button", { name: "simulate-open-change-false" }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
