import type { Token } from './tokens';
import { keyOf } from './tokens';

const PRICE_TTL_MS = 45_000;
const FX_TTL_MS = 6 * 60 * 60 * 1000;

interface PriceCacheEntry {
  at: number;
  prices: Record<string, number>;
}

const priceCache = new Map<string, PriceCacheEntry>();
let fxCache: { at: number; rates: Record<string, number> } | null = null;

function priceIdFor(token: Token): string {
  if (token.native) {
    return `coingecko:${token.coingeckoId ?? 'binancecoin'}`;
  }
  return `bsc:${token.address.toLowerCase()}`;
}

async function fetchJsonWithTimeout(url: string, fetchImpl: typeof fetch, timeoutMs = 10000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { headers: { Accept: 'application/json' }, signal: controller.signal as any });
    if (!res.ok) {
      throw new Error(`Price service returned HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch USD prices from DefiLlama's keyless coins API.
 * Returns a map keyed by tokenKey(). Tokens without a price are omitted,
 * so the UI can show "—" instead of inventing a value.
 */
export async function fetchUsdPrices(
  tokens: Token[],
  opts: { fetchImpl?: typeof fetch; now?: number } = {},
): Promise<Record<string, number>> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const now = opts.now ?? Date.now();
  const real = tokens.filter(t => t.chainId === 56);
  if (!real.length) {
    return {};
  }
  const idToToken = new Map<string, Token>();
  for (const token of real) {
    idToToken.set(priceIdFor(token).toLowerCase(), token);
  }
  const ids = Array.from(new Set(Array.from(idToToken.keys()))).sort();
  const cacheKey = ids.join(',');
  const cached = priceCache.get(cacheKey);
  if (cached && now - cached.at < PRICE_TTL_MS) {
    return { ...cached.prices };
  }

  const url = `https://coins.llama.fi/prices/current/${ids.map(encodeURIComponent).join(',')}?searchWidth=4h`;
  const json = await fetchJsonWithTimeout(url, fetchImpl);
  const coins = json?.coins;
  if (!coins || typeof coins !== 'object') {
    throw new Error('Unexpected response from the price service');
  }
  const prices: Record<string, number> = {};
  for (const [id, info] of Object.entries<any>(coins)) {
    const token = idToToken.get(id.toLowerCase());
    const price = Number(info?.price);
    if (token && Number.isFinite(price) && price > 0) {
      prices[keyOf(token)] = price;
    }
  }
  priceCache.set(cacheKey, { at: now, prices });
  return { ...prices };
}

/** Fetch USD → currency exchange rates from the keyless open.er-api.com endpoint. */
export async function fetchFxRates(
  opts: { fetchImpl?: typeof fetch; now?: number } = {},
): Promise<Record<string, number>> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const now = opts.now ?? Date.now();
  if (fxCache && now - fxCache.at < FX_TTL_MS) {
    return { ...fxCache.rates };
  }
  const json = await fetchJsonWithTimeout('https://open.er-api.com/v6/latest/USD', fetchImpl);
  if (json?.result !== 'success' || !json?.rates) {
    throw new Error('Unexpected response from the exchange-rate service');
  }
  const rates: Record<string, number> = { USD: 1 };
  for (const [code, rate] of Object.entries<any>(json.rates)) {
    const value = Number(rate);
    if (Number.isFinite(value) && value > 0) {
      rates[code] = value;
    }
  }
  fxCache = { at: now, rates };
  return { ...rates };
}

/** Test hook. */
export function clearPriceCaches(): void {
  priceCache.clear();
  fxCache = null;
}
