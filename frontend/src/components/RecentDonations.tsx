"use client";

import { useState } from "react";
import { useEvents, useTokenMetadataBatch } from "@/hooks/useSoroban";
import { formatTokenAmount } from "@/utils/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Heart, ArrowUpRight, RotateCcw, HeartHandshake, User } from "lucide-react";
import { AddressLink } from "@/components/AddressLink";
import { RelativeTime } from "@/components/RelativeTime";
import { sanitizeMessage } from "@/lib/sanitize";
import { parseDonationEvent } from "@/lib/eventData";
import { NATIVE_XLM_CONTRACT_ID } from "@/lib/tokens";
import { UNKNOWN_TOKEN, describeToken, tokensNeedingMetadata } from "@/lib/tokenTotals";
import Link from "next/link";

const INITIAL_BATCH_SIZE = 10;
const BATCH_SIZE = 10;

function simpleHash(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function DonorAvatar({ address, name }: { address: string | null; name: string }) {
  if (!address) {
    return (
      <div
        className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0"
        role="img"
        aria-label={name}
      >
        <User className="w-4 h-4 text-muted-foreground" />
      </div>
    );
  }
  const h = simpleHash(address);
  const hue = h % 360;
  const bg = `hsl(${hue}, 60%, 90%)`;
  const fg = `hsl(${hue}, 70%, 40%)`;
  return (
    <div
      className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-xs font-bold"
      style={{ backgroundColor: bg, color: fg }}
      role="img"
      aria-label={name}
    >
      {address.slice(0, 2).toUpperCase()}
    </div>
  );
}

export function RecentDonations({
  campaignId,
  onDonateAgain,
  onDonate,
}: {
  campaignId: bigint;
  /**
   * When provided, each donation row shows a "Donate again" shortcut that calls
   * this with the row's amount in whole units of the token that donation was
   * made in (e.g. "12.5"). It is not offered while that token's decimals are
   * still unknown. The parent only passes it for active
   * campaigns, so the action is hidden once a campaign is no longer donatable.
   */
  onDonateAgain?: (amountXLM: string) => void;
  /**
   * When provided, the empty-state CTA button calls this to open the donate
   * modal. Only passed for active campaigns.
   */
  onDonate?: () => void;
}) {
  // The count is tied to the campaign it was set for; a different campaign
  // starts again at the first batch.
  const [batch, setBatch] = useState({ campaignId, count: INITIAL_BATCH_SIZE });
  const visibleCount = batch.campaignId === campaignId ? batch.count : INITIAL_BATCH_SIZE;

  const { data: allEvents, isLoading, isError } = useEvents();

  // Filter for donations to this specific campaign, sorted by ledger descending.
  // DonationEvent: { campaign_id, donor, amount, total_raised, accepted_token, comment }
  const donations = allEvents
    ?.flatMap((event) => {
      const donation = parseDonationEvent(event);
      return donation && donation.campaignId === campaignId.toString() ? [{ event, donation }] : [];
    })
    .sort((a, b) => Number(b.event.ledger) - Number(a.event.ledger));

  // Each amount is in raw units of that donation's accepted_token, so its
  // symbol and decimals come from the token instead of being assumed XLM.
  const { data: tokenMetas } = useTokenMetadataBatch(
    tokensNeedingMetadata(
      new Set(donations?.map(({ donation }) => donation.acceptedToken ?? UNKNOWN_TOKEN)),
    ),
  );

  if (isLoading) {
    return (
      <Card className="h-full">
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <Heart className="w-4 h-4 text-primary" /> Recent Donations
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4" aria-busy="true" aria-label="Loading recent donations">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex gap-3 items-center">
              <Skeleton className="h-8 w-8 rounded-full shrink-0" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3 w-3/4" />
                <Skeleton className="h-2 w-1/4" />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    );
  }

  if (isError) {
    return (
      <Card className="h-full">
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <Heart className="w-4 h-4 text-primary" /> Recent Donations
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center py-8 text-destructive text-sm">
            Unable to load recent donations
          </div>
        </CardContent>
      </Card>
    );
  }

  const visibleDonations = donations?.slice(0, visibleCount);
  const hasMore = Boolean(donations && visibleCount < donations.length);

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between pb-4">
        <CardTitle className="text-lg flex items-center gap-2">
          <Heart className="w-4 h-4 text-primary fill-primary/20" /> Recent
          Donations
        </CardTitle>
        {Boolean(donations?.length) && (
          <Link
            href={`/activity?search=${encodeURIComponent(campaignId.toString())}`}
            aria-label={`View all activity for campaign ${campaignId}`}
            className="text-xs text-muted-foreground hover:text-primary transition-colors"
          >
            View All
          </Link>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {visibleDonations && visibleDonations.length > 0 ? (
          <div className="space-y-4">
            {visibleDonations.map(({ event, donation }) => {
              const donorAddress = donation.donor;
              const message = donation.comment ? sanitizeMessage(donation.comment) : "";
              const tokenId = donation.acceptedToken ?? UNKNOWN_TOKEN;
              const tokenMeta = tokenMetas?.[tokenId];
              const { symbol, decimals } = describeToken(tokenId, tokenMeta);
              const amount = formatTokenAmount(donation.amount ?? 0n, decimals);
              // describeToken falls back to 7 decimals until metadata loads, so only
              // pre-fill "Donate again" once the real decimals are known.
              const decimalsKnown = tokenId === NATIVE_XLM_CONTRACT_ID || Boolean(tokenMeta);
              return (
                <div
                  key={event.id}
                  className="flex gap-3 items-center border-b last:border-0 pb-4 last:pb-0"
                >
                  <DonorAvatar
                    address={donorAddress}
                    name={donorAddress ? `Donor ${donorAddress.slice(0, 8)}` : "Anonymous donor"}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm truncate">
                      <span className="font-bold">
                        {amount} {symbol}
                      </span>{" "}
                      donated by{" "}
                      {donorAddress ? (
                        <AddressLink address={donorAddress} className="text-muted-foreground" />
                      ) : (
                        <span className="font-medium text-muted-foreground">Anonymous</span>
                      )}
                    </p>
                    {message && (
                      <p className="text-xs italic text-foreground/80 mt-0.5 break-words">
                        &ldquo;{message}&rdquo;
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {event.createdAt ? (
                        <RelativeTime
                          date={new Date(event.createdAt)}
                          fallback={`Ledger ${event.ledger}`}
                        />
                      ) : (
                        `Ledger ${event.ledger}`
                      )}
                    </p>
                  </div>
                  {onDonateAgain && decimalsKnown && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="shrink-0 h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-primary"
                      onClick={() => onDonateAgain(amount)}
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      Donate again
                    </Button>
                  )}
                </div>
              );
            })}
            {hasMore && (
              <div className="pt-2 flex justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full text-xs"
                  onClick={() => setBatch({ campaignId, count: visibleCount + BATCH_SIZE })}
                >
                  Load more
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-col items-center text-center py-10 gap-4"
          >
            <div className="flex items-center justify-center w-14 h-14 rounded-full bg-primary/10">
              <HeartHandshake className="w-7 h-7 text-primary" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">Be the first donor!</p>
              <p className="text-xs text-muted-foreground">
                No donations yet. Your support can make it happen.
              </p>
            </div>
            {onDonate && (
              <Button size="sm" onClick={onDonate} className="gap-2 mt-1">
                <Heart className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                Donate Now
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
