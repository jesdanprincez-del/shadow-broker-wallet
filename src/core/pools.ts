import { Interface, isAddress } from 'ethers';
import type { ChainConfig } from './chains';
import { dexesForChain, type DexConfig } from './dexes';
import { factoryInterface } from './swap';
import { normalizeReserve } from './poolPrices';
import type { RpcClient, RpcCall } from './rpc';
import { keyOf, type Token } from './tokens';

/**
 * On-chain pool discovery across every verified DEX factory.
 * Any pair with non-zero reserves is returned, regardless of how little
 * liquidity it holds. External pool lists are handled separately in
 * `externalPools.ts` and are always labelled as third-party data.
 */
export interface OnChainPool {
  id: string;
  chainId: number;
  dexId: string;
  dexName: string;
  factory: string;
  pairAddress: string;
  token0: Token;
  token1: Token;
  reserve0: bigint;
  reserve1: bigint;
  /** Reserve ratios, undefined when reserves are zero. */
  price0In1?: number;
  price1In0?: number;
}

const poolInterface = new Interface([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
]);
const MAX_BATCH = 200;
const MAX_TOKENS = 80;
const ZERO = '0x0000000000000000000000000000000000000000';

const STABLES: Array<{ address: string; symbol: string }> = [
  { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT' },
  { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', symbol: 'USDC' },
  { address: '0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409', symbol: 'FDUSD' },
];

function anchorTokens(chain: ChainConfig, tokens: Token[]): Token[] {
  const out: Token[] = [];
  const seen = new Set<string>();
  const add = (token: Token) => {
    if (token.native || !isAddress(token.address)) {
      return;
    }
    const key = keyOf(token).toLowerCase();
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    out.push(token);
  };
  const knowWbnb = tokens.find(t => !t.native && t.address.toLowerCase() === chain.pancake.wbnb.toLowerCase());
  add(
    knowWbnb ?? {
      chainId: chain.chainId,
      address: chain.pancake.wbnb,
      symbol: 'WBNB',
      name: 'Wrapped BNB',
      decimals: 18,
      color: '#D9A21B',
      curated: true,
    },
  );
  if (chain.chainId === 56) {
    for (const stable of STABLES) {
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
      if (!token.native && /^(USDT|USDC|BUSD)$/i.test(token.symbol)) {
        add(token);
      }
    }
  }
  return out;
}

async function batchAll(rpc: RpcClient, calls: RpcCall[]) {
  const out: Array<{ result?: any; error?: any }> = [];
  for (let i = 0; i < calls.length; i += MAX_BATCH) {
    const chunk = calls.slice(i, i + MAX_BATCH);
    const results = await rpc.batch(chunk);
    out.push(...results);
  }
  return out;
}

function ratio(r0: bigint, d0: number, r1: bigint, d1: number): { price0In1?: number; price1In0?: number } {
  if (r0 <= 0n || r1 <= 0n) {
    return {};
  }
  const n0 = normalizeReserve(r0, d0);
  const n1 = normalizeReserve(r1, d1);
  if (n0 == null || n1 == null || n0 <= 0 || n1 <= 0) {
    return {};
  }
  const p01 = n1 / n0;
  const p10 = n0 / n1;
  return {
    price0In1: Number.isFinite(p01) && p01 > 0 ? p01 : undefined,
    price1In0: Number.isFinite(p10) && p10 > 0 ? p10 : undefined,
  };
}

export interface DiscoverPoolsParams {
  rpc: RpcClient;
  chain: ChainConfig;
  tokens: Token[];
  dexes?: DexConfig[];
}

/** Discover token/anchor pools on every configured DEX factory. */
export async function discoverOnChainPools(params: DiscoverPoolsParams): Promise<OnChainPool[]> {
  const { rpc, chain, tokens } = params;
  const dexes = params.dexes ?? dexesForChain(chain.chainId);
  const anchors = anchorTokens(chain, tokens);
  if (!dexes.length || !anchors.length) {
    return [];
  }
  const baseTokens = tokens.filter(t => !t.native && isAddress(t.address)).slice(0, MAX_TOKENS);
  const queries: Array<{ base: Token; quote: Token; dex: DexConfig }> = [];
  const calls: RpcCall[] = [];
  const pairKeySeen = new Set<string>();
  for (const base of baseTokens) {
    for (const quote of anchors) {
      if (base.address.toLowerCase() === quote.address.toLowerCase()) {
        continue;
      }
      for (const dex of dexes) {
        const dedupe = `${dex.factory.toLowerCase()}:${[base.address.toLowerCase(), quote.address.toLowerCase()].sort().join(':')}`;
        if (pairKeySeen.has(dedupe)) {
          continue;
        }
        pairKeySeen.add(dedupe);
        queries.push({ base, quote, dex });
        calls.push({
          method: 'eth_call',
          params: [
            { to: dex.factory, data: factoryInterface.encodeFunctionData('getPair', [base.address, quote.address]) },
            'latest',
          ],
        });
      }
    }
  }
  if (!calls.length) {
    return [];
  }
  const pairResults = await batchAll(rpc, calls);
  const pools: Array<{ query: { base: Token; quote: Token; dex: DexConfig }; pairAddress: string }> = [];
  pairResults.forEach((res, i) => {
    if (res?.error || typeof res?.result !== 'string') {
      return;
    }
    try {
      const [pair] = factoryInterface.decodeFunctionResult('getPair', res.result);
      if (typeof pair === 'string' && isAddress(pair) && pair.toLowerCase() !== ZERO) {
        pools.push({ query: queries[i], pairAddress: pair });
      }
    } catch {
      // skip malformed response
    }
  });
  if (!pools.length) {
    return [];
  }
  const reserveCalls: RpcCall[] = [];
  for (const pool of pools) {
    reserveCalls.push(
      { method: 'eth_call', params: [{ to: pool.pairAddress, data: poolInterface.encodeFunctionData('token0') }, 'latest'] },
      { method: 'eth_call', params: [{ to: pool.pairAddress, data: poolInterface.encodeFunctionData('token1') }, 'latest'] },
      { method: 'eth_call', params: [{ to: pool.pairAddress, data: poolInterface.encodeFunctionData('getReserves') }, 'latest'] },
    );
  }
  const reserveResults = await batchAll(rpc, reserveCalls);
  const out: OnChainPool[] = [];
  for (let i = 0; i < pools.length; i++) {
    const t0 = reserveResults[i * 3];
    const t1 = reserveResults[i * 3 + 1];
    const rv = reserveResults[i * 3 + 2];
    if (t0?.error || t1?.error || rv?.error) {
      continue;
    }
    try {
      const [token0Addr] = poolInterface.decodeFunctionResult('token0', t0.result);
      const [token1Addr] = poolInterface.decodeFunctionResult('token1', t1.result);
      const reserves = poolInterface.decodeFunctionResult('getReserves', rv.result);
      const reserve0 = BigInt(reserves[0]);
      const reserve1 = BigInt(reserves[1]);
      if (reserve0 <= 0n || reserve1 <= 0n) {
        continue;
      }
      const { base, quote, dex } = pools[i].query;
      const a = String(token0Addr).toLowerCase();
      const b = String(token1Addr).toLowerCase();
      const baseLower = base.address.toLowerCase();
      const quoteLower = quote.address.toLowerCase();
      let token0: Token;
      let token1: Token;
      if (a === baseLower && b === quoteLower) {
        token0 = base;
        token1 = quote;
      } else if (a === quoteLower && b === baseLower) {
        token0 = quote;
        token1 = base;
      } else {
        continue;
      }
      const { price0In1, price1In0 } = ratio(reserve0, token0.decimals, reserve1, token1.decimals);
      out.push({
        id: `${chain.chainId}:${dex.id}:${pools[i].pairAddress.toLowerCase()}`,
        chainId: chain.chainId,
        dexId: dex.id,
        dexName: dex.name,
        factory: dex.factory,
        pairAddress: pools[i].pairAddress,
        token0,
        token1,
        reserve0,
        reserve1,
        price0In1,
        price1In0,
      });
    } catch {
      // skip malformed pair
    }
  }
  return out;
}

/** Value of both pool reserves in USD when both token prices are known. */
export function poolLiquidityUsd(pool: OnChainPool, pricesUsd: Record<string, number>): number | null {
  const p0 = pricesUsd[keyOf(pool.token0)];
  const p1 = pricesUsd[keyOf(pool.token1)];
  const r0 = normalizeReserve(pool.reserve0, pool.token0.decimals);
  const r1 = normalizeReserve(pool.reserve1, pool.token1.decimals);
  if (p0 == null || p1 == null || r0 == null || r1 == null) {
    return null;
  }
  const value = r0 * p0 + r1 * p1;
  return Number.isFinite(value) && value > 0 ? value : null;
}
