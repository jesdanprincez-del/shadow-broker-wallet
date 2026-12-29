import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

export type TabName = 'home' | 'swap' | 'explore' | 'activity' | 'settings';

export type RouteName =
  | 'send'
  | 'receive'
  | 'tokenDetail'
  | 'tokenImport'
  | 'accounts'
  | 'security'
  | 'revealSecret'
  | 'network'
  | 'sandbox';

export interface Route {
  name: RouteName;
  params?: Record<string, unknown>;
  key: number;
}

export interface SwapRequest {
  tokenKey: string | null;
  nonce: number;
}

interface NavigationContextValue {
  tab: TabName;
  setTab: (tab: TabName) => void;
  stack: Route[];
  current: Route | null;
  push: (name: RouteName, params?: Record<string, unknown>) => void;
  pop: () => void;
  popToRoot: () => void;
  /** Switch to the Swap tab, optionally preselecting a token to sell. */
  openSwap: (tokenKey?: string | null) => void;
  swapRequest: SwapRequest | null;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

export function NavigationProvider({ children }: { children: React.ReactNode }) {
  const [tab, setTabState] = useState<TabName>('home');
  const [stack, setStack] = useState<Route[]>([]);
  const [swapRequest, setSwapRequest] = useState<SwapRequest | null>(null);
  const keyRef = useRef(0);
  const nonceRef = useRef(0);

  const push = useCallback((name: RouteName, params?: Record<string, unknown>) => {
    keyRef.current += 1;
    const route: Route = { name, params, key: keyRef.current };
    setStack(prev => [...prev, route]);
  }, []);

  const pop = useCallback(() => {
    setStack(prev => prev.slice(0, -1));
  }, []);

  const popToRoot = useCallback(() => {
    setStack([]);
  }, []);

  const setTab = useCallback((next: TabName) => {
    setStack([]);
    setTabState(next);
  }, []);

  const openSwap = useCallback((tokenKey?: string | null) => {
    nonceRef.current += 1;
    setStack([]);
    setTabState('swap');
    setSwapRequest({ tokenKey: tokenKey ?? null, nonce: nonceRef.current });
  }, []);

  const value = useMemo<NavigationContextValue>(
    () => ({
      tab,
      setTab,
      stack,
      current: stack.length ? stack[stack.length - 1] : null,
      push,
      pop,
      popToRoot,
      openSwap,
      swapRequest,
    }),
    [tab, setTab, stack, push, pop, popToRoot, openSwap, swapRequest],
  );

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

export function useNavigation(): NavigationContextValue {
  const ctx = useContext(NavigationContext);
  if (!ctx) {
    throw new Error('useNavigation must be used inside NavigationProvider');
  }
  return ctx;
}
