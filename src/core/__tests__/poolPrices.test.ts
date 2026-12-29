import { Interface } from 'ethers';
import type { RpcClient } from '../rpc';
import { MAINNET } from '../chains';
import { dexesForChain } from '../dexes';
import { factoryInterface, pairInterface } from '../swap';
import {
  LOW_LIQUIDITY_USD,
  fetchOnChainPrices,
  normalizeReserve,
  poolPriceInQuote,
} from '../poolPrices';
import type { Token } from '../tokens';

const erc20 = new Interface(['function allowance(address,address) view returns (uint256)']);
void erc20;

const ZERO = '0x0000000000000000000000000000000000000000';
const TOKEN: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'TKN',
  name: 'Test Token',
  decimals: 18,
  color: '#fff',
  curated: false,
};
const OTHER: Token = {
  ...TOKEN,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'OTH',
  name: 'Other Token',
};
const WBNB = MAINNET.pancake.wbnb.toLowerCase();
const USDT = '0x55d398326f99059ff775485246999027b3197955';
const BUSD = '0xe9e7CEA3DedcA5984780Bafc599bD69ADd087D56';
const CAKE = '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82';
const E18 = 10n ** 18n;

interface PoolDef {
  factory: string;
  tokenA: string;
  tokenB: string;
  pair: string;
  token0: string;
  token1: string;
  reserve0: bigint;
  reserve1: bigint;
}

function fakeRpc(pools: PoolDef[]): RpcClient {
  const pairs = new Map(pools.map(p => [p.pair.toLowerCase(), p]));
  const byFactory = new Map<string, PoolDef>();
  for (const p of pools) {
    const key = `${p.factory.toLowerCase()}:${[p.tokenA.toLowerCase(), p.tokenB.toLowerCase()].sort().join(':')}`;
    byFactory.set(key, p);
  }
  return {
    async batch(calls: any[]) {
      return calls.map(call => {
        const to = String(call.params[0].to).toLowerCase();
        const data = String(call.params[0].data);
        const selector = data.slice(0, 10);
        if (pairs.has(to)) {
          const pool = pairs.get(to)!;
          if (selector === pairInterface.getFunction('getReserves')!.selector) {
            return { result: pairInterface.encodeFunctionResult('getReserves', [pool.reserve0, pool.reserve1, 0]) };
          }
          if (selector === pairInterface.getFunction('token0')!.selector) {
            return { result: pairInterface.encodeFunctionResult('token0', [pool.token0]) };
          }
          if (new Interface(['function token1() view returns (address)']).getFunction('token1')!.selector === selector) {
            return { result: new Interface(['function token1() view returns (address)']).encodeFunctionResult('token1', [pool.token1]) };
          }
          return { error: { message: 'unknown pair selector' } };
        }
        if (selector === factoryInterface.getFunction('getPair')!.selector) {
          const [a, b] = factoryInterface.decodeFunctionData('getPair', data);
          const key = `${to}:${[String(a).toLowerCase(), String(b).toLowerCase()].sort().join(':')}`;
          const pool = byFactory.get(key);
          return { result: factoryInterface.encodeFunctionResult('getPair', [pool?.pair ?? ZERO]) };
        }
        return { error: { message: 'unexpected call' } };
      });
    },
  } as unknown as RpcClient;
}

function pool(
  dexIndex: number,
  pairSuffix: string,
  tokenReserve: bigint,
  wbnbReserve: bigint,
  anchor = WBNB,
): PoolDef {
  return {
    factory: dexesForChain(56)[dexIndex].factory,
    tokenA: TOKEN.address,
    tokenB: anchor,
    pair: `0x${pairSuffix.padStart(40, '0')}`,
    token0: TOKEN.address,
    token1: anchor,
    reserve0: tokenReserve,
    reserve1: wbnbReserve,
  };
}

describe('pool price math', () => {
  it('normalizes reserves without BigInt precision loss', () => {
    expect(normalizeReserve(15n * 10n ** 17n, 18)).toBeCloseTo(1.5, 12);
    expect(normalizeReserve(123456789n, 6)).toBeCloseTo(123.456789, 9);
    expect(normalizeReserve(0n, 18)).toBe(0);
    expect(normalizeReserve(1n, 255)).toBeGreaterThan(0);
    expect(normalizeReserve(1n, -1)).toBeNull();
  });

  it('computes the reserve ratio and rejects empty reserves', () => {
    const result = poolPriceInQuote(2n * E18, 18, 600n * E18, 18);
    expect(result?.price).toBeCloseTo(300, 9);
    expect(poolPriceInQuote(0n, 18, 1n, 18)).toBeNull();
    expect(poolPriceInQuote(1n, 18, 0n, 18)).toBeNull();
  });
});

describe('fetchOnChainPrices', () => {
  it('prices a token from a tiny pool with no minimum-liquidity cutoff and flags it as low liquidity', async () => {
    const rpc = fakeRpc([pool(0, '1', 1n * E18, 10n ** 15n)]); // 1 token / 0.001 BNB
    const prices = await fetchOnChainPrices({
      rpc,
      chain: MAINNET,
      tokens: [TOKEN],
      externalPrices: { '56:native': 600 },
    });
    const record = prices[`56:${TOKEN.address}`];
    expect(record).toBeDefined();
    expect(record.priceUsd).toBeCloseTo(0.6, 9); // 0.001 BNB × $600
    expect(record.anchorSymbol).toBe('WBNB');
    expect(record.anchorSource).toBe('market');
    expect(record.liquidityUsd).toBeLessThan(LOW_LIQUIDITY_USD);
    expect(record.lowLiquidity).toBe(true);
    expect(record.dexName).toBe('PancakeSwap V2');
    expect(record.poolAddress).toBe('0x0000000000000000000000000000000000000001');
  });

  it('picks the pool with the deepest anchor reserve and uses stablecoins as a $1 anchor', async () => {
    const tinyWbnb = pool(0, '1', 1n * E18, 10n ** 15n);
    const deepUsdt: PoolDef = {
      factory: dexesForChain(56)[1].factory, // BiSwap
      tokenA: TOKEN.address,
      tokenB: USDT,
      pair: '0x0000000000000000000000000000000000000002',
      token0: USDT,
      token1: TOKEN.address,
      reserve0: 5000n * E18,
      reserve1: 10n * E18,
    };
    const rpc = fakeRpc([tinyWbnb, deepUsdt]);
    const prices = await fetchOnChainPrices({
      rpc,
      chain: MAINNET,
      tokens: [TOKEN],
      externalPrices: { '56:native': 600 },
    });
    const record = prices[`56:${TOKEN.address}`];
    expect(record.dexId).toBe('biswap-v2');
    expect(record.priceUsd).toBeCloseTo(500, 9); // 5000 USDT / 10 tokens
    expect(record.anchorSymbol).toBe('USDT');
    expect(record.anchorSource).toBe('stable-1usd');
    expect(record.lowLiquidity).toBe(false);
    expect(record.liquidityUsd).toBeCloseTo(10000, 6);
  });

  it('skips tokens that already have a market price and ignores empty pairs', async () => {
    const rpc = fakeRpc([pool(0, '1', 1n * E18, 1n * E18)]);
    const prices = await fetchOnChainPrices({
      rpc,
      chain: MAINNET,
      tokens: [TOKEN],
      externalPrices: { [`56:${TOKEN.address}`]: 10, '56:native': 600 },
    });
    expect(prices[`56:${TOKEN.address}`]).toBeUndefined();

    const emptyRpc = fakeRpc([pool(0, '2', 0n, 0n)]);
    const empty = await fetchOnChainPrices({
      rpc: emptyRpc,
      chain: MAINNET,
      tokens: [OTHER],
      externalPrices: { '56:native': 600 },
    });
    expect(empty).toEqual({});
  });

  it('derives the WBNB anchor from a stable pool when no market price for BNB or stables is available', async () => {
    const tokenPool = pool(0, '3', 100n * E18, 1n * E18); // 1 token = 0.01 BNB
    const wbnbUsdt: PoolDef = {
      factory: dexesForChain(56)[0].factory,
      tokenA: WBNB,
      tokenB: USDT,
      pair: '0x0000000000000000000000000000000000000004',
      token0: WBNB,
      token1: USDT,
      reserve0: 100n * E18,
      reserve1: 50000n * E18, // 1 BNB = 500 USDT
    };
    const rpc = fakeRpc([tokenPool, wbnbUsdt]);
    const prices = await fetchOnChainPrices({
      rpc,
      chain: MAINNET,
      tokens: [TOKEN],
      externalPrices: {},
    });
    expect(prices[`56:${TOKEN.address}`].priceUsd).toBeCloseTo(5, 9); // 0.01 BNB × $500
    // The terminal source of the route is the $1 stable peg used to price WBNB.
    expect(prices[`56:${TOKEN.address}`].anchorSource).toBe('stable-1usd');
  });

  it('keeps extraordinarily tiny positive prices instead of treating them as zero', async () => {
    // 1,000,000,000 TKN vs 1 wei of WBNB → 1e-27 BNB per TKN → 6e-25 USD at $600/BNB.
    const rpc = fakeRpc([pool(0, '5', 1_000_000_000n * E18, 1n)]);
    const prices = await fetchOnChainPrices({
      rpc,
      chain: MAINNET,
      tokens: [TOKEN],
      externalPrices: { '56:native': 600 },
    });
    const record = prices[`56:${TOKEN.address}`];
    expect(record).toBeDefined();
    expect(record.priceUsd).toBeGreaterThan(0);
    expect(record.priceUsd).toBeCloseTo(6e-25, 30);
    expect(record.lowLiquidity).toBe(true);
    expect(record.hopCount).toBe(1);
    expect(record.routeSymbols).toEqual(['TKN', 'WBNB']);
  });

  it('prices a token through a 2-hop route when only an intermediate pool exists', async () => {
    const tokenCake: PoolDef = {
      factory: dexesForChain(56)[0].factory,
      tokenA: TOKEN.address,
      tokenB: CAKE,
      pair: '0x0000000000000000000000000000000000000006',
      token0: TOKEN.address,
      token1: CAKE,
      reserve0: 10_000n * E18, // 10,000 TKN
      reserve1: 100n * E18, // 100 CAKE → 1 TKN = 0.01 CAKE
    };
    const cakeWbnb: PoolDef = {
      factory: dexesForChain(56)[0].factory,
      tokenA: CAKE,
      tokenB: WBNB,
      pair: '0x0000000000000000000000000000000000000007',
      token0: CAKE,
      token1: WBNB,
      reserve0: 1_000n * E18, // 1,000 CAKE
      reserve1: 2n * E18, // 2 WBNB → 1 CAKE = 0.002 BNB = $1.20
    };
    const rpc = fakeRpc([tokenCake, cakeWbnb]);
    const prices = await fetchOnChainPrices({
      rpc,
      chain: MAINNET,
      tokens: [TOKEN],
      externalPrices: { '56:native': 600 },
    });
    const record = prices[`56:${TOKEN.address}`];
    expect(record).toBeDefined();
    expect(record.priceUsd).toBeCloseTo(0.012, 9); // 0.01 CAKE × $1.20
    expect(record.hopCount).toBe(2);
    expect(record.routeSymbols).toEqual(['TKN', 'CAKE', 'WBNB']);
    expect(record.anchorSymbol).toBe('CAKE');
    expect(record.anchorSource).toBe('market');
    expect(record.poolAddress).toBe(tokenCake.pair);
    expect(record.liquidityUsd).toBeCloseTo(10_000 * 0.012 + 100 * 1.2, 6);
  });

  it('prices multi-hop routes through a tracked token anchored to BUSD', async () => {
    const otherBusd: PoolDef = {
      factory: dexesForChain(56)[2].factory, // ApeSwap
      tokenA: OTHER.address,
      tokenB: BUSD,
      pair: '0x0000000000000000000000000000000000000008',
      token0: BUSD,
      token1: OTHER.address,
      reserve0: 2_000n * E18,
      reserve1: 4n * E18, // 1 OTH = 500 BUSD
    };
    const tokenOther: PoolDef = {
      factory: dexesForChain(56)[1].factory, // BiSwap
      tokenA: TOKEN.address,
      tokenB: OTHER.address,
      pair: '0x0000000000000000000000000000000000000009',
      token0: TOKEN.address,
      token1: OTHER.address,
      reserve0: 100n * E18,
      reserve1: 2n * E18, // 1 TKN = 0.02 OTH = $10
    };
    const rpc = fakeRpc([otherBusd, tokenOther]);
    const prices = await fetchOnChainPrices({
      rpc,
      chain: MAINNET,
      tokens: [TOKEN, OTHER],
      externalPrices: {},
    });
    const tkn = prices[`56:${TOKEN.address}`];
    expect(tkn).toBeDefined();
    expect(tkn.priceUsd).toBeCloseTo(10, 9);
    expect(tkn.hopCount).toBe(2);
    expect(tkn.routeSymbols).toEqual(['TKN', 'OTH', 'BUSD']);
    expect(tkn.anchorSource).toBe('stable-1usd');
    expect(tkn.dexId).toBe('biswap-v2');
    const oth = prices[`56:${OTHER.address}`];
    expect(oth.priceUsd).toBeCloseTo(500, 9);
    expect(oth.hopCount).toBe(1);
    expect(oth.anchorSymbol).toBe('BUSD');
    expect(oth.anchorSource).toBe('stable-1usd');
  });

  it('returns an empty map when the RPC batch fails', async () => {
    const rpc = {
      async batch() {
        throw new Error('offline');
      },
    } as unknown as RpcClient;
    await expect(
      fetchOnChainPrices({ rpc, chain: MAINNET, tokens: [TOKEN], externalPrices: {} }),
    ).rejects.toThrow('offline');
  });
});
