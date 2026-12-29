import { Interface, isAddress } from 'ethers';
import type { ChainConfig } from './chains';
import { dexesForChain, type DexConfig } from './dexes';
import { factoryInterface } from './swap';
import type { RpcClient, RpcCall } from './rpc';
import { keyOf, type Token } from './tokens';

/**
 * On-chain pool pricing fallback.
 *
 * When no public market price is available for a token, the wallet can derive
 * a USD price directly from BEP-20 pool reserves on verified BSC DEX factories.
 * There is deliberately NO minimum-liquidity cutoff: even a pool with 1 wei of
 * reserves yields a price when that is the only pool available. Every price
 * produced here is labelled as on-chain and flagged when the pool is shallow,
 * because tiny pools are trivial to manipulate or create with a fake price.
 */

export const LOW_LIQUIDITY_USD = 1000;

export type AnchorSource = 'market' | 'stable-1usd' | 'onchain';

export interface OnChainPrice {
  priceUsd: number;
  dexId: string;
  dexName: string;
  poolAddress: string;
  anchorSymbol: string;
  anchorAddress: string;
  anchorSource: AnchorSource;
  /** Reserves in human units (not raw base units). */
  tokenReserve: number;
  anchorReserve: number;
  /** Both sides of the pool valued at the derived price, in USD. */
  liquidityUsd: number;
  /** True when the pool is worth less than LOW_LIQUIDITY_USD; such prices are easily manipulated. */
  lowLiquidity: boolean;
}

export interface PriceInfo {
  source: 'market' | 'onchain';
  priceUsd: number;
  lowLiquidity?: boolean;
  dexName?: string;
  poolAddress?: string;
  poolLiquidityUsd?: number;
  anchorSymbol?: string;
  anchorSource?: AnchorSource;
}

const poolPairInterface = new Interface([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
]);

const MAINNET_STABLE_ANCHORS: Array<{ address: string; symbol: string }> = [
  { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT' },
  { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', symbol: 'USDC' },
  { address: '0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409', symbol: 'FDUSD' },
];

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const MAX_BATCH = 200;
const MAX_TARGET_TOKENS = 80;

/** Convert raw integer base units to a finite JS number without BigInt overflow. */
export function normalizeReserve(raw: bigint, decimals: number): number | null {
  if (raw < 0n || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    return null;
  }
  const text = raw.toString();
  if (text.length <= decimals) {
    // Keep full significant digits for tiny values (1 wei at 18+ decimals).
    const value = Number(`0.${'0'.repeat(decimals - text.length)}${text}`);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  const split = text.length - decimals;
  const value = Number(decimals > 0 ? `${text.slice(0, split)}.${text.slice(split)}` : text);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/** price of base token in quote-token units from reserves. */
export function poolPriceInQuote(
  baseReserveRaw: bigint,
  baseDecimals: number,
  quoteReserveRaw: bigint,
  quoteDecimals: number,
): { price: number; baseReserve: number; quoteReserve: number } | null {
  if (baseReserveRaw <= 0n || quoteReserveRaw <= 0n) {
    return null;
  }
  const baseReserve = normalizeReserve(baseReserveRaw, baseDecimals);
  const quoteReserve = normalizeReserve(quoteReserveRaw, quoteDecimals);
  if (baseReserve == null || quoteReserve == null || baseReserve <= 0 || quoteReserve <= 0) {
    return null;
  }
  const price = quoteReserve / baseReserve;
  if (!Number.isFinite(price) || price <= 0) {
    return null;
  }
  return { price, baseReserve, quoteReserve };
}

interface Anchor extends Token {
  key: string;
}

interface PairQuery {
  token: Token;
  anchor: Anchor;
  dex: DexConfig;
}

interface PoolCandidate {
  query: PairQuery;
  poolAddress: string;
  tokenReserveRaw: bigint;
  anchorReserveRaw: bigint;
}

async function batchAll(rpc: RpcClient, calls: RpcCall[]): Promise<Array<{ result?: any; error?: any }>> {
  const out: Array<{ result?: any; error?: any }> = [];
  for (let i = 0; i < calls.length; i += MAX_BATCH) {
    const chunk = calls.slice(i, i + MAX_BATCH);
    const results = await rpc.batch(chunk);
    out.push(...results);
  }
  return out;
}

function buildAnchors(chain: ChainConfig, tokens: Token[]): Anchor[] {
  const anchors: Anchor[] = [];
  const seen = new Set<string>();
  const add = (token: Token) => {
    if (token.native || !isAddress(token.address)) {
      return;
    }
    const key = keyOf(token);
    if (seen.has(key.toLowerCase())) {
      return;
    }
    seen.add(key.toLowerCase());
    anchors.push({ ...token, key });
  };

  const wbnb =
    tokens.find(t => !t.native && t.address.toLowerCase() === chain.pancake.wbnb.toLowerCase()) ?? {
      chainId: chain.chainId,
      address: chain.pancake.wbnb,
      symbol: 'WBNB',
      name: 'Wrapped BNB',
      decimals: 18,
      color: '#D9A21B',
      curated: true,
    };
  add(wbnb);

  if (chain.chainId === 56) {
    for (const stable of MAINNET_STABLE_ANCHORS) {
      const known = tokens.find(t => !t.native && t.address.toLowerCase() === stable.address.toLowerCase());
      add(
        known ?? {
          chainId: chain.chainId,
          address: stable.address,
          symbol: stable.symbol,
          name: stable.symbol,
          decimals: 18,
          color: '#7C8DA6',
          curated: true,
        },
      );
    }
  } else {
    for (const token of tokens) {
      // On testnet only explicit stablecoin symbols are used as $1 anchors; no fiat is shown there anyway.
      if (!token.native && /^(USDT|USDC|BUSD)$/i.test(token.symbol)) {
        add(token);
      }
    }
  }
  return anchors;
}

function isStableAnchor(chain: ChainConfig, anchor: Anchor): boolean {
  if (chain.chainId === 56) {
    return MAINNET_STABLE_ANCHORS.some(s => s.address.toLowerCase() === anchor.address.toLowerCase());
  }
  return /^(USDT|USDC|BUSD)$/i.test(anchor.symbol);
}

function externalUsdFor(
  chain: ChainConfig,
  token: Token,
  externalPrices: Record<string, number>,
): number | null {
  const direct = externalPrices[keyOf(token)];
  if (direct != null && Number.isFinite(direct) && direct > 0) {
    return direct;
  }
  if (token.address.toLowerCase() === chain.pancake.wbnb.toLowerCase()) {
    const native = externalPrices[`${chain.chainId}:native`];
    if (native != null && Number.isFinite(native) && native > 0) {
      return native;
    }
  }
  return null;
}

export interface OnChainPriceParams {
  rpc: RpcClient;
  chain: ChainConfig;
  tokens: Token[];
  /** Prices already known from public market feeds, keyed by tokenKey(). */
  externalPrices?: Record<string, number>;
  dexes?: DexConfig[];
}

/**
 * Derive USD prices for tokens that have no external market price, using
 * reserves from every verified DEX factory. Returns a map keyed by tokenKey().
 * Failures are per-pair; a network failure throws so callers can keep old data.
 */
export async function fetchOnChainPrices(params: OnChainPriceParams): Promise<Record<string, OnChainPrice>> {
  const { rpc, chain, tokens } = params;
  const externalPrices: Record<string, number> = {};
  for (const [key, price] of Object.entries(params.externalPrices ?? {})) {
    if (Number.isFinite(price) && price > 0) {
      externalPrices[key] = price;
    }
  }
  const dexes = params.dexes ?? dexesForChain(chain.chainId);
  if (!dexes.length) {
    return {};
  }
  const anchors = buildAnchors(chain, tokens);
  if (!anchors.length) {
    return {};
  }

  const targetMap = new Map<string, Token>();
  for (const token of tokens) {
    if (token.native || !isAddress(token.address)) {
      continue;
    }
    if (externalPrices[keyOf(token)] != null) {
      continue;
    }
    const key = keyOf(token);
    if (!targetMap.has(key)) {
      targetMap.set(key, token);
    }
  }
  const wbnbKey = `${chain.chainId}:${chain.pancake.wbnb.toLowerCase()}`;
  // WBNB is needed to bootstrap its own anchor price if its market price is missing.
  if (!targetMap.has(wbnbKey)) {
    const wbnb = anchors.find(a => a.address.toLowerCase() === chain.pancake.wbnb.toLowerCase());
    if (wbnb) {
      targetMap.set(wbnbKey, wbnb);
    }
  }
  const targets = Array.from(targetMap.values()).slice(0, MAX_TARGET_TOKENS);
  if (!targets.length) {
    return {};
  }

  /* 1 — find every pair contract for target/anchor combinations on every DEX factory. */
  const pairQueries: PairQuery[] = [];
  const getPairCalls: RpcCall[] = [];
  for (const token of targets) {
    for (const anchor of anchors) {
      if (token.address.toLowerCase() === anchor.address.toLowerCase()) {
        continue;
      }
      for (const dex of dexes) {
        pairQueries.push({ token, anchor, dex });
        getPairCalls.push({
          method: 'eth_call',
          params: [
            {
              to: dex.factory,
              data: factoryInterface.encodeFunctionData('getPair', [token.address, anchor.address]),
            },
            'latest',
          ],
        });
      }
    }
  }
  if (!getPairCalls.length) {
    return {};
  }
  const pairResults = await batchAll(rpc, getPairCalls);
  const poolQueries: Array<{ query: PairQuery; poolAddress: string }> = [];
  pairResults.forEach((res, index) => {
    if (res?.error || typeof res?.result !== 'string') {
      return;
    }
    try {
      const [pairAddress] = factoryInterface.decodeFunctionResult('getPair', res.result);
      if (
        typeof pairAddress === 'string' &&
        isAddress(pairAddress) &&
        pairAddress.toLowerCase() !== ZERO_ADDRESS.replace(/^0x/, '0x').toLowerCase()
      ) {
        poolQueries.push({ query: pairQueries[index], poolAddress: pairAddress });
      }
    } catch {
      // ignore malformed response for this pair
    }
  });
  if (!poolQueries.length) {
    return {};
  }

  /* 2 — read token0/token1/reserves for every discovered pair. */
  const reserveCalls: RpcCall[] = [];
  for (const item of poolQueries) {
    reserveCalls.push(
      {
        method: 'eth_call',
        params: [{ to: item.poolAddress, data: poolPairInterface.encodeFunctionData('token0') }, 'latest'],
      },
      {
        method: 'eth_call',
        params: [{ to: item.poolAddress, data: poolPairInterface.encodeFunctionData('token1') }, 'latest'],
      },
      {
        method: 'eth_call',
        params: [{ to: item.poolAddress, data: poolPairInterface.encodeFunctionData('getReserves') }, 'latest'],
      },
    );
  }
  const reserveResults = await batchAll(rpc, reserveCalls);

  const candidates: PoolCandidate[] = [];
  for (let i = 0; i < poolQueries.length; i++) {
    const t0 = reserveResults[i * 3];
    const t1 = reserveResults[i * 3 + 1];
    const rv = reserveResults[i * 3 + 2];
    if (t0?.error || t1?.error || rv?.error) {
      continue;
    }
    try {
      const [token0] = poolPairInterface.decodeFunctionResult('token0', t0.result);
      const [token1] = poolPairInterface.decodeFunctionResult('token1', t1.result);
      const reserves = poolPairInterface.decodeFunctionResult('getReserves', rv.result);
      const reserve0 = BigInt(reserves[0]);
      const reserve1 = BigInt(reserves[1]);
      if (reserve0 <= 0n || reserve1 <= 0n) {
        continue;
      }
      const { query, poolAddress } = poolQueries[i];
      const tokenAddr = query.token.address.toLowerCase();
      const anchorAddr = query.anchor.address.toLowerCase();
      const token0Lower = String(token0).toLowerCase();
      const token1Lower = String(token1).toLowerCase();
      if (token0Lower === tokenAddr && token1Lower === anchorAddr) {
        candidates.push({ query, poolAddress, tokenReserveRaw: reserve0, anchorReserveRaw: reserve1 });
      } else if (token0Lower === anchorAddr && token1Lower === tokenAddr) {
        candidates.push({ query, poolAddress, tokenReserveRaw: reserve1, anchorReserveRaw: reserve0 });
      }
    } catch {
      // skip malformed pair data
    }
  }
  if (!candidates.length) {
    return {};
  }

  /* 3 — resolve anchor USD values. Market prices win; stablecoins fall back to a $1 anchor. */
  const anchorUsd = new Map<string, { usd: number; source: AnchorSource }>();
  for (const anchor of anchors) {
    const ext = externalUsdFor(chain, anchor, externalPrices);
    if (ext != null) {
      anchorUsd.set(anchor.key, { usd: ext, source: 'market' });
    } else if (isStableAnchor(chain, anchor)) {
      anchorUsd.set(anchor.key, { usd: 1, source: 'stable-1usd' });
    }
  }

  const wbnb = anchors.find(a => a.address.toLowerCase() === chain.pancake.wbnb.toLowerCase());
  if (wbnb && !anchorUsd.has(wbnb.key)) {
    let best: { price: number; walletLiquidity: number } | null = null;
    for (const candidate of candidates) {
      if (candidate.query.token.address.toLowerCase() !== wbnb.address.toLowerCase()) {
        continue;
      }
      const quote = anchorUsd.get(candidate.query.anchor.key);
      if (!quote) {
        continue;
      }
      const derived = poolPriceInQuote(
        candidate.tokenReserveRaw,
        candidate.query.token.decimals,
        candidate.anchorReserveRaw,
        candidate.query.anchor.decimals,
      );
      if (!derived) {
        continue;
      }
      const anchorReserveUsd = derived.quoteReserve * quote.usd;
      if (Number.isFinite(anchorReserveUsd) && (!best || anchorReserveUsd > best.walletLiquidity)) {
        best = { price: derived.price * quote.usd, walletLiquidity: anchorReserveUsd };
      }
    }
    if (best) {
      anchorUsd.set(wbnb.key, { usd: best.price, source: 'onchain' });
    }
  }

  /* 4 — pick the candidate with the deepest anchor-side reserve for each token. */
  const out: Record<string, OnChainPrice> = {};
  const bestByToken = new Map<string, { candidate: PoolCandidate; price: number; anchorUsd: number; anchorSource: AnchorSource; anchorReserveUsd: number; tokenReserve: number; anchorReserve: number }>();
  for (const candidate of candidates) {
    const { token, anchor } = candidate.query;
    const tokenKey = keyOf(token);
    if (externalPrices[tokenKey] != null) {
      continue;
    }
    const quote = anchorUsd.get(anchor.key);
    if (!quote) {
      continue;
    }
    const derived = poolPriceInQuote(
      candidate.tokenReserveRaw,
      token.decimals,
      candidate.anchorReserveRaw,
      anchor.decimals,
    );
    if (!derived) {
      continue;
    }
    const priceUsd = derived.price * quote.usd;
    const anchorReserveUsd = derived.quoteReserve * quote.usd;
    if (!Number.isFinite(priceUsd) || priceUsd <= 0 || !Number.isFinite(anchorReserveUsd)) {
      continue;
    }
    const existing = bestByToken.get(tokenKey);
    if (existing && anchorReserveUsd <= existing.anchorReserveUsd) {
      continue;
    }
    bestByToken.set(tokenKey, {
      candidate,
      price: priceUsd,
      anchorUsd: quote.usd,
      anchorSource: quote.source,
      anchorReserveUsd,
      tokenReserve: derived.baseReserve,
      anchorReserve: derived.quoteReserve,
    });
  }

  for (const [tokenKey, best] of bestByToken.entries()) {
    const tokenSideUsd = best.tokenReserve * best.price;
    const liquidityUsd = tokenSideUsd + best.anchorReserveUsd;
    if (!Number.isFinite(liquidityUsd)) {
      continue;
    }
    const query = best.candidate.query;
    out[tokenKey] = {
      priceUsd: best.price,
      dexId: query.dex.id,
      dexName: query.dex.name,
      poolAddress: best.candidate.poolAddress,
      anchorSymbol: query.anchor.symbol,
      anchorAddress: query.anchor.address,
      anchorSource: best.anchorSource,
      tokenReserve: best.tokenReserve,
      anchorReserve: best.anchorReserve,
      liquidityUsd,
      lowLiquidity: liquidityUsd < LOW_LIQUIDITY_USD,
    };
  }
  return out;
}

/** Convert an on-chain price record into the label shown in the UI. */
export function priceInfoFromOnChain(record: OnChainPrice): PriceInfo {
  return {
    source: 'onchain',
    priceUsd: record.priceUsd,
    lowLiquidity: record.lowLiquidity,
    dexName: record.dexName,
    poolAddress: record.poolAddress,
    poolLiquidityUsd: record.liquidityUsd,
    anchorSymbol: record.anchorSymbol,
    anchorSource: record.anchorSource,
  };
}
