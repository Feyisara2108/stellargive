"use client";

import { NATIVE_XLM_CONTRACT_ID } from "@/lib/tokens";
import { useWallet } from "@/lib/WalletProvider";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Loader2, Wallet, LogOut, RefreshCw, ChevronDown, AlertTriangle } from "lucide-react";
import { useState, useEffect, useRef, useId, type FocusEvent } from "react";
import { toast } from "sonner";
import { useWalletBalance } from "@/hooks/useSoroban";
import { formatAddress, formatTokenAmount } from "@/utils/format";

/**
 * The connected wallet's XLM balance, read through the shared balance query so
 * it refreshes whenever a donation invalidates ["wallet-balance", ...]. Mounted
 * with the dropdown, so the navbar only reads it when the panel is open.
 */
function WalletBalance({ address }: { address: string }) {
  const {
    data: balance,
    isLoading,
    isError,
    refetch,
  } = useWalletBalance(NATIVE_XLM_CONTRACT_ID, address);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground font-semibold">Balance (XLM)</span>
        {isError && (
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-destructive hover:text-destructive/80"
            onClick={() => void refetch()}
            title="Retry fetching balance"
            aria-label="Retry fetching balance"
          >
            <RefreshCw className="h-3 w-3" />
          </Button>
        )}
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 py-1">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
          <span className="text-sm text-muted-foreground">Loading balance...</span>
        </div>
      ) : isError ? (
        <div className="text-xs text-destructive bg-destructive/10 p-2 rounded">
          Could not load your XLM balance.
        </div>
      ) : (
        <span className="text-lg font-bold text-foreground">
          {formatTokenAmount(balance ?? 0n, 7)} XLM
        </span>
      )}
    </div>
  );
}

export function WalletConnect() {
  const { address, isConnected, connect, disconnect, walletNetwork, isWrongNetwork } = useWallet();
  // Spoken with the toggle so the network state is not conveyed by the dot colour alone.
  const networkName = walletNetwork || "Unknown network";
  const networkStatusLabel = isWrongNetwork
    ? `Wrong network: ${networkName}`
    : `Connected to ${networkName}`;
  const [isConnecting, setIsConnecting] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isDropdownOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsDropdownOpen(false);
        toggleRef.current?.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isDropdownOpen]);

  // Close when keyboard focus moves to an element outside the dropdown. A null
  // relatedTarget (e.g. a click on non-focusable content) is left to the
  // outside-mousedown handler so clicks inside the panel don't close it.
  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && !event.currentTarget.contains(next)) {
      setIsDropdownOpen(false);
    }
  };

  const handleConnect = async () => {
    setIsConnecting(true);
    try {
      // False when the user closed the wallet picker or the wallet refused access.
      if (await connect()) {
        toast.success("Wallet connected!");
      }
    } catch {
      toast.error("Failed to connect wallet");
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = () => {
    // WalletProvider's disconnect also tells the selected wallet to forget this
    // session, whichever wallet it is.
    disconnect();
    setIsDropdownOpen(false);
    toast.info("Wallet disconnected");
  };

  if (isConnected && address) {
    return (
      <div className="relative" ref={dropdownRef} onBlur={handleBlur}>
        <Button
          ref={toggleRef}
          type="button"
          variant="outline"
          aria-expanded={isDropdownOpen}
          aria-haspopup="true"
          aria-controls={panelId}
          className="flex items-center gap-2 bg-secondary/50 border-border hover:bg-secondary transition-all"
          onClick={() => setIsDropdownOpen(!isDropdownOpen)}
        >
          <TooltipProvider delayDuration={300}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  aria-hidden="true"
                  data-testid="network-status-dot"
                  className={`h-2.5 w-2.5 rounded-full ${
                    isWrongNetwork
                      ? "bg-amber-500 ring-2 ring-amber-500/40 ring-offset-1 ring-offset-background"
                      : "bg-green-500"
                  }`}
                />
              </TooltipTrigger>
              <TooltipContent>
                <p>{walletNetwork || "Unknown Network"}</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
          {isWrongNetwork ? (
            <AlertTriangle
              aria-hidden="true"
              data-testid="wrong-network-icon"
              className="h-4 w-4 text-amber-500"
            />
          ) : (
            <Wallet aria-hidden="true" className="h-4 w-4 text-primary" />
          )}
          <span className="font-mono text-sm">{formatAddress(address)}</span>
          <span className="sr-only">{networkStatusLabel}</span>
          <ChevronDown
            aria-hidden="true"
            className={`h-4 w-4 transition-transform duration-200 ${isDropdownOpen ? "rotate-180" : ""}`}
          />
        </Button>

        {isDropdownOpen && (
          <div
            id={panelId}
            className="absolute right-0 mt-2 w-64 rounded-xl border border-border bg-popover p-4 shadow-xl z-50 animate-in fade-in slide-in-from-top-2 duration-200"
          >
            <div className="flex flex-col gap-3">
              <div className="border-b border-border pb-3">
                <span className="text-xs text-muted-foreground font-semibold block mb-1">
                  Wallet address
                </span>
                <span className="text-sm font-mono text-foreground break-all bg-muted/30 p-2 rounded block">
                  {address}
                </span>
              </div>

              <WalletBalance address={address} />

              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="w-full flex items-center justify-center gap-2 mt-2"
                onClick={handleDisconnect}
              >
                <LogOut className="h-4 w-4" />
                Disconnect
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <Button
      type="button"
      onClick={handleConnect}
      disabled={isConnecting}
      className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold px-6 transition-all"
    >
      {isConnecting ? (
        <>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Connecting...
        </>
      ) : (
        <>
          <Wallet className="mr-2 h-4 w-4" />
          Connect Wallet
        </>
      )}
    </Button>
  );
}
