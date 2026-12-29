import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { STORAGE_KEYS, readJson, writeJson } from '../core/storage';
import { fetchTokenListLogos, validateLogoUrl, hostOfLogoUrl, isAllowedAutoLogoHost } from '../core/logos';
import { useSettings } from './SettingsContext';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 6000;

interface LogoCache {
  fetchedAt: number;
  logos: Record<string, string>;
}

interface TokenLogoContextValue {
  /** `chainId:lowercaseAddress` → verified https logo URL from public token lists. */
  registry: Record<string, string>;
  /** True while a network refresh of the public token lists is in progress. */
  refreshing: boolean;
  /** Number of registry entries currently held in memory. */
  count: number;
  /** Force a refresh from the public token list sources. */
  refresh: () => Promise<void>;
}

const TokenLogoContext = createContext<TokenLogoContextValue>({
  registry: {},
  refreshing: false,
  count: 0,
  refresh: async () => undefined,
});

function cleanCachedRegistry(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_CACHE_ENTRIES) {
      break;
    }
    if (!/^(56|97):0x[0-9a-f]{40}$/i.test(key) || typeof value !== 'string') {
      continue;
    }
    const checked = validateLogoUrl(value);
    const host = checked.url ? hostOfLogoUrl(checked.url) : null;
    if (!checked.valid || !checked.url || !host || !isAllowedAutoLogoHost(host)) {
      continue;
    }
    out[`${key.split(':')[0]}:${key.slice(key.indexOf(':') + 1).toLowerCase()}`] = checked.url;
    count += 1;
  }
  return out;
}

function readCache(raw: unknown): LogoCache | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const candidate = raw as Partial<LogoCache>;
  const logos = cleanCachedRegistry(candidate.logos);
  if (typeof candidate.fetchedAt !== 'number' || !Number.isFinite(candidate.fetchedAt)) {
    return Object.keys(logos).length > 0 ? { fetchedAt: 0, logos } : null;
  }
  return { fetchedAt: candidate.fetchedAt, logos };
}

/**
 * Loads public token-list logo URLs from multiple registries, caching only the
 * public URL map (never wallet or account data). A valid cache is shown
 * immediately; stale entries are refreshed in the background and kept as a
 * fallback if every source fails.
 */
export function TokenLogoProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useSettings();
  const autoLogos = settings.showCoinLogos;
  const [registry, setRegistry] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const cacheRef = useRef<LogoCache | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const mountedRef = useRef(true);
  const generationRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!autoLogos) {
      return;
    }
    if (inFlightRef.current) {
      return inFlightRef.current;
    }
    const generation = generationRef.current;
    const task = (async () => {
      if (mountedRef.current) {
        setRefreshing(true);
      }
      try {
        const logos = await fetchTokenListLogos();
        if (!mountedRef.current || generation !== generationRef.current) {
          return;
        }
        const cache: LogoCache = { fetchedAt: Date.now(), logos };
        cacheRef.current = cache;
        setRegistry(logos);
        await writeJson(STORAGE_KEYS.LOGO_CACHE, cache).catch(() => undefined);
      } catch {
        // Keep whatever cache is already displayed; stale logo URLs still work.
        if (mountedRef.current && cacheRef.current?.logos && generation === generationRef.current) {
          setRegistry(cacheRef.current.logos);
        }
      } finally {
        inFlightRef.current = null;
        if (mountedRef.current && generation === generationRef.current) {
          setRefreshing(false);
        }
      }
    })();
    inFlightRef.current = task;
    return task;
  }, [autoLogos]);

  useEffect(() => {
    if (!autoLogos) {
      setRefreshing(false);
      return undefined;
    }
    const generation = ++generationRef.current;
    let cancelled = false;
    (async () => {
      const stored = await readJson<unknown>(STORAGE_KEYS.LOGO_CACHE, null);
      const cached = readCache(stored);
      if (cancelled || generation !== generationRef.current) {
        return;
      }
      cacheRef.current = cached;
      if (cached && Object.keys(cached.logos).length > 0) {
        // Show cached URLs immediately, even if stale, then refresh when due.
        setRegistry(cached.logos);
      }
      if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS && Object.keys(cached.logos).length > 0) {
        return;
      }
      await refresh();
    })();
    return () => {
      cancelled = true;
      generationRef.current += 1;
    };
  }, [autoLogos, refresh]);

  const value = useMemo<TokenLogoContextValue>(
    () => ({
      registry,
      refreshing,
      count: Object.keys(registry).length,
      refresh,
    }),
    [registry, refreshing, refresh],
  );
  return <TokenLogoContext.Provider value={value}>{children}</TokenLogoContext.Provider>;
}

export function useTokenLogos(): TokenLogoContextValue {
  return useContext(TokenLogoContext);
}
