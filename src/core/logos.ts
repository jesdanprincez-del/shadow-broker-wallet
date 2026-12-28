import { getAddress, isAddress } from 'ethers';
import type { ChainId } from './chains';
import type { Token } from './tokens';

/**
 * Real coin logo resolution.
 *
 * BEP-20 contracts do not have a standard on-chain logo function, so real logos
 * are resolved by the token's on-chain contract address from public token
 * registries (PancakeSwap token list and Trust Wallet assets). Matching is
 * strictly by contract address, never by symbol, so a copycat token cannot
 * inherit a legitimate token's artwork. Every remote image is optional and
 * falls back to a locally drawn monogram badge when unavailable or disabled.
 */
export const PANCAKESWAP_TOKEN_LIST_URL = 'https://tokens.pancakeswap.finance/pancakeswap-extended.json';
export const TRUSTWALLET_ASSET_BASE =
  'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/smartchain/assets';
export const TRUSTWALLET_NATIVE_LOGO =
  'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/smartchain/info/logo.png';
export const MAX_LOGO_URL_LENGTH = 512;

export interface LogoUrlValidation {
  valid: boolean;
  url?: string;
  error?: string;
}

/** Accept only https image URLs. No credentials, control characters or spaces. */
export function validateLogoUrl(input: string): LogoUrlValidation {
  const raw = (input ?? '').trim();
  if (!raw) {
    return { valid: false, error: 'Enter a logo image URL' };
  }
  if (raw.length > MAX_LOGO_URL_LENGTH) {
    return { valid: false, error: `Logo URL is too long (max ${MAX_LOGO_URL_LENGTH} characters)` };
  }
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) {
    return { valid: false, error: 'Logo URL cannot contain spaces or control characters' };
  }
  if (!/^https:\/\//i.test(raw)) {
    return { valid: false, error: 'Logo URL must start with https://' };
  }
  const rest = raw.slice('https://'.length);
  const authority = rest.split(/[/?#]/, 1)[0] ?? '';
  if (!authority || authority.includes('@')) {
    return { valid: false, error: 'Enter a valid https:// image URL' };
  }
  const host = authority.replace(/:\d{1,5}$/, '');
  if (!host || host.length > 253 || !/^[a-z0-9.-]+$/i.test(host) || !host.includes('.')) {
    return { valid: false, error: 'Enter a valid https:// image URL' };
  }
  return { valid: true, url: raw.replace(/^https:\/\//i, 'https://') };
}

/** Direct Trust Wallet asset URL for a token contract (mainnet smartchain). */
export function trustWalletLogoUrl(token: Pick<Token, 'chainId' | 'address' | 'native'>): string | null {
  if (token.native) {
    return token.chainId === 56 || token.chainId === 97 ? TRUSTWALLET_NATIVE_LOGO : null;
  }
  if (token.chainId !== 56 || !isAddress(token.address)) {
    return null;
  }
  try {
    return `${TRUSTWALLET_ASSET_BASE}/${getAddress(token.address)}/logo.png`;
  } catch {
    return null;
  }
}

/** Parse a token list JSON payload into `chainId:lowercaseAddress` → verified https logo URL. */
export function parseTokenListLogos(payload: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const tokens = (payload as { tokens?: unknown } | null)?.tokens;
  if (!Array.isArray(tokens)) {
    return out;
  }
  for (const item of tokens) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const entry = item as { chainId?: unknown; address?: unknown; logoURI?: unknown };
    const chainId = Number(entry.chainId);
    if (!Number.isInteger(chainId) || typeof entry.address !== 'string' || typeof entry.logoURI !== 'string') {
      continue;
    }
    if (!isAddress(entry.address)) {
      continue;
    }
    const checked = validateLogoUrl(entry.logoURI);
    if (!checked.valid || !checked.url) {
      continue;
    }
    out[`${chainId as ChainId}:${entry.address.toLowerCase()}`] = checked.url;
  }
  return out;
}

export async function fetchTokenListLogos(timeoutMs = 15000): Promise<Record<string, string>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(PANCAKESWAP_TOKEN_LIST_URL, {
      headers: { Accept: 'application/json' },
      signal: controller.signal as any,
    });
    if (!response.ok) {
      throw new Error(`Token list HTTP ${response.status}`);
    }
    return parseTokenListLogos(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

export interface LogoCandidateOptions {
  token: Pick<Token, 'chainId' | 'address' | 'native'>;
  /** User-supplied logo URL for this token (stored only on device). */
  customUrl?: string | null;
  /** Resolved public token-list logo map. */
  registry?: Record<string, string> | null;
  /** Whether automatic public logo loading is enabled. */
  autoLogos: boolean;
}

/**
 * Ordered list of logo URLs to try. A user's private logo URL always wins.
 * Automatic registry/Trust Wallet candidates are added only when enabled.
 */
export function resolveLogoCandidates(options: LogoCandidateOptions): string[] {
  const { token, customUrl, registry, autoLogos } = options;
  const candidates: string[] = [];
  const add = (raw?: string | null) => {
    if (!raw) {
      return;
    }
    const checked = validateLogoUrl(raw);
    if (checked.valid && checked.url && !candidates.includes(checked.url)) {
      candidates.push(checked.url);
    }
  };

  add(customUrl);
  if (autoLogos) {
    const key = `${token.chainId}:${token.address.toLowerCase()}`;
    add(registry?.[key]);
    add(trustWalletLogoUrl(token));
  }
  return candidates;
}
