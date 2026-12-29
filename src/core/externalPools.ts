import { isAddress } from 'ethers';

/**
 * Optional third-party pool discovery (GeckoTerminal and DexScreener).
 * Responses are untrusted external data: parsed defensively, never used to
 * build transactions, and always displayed with the source name. No API keys
 * are used. These hosts receive the device IP address when queried.
 */
export type ExternalPoolSource = 'geckoterminal' | 'dexscreener';

export interface ExternalPool {
  id: string;
  source: ExternalPoolSource;
  sourceName: string;
  dexName: string;
  name: string;
  address: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseAddress?: string;
  quoteAddress?: string;
  priceUsd: number | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  pairUrl: string;
  explorerUrl: string;
}

const GECKO_TRENDING_URL =
  'https://api.geckoterminal.com/api/v2/networks/bsc/pools?page=1&sort=h24_volume_usd_desc';
const DEXSCREENER_TOKENS_URL = 'https://api.dexscreener.com/latest/dex/tokens/';
const BSCSCAN_TOKEN_URL = 'https://bscscan.com/address/';

export function parseOptionalNumber(value: unknown): number | null {
  if (value == null || value === '') {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function cleanText(value: unknown, max = 32): string {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, '').trim().slice(0, max) : '';
}

export function parseGeckoTerminalPools(payload: unknown): ExternalPool[] {
  const data = (payload as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) {
    return [];
  }
  const out: ExternalPool[] = [];
  for (const item of data) {
    if (!item || typeof item !== 'object' || out.length >= 50) {
      continue;
    }
    const entry = item as any;
    const attrs = entry.attributes;
    if (!attrs || typeof attrs !== 'object') {
      continue;
    }
    const address = typeof attrs.address === 'string' && isAddress(attrs.address) ? attrs.address : '';
    if (!address) {
      continue;
    }
    const name = cleanText(attrs.name, 80) || 'Unknown pool';
    const parts = name.split(/\s*\/\s*/);
    const baseSymbol = cleanText(parts[0], 24) || '?';
    const quoteSymbol = cleanText(parts[1], 24) || '?';
    const dexId = cleanText(entry.relationships?.dex?.data?.id, 48) || 'unknown-dex';
    const baseId = typeof entry.relationships?.base_token?.data?.id === 'string' ? entry.relationships.base_token.data.id : '';
    const quoteId = typeof entry.relationships?.quote_token?.data?.id === 'string' ? entry.relationships.quote_token.data.id : '';
    const extractAddr = (id: string) => {
      const match = /^bsc_(0x[0-9a-fA-F]{40})$/.exec(id);
      return match && isAddress(match[1]) ? match[1] : undefined;
    };
    out.push({
      id: `gecko:${address.toLowerCase()}`,
      source: 'geckoterminal',
      sourceName: 'GeckoTerminal',
      dexName: dexId.replace(/-/g, ' '),
      name,
      address,
      baseSymbol,
      quoteSymbol,
      baseAddress: extractAddr(baseId),
      quoteAddress: extractAddr(quoteId),
      priceUsd: parseOptionalNumber(attrs.base_token_price_usd),
      reserveUsd: parseOptionalNumber(attrs.reserve_in_usd),
      volume24hUsd: parseOptionalNumber(attrs.volume_usd?.h24),
      pairUrl: `https://www.geckoterminal.com/bsc/pools/${address}`,
      explorerUrl: `${BSCSCAN_TOKEN_URL}${address}`,
    });
  }
  return out;
}

export function parseDexScreenerPairs(payload: unknown): ExternalPool[] {
  const pairs = (payload as { pairs?: unknown } | null)?.pairs;
  if (!Array.isArray(pairs)) {
    return [];
  }
  const out: ExternalPool[] = [];
  for (const item of pairs) {
    if (!item || typeof item !== 'object' || out.length >= 100) {
      continue;
    }
    const pair = item as any;
    if (pair.chainId !== 'bsc') {
      continue;
    }
    const address = typeof pair.pairAddress === 'string' && isAddress(pair.pairAddress) ? pair.pairAddress : '';
    if (!address) {
      continue;
    }
    const base = pair.baseToken && typeof pair.baseToken === 'object' ? pair.baseToken : {};
    const quote = pair.quoteToken && typeof pair.quoteToken === 'object' ? pair.quoteToken : {};
    const baseSymbol = cleanText(base.symbol, 24) || '?';
    const quoteSymbol = cleanText(quote.symbol, 24) || '?';
    out.push({
      id: `dexscreener:${address.toLowerCase()}`,
      source: 'dexscreener',
      sourceName: 'DexScreener',
      dexName: cleanText(pair.dexId, 32).replace(/-/g, ' ') || 'unknown-dex',
      name: `${baseSymbol} / ${quoteSymbol}`,
      address,
      baseSymbol,
      quoteSymbol,
      baseAddress: typeof base.address === 'string' && isAddress(base.address) ? base.address : undefined,
      quoteAddress: typeof quote.address === 'string' && isAddress(quote.address) ? quote.address : undefined,
      priceUsd: parseOptionalNumber(pair.priceUsd),
      reserveUsd: parseOptionalNumber(pair.liquidity?.usd),
      volume24hUsd: parseOptionalNumber(pair.volume?.h24),
      pairUrl: `https://dexscreener.com/bsc/${address}`,
      explorerUrl: `${BSCSCAN_TOKEN_URL}${address}`,
    });
  }
  return out;
}

async function fetchJson(url: string, timeoutMs: number, fetchImpl: typeof fetch): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal as any,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchGeckoTerminalPools(
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<ExternalPool[]> {
  const json = await fetchJson(GECKO_TRENDING_URL, opts.timeoutMs ?? 12000, opts.fetchImpl ?? fetch);
  return parseGeckoTerminalPools(json);
}

export async function fetchDexScreenerPools(
  tokenAddresses: string[],
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<ExternalPool[]> {
  const addresses = Array.from(
    new Set(tokenAddresses.filter(a => isAddress(a)).map(a => a.toLowerCase())),
  ).slice(0, 30);
  if (!addresses.length) {
    return [];
  }
  const json = await fetchJson(
    `${DEXSCREENER_TOKENS_URL}${addresses.join(',')}`,
    opts.timeoutMs ?? 12000,
    opts.fetchImpl ?? fetch,
  );
  const all = parseDexScreenerPairs(json);
  // Deduplicate by pair address; prefer the first (usually deepest) pair entry.
  const seen = new Set<string>();
  return all.filter(pool => {
    const key = pool.address.toLowerCase();
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}
