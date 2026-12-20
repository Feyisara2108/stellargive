"use client";

import React, { createContext, useContext, useState, useCallback } from "react";
import { WalletContext } from "@/lib/WalletProvider";

/**
 * Mock wallet context for E2E / CI testing without a browser wallet extension.
 * Activated via `NEXT_PUBLIC_USE_MOCK_WALLET=true`; in that mode `@/lib/wallet`
 * also skips the real wallets and signs by returning the transaction as-is.
 *
 * Provides the same `WalletContextType` interface as the real WalletProvider
 * so all downstream components (`WalletConnect`, `useDonate`, etc.) work
 * without modification.
 */

// Default predictable test address (valid Stellar G-address format)
const DEFAULT_MOCK_ADDRESS = "GTEST7SRIEMJXLK3LXKLS5RQ7JLDUZQUDVFNLWIM6DEDCZM5WLPSERV";

// A fake signed-transaction XDR returned by mock signTransaction.
const DEFAULT_MOCK_SIGNED_TX_XDR = "AAAAAgAAAABNMOCKTXaaaaaaaaaaaaaAAAAAAAAAAAAAAAAAAAA";

// A deterministic mock transaction hash for success dialogs.
export const MOCK_TX_HASH = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";

interface MockWalletContextType {
  address: string | null;
  isConnected: boolean;
  connect: () => Promise<boolean>;
  disconnect: () => void;
  // Extra mock controls for test scripts
  setMockAddress: (addr: string) => void;
  setMockBalance: (bal: string) => void;
  setMockSignedTxXdr: (xdr: string) => void;
  mockBalance: string;
  mockSignedTxXdr: string;
}

const MockWalletContext = createContext<MockWalletContextType | undefined>(undefined);

interface MockWalletWindow extends Window {
  __mockWallet?: {
    address: string | null;
    signedTxXdr: string;
    connected: boolean;
  };
  __mockWalletDisconnected?: boolean;
  __mockWalletAddress?: string;
  __mockWalletWrongNetwork?: boolean;
}

/**
 * Exposes the mock wallet state on `window.__mockWallet` so Playwright tests
 * can read it.
 */
function installFreighterMocks(address: string | null, signedTxXdr: string, connected: boolean) {
  if (typeof window !== "undefined") {
    // Patch window.__mockWallet so Playwright tests can read/set state
    (window as unknown as MockWalletWindow).__mockWallet = {
      address,
      signedTxXdr,
      connected,
    };
  }
}

export function MockWalletProvider({ children }: { children: React.ReactNode }) {
  const [address, setAddress] = useState<string | null>(() => {
    const w = typeof window === "undefined" ? undefined : (window as unknown as MockWalletWindow);
    if (w?.__mockWalletDisconnected) return null;
    return typeof w?.__mockWalletAddress === "string" ? w.__mockWalletAddress : DEFAULT_MOCK_ADDRESS;
  });
  const [isConnected, setIsConnected] = useState(() => {
    const w = typeof window === "undefined" ? undefined : (window as unknown as MockWalletWindow);
    return !w?.__mockWalletDisconnected; // auto-connect for E2E
  });
  const [address, setAddress] = useState<string | null>(DEFAULT_MOCK_ADDRESS);
  const [isConnected, setIsConnected] = useState(true); // auto-connect for E2E
  const [isWrongNetwork, setIsWrongNetwork] = useState(false);
  const [mockBalance, setMockBalance] = useState("1000.0000000");
  const [mockSignedTxXdr, setMockSignedTxXdr] = useState(DEFAULT_MOCK_SIGNED_TX_XDR);

  // E2E overrides are read in the state initialisers above (guarded for SSR).
  // A Playwright spec can `page.addInitScript` either of:
  //   window.__mockWalletAddress      — pin the connected account
  //   window.__mockWalletDisconnected — start signed out
  //   window.__mockWalletWrongNetwork — start on the wrong network
  React.useEffect(() => {
    const w = window as unknown as MockWalletWindow;
    if (w.__mockWalletDisconnected) {
      setAddress(null);
      setIsConnected(false);
    } else if (typeof w.__mockWalletAddress === "string") {
      setAddress(w.__mockWalletAddress);
    }
    if (w.__mockWalletWrongNetwork) setIsWrongNetwork(true);
  }, []);

  // Install global mocks on mount, keeping them in sync with the mock state.
  React.useEffect(() => {
    installFreighterMocks(address, mockSignedTxXdr, isConnected);
  }, [address, mockSignedTxXdr, isConnected]);

  const connect = useCallback(async (): Promise<boolean> => {
    const override = (window as unknown as MockWalletWindow).__mockWalletAddress;
    const next = typeof override === "string" ? override : DEFAULT_MOCK_ADDRESS;
    setAddress(next);
    setIsConnected(true);
    return true;
  }, []);

  const disconnect = useCallback(() => {
    setAddress(null);
    setIsConnected(false);
  }, []);

  const setMockAddress = useCallback((addr: string) => {
    setAddress(addr);
  }, []);

  return (
    <MockWalletContext.Provider
      value={{
        address,
        isConnected,
        connect,
        disconnect,
        setMockAddress,
        setMockBalance,
        setMockSignedTxXdr,
        mockBalance,
        mockSignedTxXdr,
      }}
    >
      <WalletContext.Provider
        value={{
          address,
          isConnected,
          walletNetwork: process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE || null,
          isWrongNetwork,
          connect,
          disconnect,
          switchNetwork: async () => ({ supported: false, success: false }),
        }}
      >
        {children}
      </WalletContext.Provider>
    </MockWalletContext.Provider>
  );
}

/**
 * Hook that provides the same shape as `useWallet()` from the real provider.
 * Falls back to the standard interface expected by all components.
 */
export const useMockWallet = () => {
  const context = useContext(MockWalletContext);
  if (!context) {
    throw new Error("useMockWallet must be used within a MockWalletProvider");
  }
  return context;
};
