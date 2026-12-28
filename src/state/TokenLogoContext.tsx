import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { STORAGE_KEYS, readJson, writeJson } from '../core/storage';
import { fetchTokenListLogos } from '../core/logos';
import { useSettings } from './SettingsContext';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface LogoCache {
  fetchedAt: number;
  logos: Record<string, string>;
}

interface TokenLogoContextValue {
  /** `chainId:lowercaseAddress` → verified https logo URL from a public token list. */
  registry: Record<string, string>;
}

const TokenLogoContext = createContext<TokenLogoContextValue>({ registry: {} });

/**
 * Loads public token-list logo URLs once per day when automatic coin logos are
 * enabled, caching only the public URL map (never wallet or account data).
 */
export function TokenLogoProvider({ children }: { children: React.ReactNode }) {
  const { settings } = useSettings();
  const autoLogos = settings.showCoinLogos;
  const [registry, setRegistry] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    if (!autoLogos) {
      return () => {
        cancelled = true;
      };
    }
    (async () => {
      let cached: LogoCache | null = null;
      try {
        cached = await readJson<LogoCache | null>(STORAGE_KEYS.LOGO_CACHE, null);
      } catch {
        cached = null;
      }
      if (cached && cached.logos && typeof cached.logos === 'object' && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        if (!cancelled && Object.keys(cached.logos).length > 0) {
          setRegistry(cached.logos);
        }
        return;
      }
      try {
        const logos = await fetchTokenListLogos();
        if (!cancelled) {
          setRegistry(logos);
        }
        await writeJson(STORAGE_KEYS.LOGO_CACHE, { fetchedAt: Date.now(), logos } satisfies LogoCache);
      } catch {
        if (!cancelled && cached?.logos && typeof cached.logos === 'object') {
          setRegistry(cached.logos);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [autoLogos]);

  const value = useMemo<TokenLogoContextValue>(() => ({ registry }), [registry]);
  return <TokenLogoContext.Provider value={value}>{children}</TokenLogoContext.Provider>;
}

export function useTokenLogos(): TokenLogoContextValue {
  return useContext(TokenLogoContext);
}
