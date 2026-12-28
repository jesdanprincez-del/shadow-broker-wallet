import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ChainId, NetworkKey } from '../core/chains';
import { chainByKey } from '../core/chains';
import { STORAGE_KEYS, readJson, writeJson } from '../core/storage';
import type { Token } from '../core/tokens';
import { registryTokens, sanitizeCustomToken } from '../core/tokens';
import type { Currency } from '../core/precision';
import { CURRENCIES, clampPrecision, getCurrency } from '../core/precision';

export type AppearanceMode = 'system' | 'light' | 'dark';

export interface AppSettings {
  /** 'mainnet' → chain 56, 'testnet' → chain 97. */
  network: NetworkKey;
  currency: string;
  showFiat: boolean;
  appearance: AppearanceMode;
  /** Global display precision (null = each token's native precision). Per-token overrides win. */
  defaultPrecision: number | null;
  /** tokenKey → display decimal places (0..native decimals). */
  precisionOverrides: Record<string, number>;
  /** tokenKey → true hides the token from the dashboard. */
  hidden: Record<string, boolean>;
  /** tokenKey → true pins the token to the top of the dashboard. */
  favorites: Record<string, boolean>;
  /** chainId (string) → user-imported tokens. */
  customTokens: Record<string, Token[]>;
  /** Default swap slippage tolerance in basis points (50 = 0.5%). */
  slippageBps: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  network: 'mainnet',
  currency: 'USD',
  showFiat: true,
  // SHADOWLYNX defaults to dark; users can still choose Light or System in Settings.
  appearance: 'dark',
  defaultPrecision: null,
  precisionOverrides: {},
  hidden: {},
  favorites: {},
  customTokens: {},
  slippageBps: 50,
};

interface SettingsContextValue {
  settings: AppSettings;
  loaded: boolean;
  updateSettings: (patch: Partial<AppSettings>) => void;
  setNetwork: (network: NetworkKey) => void;
  setCurrency: (code: string) => void;
  setTokenPrecision: (key: string, precision: number | null) => void;
  resetTokenPrecision: (key: string) => void;
  toggleFavorite: (key: string) => void;
  toggleHidden: (key: string) => void;
  addCustomToken: (token: Token) => boolean;
  removeCustomToken: (chainId: ChainId, address: string) => void;
  chainId: ChainId;
  currency: Currency;
  /** All known tokens for the selected network (native + curated + custom). */
  tokens: Token[];
  /** Display precision for a token, honouring per-token override then global default. */
  precisionFor: (token: Token) => number | null;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function normalizeSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  const merged: AppSettings = { ...DEFAULT_SETTINGS, ...(raw ?? {}) };
  if (merged.network !== 'mainnet' && merged.network !== 'testnet') {
    merged.network = 'mainnet';
  }
  if (!['system', 'light', 'dark'].includes(merged.appearance)) {
    merged.appearance = 'dark';
  }
  if (!CURRENCIES.some(c => c.code === merged.currency)) {
    merged.currency = 'USD';
  }
  if (
    merged.defaultPrecision != null &&
    (!Number.isInteger(merged.defaultPrecision) ||
      merged.defaultPrecision < 0 ||
      merged.defaultPrecision > 18)
  ) {
    merged.defaultPrecision = null;
  }
  if (!Number.isInteger(merged.slippageBps) || merged.slippageBps < 1 || merged.slippageBps > 5000) {
    merged.slippageBps = 50;
  }
  merged.precisionOverrides = merged.precisionOverrides ?? {};
  merged.hidden = merged.hidden ?? {};
  merged.favorites = merged.favorites ?? {};
  merged.customTokens = merged.customTokens ?? {};
  return merged;
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const latest = useRef(settings);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const stored = await readJson<Partial<AppSettings> | null>(STORAGE_KEYS.SETTINGS, null);
      if (!cancelled) {
        const normalized = normalizeSettings(stored);
        latest.current = normalized;
        setSettings(normalized);
        setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch };
      latest.current = next;
      writeJson(STORAGE_KEYS.SETTINGS, next).catch(() => undefined);
      return next;
    });
  }, []);

  const setNetwork = useCallback((network: NetworkKey) => updateSettings({ network }), [updateSettings]);
  const setCurrency = useCallback((code: string) => updateSettings({ currency: code }), [updateSettings]);

  const setTokenPrecision = useCallback(
    (key: string, precision: number | null) => {
      setSettings(prev => {
        const overrides = { ...prev.precisionOverrides };
        if (precision == null) {
          delete overrides[key];
        } else {
          overrides[key] = Math.max(0, Math.floor(precision));
        }
        const next = { ...prev, precisionOverrides: overrides };
        latest.current = next;
        writeJson(STORAGE_KEYS.SETTINGS, next).catch(() => undefined);
        return next;
      });
    },
    [],
  );

  const resetTokenPrecision = useCallback((key: string) => setTokenPrecision(key, null), [setTokenPrecision]);

  const toggleFavorite = useCallback((key: string) => {
    setSettings(prev => {
      const favorites = { ...prev.favorites };
      if (favorites[key]) {
        delete favorites[key];
      } else {
        favorites[key] = true;
      }
      const next = { ...prev, favorites };
      latest.current = next;
      writeJson(STORAGE_KEYS.SETTINGS, next).catch(() => undefined);
      return next;
    });
  }, []);

  const toggleHidden = useCallback((key: string) => {
    setSettings(prev => {
      const hidden = { ...prev.hidden };
      if (hidden[key]) {
        delete hidden[key];
      } else {
        hidden[key] = true;
      }
      const next = { ...prev, hidden };
      latest.current = next;
      writeJson(STORAGE_KEYS.SETTINGS, next).catch(() => undefined);
      return next;
    });
  }, []);

  const addCustomToken = useCallback((token: Token): boolean => {
    const clean = sanitizeCustomToken(token);
    if (!clean) {
      return false;
    }
    let added = false;
    setSettings(prev => {
      const chainKey = String(clean.chainId);
      const existing = prev.customTokens[chainKey] ?? [];
      if (existing.some(t => t.address.toLowerCase() === clean.address.toLowerCase())) {
        return prev;
      }
      added = true;
      const next = {
        ...prev,
        customTokens: { ...prev.customTokens, [chainKey]: [...existing, clean] },
      };
      latest.current = next;
      writeJson(STORAGE_KEYS.SETTINGS, next).catch(() => undefined);
      return next;
    });
    return added;
  }, []);

  const removeCustomToken = useCallback((chainId: ChainId, address: string) => {
    setSettings(prev => {
      const chainKey = String(chainId);
      const existing = prev.customTokens[chainKey] ?? [];
      const remaining = existing.filter(t => t.address.toLowerCase() !== address.toLowerCase());
      const next = {
        ...prev,
        customTokens: { ...prev.customTokens, [chainKey]: remaining },
      };
      latest.current = next;
      writeJson(STORAGE_KEYS.SETTINGS, next).catch(() => undefined);
      return next;
    });
  }, []);

  const chainId: ChainId = chainByKey(settings.network).chainId;
  const currency = useMemo(() => getCurrency(settings.currency), [settings.currency]);

  const tokens = useMemo(() => {
    const custom = (settings.customTokens[String(chainId)] ?? []).filter(t => t.chainId === chainId);
    return registryTokens(chainId, custom);
  }, [chainId, settings.customTokens]);

  const precisionFor = useCallback(
    (token: Token): number | null => {
      const key = `${token.chainId}:${token.address.toLowerCase()}`;
      const override = settings.precisionOverrides[key];
      if (override != null) {
        return clampPrecision(override, token.decimals);
      }
      if (settings.defaultPrecision != null) {
        return clampPrecision(settings.defaultPrecision, token.decimals);
      }
      return null;
    },
    [settings.precisionOverrides, settings.defaultPrecision],
  );

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
      loaded,
      updateSettings,
      setNetwork,
      setCurrency,
      setTokenPrecision,
      resetTokenPrecision,
      toggleFavorite,
      toggleHidden,
      addCustomToken,
      removeCustomToken,
      chainId,
      currency,
      tokens,
      precisionFor,
    }),
    [
      settings,
      loaded,
      updateSettings,
      setNetwork,
      setCurrency,
      setTokenPrecision,
      resetTokenPrecision,
      toggleFavorite,
      toggleHidden,
      addCustomToken,
      removeCustomToken,
      chainId,
      currency,
      tokens,
      precisionFor,
    ],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used inside SettingsProvider');
  }
  return ctx;
}
