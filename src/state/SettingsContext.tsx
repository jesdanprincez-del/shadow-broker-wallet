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
import { validateLogoUrl } from '../core/logos';
import type { DashboardDesign, LogoStyle, PaletteId } from '../theme';
import {
  DASHBOARD_DESIGNS,
  DEFAULT_DASHBOARD_DESIGN,
  DEFAULT_LOGO_STYLE,
  DEFAULT_PALETTE,
  LOGO_STYLES,
  PALETTE_IDS,
} from '../theme';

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
  /** Coin logo shape/framing across the app. */
  logoStyle: LogoStyle;
  /** Load real coin logos from public token registries by contract address. */
  showCoinLogos: boolean;
  /** Derive prices from on-chain DEX pool reserves when no market price is available. */
  showOnchainPrices: boolean;
  /** tokenKey (chainId:lowercaseAddress) → true hides a detected incoming token. */
  dismissedIncoming: Record<string, boolean>;
  /** tokenKey → private custom https logo URL (stored only on this device). */
  logoUrls: Record<string, string>;
  /** Accent and surface colour design used across the app and dashboard. */
  palette: PaletteId;
  /** Dashboard hero backdrop design. */
  dashboardDesign: DashboardDesign;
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
  logoStyle: DEFAULT_LOGO_STYLE,
  showCoinLogos: true,
  showOnchainPrices: true,
  dismissedIncoming: {},
  logoUrls: {},
  palette: DEFAULT_PALETTE,
  dashboardDesign: DEFAULT_DASHBOARD_DESIGN,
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
  /** Set or clear a token's private custom logo URL. Returns false if invalid. */
  setTokenLogoUrl: (key: string, url: string | null) => boolean;
  chainId: ChainId;
  currency: Currency;
  /** All known tokens for the selected network (native + curated + custom). */
  tokens: Token[];
  /** Display precision for a token, honouring per-token override then global default. */
  precisionFor: (token: Token) => number | null;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function cleanLogoUrls(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 500) {
      break;
    }
    if (typeof key !== 'string' || !/^\d+:/i.test(key) || typeof value !== 'string') {
      continue;
    }
    const checked = validateLogoUrl(value);
    if (checked.valid && checked.url) {
      out[`${key.split(':')[0]}:${key.slice(key.indexOf(':') + 1).toLowerCase()}`] = checked.url;
      count += 1;
    }
  }
  return out;
}

export function cleanPrecisionOverrides(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 500) {
      break;
    }
    if (typeof key !== 'string' || !/^\d+:(native|0x[0-9a-f]{40})$/i.test(key)) {
      continue;
    }
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 255) {
      continue;
    }
    const normalizedKey = `${key.split(':')[0]}:${key.slice(key.indexOf(':') + 1).toLowerCase()}`;
    out[normalizedKey] = value;
    count += 1;
  }
  return out;
}

export function cleanTokenFlagMap(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 500) {
      break;
    }
    if (value !== true || typeof key !== 'string' || !/^(56|97):(native|0x[0-9a-f]{40})$/i.test(key)) {
      continue;
    }
    out[`${key.split(':')[0]}:${key.slice(key.indexOf(':') + 1).toLowerCase()}`] = true;
    count += 1;
  }
  return out;
}

export function cleanCustomTokens(raw: unknown): Record<string, Token[]> {
  const out: Record<string, Token[]> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }
  let total = 0;
  for (const [chainKey, list] of Object.entries(raw as Record<string, unknown>)) {
    if ((chainKey !== '56' && chainKey !== '97') || !Array.isArray(list)) {
      continue;
    }
    const chainId = Number(chainKey) as ChainId;
    const seen = new Set<string>();
    const cleanList: Token[] = [];
    for (const item of list) {
      if (total >= 500) {
        break;
      }
      if (!item || typeof item !== 'object' || (item as Token).chainId !== chainId) {
        continue;
      }
      const clean = sanitizeCustomToken(item as Token);
      if (!clean) {
        continue;
      }
      const address = clean.address.toLowerCase();
      if (seen.has(address)) {
        continue;
      }
      seen.add(address);
      cleanList.push(clean);
      total += 1;
    }
    if (cleanList.length) {
      out[chainKey] = cleanList;
    }
  }
  return out;
}

/** Resolve the display precision that should be used for a token, clamped to its decimals. */
export function resolveDisplayPrecision(
  token: Pick<Token, 'chainId' | 'address' | 'decimals'>,
  overrides: Record<string, number>,
  defaultPrecision: number | null,
): number | null {
  const key = `${token.chainId}:${token.address.toLowerCase()}`;
  const override = overrides[key];
  if (override != null) {
    return clampPrecision(override, token.decimals);
  }
  if (defaultPrecision != null) {
    return clampPrecision(defaultPrecision, token.decimals);
  }
  return null;
}

export function cleanDismissedIncoming(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 500) {
      break;
    }
    if (value !== true || !/^(56|97):0x[0-9a-f]{40}$/i.test(key)) {
      continue;
    }
    out[`${key.split(':')[0]}:${key.slice(key.indexOf(':') + 1).toLowerCase()}`] = true;
    count += 1;
  }
  return out;
}

export function normalizeSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  const input =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<AppSettings>) : {};
  const merged: AppSettings = { ...DEFAULT_SETTINGS, ...input };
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
      merged.defaultPrecision > 255)
  ) {
    merged.defaultPrecision = null;
  }
  if (!Number.isInteger(merged.slippageBps) || merged.slippageBps < 1 || merged.slippageBps > 5000) {
    merged.slippageBps = 50;
  }
  if (typeof merged.showFiat !== 'boolean') {
    merged.showFiat = true;
  }
  merged.precisionOverrides = cleanPrecisionOverrides(merged.precisionOverrides);
  merged.hidden = cleanTokenFlagMap(merged.hidden);
  merged.favorites = cleanTokenFlagMap(merged.favorites);
  merged.customTokens = cleanCustomTokens(merged.customTokens);
  if (!LOGO_STYLES.some(style => style.id === merged.logoStyle)) {
    merged.logoStyle = DEFAULT_LOGO_STYLE;
  }
  if (typeof merged.showCoinLogos !== 'boolean') {
    merged.showCoinLogos = true;
  }
  if (typeof merged.showOnchainPrices !== 'boolean') {
    merged.showOnchainPrices = true;
  }
  merged.dismissedIncoming = cleanDismissedIncoming(merged.dismissedIncoming);
  merged.logoUrls = cleanLogoUrls(merged.logoUrls);
  if (!PALETTE_IDS.includes(merged.palette)) {
    merged.palette = DEFAULT_PALETTE;
  }
  if (!DASHBOARD_DESIGNS.some(design => design.id === merged.dashboardDesign)) {
    merged.dashboardDesign = DEFAULT_DASHBOARD_DESIGN;
  }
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
      const normalizedKey = `${key.split(':')[0]}:${key.slice(key.indexOf(':') + 1).toLowerCase()}`;
      setSettings(prev => {
        const overrides = { ...prev.precisionOverrides };
        if (precision == null) {
          delete overrides[normalizedKey];
        } else {
          overrides[normalizedKey] = Math.max(0, Math.floor(precision));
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
    const tokenKey = `${chainId}:${address.toLowerCase()}`;
    setSettings(prev => {
      const chainKey = String(chainId);
      const existing = prev.customTokens[chainKey] ?? [];
      const remaining = existing.filter(t => t.address.toLowerCase() !== address.toLowerCase());
      const logoUrls = { ...prev.logoUrls };
      delete logoUrls[tokenKey];
      const next = {
        ...prev,
        customTokens: { ...prev.customTokens, [chainKey]: remaining },
        logoUrls,
      };
      latest.current = next;
      writeJson(STORAGE_KEYS.SETTINGS, next).catch(() => undefined);
      return next;
    });
  }, []);

  const setTokenLogoUrl = useCallback((key: string, url: string | null): boolean => {
    const trimmed = (url ?? '').trim();
    let clean: string | null = null;
    if (trimmed) {
      const checked = validateLogoUrl(trimmed);
      if (!checked.valid || !checked.url) {
        return false;
      }
      clean = checked.url;
    }
    setSettings(prev => {
      const logoUrls = { ...prev.logoUrls };
      const normalizedKey = `${key.split(':')[0]}:${key.slice(key.indexOf(':') + 1).toLowerCase()}`;
      if (clean == null) {
        if (!(normalizedKey in logoUrls)) {
          return prev;
        }
        delete logoUrls[normalizedKey];
      } else {
        if (logoUrls[normalizedKey] === clean) {
          return prev;
        }
        logoUrls[normalizedKey] = clean;
      }
      const next = { ...prev, logoUrls };
      latest.current = next;
      writeJson(STORAGE_KEYS.SETTINGS, next).catch(() => undefined);
      return next;
    });
    return true;
  }, []);

  const chainId: ChainId = chainByKey(settings.network).chainId;
  const currency = useMemo(() => getCurrency(settings.currency), [settings.currency]);

  const tokens = useMemo(() => {
    const custom = (settings.customTokens[String(chainId)] ?? []).filter(t => t.chainId === chainId);
    return registryTokens(chainId, custom);
  }, [chainId, settings.customTokens]);

  const precisionFor = useCallback(
    (token: Token): number | null =>
      resolveDisplayPrecision(token, settings.precisionOverrides, settings.defaultPrecision),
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
      setTokenLogoUrl,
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
      setTokenLogoUrl,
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
