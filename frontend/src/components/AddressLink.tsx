"use client";

import { ExternalLink } from "lucide-react";
import { formatAddress } from "@/utils/format";
import { toast } from "sonner";

type AddressLinkProps = {
  address: string;
  network?: "testnet" | "public";
  className?: string;
  name?: string;
  resolvedName?: string;
};

export function AddressLink({
  address,
  network = "testnet",
  className,
  name,
  resolvedName,
}: AddressLinkProps) {
  const href = `https://stellar.expert/explorer/${network}/account/${address}`;
  const displayName = resolvedName ?? name;
  const accountLabel = displayName ?? address;

  const copyAddress = async () => {
    try {
      await navigator.clipboard.writeText(address);
      toast.success("Address copied");
    } catch {
      toast.error("Unable to copy address");
    }
  };

  return (
    <span className="inline-flex items-center gap-1">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex items-center gap-1 hover:text-primary transition-colors ${className ?? ""}`.trim()}
        title={address}
        aria-label={`View account ${accountLabel} on StellarExpert (opens in a new tab)`}
      >
        <span className="font-mono">{formatAddress(address)}</span>
        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
      </a>
      <button
        type="button"
        className="text-xs text-muted-foreground hover:text-primary"
        onClick={copyAddress}
        aria-label="Copy address"
      >
        Copy
      </button>
    </span>
  );
}
