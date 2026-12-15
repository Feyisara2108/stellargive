"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Check, Copy, Globe, Twitter } from "lucide-react";
import { toast } from "sonner";
import { CONTRACT_ID } from "@/lib/config";
import { cn } from "@/lib/utils";
import { Networks, NETWORK_PASSPHRASE } from "@/lib/network";
import { useRpcHealth, type RpcStatus } from "@/hooks/useRpcHealth";

// GitHub is deliberately absent: the quick links beside these icons already
// link the repository, and a second copy would be a duplicate tab stop.
const SOCIAL_LINKS = [
  { href: "https://stellargive.org", label: "StellarGive website", Icon: Globe },
  { href: "https://twitter.com/stellargive", label: "StellarGive on X", Icon: Twitter },
];

/** GitHub renders the repo's SECURITY.md at this path, so it stays the one link. */
const SECURITY_POLICY_URL = "https://github.com/Feyisara2108/stellargive/blob/main/SECURITY.md";

// stellar.expert's explorer only serves "testnet" and "public" — the same two
// values AddressLink's `network` prop accepts. Any other configured network
// falls back to testnet, matching AddressLink's own default.
const EXPLORER_NETWORK: "testnet" | "public" =
  NETWORK_PASSPHRASE === Networks.PUBLIC ? "public" : "testnet";
const EXPLORER_URL = `https://stellar.expert/explorer/${EXPLORER_NETWORK}`;

/**
 * External link that always announces it opens in a new tab. When `label` is
 * given (icon-only links with no visible text) the hint is folded into the
 * accessible name; otherwise it's appended as a visually-hidden suffix after
 * the visible text.
 */
function ExternalLink({
  href,
  label,
  title,
  className,
  children,
}: {
  href: string;
  label?: string;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      className={className}
      aria-label={label ? `${label} (opens in a new tab)` : undefined}
    >
      {children}
      {/* The separating space lives outside the span: accessible-name
          computation trims each child element's text, so a space inside the
          span would be dropped and the name would read "Explorer(opens…". */}
      {!label && (
        <>
          {" "}
          <span className="sr-only">(opens in a new tab)</span>
        </>
      )}
    </a>
  );
}

function networkLabel(): string {
  if (!NETWORK_PASSPHRASE) return "unknown";
  if (NETWORK_PASSPHRASE.includes("testnet") || NETWORK_PASSPHRASE.includes("Test"))
    return "testnet";
  if (NETWORK_PASSPHRASE.includes("mainnet") || NETWORK_PASSPHRASE.includes("Main"))
    return "mainnet";
  return "custom";
}

function truncate(id: string) {
  if (!id || id.length <= 12) return id;
  return `${id.slice(0, 6)}…${id.slice(-6)}`;
}

function ContractIdDisplay() {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);

  if (!CONTRACT_ID) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CONTRACT_ID);
      setCopied(true);
      toast.success("Contract ID copied!");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy — copy it manually.");
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span className="font-medium">Contract ID:</span>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="min-w-0 break-all text-left font-mono hover:text-foreground transition-colors"
        title={expanded ? "Click to collapse" : "Click to expand"}
        aria-expanded={expanded}
      >
        {expanded ? CONTRACT_ID : truncate(CONTRACT_ID)}
      </button>
      <button
        type="button"
        onClick={copy}
        aria-label="Copy contract ID"
        className={cn(
          "inline-flex items-center justify-center rounded-md p-1 transition-colors hover:bg-muted hover:text-foreground",
          copied && "text-green-500",
        )}
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}

const RPC_STATUS_CONFIG: Record<RpcStatus, { dot: string; label: (ms: number | null) => string }> =
  {
    loading: {
      dot: "bg-muted-foreground/40 animate-pulse",
      label: () => "Checking RPC…",
    },
    healthy: {
      dot: "bg-green-500",
      label: (ms) => `RPC healthy · ${ms}ms`,
    },
    degraded: {
      dot: "bg-amber-500 animate-pulse",
      label: (ms) => `RPC degraded · ${ms}ms`,
    },
    down: {
      dot: "bg-red-500 animate-pulse",
      label: () => "RPC unreachable",
    },
  };

function RpcStatusDot() {
  const health = useRpcHealth() || { status: "loading", latencyMs: null };
  const network = networkLabel();

  const { dot, label } = RPC_STATUS_CONFIG[health.status];
  const tooltip = `${label(health.latencyMs)} · ${network}`;

  return (
    <span className="relative inline-flex group/rpc">
      <span role="status" aria-label={tooltip} className={cn("block h-2 w-2 rounded-full", dot)} />
      <span
        aria-hidden
        className="pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm opacity-0 transition-opacity group-hover/rpc:opacity-100"
      >
        {tooltip}
      </span>
    </span>
  );
}

const LINK_CLASS = "text-sm text-muted-foreground transition-colors hover:text-foreground";

export function Footer() {
  return (
    <footer className="mt-auto border-t bg-secondary/40">
      <div className="container grid gap-10 py-12 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="space-y-4">
          <span className="font-serif text-2xl font-semibold tracking-tight">
            stellar<span className="text-primary">Give</span>
          </span>
          <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
            Open, on-chain giving for people and causes that need it. Every donation and every
            payout can be traced on the Stellar network.
          </p>
          {/* flex-wrap keeps the icons on one line where there's room and folds
              them onto their own lines on narrow viewports. */}
          <nav aria-label="Social media" className="flex flex-wrap items-center gap-3">
            {SOCIAL_LINKS.map(({ href, label, Icon }) => (
              <ExternalLink
                key={href}
                href={href}
                label={label}
                title={label}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border bg-card text-muted-foreground transition-colors hover:text-foreground"
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </ExternalLink>
            ))}
          </nav>
        </div>

        <nav aria-label="Platform" className="space-y-3">
          <h2 className="font-sans text-xs font-semibold uppercase tracking-wider text-foreground">
            Platform
          </h2>
          <ul className="space-y-2">
            <li>
              <Link href="/explore" className={LINK_CLASS}>
                Explore
              </Link>
            </li>
            <li>
              <Link href="/activity" className={LINK_CLASS}>
                Activity
              </Link>
            </li>
            <li>
              <Link href="/faq" className={LINK_CLASS}>
                FAQ
              </Link>
            </li>
          </ul>
        </nav>

        <nav aria-label="Resources" className="space-y-3">
          <h2 className="font-sans text-xs font-semibold uppercase tracking-wider text-foreground">
            Resources
          </h2>
          <ul className="space-y-2">
            <li>
              <ExternalLink href={EXPLORER_URL} className={LINK_CLASS}>
                Explorer
              </ExternalLink>
            </li>
            <li>
              <ExternalLink
                href="https://github.com/Feyisara2108/stellargive#readme"
                className={LINK_CLASS}
              >
                Documentation
              </ExternalLink>
            </li>
            <li>
              <ExternalLink
                href="https://github.com/Feyisara2108/stellargive#contracts"
                className={LINK_CLASS}
              >
                Contracts
              </ExternalLink>
            </li>
            <li>
              <ExternalLink
                href="https://github.com/Feyisara2108/stellargive"
                className={LINK_CLASS}
              >
                GitHub
              </ExternalLink>
            </li>
            <li>
              <ExternalLink href={SECURITY_POLICY_URL} className={LINK_CLASS}>
                Security Policy
              </ExternalLink>
            </li>
          </ul>
        </nav>
      </div>

      <div className="border-t">
        <div className="container flex flex-col gap-3 py-5 md:flex-row md:items-center md:justify-between">
          <ContractIdDisplay />
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium">Network:</span>
            <RpcStatusDot />
          </div>
        </div>
      </div>
    </footer>
  );
}
