"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { WalletConnect } from "@/components/WalletConnect";
import dynamic from "next/dynamic";
const CreateCampaignForm = dynamic(
  () => import("@/components/CreateCampaignForm").then((mod) => mod.CreateCampaignForm),
  { ssr: false },
);
import { ThemeToggle } from "@/components/ThemeToggle";
import { IconButton } from "@/components/ui/icon-button";
import { Heart, Menu, X, Search } from "lucide-react";
import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { openCommandPalette } from "@/components/CommandPalette";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

const NAV_LINKS = [
  { href: "/explore", label: "Explore" },
  { href: "/activity", label: "Activity" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/profile", label: "My Campaigns" },
  { href: "/faq", label: "FAQ" },
];

export function Navbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const hadOpen = useRef(false);
  const pathname = usePathname();

  // Detect Mac vs Windows/Linux for the shortcut badge.
  const isMac = useSyncExternalStore(
    () => () => {},
    () => {
      const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
      return /Mac|iPhone|iPad|iPod/.test(nav.userAgentData?.platform ?? navigator.userAgent);
    },
    () => false,
  );
  const shortcutLabel = isMac ? "⌘K" : "Ctrl+K";

  // Focus trap + ESC close
  useEffect(() => {
    if (!mobileMenuOpen) return;

    const drawer = drawerRef.current;
    if (!drawer) return;

    drawer.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus();

    // A dialog opened from inside the drawer (e.g. the create-campaign form)
    // owns Escape and Tab while it is open.
    const isInNestedDialog = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return false;
      const dialog = target.closest('[role="dialog"], [role="alertdialog"]');
      return dialog !== null && dialog !== drawer;
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isInNestedDialog(e.target)) return;
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
        return;
      }
      if (e.key !== "Tab") return;
      // Read the controls now rather than on open: the lazily loaded
      // create-campaign form and the wallet dropdown's Disconnect button can
      // appear after the drawer opens.
      const focusable = Array.from(drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!drawer.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey) {
        if (active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [mobileMenuOpen]);

  // Return focus to the menu button when the drawer closes
  useEffect(() => {
    if (!mobileMenuOpen && hadOpen.current) {
      menuButtonRef.current?.focus();
    }
    hadOpen.current = mobileMenuOpen;
  }, [mobileMenuOpen]);

  const closeMenu = () => setMobileMenuOpen(false);

  return (
    <header className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 sticky top-0 z-40">
      <div className="container flex h-16 items-center justify-between">
        {/* Brand */}
        <Link
          href="/"
          aria-label="StellarGive home"
          className="flex items-center gap-2 shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <div className="bg-primary p-1.5 rounded-lg">
            <Heart className="w-5 h-5 text-primary-foreground fill-current" aria-hidden="true" />
          </div>
          <span className="text-xl font-bold tracking-tight">
            stellar<span className="text-primary">Give</span>
          </span>
        </Link>

        {/* Desktop navigation */}
        <div className="hidden xl:flex items-center gap-4">
          <nav aria-label="Main" className="flex items-center gap-4">
            {NAV_LINKS.map((link) => {
              const isActive = pathname
                ? pathname === link.href || pathname.startsWith(`${link.href}/`)
                : false;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`whitespace-nowrap text-sm font-medium transition-colors ${
                    isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
          <CreateCampaignForm />
          <div className="h-6 w-px bg-border mx-2" />
          {/* Command palette trigger */}
          <button
            type="button"
            onClick={openCommandPalette}
            aria-label={`Search campaigns (${shortcutLabel})`}
            aria-keyshortcuts={isMac ? "Meta+k" : "Control+k"}
            className="hidden 2xl:flex items-center gap-2 rounded-md border border-input bg-background px-3 h-9 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Search campaigns...</span>
            <kbd className="pointer-events-none ml-1 inline-flex h-5 select-none items-center rounded border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground">
              {shortcutLabel}
            </kbd>
          </button>
          {/* Compact icon-only trigger for medium screens */}
          <IconButton
            className="2xl:hidden"
            onClick={openCommandPalette}
            aria-label={`Search campaigns (${shortcutLabel})`}
            aria-keyshortcuts={isMac ? "Meta+k" : "Control+k"}
          >
            <Search size={18} />
          </IconButton>
          <div className="h-6 w-px bg-border mx-2" />
          <ThemeToggle />
          <div className="h-6 w-px bg-border mx-2" />
          <WalletConnect />
        </div>

        {/* Mobile menu button */}
        <IconButton
          ref={menuButtonRef}
          className="xl:hidden"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open menu"
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-drawer"
        >
          <Menu size={24} />
        </IconButton>
      </div>

      {/* The backdrop and drawer are only mounted while the menu is open, so
          the controls they repeat (theme picker, create-campaign dialog,
          wallet button) exist once in the DOM and the accessibility tree.
          They are portalled to <body> because the header's backdrop-filter
          would otherwise become the containing block for these fixed
          elements, sizing them to the 64px header instead of the viewport. */}
      {mobileMenuOpen &&
        createPortal(
          <>
            {/* Backdrop */}
            <div
              className="fixed inset-0 z-40 bg-black/40"
              aria-hidden="true"
              onClick={closeMenu}
            />

            {/* Mobile drawer */}
            <div
              id="mobile-drawer"
              ref={drawerRef}
              role="dialog"
              aria-modal="true"
              aria-label="Navigation menu"
              className="fixed inset-y-0 left-0 z-50 w-72 bg-background shadow-xl"
            >
              <div className="flex items-center justify-between p-4 border-b">
                <span className="text-lg font-semibold">Menu</span>
                <IconButton onClick={closeMenu} aria-label="Close menu">
                  <X size={20} />
                </IconButton>
              </div>
              <nav className="flex flex-col p-4 space-y-4" aria-label="Mobile navigation">
                {NAV_LINKS.map((link) => {
                  const isActive = pathname
                    ? pathname === link.href || pathname.startsWith(`${link.href}/`)
                    : false;
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      aria-current={isActive ? "page" : undefined}
                      className={`text-base font-medium transition-colors py-1 ${
                        isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
                      }`}
                      onClick={closeMenu}
                    >
                      {link.label}
                    </Link>
                  );
                })}
                <div className="pt-2 border-t">
                  <CreateCampaignForm />
                </div>
                {/* Search trigger in mobile drawer */}
                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    openCommandPalette();
                  }}
                  className="flex items-center gap-2 text-base font-medium text-muted-foreground hover:text-foreground transition-colors py-1"
                  aria-label={`Search campaigns (${shortcutLabel})`}
                >
                  <Search className="w-4 h-4" aria-hidden="true" />
                  Search campaigns
                </button>
                <div className="flex items-center gap-3">
                  <ThemeToggle />
                </div>
                <div>
                  <WalletConnect />
                </div>
              </nav>
            </div>
          </>,
          document.body,
        )}
    </header>
  );
}
