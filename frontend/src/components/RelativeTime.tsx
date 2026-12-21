"use client";

import { useCallback, useSyncExternalStore } from "react";
import { formatDistanceToNow } from "date-fns";

export interface RelativeTimeProps {
  date: Date;
  fallback?: string;
  intervalMs?: number;
}

// Server output and the first client render must match, so before the client
// takes over the absolute date is shown in a fixed locale and time zone.
const utcFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

function absoluteUtc(time: number): string {
  return `${utcFormatter.format(time)} UTC`;
}

const subscribeNever = () => () => {};

/**
 * Renders "3 days ago" / "in 14 days" as a `<time>` element, with the absolute
 * date in `title`. The clock is read through an external store, so re-rendering
 * with a new `Date` for the same instant keeps the same interval.
 */
export function RelativeTime({ date, fallback, intervalMs = 60000 }: RelativeTimeProps) {
  const time = date.getTime();

  const subscribe = useCallback(
    (onTick: () => void) => {
      const timer = setInterval(onTick, intervalMs);
      return () => clearInterval(timer);
    },
    [intervalMs],
  );

  // date-fns formats both past ("3 days ago") and future ("in 14 days") times.
  const relative = useSyncExternalStore(
    subscribe,
    () => formatDistanceToNow(new Date(time), { addSuffix: true }),
    () => null,
  );
  const fullDate = useSyncExternalStore(
    subscribeNever,
    () => new Date(time).toLocaleString(),
    () => absoluteUtc(time),
  );

  return (
    <time dateTime={new Date(time).toISOString()} title={fullDate}>
      {relative ?? fallback ?? fullDate}
    </time>
  );
}
