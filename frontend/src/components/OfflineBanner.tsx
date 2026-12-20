"use client";

import React, { useState, useEffect, useSyncExternalStore } from "react";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { WifiOff, RefreshCw } from "lucide-react";

function subscribeOnline(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export function OfflineBanner() {
  const isOffline = !useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const [isRetrying, setIsRetrying] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    const handleOffline = () => onlineManager.setOnline(false);
    const handleOnline = () => onlineManager.setOnline(true);

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  const handleRetry = async () => {
    setIsRetrying(true);
    const online = typeof navigator !== "undefined" ? navigator.onLine : true;
    onlineManager.setOnline(online);
    try {
      await queryClient.refetchQueries();
    } catch {
      // ignore
    } finally {
      setIsRetrying(false);
    }
  };

  if (!isOffline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-banner"
      className="relative z-50 w-full bg-amber-600 dark:bg-amber-700 text-white px-4 py-2.5 shadow-md transition-all animate-in fade-in slide-in-from-top-4 duration-300"
    >
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-sm font-medium">
          <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>You are currently offline. Background refetches are paused.</span>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={handleRetry}
          disabled={isRetrying}
          className="h-8 text-xs font-semibold bg-white text-amber-900 hover:bg-amber-50 shrink-0 flex items-center gap-1.5"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isRetrying ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Retry
        </Button>
      </div>
    </div>
  );
}
