import { getAddress, isAddress } from 'ethers';
import type { ChainId } from './chains';
import type { Token } from './tokens';

/**
 * Real coin logo resolution.
 *
 * BEP-20 contracts do not have a standard on-chain logo function, so real logos
 * are resolved by the token's on-chain contract address from several public
 * token registries and Trust Wallet assets. Matching is strictly by contract
 * address, never by symbol, so a copycat token cannot inherit a legitimate
 * token's artwork. Every remote image is optional and falls back to a locally
 * drawn monogram badge when unavailable or disabled.
 */
export interface LogoSource {
  id: string;
  name: string;
  url: string;
}

export const LOGO_SOURCES: LogoSource[] = [
  {
    id: 'pancakeswap',
    name: 'PancakeSwap token list',
    url: 'https://tokens.pancakeswap.finance/pancakeswap-extended.json',
  },
  {
    id: 'trustwallet',
    name: 'Trust Wallet token list',
    url: 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/smartchain/tokenlist.json',
  },
  {
    id: 'coingecko',
    name: 'CoinGecko BSC token list',
    url: 'https://tokens.coingecko.com/binance-smart-chain/all.json',
  },
  {
    id: 'apeswap',
    name: 'ApeSwap token list',
    url: 'https://raw.githubusercontent.com/ApeSwapFinance/apeswap-token-lists/main/lists/apeswap.json',
  },
  {
    id: 'sushiswap',
    name: 'SushiSwap BSC token list',
    url: 'https://raw.githubusercontent.com/sushiswap/list/master/lists/token-lists/default-token-list/tokens/bsc.json',
  },
];

/** Backwards-compatible primary source URL. */
export const PANCAKESWAP_TOKEN_LIST_URL = LOGO_SOURCES[0].url;
export const TRUSTWALLET_ASSET_BASE =
  'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/smartchain/assets';
export const TRUSTWALLET_NATIVE_LOGO =
  'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/smartchain/info/logo.png';
export const MAX_LOGO_URL_LENGTH = 512;

/**
 * Hosts that automatic (non-user) logo URLs may use. Logos from token-list
 * entries on any other host are ignored so a compromised list entry cannot
 * silently redirect automatic image loading to an arbitrary server.
 */
export const AUTO_LOGO_HOSTS = [
  'tokens.pancakeswap.finance',
  'assets-cdn.trustwallet.com',
  'assets.coingecko.com',
  'raw.githubusercontent.com',
  'bscscan.com',
] as const;

const MAX_REGISTRY_ENTRIES = 6000;
const ALLOWED_CHAINS: ChainId[] = [56, 97];

export interface LogoUrlValidation {
  valid: boolean;
  url?: string;
  error?: string;
}

/** True when a hostname is safe to contact directly from the device. */
export function isPublicLogoHost(host: string): boolean {
  const clean = host.toLowerCase().replace(/\.$/, '');
  if (!clean || clean.length > 253 || !clean.includes('.')) {
    return false;
  }
  if (/^[\d.]+$/.test(clean) || /^\[?[0-9a-f:]+\]?$/i.test(clean)) {
    // Reject IP literals (including IPv6) and malformed numeric hosts.
    return false;
  }
  if (
    clean === 'localhost' ||
    clean.endsWith('.localhost') ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean.endsWith('.lan') ||
    clean.endsWith('.home') ||
    clean.endsWith('.arpa')
  ) {
    return false;
  }
  const labels = clean.split('.');
  return labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

/** Host allowlist for automatic token-list / registry logo URLs. */
export function isAllowedAutoLogoHost(host: string): boolean {
  const clean = host.toLowerCase();
  return (AUTO_LOGO_HOSTS as readonly string[]).includes(clean);
}

export function hostOfLogoUrl(url: string): string | null {
  try {
    const match = /^https:\/\/([^/?#]+)/i.exec(url.trim());
    if (!match) {
      return null;
    }
    const authority = match[1];
    const host = authority.startsWith('[')
      ? authority.slice(1, authority.indexOf(']'))
      : authority.replace(/:\d+$/, '');
    return host.toLowerCase() || null;
  } catch {
    return null;
  }
}

/**
 * Accept only https image URLs on public domain hosts. No credentials,
 * non-standard ports, IP literals, localhost/private names, control characters,
 * whitespace or overlong strings.
 */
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
  if (raw.includes('\\')) {
    return { valid: false, error: 'Logo URL cannot contain backslashes' };
  }
  if (!/^https:\/\//i.test(raw)) {
    return { valid: false, error: 'Logo URL must start with https://' };
  }
  const rest = raw.slice('https://'.length);
  const authority = rest.split(/[/?#]/, 1)[0] ?? '';
  if (!authority || authority.includes('@')) {
    return { valid: false, error: 'Enter a valid https:// image URL' };
  }
  if (authority.startsWith('[') || authority.includes(':')) {
    return { valid: false, error: 'Logo URL must use https on the default port with a domain name' };
  }
  const host = authority.toLowerCase();
  if (!host || !isPublicLogoHost(host)) {
    return { valid: false, error: 'Enter a valid public https:// domain (no localhost, private or IP hosts)' };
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

/**
 * Parse a token list JSON payload (Uniswap token-list object or plain array)
 * into `chainId:lowercaseAddress` → verified https logo URL. Only BSC chains
 * (56/97) and allowlisted public image hosts are kept; the first entry wins.
 */
export function parseTokenListLogos(payload: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const tokens = Array.isArray(payload)
    ? payload
    : (payload as { tokens?: unknown } | null)?.tokens;
  if (!Array.isArray(tokens)) {
    return out;
  }
  let count = 0;
  for (const item of tokens) {
    if (count >= MAX_REGISTRY_ENTRIES) {
      break;
    }
    if (!item || typeof item !== 'object') {
      continue;
    }
    const entry = item as { chainId?: unknown; address?: unknown; logoURI?: unknown };
    const chainId = Number(entry.chainId);
    if (!ALLOWED_CHAINS.includes(chainId as ChainId) || typeof entry.address !== 'string' || typeof entry.logoURI !== 'string') {
      continue;
    }
    if (!isAddress(entry.address)) {
      continue;
    }
    const checked = validateLogoUrl(entry.logoURI);
    if (!checked.valid || !checked.url) {
      continue;
    }
    const host = hostOfLogoUrl(checked.url);
    if (!host || !isAllowedAutoLogoHost(host)) {
      continue;
    }
    const key = `${chainId}:${entry.address.toLowerCase()}`;
    if (key in out) {
      continue;
    }
    out[key] = checked.url;
    count += 1;
  }
  return out;
}

async function fetchSourceOnce(source: LogoSource, timeoutMs: number): Promise<Record<string, string>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(source.url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal as any,
    });
    if (!response.ok) {
      const error = new Error(`${source.name} HTTP ${response.status}`) as Error & { status?: number };
      error.status = response.status;
      throw error;
    }
    return parseTokenListLogos(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch one registry with a bounded retry. Permanent HTTP failures (4xx other
 * than timeout/rate-limit) are not retried; transport and 5xx errors get one
 * more attempt with a fresh timeout so a flaky host does not drop the source.
 */
async function fetchSourceLogos(source: LogoSource, timeoutMs: number): Promise<Record<string, string>> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await fetchSourceOnce(source, timeoutMs);
    } catch (e) {
      lastError = e;
      const status = (e as { status?: number })?.status;
      const retryable = status == null || status === 408 || status === 429 || status >= 500;
      if (!retryable) {
        throw e;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`${source.name} failed`);
}

/**
 * Fetch and merge every configured public token-list source. Sources are
 * queried in parallel with a hard timeout; earlier sources win on conflicts,
 * and a partial failure still returns the maps that succeeded. Throws only if
 * every source fails.
 */
export async function fetchTokenListLogos(
  timeoutMs = 15000,
  sources: LogoSource[] = LOGO_SOURCES,
): Promise<Record<string, string>> {
  const settled = await Promise.allSettled(
    sources.map(source => fetchSourceLogos(source, timeoutMs)),
  );
  const merged: Record<string, string> = {};
  const errors: string[] = [];
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      for (const [key, url] of Object.entries(result.value)) {
        if (merged[key] == null && Object.keys(merged).length < MAX_REGISTRY_ENTRIES) {
          merged[key] = url;
        }
      }
    } else {
      errors.push(`${sources[index].id}: ${(result.reason as Error)?.message || 'failed'}`);
    }
  });
  if (!settled.some(r => r.status === 'fulfilled')) {
    throw new Error(`Token lists unavailable (${errors.join('; ')})`);
  }
  return merged;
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

function addCandidate(candidates: string[], url: string | null | undefined, requireAllowedHost: boolean): void {
  if (!url) {
    return;
  }
  const checked = validateLogoUrl(url);
  if (!checked.valid || !checked.url) {
    return;
  }
  const host = hostOfLogoUrl(checked.url);
  if (requireAllowedHost && (!host || !isAllowedAutoLogoHost(host))) {
    return;
  }
  if (host && !isPublicLogoHost(host)) {
    return;
  }
  if (!candidates.includes(checked.url)) {
    candidates.push(checked.url);
  }
}

/**
 * Ordered list of logo URLs to try. A user's private logo URL always wins and
 * may use any public https host. Automatic registry/Trust Wallet candidates
 * are added only when enabled and only from allowlisted automatic hosts.
 */
export function resolveLogoCandidates(options: LogoCandidateOptions): string[] {
  const { token, customUrl, registry, autoLogos } = options;
  const candidates: string[] = [];
  // Custom URLs are user-selected; restricted to public https hosts but not to the auto allowlist.
  addCandidate(candidates, customUrl, false);
  if (autoLogos) {
    const key = `${token.chainId}:${token.address.toLowerCase()}`;
    addCandidate(candidates, registry?.[key], true);
    addCandidate(candidates, trustWalletLogoUrl(token), true);
  }
  return candidates;
}
