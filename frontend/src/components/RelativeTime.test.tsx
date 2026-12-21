import React from "react";
import { render, screen, act } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { RelativeTime } from "./RelativeTime";
import "@testing-library/jest-dom";

describe("RelativeTime", () => {
  const SYSTEM_TIME = new Date("2026-06-24T12:00:00Z");

  beforeEach(() => {
    // Lock the system clock to a fixed base date for deterministic testing
    vi.useFakeTimers();
    vi.setSystemTime(SYSTEM_TIME);
  });

  afterEach(() => {
    // Clean up and restore real timers after each test
    vi.useRealTimers();
  });

  it('renders immediate state ("just now" / "less than a minute ago")', () => {
    // Pass a timestamp just 5 seconds behind the locked system time
    const date = new Date(SYSTEM_TIME.getTime() - 5 * 1000);
    render(<RelativeTime date={date} />);

    // date-fns natively outputs "less than a minute ago", so we support both common formats
    expect(screen.getByText(/less than a minute ago|just now/i)).toBeInTheDocument();
  });

  it("renders custom fallback text when provided", () => {
    const date = new Date(SYSTEM_TIME.getTime() - 5 * 1000);
    render(<RelativeTime date={date} fallback="Loading time..." />);

    expect(screen.getByText(/less than a minute ago|just now/i)).toBeInTheDocument();
  });

  describe("Minute Range & Bound Check", () => {
    it("renders exactly 1 minute ago", () => {
      // Exactly 60 seconds older
      const date = new Date(SYSTEM_TIME.getTime() - 60 * 1000);
      render(<RelativeTime date={date} />);

      expect(screen.getByText(/1 minute ago/i)).toBeInTheDocument();
    });

    it("renders multiple minutes ago", () => {
      // 15 minutes older
      const date = new Date(SYSTEM_TIME.getTime() - 15 * 60 * 1000);
      render(<RelativeTime date={date} />);

      expect(screen.getByText(/15 minutes ago/i)).toBeInTheDocument();
    });
  });

  describe("Hour Range & Bound Check", () => {
    it("renders exactly 1 hour ago", () => {
      // Exactly 60 minutes older
      const date = new Date(SYSTEM_TIME.getTime() - 60 * 60 * 1000);
      render(<RelativeTime date={date} />);

      // date-fns typically prefixes with "about" for hours
      expect(screen.getByText(/about 1 hour ago|1 hour ago/i)).toBeInTheDocument();
    });

    it("renders multiple hours ago", () => {
      // 5 hours older
      const date = new Date(SYSTEM_TIME.getTime() - 5 * 60 * 60 * 1000);
      render(<RelativeTime date={date} />);

      expect(screen.getByText(/about 5 hours ago|5 hours ago/i)).toBeInTheDocument();
    });
  });

  describe("Day Range", () => {
    it("renders multiple days ago", () => {
      // 3 days older
      const date = new Date(SYSTEM_TIME.getTime() - 3 * 24 * 60 * 60 * 1000);
      render(<RelativeTime date={date} />);

      expect(screen.getByText(/3 days ago/i)).toBeInTheDocument();
    });
  });

  describe("Future Timestamps", () => {
    it("handles future timestamps correctly (e.g., in 10 minutes)", () => {
      // 10 minutes into the future
      const date = new Date(SYSTEM_TIME.getTime() + 10 * 60 * 1000);
      render(<RelativeTime date={date} />);

      expect(screen.getByText(/in 10 minutes/i)).toBeInTheDocument();
    });
  });

  describe("Interval Timer Updates", () => {
    it("updates relative time string as time advances", () => {
      const date = new Date(SYSTEM_TIME.getTime() - 5 * 1000); // 5s ago
      render(<RelativeTime date={date} intervalMs={30000} />);

      expect(screen.getByText(/less than a minute ago/i)).toBeInTheDocument();

      // Advance time by 60s
      act(() => {
        vi.advanceTimersByTime(60000);
      });

      expect(screen.getByText(/1 minute ago/i)).toBeInTheDocument();

      // Advance time by 10 minutes
      act(() => {
        vi.advanceTimersByTime(10 * 60 * 1000);
      });

      expect(screen.getByText(/11 minutes ago/i)).toBeInTheDocument();
    });

    it("clears interval timer on unmount without memory leaks", () => {
      const clearIntervalSpy = vi.spyOn(global, "clearInterval");
      const date = new Date(SYSTEM_TIME.getTime() - 30 * 1000);
      const { unmount } = render(<RelativeTime date={date} intervalMs={10000} />);

      unmount();

      expect(clearIntervalSpy).toHaveBeenCalled();
      clearIntervalSpy.mockRestore();
    });
  });

  describe("Markup", () => {
    it("renders a time element with a machine-readable dateTime", () => {
      const date = new Date(SYSTEM_TIME.getTime() - 3 * 24 * 60 * 60 * 1000);
      render(<RelativeTime date={date} />);

      const time = screen.getByText(/3 days ago/i);
      expect(time.tagName).toBe("TIME");
      expect(time).toHaveAttribute("dateTime", date.toISOString());
      expect(time).toHaveAttribute("title", date.toLocaleString());
    });

    it("server-renders the absolute date instead of a punctuation placeholder", () => {
      const date = new Date("2026-06-21T09:30:00Z");
      const html = renderToString(<RelativeTime date={date} />);

      expect(html).not.toContain("...");
      expect(html).toContain("<time");
      expect(html).toContain('dateTime="2026-06-21T09:30:00.000Z"');
      expect(html).toContain("Jun 21, 2026, 9:30 AM UTC");
    });

    it("server-renders a custom fallback when one is given", () => {
      const html = renderToString(
        <RelativeTime date={new Date("2026-06-21T09:30:00Z")} fallback="Recently" />,
      );
      expect(html).toContain(">Recently</time>");
    });
  });

  describe("Stable timer", () => {
    it("keeps the interval when re-rendered with a new Date for the same instant", () => {
      const setIntervalSpy = vi.spyOn(global, "setInterval");
      const clearIntervalSpy = vi.spyOn(global, "clearInterval");
      const time = SYSTEM_TIME.getTime() - 15 * 60 * 1000;

      const { rerender } = render(<RelativeTime date={new Date(time)} />);
      const started = setIntervalSpy.mock.calls.length;
      rerender(<RelativeTime date={new Date(time)} />);
      rerender(<RelativeTime date={new Date(time)} />);

      expect(started).toBe(1);
      expect(setIntervalSpy).toHaveBeenCalledTimes(1);
      expect(clearIntervalSpy).not.toHaveBeenCalled();
      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
    });

    it("shows the new time when the timestamp itself changes", () => {
      const { rerender } = render(
        <RelativeTime date={new Date(SYSTEM_TIME.getTime() - 15 * 60 * 1000)} />,
      );
      rerender(<RelativeTime date={new Date(SYSTEM_TIME.getTime() - 3 * 24 * 60 * 60 * 1000)} />);

      expect(screen.getByText(/3 days ago/i)).toBeInTheDocument();
    });
  });
});
