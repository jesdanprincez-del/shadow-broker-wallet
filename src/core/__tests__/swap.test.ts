import type { RpcClient } from '../rpc';
import { MAINNET, TESTNET, type ChainConfig } from '../chains';
import type { Token } from '../tokens';
import {
  SwapUnavailableError,
  buildApprovalRequest,
  buildSwapRequest,
  factoryInterface,
  getSwapQuote,
  isExtremePriceImpact,
  isHighPriceImpact,
  pairInterface,
  resetSwapVerificationCache,
  routerInterface,
  swapBnbRequirement,
  swapDeadline,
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
    pairAddress: PAIR,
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
        path: [USDT.address.toLowerCase(), MAINNET.pancake.wbnb] as [string, string],
        pairAddress: '0x0000000000000000000000000000000000000012',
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
