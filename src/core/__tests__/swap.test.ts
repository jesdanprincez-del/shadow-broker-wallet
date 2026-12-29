import type { RpcClient } from '../rpc';
import type { DexConfig } from '../dexes';
import { MAINNET, TESTNET, type ChainConfig } from '../chains';
import type { Token } from '../tokens';
import {
  SwapUnavailableError,
  buildApprovalRequest,
  buildSwapRequest,
  enforceReviewedMinOut,
  estimateSwapGas,
  factoryInterface,
  getSwapQuote,
  isExtremePriceImpact,
  isHighPriceImpact,
  pairInterface,
  resetSwapVerificationCache,
  routerInterface,
  swapBnbRequirement,
  swapDeadline,
  swapHubsForChain,
  verifyPancakeRouter,
  type SwapQuote,
} from '../swap';
import { erc20Interface } from '../evm';

const USDT: Token = {
  chainId: 56,
  address: '0x55d398326f99059fF775485246999027B3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
  color: '#26A17B',
  curated: true,
};
const NATIVE: Token = {
  chainId: 56,
  address: 'native',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
  native: true,
  color: '#F3BA2F',
};
const OWNER = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const PAIR = '0x16b9a82891338f9bA80E2D6970FddA79D1eb0daE';

class FakeRpc {
  batches: any[][];
  callResults: any[];

  constructor(batches: any[][], callResults: any[]) {
    this.batches = batches;
    this.callResults = callResults;
  }

  async batch(_calls: any[]) {
    const next = this.batches.shift();
    if (!next) {
      throw new Error('FakeRpc: unexpected batch call');
    }
    return next;
  }

  async call(method: string, _params: unknown[]) {
    if (method !== 'eth_call') {
      throw new Error(`FakeRpc: unexpected method ${method}`);
    }
    if (!this.callResults.length) {
      throw new Error('FakeRpc: unexpected call');
    }
    return this.callResults.shift();
  }
}

function verifiedBatch(chain: ChainConfig, factory = chain.pancake.factory, weth = chain.pancake.wbnb) {
  return [
    { result: routerInterface.encodeFunctionResult('factory', [factory]) },
    { result: routerInterface.encodeFunctionResult('WETH', [weth]) },
  ];
}

function quoteBatch(opts: {
  chain: ChainConfig;
  amountIn: bigint;
  amountOut: bigint;
  reserve0: bigint;
  reserve1: bigint;
  token0: string;
  allowance?: bigint;
}) {
  const results: any[] = [
    { result: routerInterface.encodeFunctionResult('getAmountsOut', [[opts.amountIn, opts.amountOut]]) },
    { result: pairInterface.encodeFunctionResult('getReserves', [opts.reserve0, opts.reserve1, 0]) },
    { result: pairInterface.encodeFunctionResult('token0', [opts.token0]) },
  ];
  if (opts.allowance != null) {
    results.push({ result: erc20Interface.encodeFunctionResult('allowance', [opts.allowance]) });
  }
  return results;
}

beforeEach(() => {
  resetSwapVerificationCache();
});

describe('router verification', () => {
  const rpcFor = (batch: any[]) => new FakeRpc([batch], []) as unknown as RpcClient;

  it('accepts a router whose factory() and WETH() match the configured PancakeSwap V2 deployment', async () => {
    await expect(verifyPancakeRouter(rpcFor(verifiedBatch(MAINNET)), MAINNET)).resolves.toBeUndefined();
    await expect(verifyPancakeRouter(rpcFor(verifiedBatch(TESTNET)), TESTNET)).resolves.toBeUndefined();
  });

  it('rejects a router pointing at a different factory', async () => {
    const bad = verifiedBatch(MAINNET, '0x0000000000000000000000000000000000000001');
    await expect(verifyPancakeRouter(rpcFor(bad), MAINNET)).rejects.toBeInstanceOf(SwapUnavailableError);
    await expect(verifyPancakeRouter(rpcFor(bad), MAINNET)).rejects.toThrow(/verification failed/i);
  });

  it('rejects a router with a different WETH address', async () => {
    const bad = verifiedBatch(MAINNET, MAINNET.pancake.factory, '0x0000000000000000000000000000000000000002');
    await expect(verifyPancakeRouter(rpcFor(bad), MAINNET)).rejects.toThrow(/verification failed/i);
  });

  it('reports unavailable when the router cannot be read', async () => {
    const failed = [{ error: { message: 'execution reverted' } }, { error: { message: 'execution reverted' } }];
    await expect(verifyPancakeRouter(rpcFor(failed), MAINNET)).rejects.toMatchObject({ name: 'SwapUnavailableError' });
  });
});

describe('getSwapQuote', () => {
  it('quotes a native BNB → USDT direct pair from live reserves', async () => {
    const amountIn = 10n ** 18n; // 1 BNB
    const amountOut = 600n * 10n ** 18n;
    const reserveIn = 100n * 10n ** 18n;
    const reserveOut = 60_000n * 10n ** 18n;
    const rpc = new FakeRpc(
      [
        verifiedBatch(MAINNET),
        quoteBatch({ chain: MAINNET, amountIn, amountOut, reserve0: reserveIn, reserve1: reserveOut, token0: MAINNET.pancake.wbnb }),
      ],
      [factoryInterface.encodeFunctionResult('getPair', [PAIR])],
    ) as unknown as RpcClient;

    const quote = await getSwapQuote({
      rpc,
      chain: MAINNET,
      tokenIn: NATIVE,
      tokenOut: USDT,
      amountIn,
      owner: OWNER,
      slippageBps: 50,
    });

    expect(quote.amountIn).toBe(amountIn);
    expect(quote.amountOut).toBe(amountOut);
    expect(quote.minOut).toBe((amountOut * 9950n) / 10000n);
    expect(quote.priceImpactBps).toBe(99); // 1 / 101 ≈ 0.99%
    expect(quote.reserveIn).toBe(reserveIn);
    expect(quote.needsApproval).toBe(false);
    expect(quote.allowance).toBe(0n);
    expect(quote.path).toEqual([MAINNET.pancake.wbnb, USDT.address.toLowerCase()]);
    expect(quote.pairAddress).toBe(PAIR);
    expect(quote.router).toBe(MAINNET.pancake.router);
    expect(quote.protocolFeeBps).toBe(25);
    expect(quote.slippageBps).toBe(50);
  });

  it('maps reserves correctly when the input token is token1', async () => {
    const amountIn = 100n * 10n ** 18n;
    const amountOut = 1n * 10n ** 18n;
    const reserveIn = 60_000n * 10n ** 18n; // USDT side is token1
    const reserveOut = 100n * 10n ** 18n; // WBNB side is token0
    const rpc = new FakeRpc(
      [
        verifiedBatch(MAINNET),
        quoteBatch({ chain: MAINNET, amountIn, amountOut, reserve0: reserveOut, reserve1: reserveIn, token0: MAINNET.pancake.wbnb, allowance: 0n }),
      ],
      [factoryInterface.encodeFunctionResult('getPair', [PAIR])],
    ) as unknown as RpcClient;

    const quote = await getSwapQuote({
      rpc,
      chain: MAINNET,
      tokenIn: USDT,
      tokenOut: NATIVE,
      amountIn,
      owner: OWNER,
      slippageBps: 100,
    });
    expect(quote.reserveIn).toBe(reserveIn);
    expect(quote.priceImpactBps).toBe(16); // 100 / 60100 ≈ 0.166% → 16 bps
    expect(quote.needsApproval).toBe(true);
    expect(quote.allowance).toBe(0n);
    expect(quote.path).toEqual([USDT.address.toLowerCase(), MAINNET.pancake.wbnb]);
    expect(quote.minOut).toBe(amountOut - amountOut / 100n);
  });

  it('does not require approval when the existing allowance covers the amount', async () => {
    const amountIn = 100n * 10n ** 18n;
    const rpc = new FakeRpc(
      [
        verifiedBatch(MAINNET),
        quoteBatch({
          chain: MAINNET,
          amountIn,
          amountOut: 10n ** 18n,
          reserve0: 100n * 10n ** 18n,
          reserve1: 60_000n * 10n ** 18n,
          token0: MAINNET.pancake.wbnb,
          allowance: amountIn,
        }),
      ],
      [factoryInterface.encodeFunctionResult('getPair', [PAIR])],
    ) as unknown as RpcClient;

    const quote = await getSwapQuote({
      rpc,
      chain: MAINNET,
      tokenIn: USDT,
      tokenOut: NATIVE,
      amountIn,
      owner: OWNER,
      slippageBps: 50,
    });
    expect(quote.allowance).toBe(amountIn);
    expect(quote.needsApproval).toBe(false);
  });

  it('reports unavailable when no direct pair exists', async () => {
    const rpc = new FakeRpc(
      [verifiedBatch(MAINNET)],
      [factoryInterface.encodeFunctionResult('getPair', ['0x0000000000000000000000000000000000000000'])],
    ) as unknown as RpcClient;
    await expect(
      getSwapQuote({ rpc, chain: MAINNET, tokenIn: NATIVE, tokenOut: USDT, amountIn: 10n ** 18n, owner: OWNER, slippageBps: 50 }),
    ).rejects.toThrow(/No PancakeSwap V2 liquidity pool/);
  });

  it('rejects identical tokens, wrong networks and zero amounts before touching the RPC', async () => {
    const rpc = new FakeRpc([], []) as unknown as RpcClient;
    await expect(
      getSwapQuote({ rpc, chain: MAINNET, tokenIn: NATIVE, tokenOut: { ...NATIVE }, amountIn: 1n, owner: OWNER, slippageBps: 50 }),
    ).rejects.toThrow(/two different tokens/);
    await expect(
      getSwapQuote({ rpc, chain: MAINNET, tokenIn: NATIVE, tokenOut: USDT, amountIn: 0n, owner: OWNER, slippageBps: 50 }),
    ).rejects.toThrow(/greater than zero/);
    await expect(
      getSwapQuote({ rpc, chain: TESTNET, tokenIn: NATIVE, tokenOut: USDT, amountIn: 1n, owner: OWNER, slippageBps: 50 }),
    ).rejects.toThrow(/do not belong to the selected network/);
  });

  it('reports unavailable when the RPC cannot return quote data', async () => {
    const rpc = new FakeRpc(
      [
        verifiedBatch(MAINNET),
        [{ error: { message: 'execution reverted' } }, { result: '0x' }, { result: '0x' }],
      ],
      [factoryInterface.encodeFunctionResult('getPair', [PAIR])],
    ) as unknown as RpcClient;
    await expect(
      getSwapQuote({ rpc, chain: MAINNET, tokenIn: NATIVE, tokenOut: USDT, amountIn: 10n ** 18n, owner: OWNER, slippageBps: 50 }),
    ).rejects.toThrow(/Unable to fetch a swap quote/);
  });
});

describe('transaction builders', () => {
  const baseQuote: SwapQuote = {
    tokenIn: NATIVE,
    tokenOut: USDT,
    amountIn: 10n ** 18n,
    amountOut: 600n * 10n ** 18n,
    minOut: 597n * 10n ** 18n,
    priceImpactBps: 99,
    reserveIn: 100n * 10n ** 18n,
    path: [MAINNET.pancake.wbnb, USDT.address.toLowerCase()],
    pairs: [PAIR],
    pairAddress: PAIR,
    routeSymbols: ['BNB', 'USDT'],
    hopCount: 1,
    hopPriceImpactsBps: [99],
    needsApproval: false,
    allowance: 0n,
    slippageBps: 50,
    protocolFeeBps: 25,
    quotedAt: 1_700_000_000_000,
    router: MAINNET.pancake.router,
    dexId: 'pancakeswap-v2',
    dexName: 'PancakeSwap V2',
  };
  const deadline = 1_800_000_000;

  it('builds an exact-amount ERC-20 approval for the router (never unlimited)', () => {
    const req = buildApprovalRequest(MAINNET, USDT, 123n);
    expect(req.to).toBe(USDT.address);
    expect(req.value).toBe(0n);
    const parsed = erc20Interface.parseTransaction({ data: req.data });
    expect(parsed?.name).toBe('approve');
    expect(parsed?.args[0]).toBe(MAINNET.pancake.router);
    expect(parsed?.args[1]).toBe(123n);
    expect(() => buildApprovalRequest(MAINNET, NATIVE, 1n)).toThrow(/does not need approval/);
  });

  it('builds swapExactETHForTokens for native → token with value = amountIn', () => {
    const req = buildSwapRequest(MAINNET, baseQuote, OWNER, deadline);
    expect(req.to).toBe(MAINNET.pancake.router);
    expect(req.value).toBe(baseQuote.amountIn);
    const parsed = routerInterface.parseTransaction({ data: req.data });
    expect(parsed?.name).toBe('swapExactETHForTokens');
    expect(parsed?.args[0]).toBe(baseQuote.minOut);
    expect((parsed?.args[1] as string[]).map(a => a.toLowerCase())).toEqual(baseQuote.path);
    expect(parsed?.args[2]).toBe(OWNER);
    expect(parsed?.args[3]).toBe(BigInt(deadline));
  });

  it('builds swapExactTokensForETH for token → native and sends output to the recipient', () => {
    const req = buildSwapRequest(MAINNET, { ...baseQuote, tokenIn: USDT, tokenOut: NATIVE }, OWNER, deadline);
    expect(req.value).toBe(0n);
    const parsed = routerInterface.parseTransaction({ data: req.data });
    expect(parsed?.name).toBe('swapExactTokensForETH');
    expect(parsed?.args[0]).toBe(baseQuote.amountIn);
    expect(parsed?.args[1]).toBe(baseQuote.minOut);
    expect((parsed?.args[2] as string[]).map(a => a.toLowerCase())).toEqual(baseQuote.path);
    expect(parsed?.args[3]).toBe(OWNER);
    expect(parsed?.args[4]).toBe(BigInt(deadline));
  });

  it('builds swapExactTokensForTokens for token → token', () => {
    const req = buildSwapRequest(MAINNET, { ...baseQuote, tokenIn: USDT, tokenOut: { ...USDT, symbol: 'B', address: '0x0000000000000000000000000000000000000001' } }, OWNER, deadline);
    const parsed = routerInterface.parseTransaction({ data: req.data });
    expect(parsed?.name).toBe('swapExactTokensForTokens');
    expect(parsed?.args[0]).toBe(baseQuote.amountIn);
    expect(parsed?.args[1]).toBe(baseQuote.minOut);
    expect(parsed?.args[3]).toBe(OWNER);
    expect(parsed?.args[4]).toBe(BigInt(deadline));
  });

  it('computes deadlines in seconds and BNB requirements', () => {
    expect(swapDeadline(1_700_000_000_000, 20)).toBe(1_700_001_200);
    expect(swapBnbRequirement(baseQuote, 5n)).toBe(baseQuote.amountIn + 5n);
    expect(swapBnbRequirement({ ...baseQuote, tokenIn: USDT }, 5n)).toBe(5n);
  });

  it('classifies price impact thresholds', () => {
    expect(isHighPriceImpact(299)).toBe(false);
    expect(isHighPriceImpact(300)).toBe(true);
    expect(isExtremePriceImpact(999)).toBe(false);
    expect(isExtremePriceImpact(1000)).toBe(true);
  });
});

describe('multi-DEX quoting', () => {
  const { dexesForChain } = require('../dexes') as typeof import('../dexes');
  const {
    getBestSwapQuote: getBest,
    getSwapQuoteForDex: getForDex,
    getSwapQuotes: getQuotes,
  } = require('../swap') as typeof import('../swap');

  function multiDexRpc(config: {
    factoryRouters: Record<string, string>;
    weth?: string;
    pairs: Record<string, { pair: string; token0: string; reserve0: bigint; reserve1: bigint }>;
    amountsOut: Record<string, bigint>;
    allowance?: bigint;
  }): RpcClient {
    const routerToFactory = new Map(Object.entries(config.factoryRouters).map(([f, r]) => [r.toLowerCase(), f.toLowerCase()]));
    const call = async (method: string, params: any[]) => {
      if (method !== 'eth_call') {
        throw new Error(`unexpected ${method}`);
      }
      const to = String(params[0].to).toLowerCase();
      const data = String(params[0].data);
      const selector = data.slice(0, 10);
      if (routerToFactory.has(to)) {
        if (selector === routerInterface.getFunction('factory')!.selector) {
          return routerInterface.encodeFunctionResult('factory', [routerToFactory.get(to)!]);
        }
        if (selector === routerInterface.getFunction('WETH')!.selector) {
          return routerInterface.encodeFunctionResult('WETH', [config.weth ?? MAINNET.pancake.wbnb]);
        }
        if (selector === routerInterface.getFunction('getAmountsOut')!.selector) {
          const [amountIn] = routerInterface.decodeFunctionData('getAmountsOut', data);
          const out = config.amountsOut[to];
          return routerInterface.encodeFunctionResult('getAmountsOut', [[amountIn, out ?? 0n]]);
        }
      }
      if (selector === factoryInterface.getFunction('getPair')!.selector) {
        const [, pathOut] = factoryInterface.decodeFunctionData('getPair', data);
        const found = config.pairs[`${to}:${String(pathOut).toLowerCase()}`];
        return factoryInterface.encodeFunctionResult('getPair', [found?.pair ?? '0x0000000000000000000000000000000000000000']);
      }
      if (selector === pairInterface.getFunction('getReserves')!.selector) {
        const pair = Object.values(config.pairs).find(p => p.pair.toLowerCase() === to);
        if (!pair) throw new Error('unknown pair');
        return pairInterface.encodeFunctionResult('getReserves', [pair.reserve0, pair.reserve1, 0]);
      }
      if (selector === pairInterface.getFunction('token0')!.selector) {
        const pair = Object.values(config.pairs).find(p => p.pair.toLowerCase() === to);
        if (!pair) throw new Error('unknown pair');
        return pairInterface.encodeFunctionResult('token0', [pair.token0]);
      }
      if (selector === erc20Interface.getFunction('allowance')!.selector) {
        return erc20Interface.encodeFunctionResult('allowance', [config.allowance ?? 0n]);
      }
      throw new Error(`unexpected eth_call to ${to} selector ${selector}`);
    };
    return {
      async call(method: string, params: any[]) {
        return call(method, params);
      },
      async batch(calls: any[]) {
        return Promise.all(calls.map(c => call(c.method, c.params).then(result => ({ result }))));
      },
    } as unknown as RpcClient;
  }

  it('quotes across every verified DEX and returns the highest output first', async () => {
    const [pancake, biswap, apeswap] = dexesForChain(56);
    const usdtLower = USDT.address.toLowerCase();
    const pairP = '0x0000000000000000000000000000000000000011';
    const pairB = '0x0000000000000000000000000000000000000012';
    const pairA = '0x0000000000000000000000000000000000000013';
    const amountIn = 10n ** 18n;
    const rpc = multiDexRpc({
      factoryRouters: {
        [pancake.factory]: pancake.router,
        [biswap.factory]: biswap.router,
        [apeswap.factory]: apeswap.router,
      },
      pairs: {
        [`${pancake.factory.toLowerCase()}:${usdtLower}`]: {
          pair: pairP,
          token0: MAINNET.pancake.wbnb,
          reserve0: 1000n * 10n ** 18n,
          reserve1: 1000n * 10n ** 18n,
        },
        [`${biswap.factory.toLowerCase()}:${usdtLower}`]: {
          pair: pairB,
          token0: MAINNET.pancake.wbnb,
          reserve0: 1000n * 10n ** 18n,
          reserve1: 1000n * 10n ** 18n,
        },
        [`${apeswap.factory.toLowerCase()}:${usdtLower}`]: {
          pair: pairA,
          token0: USDT.address,
          reserve0: 1000n * 10n ** 18n,
          reserve1: 1000n * 10n ** 18n,
        },
      },
      amountsOut: {
        [pancake.router.toLowerCase()]: 600n * 10n ** 18n,
        [biswap.router.toLowerCase()]: 605n * 10n ** 18n,
        [apeswap.router.toLowerCase()]: 598n * 10n ** 18n,
      },
    });
    const quotes = await getQuotes({
      rpc,
      chain: MAINNET,
      tokenIn: NATIVE,
      tokenOut: USDT,
      amountIn,
      owner: OWNER,
      slippageBps: 50,
    });
    expect(quotes.map(q => q.dexId)).toEqual(['biswap-v2', 'pancakeswap-v2', 'apeswap-v2']);
    expect(quotes[0].amountOut).toBe(605n * 10n ** 18n);
    expect(quotes[0].router).toBe(biswap.router);
    expect(quotes[0].dexName).toBe('BiSwap V2');
    expect(quotes[0].protocolFeeBps).toBe(10);
    // SushiSwap had no pool and was skipped.
    expect(quotes.some(q => q.dexId === 'sushiswap-bsc')).toBe(false);

    const best = await getBest({
      rpc,
      chain: MAINNET,
      tokenIn: NATIVE,
      tokenOut: USDT,
      amountIn,
      owner: OWNER,
      slippageBps: 50,
    });
    expect(best.dexId).toBe('biswap-v2');

    const locked = await getForDex(
      { rpc, chain: MAINNET, tokenIn: NATIVE, tokenOut: USDT, amountIn, owner: OWNER, slippageBps: 50 },
      'apeswap-v2',
    );
    expect(locked.router).toBe(apeswap.router);
    expect(locked.dexId).toBe('apeswap-v2');
  });

  it('approves and swaps through the router of the selected DEX quote', async () => {
    const biswap = dexesForChain(56)[1];
    const quoted = {
      ...({
        tokenIn: USDT,
        tokenOut: NATIVE,
        amountIn: 100n * 10n ** 18n,
        amountOut: 10n ** 18n,
        minOut: 99n * 10n ** 17n,
        priceImpactBps: 10,
        reserveIn: 10n ** 24n,
        path: [USDT.address.toLowerCase(), MAINNET.pancake.wbnb],
        pairs: ['0x0000000000000000000000000000000000000012'],
        pairAddress: '0x0000000000000000000000000000000000000012',
        routeSymbols: ['USDT', 'BNB'],
        hopCount: 1,
        hopPriceImpactsBps: [10],
        needsApproval: true,
        allowance: 0n,
        slippageBps: 50,
        protocolFeeBps: biswap.feeBps,
        quotedAt: 1,
        router: biswap.router,
        dexId: biswap.id,
        dexName: biswap.name,
      } as SwapQuote),
    };
    const approval = buildApprovalRequest(MAINNET, USDT, quoted.amountIn, quoted.router);
    const parsedApproval = erc20Interface.parseTransaction({ data: approval.data });
    expect(parsedApproval?.args[0]).toBe(biswap.router);
    expect(parsedApproval?.args[1]).toBe(quoted.amountIn);
    const swap = buildSwapRequest(MAINNET, quoted, OWNER, 1_800_000_000);
    expect(swap.to).toBe(biswap.router);
    expect(swap.value).toBe(0n);
  });

  it('rejects an unknown DEX id', async () => {
    const rpc = multiDexRpc({ factoryRouters: {}, pairs: {}, amountsOut: {} });
    await expect(
      getForDex(
        { rpc, chain: MAINNET, tokenIn: NATIVE, tokenOut: USDT, amountIn: 1n, owner: OWNER, slippageBps: 50 },
        'not-a-dex',
      ),
    ).rejects.toThrow(/not available/);
  });
});

describe('verified DEX registry', () => {
  const { MAINNET_DEXES, TESTNET_DEXES } = require('../dexes') as typeof import('../dexes');
  const { isAddress } = require('ethers') as typeof import('ethers');

  it('ships the extended mainnet DEX list with valid router and factory addresses', () => {
    expect(MAINNET_DEXES).toHaveLength(8);
    expect(MAINNET_DEXES.map(d => d.id)).toEqual([
      'pancakeswap-v2',
      'biswap-v2',
      'apeswap-v2',
      'sushiswap-bsc',
      'pancakeswap-v1',
      'babyswap-v2',
      'babydogeswap',
      'uniswap-v2-bsc',
    ]);
    for (const dex of [...MAINNET_DEXES, ...TESTNET_DEXES]) {
      expect(isAddress(dex.router)).toBe(true);
      expect(isAddress(dex.factory)).toBe(true);
      expect(dex.router.toLowerCase()).not.toBe(dex.factory.toLowerCase());
      expect(dex.website.startsWith('https://')).toBe(true);
    }
    expect(new Set(MAINNET_DEXES.map(d => d.id)).size).toBe(MAINNET_DEXES.length);
    expect(new Set(MAINNET_DEXES.map(d => d.router.toLowerCase())).size).toBe(MAINNET_DEXES.length);
    expect(new Set(MAINNET_DEXES.map(d => d.factory.toLowerCase())).size).toBe(MAINNET_DEXES.length);
  });
});

describe('multi-hop swap routes', () => {
  const { MAINNET_DEXES, dexesForChain } = require('../dexes') as typeof import('../dexes');
  const {
    getBestSwapQuote,
    getSwapQuoteForDex,
    getSwapQuotes,
  } = require('../swap') as typeof import('../swap');

  const TKA: Token = {
    chainId: 56,
    address: '0x3333333333333333333333333333333333333333',
    symbol: 'TKA',
    name: 'Token A',
    decimals: 18,
    color: '#fff',
    curated: false,
  };
  const TKB: Token = {
    chainId: 56,
    address: '0x4444444444444444444444444444444444444444',
    symbol: 'TKB',
    name: 'Token B',
    decimals: 18,
    color: '#fff',
    curated: false,
  };
  const WBNB = MAINNET.pancake.wbnb.toLowerCase();
  const ZERO = '0x0000000000000000000000000000000000000000';
  const E18 = 10n ** 18n;

  interface RpcPair {
    dex: DexConfig;
    pair: string;
    tokenA: string;
    tokenB: string;
    reserveA: bigint;
    reserveB: bigint;
  }

  function routeRpc(
    pairs: RpcPair[],
    amounts: Record<string, bigint[]>,
    allowance = 0n,
  ): RpcClient {
    const routerMap = new Map<string, DexConfig>();
    for (const dex of [...MAINNET_DEXES, ...dexesForChain(97)]) {
      routerMap.set(dex.router.toLowerCase(), dex);
    }
    const pairByAddress = new Map(pairs.map(p => [p.pair.toLowerCase(), p]));
    const call = async (_method: string, params: any[]) => {
      const to = String(params[0].to).toLowerCase();
      const data = String(params[0].data);
      const selector = data.slice(0, 10);
      const routerDex = routerMap.get(to);
      if (routerDex) {
        if (selector === routerInterface.getFunction('factory')!.selector) {
          return routerInterface.encodeFunctionResult('factory', [routerDex.factory]);
        }
        if (selector === routerInterface.getFunction('WETH')!.selector) {
          return routerInterface.encodeFunctionResult('WETH', [MAINNET.pancake.wbnb]);
        }
        if (selector === routerInterface.getFunction('getAmountsOut')!.selector) {
          const [, path] = routerInterface.decodeFunctionData('getAmountsOut', data);
          const key = `${to}:${(path as string[]).map(p => p.toLowerCase()).join(',')}`;
          const result = amounts[key];
          if (!result) {
            throw new Error(`no route configured for ${key}`);
          }
          return routerInterface.encodeFunctionResult('getAmountsOut', [result]);
        }
      }
      if (selector === factoryInterface.getFunction('getPair')!.selector) {
        const [a, b] = factoryInterface.decodeFunctionData('getPair', data);
        const wanted = [String(a).toLowerCase(), String(b).toLowerCase()].sort().join(':');
        const found = pairs.find(
          p =>
            p.dex.factory.toLowerCase() === to &&
            [p.tokenA.toLowerCase(), p.tokenB.toLowerCase()].sort().join(':') === wanted,
        );
        return factoryInterface.encodeFunctionResult('getPair', [found?.pair ?? ZERO]);
      }
      const pair = pairByAddress.get(to);
      if (pair) {
        if (selector === pairInterface.getFunction('getReserves')!.selector) {
          return pairInterface.encodeFunctionResult('getReserves', [pair.reserveA, pair.reserveB, 0]);
        }
        if (selector === pairInterface.getFunction('token0')!.selector) {
          return pairInterface.encodeFunctionResult('token0', [pair.tokenA]);
        }
      }
      if (selector === erc20Interface.getFunction('allowance')!.selector) {
        return erc20Interface.encodeFunctionResult('allowance', [allowance]);
      }
      throw new Error(`unexpected eth_call to ${to} selector ${selector}`);
    };
    return {
      async call(method: string, params: any[]) {
        return call(method, params);
      },
      async batch(calls: any[]) {
        return Promise.all(
          calls.map(async c => {
            try {
              return { result: await call(c.method, c.params) };
            } catch (e) {
              return { error: { message: (e as Error).message } };
            }
          }),
        );
      },
    } as unknown as RpcClient;
  }

  function buildRoutes() {
    const [pancake, , , , , , babydoge] = dexesForChain(56);
    const pairDirect = '0x0000000000000000000000000000000000000021';
    const pairP1 = '0x0000000000000000000000000000000000000022';
    const pairP2 = '0x0000000000000000000000000000000000000023';
    const pairB1 = '0x0000000000000000000000000000000000000024';
    const pairB2 = '0x0000000000000000000000000000000000000025';
    const pairs: RpcPair[] = [
      { dex: pancake, pair: pairDirect, tokenA: TKA.address, tokenB: TKB.address, reserveA: 10_000n * E18, reserveB: 10_000n * E18 },
      { dex: pancake, pair: pairP1, tokenA: TKA.address, tokenB: WBNB, reserveA: 10_000n * E18, reserveB: 1_000n * E18 },
      { dex: pancake, pair: pairP2, tokenA: WBNB, tokenB: TKB.address, reserveA: 1_000n * E18, reserveB: 10_000n * E18 },
      { dex: babydoge, pair: pairB1, tokenA: TKA.address, tokenB: WBNB, reserveA: 50_000n * E18, reserveB: 2_000n * E18 },
      { dex: babydoge, pair: pairB2, tokenA: WBNB, tokenB: TKB.address, reserveA: 2_000n * E18, reserveB: 50_000n * E18 },
    ];
    const key = (router: string, path: string[]) => `${router.toLowerCase()}:${path.map(p => p.toLowerCase()).join(',')}`;
    const amounts: Record<string, bigint[]> = {
      [key(pancake.router, [TKA.address, TKB.address])]: [100n * E18, 100n * E18],
      [key(pancake.router, [TKA.address, WBNB, TKB.address])]: [100n * E18, 5n * E18, 150n * E18],
      [key(babydoge.router, [TKA.address, WBNB, TKB.address])]: [100n * E18, 8n * E18, 200n * E18],
    };
    return { pairs, amounts, pairDirect, pairP1, pairP2, pairB1, pairB2, pancake, babydoge };
  }

  it('compares direct and 2-hop routes across DEXes and picks the highest output', async () => {
    const { pairs, amounts, pairDirect, pairP1, pairP2, pairB1, pairB2, pancake, babydoge } = buildRoutes();
    const rpc = routeRpc(pairs, amounts);
    const params = {
      rpc,
      chain: MAINNET,
      tokenIn: TKA,
      tokenOut: TKB,
      amountIn: 100n * E18,
      owner: OWNER,
      slippageBps: 50,
    };
    const quotes = await getSwapQuotes(params);
    expect(quotes).toHaveLength(3);
    expect(quotes.map(q => [q.dexId, q.hopCount, q.amountOut])).toEqual([
      ['babydogeswap', 2, 200n * E18],
      ['pancakeswap-v2', 2, 150n * E18],
      ['pancakeswap-v2', 1, 100n * E18],
    ]);

    const best = quotes[0];
    expect(best.router).toBe(babydoge.router);
    expect(best.path).toEqual([TKA.address.toLowerCase(), WBNB, TKB.address.toLowerCase()]);
    expect(best.pairs).toEqual([pairB1, pairB2]);
    expect(best.pairAddress).toBe(pairB1);
    expect(best.routeSymbols).toEqual(['TKA', 'WBNB', 'TKB']);
    expect(best.hopCount).toBe(2);
    expect(best.hopPriceImpactsBps).toHaveLength(2);
    // Hop 1: 100 / (50,000 + 100) ≈ 0.1996%; hop 2: 8 / (2,000 + 8) ≈ 0.3984%.
    expect(best.hopPriceImpactsBps).toEqual([19, 39]);
    expect(best.priceImpactBps).toBe(58);
    expect(best.minOut).toBe((200n * E18 * 9950n) / 10000n);
    expect(best.needsApproval).toBe(true);
    expect(best.dexName).toBe('BabyDogeSwap');

    const direct = quotes[2];
    expect(direct.path).toEqual([TKA.address.toLowerCase(), TKB.address.toLowerCase()]);
    expect(direct.pairs).toEqual([pairDirect]);
    expect(direct.hopCount).toBe(1);
    expect(direct.priceImpactBps).toBe(99);

    const twoHopPancake = quotes[1];
    expect(twoHopPancake.path).toEqual([TKA.address.toLowerCase(), WBNB, TKB.address.toLowerCase()]);
    expect(twoHopPancake.pairs).toEqual([pairP1, pairP2]);
    expect(twoHopPancake.hopPriceImpactsBps).toEqual([99, 49]);
    expect(twoHopPancake.priceImpactBps).toBe(148);

    const bestOnly = await getBestSwapQuote(params);
    expect(bestOnly.dexId).toBe('babydogeswap');
    expect(bestOnly.hopCount).toBe(2);
    expect(bestOnly.amountOut).toBe(200n * E18);

    const locked = await getSwapQuoteForDex(
      { ...params, routePath: twoHopPancake.path },
      'pancakeswap-v2',
    );
    expect(locked.hopCount).toBe(2);
    expect(locked.router).toBe(pancake.router);
    expect(locked.pairs).toEqual([pairP1, pairP2]);
    expect(locked.amountOut).toBe(150n * E18);
    expect(locked.routeSymbols).toEqual(['TKA', 'WBNB', 'TKB']);
  });

  it('includes the expanded mainnet hubs and discovers routes through CAKE, BTCB and ETH', async () => {
    expect(swapHubsForChain(MAINNET).map(h => h.symbol)).toEqual([
      'WBNB',
      'USDT',
      'USDC',
      'BUSD',
      'FDUSD',
      'CAKE',
      'BTCB',
      'ETH',
    ]);
    expect(swapHubsForChain(TESTNET).map(h => h.symbol)).toEqual(['WBNB']);

    const blueChips = swapHubsForChain(MAINNET).filter(h => ['CAKE', 'BTCB', 'ETH'].includes(h.symbol));
    expect(blueChips).toHaveLength(3);
    expect(blueChips.every(h => /^0x[0-9a-fA-F]{40}$/.test(h.address))).toBe(true);

    const { pancake } = buildRoutes();
    const pair1 = '0x0000000000000000000000000000000000000041';
    const pair2 = '0x0000000000000000000000000000000000000042';
    for (const hub of blueChips) {
      const pairs: RpcPair[] = [
        { dex: pancake, pair: pair1, tokenA: TKA.address, tokenB: hub.address, reserveA: 10_000n * E18, reserveB: 10_000n * E18 },
        { dex: pancake, pair: pair2, tokenA: hub.address, tokenB: TKB.address, reserveA: 10_000n * E18, reserveB: 10_000n * E18 },
      ];
      const path = [TKA.address.toLowerCase(), hub.address, TKB.address.toLowerCase()];
      const key = `${pancake.router.toLowerCase()}:${path.map(p => p.toLowerCase()).join(',')}`;
      const amounts: Record<string, bigint[]> = {
        [key]: [100n * E18, 98n * E18, 96n * E18],
      };
      const rpc = routeRpc(pairs, amounts);
      const quote = await getSwapQuoteForDex(
        {
          rpc,
          chain: MAINNET,
          tokenIn: TKA,
          tokenOut: TKB,
          amountIn: 100n * E18,
          owner: OWNER,
          slippageBps: 50,
        },
        'pancakeswap-v2',
      );
      expect(quote.hopCount).toBe(2);
      expect(quote.path).toEqual(path);
      expect(quote.routeSymbols).toEqual(['TKA', hub.symbol, 'TKB']);
      expect(quote.amountOut).toBe(96n * E18);
    }
  });

  it('rejects a locked route when a hop pool is missing', async () => {
    const { pairs, amounts, pancake } = buildRoutes();
    const rpc = routeRpc(pairs, amounts);
    await expect(
      getSwapQuoteForDex(
        {
          rpc,
          chain: MAINNET,
          tokenIn: TKA,
          tokenOut: TKB,
          amountIn: 100n * E18,
          owner: OWNER,
          slippageBps: 50,
          routePath: [TKA.address, '0x55d398326f99059fF775485246999027B3197955', TKB.address],
        },
        'pancakeswap-v2',
      ),
    ).rejects.toThrow(/No PancakeSwap V2 liquidity pool/);

    // The direct-only API stays direct unless a multi-hop routePath is locked.
    const directOnly = await getSwapQuote({
      rpc,
      chain: MAINNET,
      tokenIn: TKA,
      tokenOut: TKB,
      amountIn: 100n * E18,
      owner: OWNER,
      slippageBps: 50,
    });
    expect(directOnly.hopCount).toBe(1);
    expect(directOnly.router).toBe(pancake.router);
    const lockedHop = await getSwapQuote({
      rpc,
      chain: MAINNET,
      tokenIn: TKA,
      tokenOut: TKB,
      amountIn: 100n * E18,
      owner: OWNER,
      slippageBps: 50,
      routePath: [TKA.address, WBNB, TKB.address],
    });
    expect(lockedHop.hopCount).toBe(2);
    expect(lockedHop.path).toEqual([TKA.address, WBNB, TKB.address]);
  });

  it('falls back to a 3-hop route on one DEX when no direct or 2-hop pool exists', async () => {
    const { pancake } = buildRoutes();
    const TKC: Token = {
      chainId: 56,
      address: '0x5555555555555555555555555555555555555555',
      symbol: 'TKC',
      name: 'Token C',
      decimals: 18,
      color: '#fff',
      curated: false,
    };
    const USDT = '0x55d398326f99059fF775485246999027B3197955';
    const USDC = '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';
    const pairA = '0x0000000000000000000000000000000000000031';
    const pairB = '0x0000000000000000000000000000000000000032';
    const pairC = '0x0000000000000000000000000000000000000033';
    const pairs: RpcPair[] = [
      { dex: pancake, pair: pairA, tokenA: TKA.address, tokenB: USDT, reserveA: 10_000n * E18, reserveB: 10_000n * E18 },
      { dex: pancake, pair: pairB, tokenA: USDT, tokenB: USDC, reserveA: 5_000n * E18, reserveB: 5_000n * E18 },
      { dex: pancake, pair: pairC, tokenA: USDC, tokenB: TKC.address, reserveA: 10_000n * E18, reserveB: 10_000n * E18 },
    ];
    const key = (router: string, path: string[]) => `${router.toLowerCase()}:${path.map(p => p.toLowerCase()).join(',')}`;
    const path = [TKA.address.toLowerCase(), USDT.toLowerCase(), USDC.toLowerCase(), TKC.address.toLowerCase()];
    const amounts: Record<string, bigint[]> = {
      [key(pancake.router, path)]: [100n * E18, 99n * E18, 98n * E18, 97n * E18],
    };
    const rpc = routeRpc(pairs, amounts);
    const params = {
      rpc,
      chain: MAINNET,
      tokenIn: TKA,
      tokenOut: TKC,
      amountIn: 100n * E18,
      owner: OWNER,
      slippageBps: 50,
    };

    const quotes = await getSwapQuotes(params);
    expect(quotes).toHaveLength(1);
    const threeHop = quotes[0];
    expect(threeHop.dexId).toBe('pancakeswap-v2');
    expect(threeHop.hopCount).toBe(3);
    expect(threeHop.path.map(a => a.toLowerCase())).toEqual(path);
    expect(threeHop.pairs).toEqual([pairA, pairB, pairC]);
    expect(threeHop.routeSymbols).toEqual(['TKA', 'USDT', 'USDC', 'TKC']);
    expect(threeHop.amountOut).toBe(97n * E18);
    expect(threeHop.minOut).toBe((97n * E18 * 9950n) / 10000n);
    expect(threeHop.hopPriceImpactsBps).toEqual([99, 194, 97]);
    const expectedCombined = Math.round(
      (1 - (1 - 99 / 10000) * (1 - 194 / 10000) * (1 - 97 / 10000)) * 10000,
    );
    expect(threeHop.priceImpactBps).toBe(expectedCombined);

    const locked = await getSwapQuoteForDex({ ...params, routePath: threeHop.path }, 'pancakeswap-v2');
    expect(locked.hopCount).toBe(3);
    expect(locked.amountOut).toBe(97n * E18);
    expect(locked.routeSymbols).toEqual(['TKA', 'USDT', 'USDC', 'TKC']);

    const swap = buildSwapRequest(MAINNET, threeHop, OWNER, 1_800_000_000);
    const parsed = routerInterface.parseTransaction({ data: swap.data });
    expect(parsed?.name).toBe('swapExactTokensForTokens');
    expect((parsed?.args[2] as string[]).map(a => a.toLowerCase())).toEqual(path);
    expect((parsed?.args[2] as string[]).length).toBe(4);

    await expect(
      getSwapQuoteForDex(
        { ...params, routePath: [TKA.address, '0x9999999999999999999999999999999999999999', USDC, TKC.address] },
        'pancakeswap-v2',
      ),
    ).rejects.toThrow(/unsupported hub token/i);
    await expect(
      getSwapQuoteForDex(
        { ...params, routePath: [TKA.address, USDT, USDT, TKC.address] },
        'pancakeswap-v2',
      ),
    ).rejects.toThrow(/Unsupported swap route/);
  });

  it('encodes 2-hop swap calldata with the full router path', async () => {
    const { pairs, amounts } = buildRoutes();
    const rpc = routeRpc(pairs, amounts);
    const quote = await getBestSwapQuote({
      rpc,
      chain: MAINNET,
      tokenIn: TKA,
      tokenOut: TKB,
      amountIn: 100n * E18,
      owner: OWNER,
      slippageBps: 50,
    });
    const swap = buildSwapRequest(MAINNET, quote, OWNER, 1_800_000_000);
    expect(swap.to).toBe(quote.router);
    const parsed = routerInterface.parseTransaction({ data: swap.data });
    expect(parsed?.name).toBe('swapExactTokensForTokens');
    expect(parsed?.args[0]).toBe(quote.amountIn);
    expect(parsed?.args[1]).toBe(quote.minOut);
    expect((parsed?.args[2] as string[]).map(a => a.toLowerCase())).toEqual(quote.path);
    expect((parsed?.args[2] as string[]).length).toBe(3);
    const approval = buildApprovalRequest(MAINNET, TKA, quote.amountIn, quote.router);
    const parsedApproval = erc20Interface.parseTransaction({ data: approval.data });
    expect(parsedApproval?.args[0]).toBe(quote.router);
  });
});


describe('swap execution hardening', () => {
  const tokenQuote: SwapQuote = {
    tokenIn: USDT,
    tokenOut: { ...USDT, symbol: 'TKB', address: '0x0000000000000000000000000000000000000001' },
    amountIn: 10n ** 18n,
    amountOut: 5n * 10n ** 18n,
    minOut: 497n * 10n ** 16n,
    priceImpactBps: 20,
    reserveIn: 100n * 10n ** 18n,
    path: [USDT.address.toLowerCase(), '0x0000000000000000000000000000000000000001'],
    pairs: [PAIR],
    pairAddress: PAIR,
    routeSymbols: ['USDT', 'TKB'],
    hopCount: 1,
    hopPriceImpactsBps: [20],
    needsApproval: false,
    allowance: 0n,
    slippageBps: 50,
    protocolFeeBps: 25,
    quotedAt: 1_700_000_000_000,
    router: MAINNET.pancake.router,
    dexId: 'pancakeswap-v2',
    dexName: 'PancakeSwap V2',
  };
  const deadline = 1_800_000_000;

  it('builds fee-on-transfer router calls for all three swap directions', () => {
    const nativeIn = { ...tokenQuote, tokenIn: NATIVE, tokenOut: USDT };
    const parsedNative = routerInterface.parseTransaction({
      data: buildSwapRequest(MAINNET, nativeIn, OWNER, deadline, { feeOnTransfer: true }).data,
    });
    expect(parsedNative?.name).toBe('swapExactETHForTokensSupportingFeeOnTransferTokens');
    expect(parsedNative?.args[0]).toBe(nativeIn.minOut);
    expect(parsedNative?.args[2]).toBe(OWNER);

    const nativeOut = { ...tokenQuote, tokenIn: USDT, tokenOut: NATIVE };
    const parsedOut = routerInterface.parseTransaction({
      data: buildSwapRequest(MAINNET, nativeOut, OWNER, deadline, { feeOnTransfer: true }).data,
    });
    expect(parsedOut?.name).toBe('swapExactTokensForETHSupportingFeeOnTransferTokens');
    expect(parsedOut?.args[0]).toBe(nativeOut.amountIn);
    expect(parsedOut?.args[1]).toBe(nativeOut.minOut);

    const parsedToken = routerInterface.parseTransaction({
      data: buildSwapRequest(MAINNET, tokenQuote, OWNER, deadline, { feeOnTransfer: true }).data,
    });
    expect(parsedToken?.name).toBe('swapExactTokensForTokensSupportingFeeOnTransferTokens');
    expect(parsedToken?.args[0]).toBe(tokenQuote.amountIn);
    expect(parsedToken?.args[1]).toBe(tokenQuote.minOut);
    expect((parsedToken?.args[2] as string[]).map(a => a.toLowerCase())).toEqual(tokenQuote.path);
    expect(parsedToken?.args[3]).toBe(OWNER);
    expect(parsedToken?.args[4]).toBe(BigInt(deadline));

    expect(buildSwapRequest(MAINNET, tokenQuote, OWNER, deadline).data).toBe(
      routerInterface.encodeFunctionData('swapExactTokensForTokens', [
        tokenQuote.amountIn,
        tokenQuote.minOut,
        tokenQuote.path,
        OWNER,
        BigInt(deadline),
      ]),
    );
  });

  it('falls back to fee-on-transfer calldata when the standard swap simulation reverts', async () => {
    const estimates: string[] = [];
    const rpc = {
      async call(method: string, params: any[]) {
        if (method !== 'eth_estimateGas') {
          throw new Error(`unexpected method ${method}`);
        }
        const data = String(params[0].data);
        estimates.push(data);
        const parsed = routerInterface.parseTransaction({ data });
        if (parsed?.name === 'swapExactTokensForTokens') {
          throw new Error('execution reverted: TransferHelper: TRANSFER_FROM_FAILED');
        }
        return '0x' + (200_000).toString(16);
      },
    } as unknown as RpcClient;

    const est = await estimateSwapGas(rpc, MAINNET, tokenQuote, OWNER, { deadlineSeconds: deadline });
    expect(estimates).toHaveLength(2);
    expect(routerInterface.parseTransaction({ data: estimates[0] })?.name).toBe('swapExactTokensForTokens');
    const used = routerInterface.parseTransaction({ data: est.request.data });
    expect(used?.name).toBe('swapExactTokensForTokensSupportingFeeOnTransferTokens');
    expect(used?.args[0]).toBe(tokenQuote.amountIn);
    expect(used?.args[1]).toBe(tokenQuote.minOut);
    expect(est.feeOnTransfer).toBe(true);
    expect(est.deadline).toBe(deadline);
    // 200,000 + 25% SWAP_GAS_BUFFER_BPS
    expect(est.gas).toBe((200_000n * 12_500n + 9_999n) / 10_000n);
  });

  it('uses the standard method without a fallback when the caller disables it, and honours forced FOT mode', async () => {
    const seen: string[] = [];
    const rpc = {
      async call(_method: string, params: any[]) {
        const data = String(params[0].data);
        seen.push(routerInterface.parseTransaction({ data })?.name ?? '');
        return '0x' + (150_000).toString(16);
      },
    } as unknown as RpcClient;

    const standard = await estimateSwapGas(rpc, MAINNET, tokenQuote, OWNER, {
      allowFeeOnTransferFallback: false,
    });
    expect(standard.feeOnTransfer).toBe(false);
    expect(seen.pop()).toBe('swapExactTokensForTokens');

    const forced = await estimateSwapGas(rpc, MAINNET, tokenQuote, OWNER, { forceFeeOnTransfer: true });
    expect(forced.feeOnTransfer).toBe(true);
    expect(seen.pop()).toBe('swapExactTokensForTokensSupportingFeeOnTransferTokens');
  });

  it('rejects execution quotes below the minimum output the user reviewed', () => {
    const fresh = { ...tokenQuote, amountOut: 1000n, minOut: 990n };
    expect(() => enforceReviewedMinOut({ ...tokenQuote, amountOut: 900n, minOut: 891n }, 995n)).toThrow(/less than the minimum output you reviewed/);
    // Fresh output above the reviewed floor but with a lower minOut is tightened to the reviewed floor.
    const tightened = enforceReviewedMinOut({ ...tokenQuote, amountOut: 5000n, minOut: 4960n }, 4975n);
    expect(tightened.minOut).toBe(4975n);
    const above = enforceReviewedMinOut({ ...tokenQuote, minOut: 5000n }, 4975n);
    expect(above.minOut).toBe(5000n);
    expect(enforceReviewedMinOut(fresh, 0n).minOut).toBe(990n);
  });
});
