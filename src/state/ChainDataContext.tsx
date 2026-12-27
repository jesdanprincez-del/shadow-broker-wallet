import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import type { ChainConfig } from '../core/chains';
import { chainByKey } from '../core/chains';
import type { Token } from '../core/tokens';
import { keyOf } from '../core/tokens';
import { fetchBalances } from '../core/evm';
import { getRpc, isNetworkError } from '../core/rpc';
import { fetchFxRates, fetchUsdPrices } from '../core/prices';
import { BALANCE_POLL_MS } from '../core/config';
import { useSettings } from './SettingsContext';
import { useWallet } from './WalletContext';

export type DataStatus = 'idle' | 'loading' | 'ready' | 'error';

interface ChainDataContextValue {
  chain: ChainConfig;
  tokens: Token[];
  /** Exact integer balances keyed by tokenKey. undefined = call failed for that token. */
  balances: Record<string, bigint | undefined>;
  pricesUsd: Record<string, number>;
  fxRates: Record<string, number>;
  status: DataStatus;
  refreshing: boolean;
  error: string | null;
  offline: boolean;
  /** True when fiat estimates can be shown (mainnet + prices fetched). */
  fiatEnabled: boolean;
  pricesAvailable: boolean;
  lastUpdated: number | null;
  blockNumber: number | null;
  refresh: () => Promise<void>;
  balanceOf: (token: Token) => bigint | undefined;
  usdValueOf: (token: Token) => number | null;
  /** Balance converted to the selected fiat currency, or null when unavailable. */
  fiatValueOf: (token: Token) => number | null;
  totalFiatValue: number | null;
  fiatRate: number | null;
}

const ChainDataContext = createContext<ChainDataContextValue | null>(null);

export function ChainDataProvider({ children }: { children: React.ReactNode }) {
  const { settings, tokens } = useSettings();
  const { activeAccount } = useWallet();
  const owner = activeAccount?.address ?? null;
  const chain = chainByKey(settings.network);

  const [balances, setBalances] = useState<Record<string, bigint | undefined>>({});
  const [pricesUsd, setPricesUsd] = useState<Record<string, number>>({});
  const [fxRates, setFxRates] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<DataStatus>('idle');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [pricesAvailable, setPricesAvailable] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [blockNumber, setBlockNumber] = useState<number | null>(null);

  const requestSeq = useRef(0);
  const hasLoadedRef = useRef(false);
  const scopeRef = useRef<string>('');
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;

  const tokenSignature = useMemo(() => tokens.map(t => `${keyOf(t)}:${t.decimals}`).join('|'), [tokens]);
  const scope = `${chain.chainId}:${owner ?? ''}:${tokenSignature}`;

  const loadPrices = useCallback(
    async (activeChain: ChainConfig, activeTokens: Token[], seq: number) => {
      if (activeChain.isTestnet || !settings.showFiat) {
        setPricesUsd({});
        setFxRates({});
        setPricesAvailable(false);
        return;
      }
      try {
        const [prices, rates] = await Promise.all([
          fetchUsdPrices(activeTokens),
          fetchFxRates().catch(() => ({}) as Record<string, number>),
        ]);
        if (seq !== requestSeq.current) {
          return;
        }
        setPricesUsd(prices);
        setFxRates(rates);
        setPricesAvailable(Object.keys(prices).length > 0);
      } catch {
        if (seq === requestSeq.current) {
          // Keep any previous prices while offline; report prices as unavailable if none.
          setPricesAvailable(prev => prev);
        }
      }
    },
    [settings.showFiat],
  );

  const load = useCallback(
    async (silent: boolean) => {
      if (!owner) {
        return;
      }
      const seq = ++requestSeq.current;
      const activeTokens = tokensRef.current;
      const rpc = getRpc(chain.chainId);
      if (!silent) {
        setStatus(hasLoadedRef.current ? 'ready' : 'loading');
      }
      setRefreshing(true);
      try {
        const [result, block] = await Promise.all([
          fetchBalances(rpc, owner, activeTokens),
          rpc.getBlockNumber().catch(() => null),
        ]);
        if (seq !== requestSeq.current) {
          return;
        }
        const next: Record<string, bigint | undefined> = {};
        for (const token of activeTokens) {
          const key = keyOf(token);
          if (token.native) {
            next[key] = result.nativeBalance;
          } else if (result.balances[key] != null) {
            next[key] = result.balances[key];
          }
        }
        hasLoadedRef.current = true;
        setBalances(next);
        setBlockNumber(block);
        setLastUpdated(Date.now());
        setError(null);
        setOffline(false);
        setStatus('ready');
      } catch (e) {
        if (seq !== requestSeq.current) {
          return;
        }
        const offlineNow = isNetworkError(e);
        const message = offlineNow
          ? 'Unable to reach BNB Smart Chain RPC endpoints. Check your internet connection.'
          : (e as Error)?.message || 'Unable to load on-chain data.';
        setError(message);
        setOffline(offlineNow);
        if (!hasLoadedRef.current) {
          setStatus('error');
        }
      } finally {
        if (seq === requestSeq.current) {
          setRefreshing(false);
        }
      }
      // Prices load independently of RPC health.
      loadPrices(chain, activeTokens, seq);
    },
    [owner, chain, loadPrices],
  );

  // Reset state whenever the account, network or token list changes, then fetch.
  useEffect(() => {
    if (!owner) {
      return;
    }
    if (scopeRef.current !== scope) {
      scopeRef.current = scope;
      hasLoadedRef.current = false;
      requestSeq.current += 1;
      setBalances({});
      setStatus('loading');
      setError(null);
      setOffline(false);
      setLastUpdated(null);
      setBlockNumber(null);
    }
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, owner]);

  // Re-fetch fiat prices when the setting changes without resetting balances.
  useEffect(() => {
    if (!owner) {
      return;
    }
    loadPrices(chain, tokensRef.current, requestSeq.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.showFiat, chain.chainId, settings.currency]);

  // Foreground polling.
  useEffect(() => {
    if (!owner) {
      return;
    }
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        load(true);
      }
    }, BALANCE_POLL_MS);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        load(true);
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [owner, load]);

  const refresh = useCallback(async () => {
    await load(true);
  }, [load]);

  const fiatEnabled = !chain.isTestnet && settings.showFiat;
  const fiatRate = fiatEnabled ? fxRates[settings.currency] ?? (settings.currency === 'USD' ? 1 : null) : null;

  const balanceOf = useCallback(
    (token: Token) => {
      const key = keyOf(token);
      return key in balances ? balances[key] : undefined;
    },
    [balances],
  );

  const usdValueOf = useCallback(
    (token: Token): number | null => {
      if (!fiatEnabled) {
        return null;
      }
      const balance = balances[keyOf(token)];
      if (balance == null) {
        return null;
      }
      const price = pricesUsd[keyOf(token)];
      if (price == null) {
        return null;
      }
      return (Number(balance) / 10 ** token.decimals) * price;
    },
    [balances, pricesUsd, fiatEnabled],
  );

  const fiatValueOf = useCallback(
    (token: Token): number | null => {
      const usd = usdValueOf(token);
      if (usd == null || fiatRate == null) {
        return null;
      }
      return usd * fiatRate;
    },
    [usdValueOf, fiatRate],
  );

  const totalFiatValue = useMemo(() => {
    if (!fiatEnabled || fiatRate == null) {
      return null;
    }
    let total = 0;
    let any = false;
    for (const token of tokens) {
      const usd = usdValueOf(token);
      if (usd != null) {
        total += usd;
        any = true;
      }
    }
    return any ? total * fiatRate : null;
  }, [tokens, fiatEnabled, fiatRate, usdValueOf]);

  const value = useMemo<ChainDataContextValue>(
    () => ({
      chain,
      tokens,
      balances,
      pricesUsd,
      fxRates,
      status,
      refreshing,
      error,
      offline,
      fiatEnabled,
      pricesAvailable,
      lastUpdated,
      blockNumber,
      refresh,
      balanceOf,
      usdValueOf,
      fiatValueOf,
      totalFiatValue,
      fiatRate,
    }),
    [
      chain,
      tokens,
      balances,
      pricesUsd,
      fxRates,
      status,
      refreshing,
      error,
      offline,
      fiatEnabled,
      pricesAvailable,
      lastUpdated,
      blockNumber,
      refresh,
      balanceOf,
      usdValueOf,
      fiatValueOf,
      totalFiatValue,
      fiatRate,
    ],
  );

  return <ChainDataContext.Provider value={value}>{children}</ChainDataContext.Provider>;
}

export function useChainData(): ChainDataContextValue {
  const ctx = useContext(ChainDataContext);
  if (!ctx) {
    throw new Error('useChainData must be used inside ChainDataProvider');
  }
  return ctx;
}
