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
import {
  fetchOnChainPrices,
  priceInfoFromOnChain,
  type OnChainPrice,
  type PriceInfo,
} from '../core/poolPrices';
import {
  discoverIncomingTokens,
  fetchIncomingTransfers,
  incomingScanRange,
  MAX_INCOMING_TOKENS,
  type IncomingAsset,
} from '../core/incoming';
import { BALANCE_POLL_MS } from '../core/config';
import { useSettings } from './SettingsContext';
import { useWallet } from './WalletContext';

export type DataStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface NativeIncomingReceipt {
  id: string;
  chainId: number;
  /** Exact integer base units (wei) as a decimal string. */
  amount: string;
  blockNumber: number | null;
  detectedAt: number;
}

interface ChainDataContextValue {
  chain: ChainConfig;
  tokens: Token[];
  /** Exact integer balances keyed by tokenKey. undefined = call failed for that token. */
  balances: Record<string, bigint | undefined>;
  pricesUsd: Record<string, number>;
  /** Market or on-chain source metadata for each price in pricesUsd. */
  priceInfo: Record<string, PriceInfo>;
  onchainPrices: Record<string, OnChainPrice>;
  /** Number of tokens currently using an on-chain pool price. */
  onchainPriceCount: number;
  /** Number using a shallow (< $1,000 liquidity) on-chain pool price (excluded from portfolio total). */
  lowLiquidityPriceCount: number;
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
  priceInfoOf: (token: Token) => PriceInfo | null;
  usdValueOf: (token: Token) => number | null;
  /** Balance converted to the selected fiat currency, or null when unavailable. */
  fiatValueOf: (token: Token) => number | null;
  totalFiatValue: number | null;
  fiatRate: number | null;
  /** Unknown tokens/native receipts detected as incoming and awaiting manual review. */
  incoming: IncomingAsset[];
  nativeIncoming: NativeIncomingReceipt | null;
  /** Hide an incoming token (persisted) or dismiss a native receipt (local). */
  dismissIncoming: (asset: IncomingAsset) => void;
  /** Manually import a detected token after review. Returns false if it could not be added. */
  addIncomingToken: (asset: IncomingAsset) => boolean;
  dismissNativeIncoming: () => void;
}

const ChainDataContext = createContext<ChainDataContextValue | null>(null);

export function ChainDataProvider({ children }: { children: React.ReactNode }) {
  const { settings, tokens, addCustomToken, updateSettings } = useSettings();
  const { activeAccount } = useWallet();
  const owner = activeAccount?.address ?? null;
  const chain = chainByKey(settings.network);

  const [balances, setBalances] = useState<Record<string, bigint | undefined>>({});
  const [pricesUsd, setPricesUsd] = useState<Record<string, number>>({});
  const [priceInfo, setPriceInfo] = useState<Record<string, PriceInfo>>({});
  const [onchainPrices, setOnchainPrices] = useState<Record<string, OnChainPrice>>({});
  const [fxRates, setFxRates] = useState<Record<string, number>>({});
  const [status, setStatus] = useState<DataStatus>('idle');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [pricesAvailable, setPricesAvailable] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [blockNumber, setBlockNumber] = useState<number | null>(null);
  const [incoming, setIncoming] = useState<IncomingAsset[]>([]);
  const [nativeIncoming, setNativeIncoming] = useState<NativeIncomingReceipt | null>(null);

  const requestSeq = useRef(0);
  const hasLoadedRef = useRef(false);
  const scopeRef = useRef<string>('');
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const lastScannedBlockRef = useRef<number | null>(null);
  const prevNativeBalanceRef = useRef<bigint | null>(null);
  const incomingScanRef = useRef<object | null>(null);
  const onchainCacheRef = useRef<{ key: string; at: number; data: Record<string, OnChainPrice> }>({
    key: '',
    at: 0,
    data: {},
  });

  const tokenSignature = useMemo(() => tokens.map(t => `${keyOf(t)}:${t.decimals}`).join('|'), [tokens]);
  const scope = `${chain.chainId}:${owner ?? ''}:${tokenSignature}`;

  const loadPrices = useCallback(
    async (activeChain: ChainConfig, activeTokens: Token[], seq: number) => {
      if (activeChain.isTestnet || !settings.showFiat) {
        setPricesUsd({});
        setPriceInfo({});
        setOnchainPrices({});
        setFxRates({});
        setPricesAvailable(false);
        return;
      }
      const [pricesResult, ratesResult] = await Promise.allSettled([
        fetchUsdPrices(activeTokens),
        fetchFxRates(),
      ]);
      if (seq !== requestSeq.current) {
        return;
      }
      const externalOk = pricesResult.status === 'fulfilled';
      const external: Record<string, number> = externalOk ? pricesResult.value : {};
      const rates: Record<string, number> = ratesResult.status === 'fulfilled' ? ratesResult.value : {};
      if (Object.keys(rates).length) {
        setFxRates(rates);
      }

      // On-chain pool-reserve fallback for tokens missing from the market feed.
      // No minimum-liquidity cut-off: any non-zero pool yields a labelled price.
      // The scan is throttled to once per minute per chain/token list because it
      // batches many factory getPair/reserve calls and prices move slowly.
      let onchain: Record<string, OnChainPrice> = {};
      if (settings.showOnchainPrices) {
        const cacheKey = `${activeChain.chainId}:${activeTokens.map(t => keyOf(t)).join('|')}`;
        const now = Date.now();
        const cache = onchainCacheRef.current;
        const reusable = cache.key === cacheKey ? cache.data : {};
        const due = cache.key !== cacheKey || now - cache.at >= 60_000;
        if (due) {
          try {
            const fetched = await fetchOnChainPrices({
              rpc: getRpc(activeChain.chainId),
              chain: activeChain,
              tokens: activeTokens,
              externalPrices: external,
            });
            if (seq !== requestSeq.current) {
              return;
            }
            onchainCacheRef.current = { key: cacheKey, at: now, data: fetched };
            onchain = fetched;
          } catch {
            if (seq !== requestSeq.current) {
              return;
            }
            onchain = reusable;
            // Keep any previously loaded prices if both feeds are unreachable.
            if (!externalOk && Object.keys(onchain).length === 0) {
              return;
            }
          }
        } else {
          onchain = reusable;
        }
      }
      if (!externalOk && Object.keys(onchain).length === 0) {
        // Keep prior prices while offline; never clear displayed values on a transient failure.
        return;
      }

      const merged: Record<string, number> = { ...external };
      const info: Record<string, PriceInfo> = {};
      for (const [key, price] of Object.entries(merged)) {
        info[key] = { source: 'market', priceUsd: price };
      }
      const usedOnchain: Record<string, OnChainPrice> = {};
      for (const [key, record] of Object.entries(onchain)) {
        if (merged[key] == null) {
          merged[key] = record.priceUsd;
        }
        if (merged[key] === record.priceUsd) {
          info[key] = priceInfoFromOnChain(record);
          usedOnchain[key] = record;
        }
      }
      // A pool-derived WBNB price also prices the native coin for the UI.
      const nativeKey = `${activeChain.chainId}:native`;
      const wbnbKey = `${activeChain.chainId}:${activeChain.pancake.wbnb.toLowerCase()}`;
      if (merged[nativeKey] == null && merged[wbnbKey] != null) {
        merged[nativeKey] = merged[wbnbKey];
        info[nativeKey] = info[wbnbKey];
      }
      setPricesUsd(merged);
      setPriceInfo(info);
      setOnchainPrices(usedOnchain);
      setPricesAvailable(Object.keys(merged).length > 0);
    },
    [settings.showFiat, settings.showOnchainPrices],
  );

  const scanIncoming = useCallback(
    async (activeChain: ChainConfig, activeOwner: string, activeTokens: Token[], latestBlock: number | null) => {
      if (latestBlock == null || latestBlock <= 0 || incomingScanRef.current) {
        return;
      }
      const range = incomingScanRange(latestBlock, lastScannedBlockRef.current);
      if (!range) {
        return;
      }
      const scopeAtStart = scopeRef.current;
      // Advance the cursor before awaiting so overlapping polls cannot rescan the same blocks.
      lastScannedBlockRef.current = range.to;
      const runMarker = {};
      incomingScanRef.current = runMarker;
      const task = (async () => {
        try {
          const rpc = getRpc(activeChain.chainId);
          const transfers = await fetchIncomingTransfers(rpc, activeOwner, range.from, range.to);
          if (!transfers.length || scopeRef.current !== scopeAtStart) {
            return;
          }
          const known = new Set(activeTokens.map(t => keyOf(t).toLowerCase()));
          const hidden = new Set(Object.keys(settingsRef.current.dismissedIncoming).map(k => k.toLowerCase()));
          const assets = await discoverIncomingTokens({
            rpc,
            chainId: activeChain.chainId,
            owner: activeOwner,
            transfers,
            filter: { knownTokenKeys: known, hiddenTokenKeys: hidden },
          });
          if (!assets.length || scopeRef.current !== scopeAtStart) {
            return;
          }
          // Re-check in case a token was imported or dismissed while metadata was loading.
          const latestKnown = new Set(tokensRef.current.map(t => keyOf(t).toLowerCase()));
          const latestHidden = new Set(Object.keys(settingsRef.current.dismissedIncoming).map(k => k.toLowerCase()));
          const fresh = assets.filter(a => {
            const key = `${a.chainId}:${a.address.toLowerCase()}`;
            return !latestKnown.has(key) && !latestHidden.has(key);
          });
          if (!fresh.length) {
            return;
          }
          setIncoming(prev => {
            const byAddress = new Map<string, IncomingAsset>();
            for (const item of [...fresh, ...prev]) {
              const key = `${item.chainId}:${item.address.toLowerCase()}`;
              if (!byAddress.has(key)) {
                byAddress.set(key, item);
              }
            }
            return Array.from(byAddress.values())
              .sort((a, b) => (b.blockNumber ?? 0) - (a.blockNumber ?? 0))
              .slice(0, MAX_INCOMING_TOKENS);
          });
        } catch {
          // Incoming scanning is best-effort and must never break balance loading.
        } finally {
          if (incomingScanRef.current === runMarker) {
            incomingScanRef.current = null;
          }
        }
      })();
      await task;
    },
    [],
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
        // Native incoming detection: any balance increase after the first load.
        const previousNative = prevNativeBalanceRef.current;
        if (previousNative != null && result.nativeBalance > previousNative) {
          const delta = result.nativeBalance - previousNative;
          setNativeIncoming({
            id: `native:${chain.chainId}:${block ?? 0}:${delta.toString()}`,
            chainId: chain.chainId,
            amount: delta.toString(),
            blockNumber: block,
            detectedAt: Date.now(),
          });
        }
        prevNativeBalanceRef.current = result.nativeBalance;

        hasLoadedRef.current = true;
        setBalances(next);
        setBlockNumber(block);
        setLastUpdated(Date.now());
        setError(null);
        setOffline(false);
        setStatus('ready');
        // Scan recent Transfer logs for unknown incoming BEP-20 tokens (best effort).
        void scanIncoming(chain, owner, activeTokens, block);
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
    [owner, chain, loadPrices, scanIncoming],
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
      setIncoming([]);
      setNativeIncoming(null);
      lastScannedBlockRef.current = null;
      prevNativeBalanceRef.current = null;
      incomingScanRef.current = null;
    }
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, owner]);

  // Re-fetch USD prices/on-chain prices only when a price setting or network
  // changes. Currency changes only convert the already-loaded USD values, so
  // they must not trigger another price/RPC scan.
  useEffect(() => {
    if (!owner) {
      return;
    }
    loadPrices(chain, tokensRef.current, requestSeq.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.showFiat, settings.showOnchainPrices, chain.chainId]);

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

  const priceInfoOf = useCallback(
    (token: Token) => priceInfo[keyOf(token)] ?? null,
    [priceInfo],
  );

  const dismissIncoming = useCallback(
    (asset: IncomingAsset) => {
      setIncoming(prev =>
        prev.filter(item => !(item.chainId === asset.chainId && item.address.toLowerCase() === asset.address.toLowerCase())),
      );
      const key = `${asset.chainId}:${asset.address.toLowerCase()}`;
      const current = settingsRef.current.dismissedIncoming;
      if (!current[key]) {
        updateSettings({ dismissedIncoming: { ...current, [key]: true } });
      }
    },
    [updateSettings],
  );

  const addIncomingToken = useCallback(
    (asset: IncomingAsset): boolean => {
      if (asset.kind !== 'token' || !asset.token) {
        return false;
      }
      const added = addCustomToken(asset.token);
      setIncoming(prev =>
        prev.filter(item => !(item.chainId === asset.chainId && item.address.toLowerCase() === asset.address.toLowerCase())),
      );
      const key = `${asset.chainId}:${asset.address.toLowerCase()}`;
      const current = settingsRef.current.dismissedIncoming;
      if (!current[key]) {
        updateSettings({ dismissedIncoming: { ...current, [key]: true } });
      }
      return added;
    },
    [addCustomToken, updateSettings],
  );

  const dismissNativeIncoming = useCallback(() => setNativeIncoming(null), []);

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
      const info = priceInfo[keyOf(token)];
      // Shallow-pool on-chain prices are trivial to manipulate; show them per token
      // with a warning, but never let them inflate the portfolio total.
      if (info?.source === 'onchain' && info.lowLiquidity) {
        continue;
      }
      const usd = usdValueOf(token);
      if (usd != null) {
        total += usd;
        any = true;
      }
    }
    return any ? total * fiatRate : null;
  }, [tokens, fiatEnabled, fiatRate, usdValueOf, priceInfo]);

  const onchainPriceCount = useMemo(
    () => Object.values(priceInfo).filter(info => info.source === 'onchain').length,
    [priceInfo],
  );
  const lowLiquidityPriceCount = useMemo(
    () => Object.values(priceInfo).filter(info => info.source === 'onchain' && info.lowLiquidity).length,
    [priceInfo],
  );

  const value = useMemo<ChainDataContextValue>(
    () => ({
      chain,
      tokens,
      balances,
      pricesUsd,
      priceInfo,
      onchainPrices,
      onchainPriceCount,
      lowLiquidityPriceCount,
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
      priceInfoOf,
      usdValueOf,
      fiatValueOf,
      totalFiatValue,
      fiatRate,
      incoming,
      nativeIncoming,
      dismissIncoming,
      addIncomingToken,
      dismissNativeIncoming,
    }),
    [
      chain,
      tokens,
      balances,
      pricesUsd,
      priceInfo,
      onchainPrices,
      onchainPriceCount,
      lowLiquidityPriceCount,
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
      priceInfoOf,
      usdValueOf,
      fiatValueOf,
      totalFiatValue,
      fiatRate,
      incoming,
      nativeIncoming,
      dismissIncoming,
      addIncomingToken,
      dismissNativeIncoming,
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
