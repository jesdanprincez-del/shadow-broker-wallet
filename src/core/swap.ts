import { Interface } from 'ethers';
import type { ChainConfig } from './chains';
import type { RpcClient } from './rpc';
import type { Token } from './tokens';
import { SWAP_GAS_BUFFER_BPS } from './config';
import { erc20Interface, estimateGas, withGasBuffer } from './evm';
import { minOutAfterSlippage, priceImpactBps } from './precision';
import { dexById, dexesForChain, pancakeDex, type DexConfig } from './dexes';

export class SwapUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SwapUnavailableError';
  }
}

export const routerInterface = new Interface([
  'function factory() view returns (address)',
  'function WETH() view returns (address)',
  'function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)',
  'function swapExactETHForTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable returns (uint256[] amounts)',
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
  'function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline) returns (uint256[] amounts)',
  'function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256 amountOutMin, address[] path, address to, uint256 deadline) payable',
  'function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline)',
  'function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256 amountIn, uint256 amountOutMin, address[] path, address to, uint256 deadline)',
]);

export const factoryInterface = new Interface([
  'function getPair(address tokenA, address tokenB) view returns (address pair)',
]);

export const pairInterface = new Interface([
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
  'function token0() view returns (address)',
]);

const verifiedRouters = new Set<string>();

export function resetSwapVerificationCache(): void {
  verifiedRouters.clear();
}

/**
 * Verify on-chain that a configured DEX router really belongs to its configured
 * factory and uses the configured WBNB. If this fails the source is skipped
 * instead of routing funds through an unverified contract.
 */
export async function verifyDexRouter(rpc: RpcClient, chain: ChainConfig, dex: DexConfig): Promise<void> {
  const cacheKey = `${chain.chainId}:${dex.router.toLowerCase()}:${dex.factory.toLowerCase()}`;
  if (verifiedRouters.has(cacheKey)) {
    return;
  }
  const results = await rpc.batch([
    { method: 'eth_call', params: [{ to: dex.router, data: routerInterface.encodeFunctionData('factory') }, 'latest'] },
    { method: 'eth_call', params: [{ to: dex.router, data: routerInterface.encodeFunctionData('WETH') }, 'latest'] },
  ]);
  if (results[0]?.error || results[1]?.error) {
    throw new SwapUnavailableError(
      `${dex.name} router could not be verified on ${chain.shortName}. Swaps are unavailable.`,
    );
  }
  let factory = '';
  let weth = '';
  try {
    [factory] = routerInterface.decodeFunctionResult('factory', results[0].result);
    [weth] = routerInterface.decodeFunctionResult('WETH', results[1].result);
  } catch {
    throw new SwapUnavailableError(`Unexpected response from the ${dex.name} router.`);
  }
  if (
    factory.toLowerCase() !== dex.factory.toLowerCase() ||
    weth.toLowerCase() !== chain.pancake.wbnb.toLowerCase()
  ) {
    throw new SwapUnavailableError(
      `${dex.name} router verification failed on ${chain.shortName}. Swaps are disabled to protect your funds.`,
    );
  }
  verifiedRouters.add(cacheKey);
}

/** Backwards-compatible wrapper for the primary PancakeSwap V2 router. */
export async function verifyPancakeRouter(rpc: RpcClient, chain: ChainConfig): Promise<void> {
  await verifyDexRouter(rpc, chain, pancakeDex(chain.chainId));
}

export function wrappedAddress(chain: ChainConfig, token: Token): string {
  return token.native ? chain.pancake.wbnb : token.address.toLowerCase();
}

export interface SwapHub {
  address: string;
  symbol: string;
}

const MAINNET_ROUTE_HUBS: SwapHub[] = [
  { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT' },
  { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', symbol: 'USDC' },
  { address: '0xe9e7CEA3DedcA5984780Bafc599bD69ADd087D56', symbol: 'BUSD' },
  { address: '0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409', symbol: 'FDUSD' },
  { address: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', symbol: 'CAKE' },
  { address: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', symbol: 'BTCB' },
  { address: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8', symbol: 'ETH' },
];

/**
 * Intermediate tokens considered when looking for 2-hop and 3-hop routes.
 * WBNB (the wrapped native coin) is always included; mainnet also considers
 * the deepest stables and major blue-chip bridge assets (CAKE, BTCB, ETH).
 * Extra pools are only used if they exist on the verified factory and every
 * intermediate token must come from this fixed list.
 */
export function swapHubsForChain(chain: ChainConfig): SwapHub[] {
  const wbnb = { address: chain.pancake.wbnb, symbol: 'WBNB' };
  return chain.chainId === 56 ? [wbnb, ...MAINNET_ROUTE_HUBS] : [wbnb];
}

export interface SwapQuoteParams {
  rpc: RpcClient;
  chain: ChainConfig;
  tokenIn: Token;
  tokenOut: Token;
  amountIn: bigint;
  owner: string;
  slippageBps: number;
  /** Lock a previously reviewed route path (direct, 2-hop or 3-hop fallback). */
  routePath?: string[];
}

export interface SwapQuote {
  tokenIn: Token;
  tokenOut: Token;
  amountIn: bigint;
  /** Output before slippage protection (already net of the pool fee). */
  amountOut: bigint;
  minOut: bigint;
  /**
   * Combined price impact across every hop, in basis points
   * (1 - Π(1 - hopImpact)), capped below 100% so it works with the same guards.
   */
  priceImpactBps: number;
  reserveIn: bigint;
  /** Full router path (2 addresses direct, 3 for 2-hop, 4 for 3-hop fallback). */
  path: string[];
  /** Pair contracts for every hop, in path order. */
  pairs: string[];
  /** First (or only) pair contract; kept for display compatibility. */
  pairAddress: string;
  routeSymbols: string[];
  hopCount: number;
  hopPriceImpactsBps: number[];
  needsApproval: boolean;
  allowance: bigint;
  slippageBps: number;
  protocolFeeBps: number;
  quotedAt: number;
  router: string;
  /** Verified DEX source that produced this quote. */
  dexId: string;
  dexName: string;
}

function validateSwapInputs(params: SwapQuoteParams): void {
  const { chain, tokenIn, tokenOut, amountIn } = params;
  if (tokenIn.chainId !== chain.chainId || tokenOut.chainId !== chain.chainId) {
    throw new SwapUnavailableError('Tokens do not belong to the selected network.');
  }
  if (amountIn <= 0n) {
    throw new SwapUnavailableError('Enter an amount greater than zero.');
  }
  if (tokenIn.address.toLowerCase() === tokenOut.address.toLowerCase()) {
    throw new SwapUnavailableError('Select two different tokens.');
  }
}

function impactFromHops(hopImpacts: number[]): number {
  if (hopImpacts.length === 1) {
    return hopImpacts[0];
  }
  const remaining = hopImpacts.reduce((acc, bps) => acc * (1 - bps / 10000), 1);
  return Math.max(0, Math.min(9999, Math.round((1 - remaining) * 10000)));
}

/** Direct pair quote on one DEX (keeps the original compact RPC call sequence). */
async function quoteDirectOnDex(params: SwapQuoteParams, dex: DexConfig): Promise<SwapQuote> {
  const { rpc, chain, tokenIn, tokenOut, amountIn, owner, slippageBps } = params;
  validateSwapInputs(params);

  const pathIn = wrappedAddress(chain, tokenIn);
  const pathOut = wrappedAddress(chain, tokenOut);
  if (pathIn.toLowerCase() === pathOut.toLowerCase()) {
    throw new SwapUnavailableError('Select two different tokens.');
  }

  await verifyDexRouter(rpc, chain, dex);

  const pairHex = await rpc.call('eth_call', [
    {
      to: dex.factory,
      data: factoryInterface.encodeFunctionData('getPair', [pathIn, pathOut]),
    },
    'latest',
  ]);
  const [pairAddress] = factoryInterface.decodeFunctionResult('getPair', pairHex);
  if (!pairAddress || pairAddress === '0x0000000000000000000000000000000000000000') {
    throw new SwapUnavailableError(
      `No ${dex.name} liquidity pool exists for this pair on ${chain.shortName}.`,
    );
  }

  const calls = [
    {
      method: 'eth_call',
      params: [
        {
          to: dex.router,
          data: routerInterface.encodeFunctionData('getAmountsOut', [amountIn, [pathIn, pathOut]]),
        },
        'latest',
      ],
    },
    {
      method: 'eth_call',
      params: [{ to: pairAddress, data: pairInterface.encodeFunctionData('getReserves') }, 'latest'],
    },
    {
      method: 'eth_call',
      params: [{ to: pairAddress, data: pairInterface.encodeFunctionData('token0') }, 'latest'],
    },
  ];
  if (!tokenIn.native) {
    calls.push({
      method: 'eth_call',
      params: [
        {
          to: tokenIn.address,
          data: erc20Interface.encodeFunctionData('allowance', [owner, dex.router]),
        },
        'latest',
      ],
    });
  }

  const results = await rpc.batch(calls);
  for (let i = 0; i < 3; i++) {
    if (results[i]?.error) {
      throw new SwapUnavailableError(`Unable to fetch a swap quote from ${dex.name} right now.`);
    }
  }

  let amounts: bigint[];
  try {
    const decoded = routerInterface.decodeFunctionResult('getAmountsOut', results[0].result);
    amounts = (decoded[0] as bigint[]).map(a => BigInt(a));
  } catch {
    throw new SwapUnavailableError(`Unexpected quote response from ${dex.name}.`);
  }
  const amountOut = amounts[amounts.length - 1] ?? 0n;
  if (amountOut <= 0n) {
    throw new SwapUnavailableError(`${dex.name} pool has no output liquidity for this trade.`);
  }

  let reserve0: bigint;
  let reserve1: bigint;
  let token0: string;
  try {
    const reserves = pairInterface.decodeFunctionResult('getReserves', results[1].result);
    reserve0 = BigInt(reserves[0]);
    reserve1 = BigInt(reserves[1]);
    [token0] = pairInterface.decodeFunctionResult('token0', results[2].result);
  } catch {
    throw new SwapUnavailableError(`Unexpected pool response from ${dex.name}.`);
  }
  const reserveIn = token0.toLowerCase() === pathIn.toLowerCase() ? reserve0 : reserve1;
  const impact = priceImpactBps(amountIn, reserveIn);
  if (impact == null) {
    throw new SwapUnavailableError(`${dex.name} pool has no liquidity for this trade.`);
  }

  let allowance = 0n;
  if (!tokenIn.native) {
    if (results[3]?.error) {
      throw new SwapUnavailableError('Unable to read token allowance right now.');
    }
    try {
      const [value] = erc20Interface.decodeFunctionResult('allowance', results[3].result);
      allowance = BigInt(value);
    } catch {
      throw new SwapUnavailableError('Unexpected allowance response from the token contract.');
    }
  }

  return {
    tokenIn,
    tokenOut,
    amountIn,
    amountOut,
    minOut: minOutAfterSlippage(amountOut, slippageBps),
    priceImpactBps: impact,
    reserveIn,
    path: [pathIn, pathOut],
    pairs: [pairAddress],
    pairAddress,
    routeSymbols: [tokenIn.symbol, tokenOut.symbol],
    hopCount: 1,
    hopPriceImpactsBps: [impact],
    needsApproval: !tokenIn.native && allowance < amountIn,
    allowance,
    slippageBps,
    protocolFeeBps: dex.feeBps,
    quotedAt: Date.now(),
    router: dex.router,
    dexId: dex.id,
    dexName: dex.name,
  };
}

function decodePairResult(result: string | undefined): string | null {
  if (!result) {
    return null;
  }
  try {
    const [pair] = factoryInterface.decodeFunctionResult('getPair', result);
    if (typeof pair !== 'string' || pair.toLowerCase() === '0x0000000000000000000000000000000000000000') {
      return null;
    }
    return pair;
  } catch {
    return null;
  }
}

async function fetchRoutePairs(
  rpc: RpcClient,
  chain: ChainConfig,
  dex: DexConfig,
  path: string[],
): Promise<string[]> {
  const calls = [];
  for (let i = 0; i < path.length - 1; i++) {
    calls.push({
      method: 'eth_call',
      params: [
        {
          to: dex.factory,
          data: factoryInterface.encodeFunctionData('getPair', [path[i], path[i + 1]]),
        },
        'latest',
      ],
    });
  }
  const results = await rpc.batch(calls);
  const pairs: string[] = [];
  for (const result of results) {
    if (result?.error) {
      throw new SwapUnavailableError(`Unable to read ${dex.name} pool addresses right now.`);
    }
    const pair = decodePairResult(result?.result);
    if (!pair) {
      throw new SwapUnavailableError(
        `No ${dex.name} liquidity pool exists for this route on ${chain.shortName}.`,
      );
    }
    pairs.push(pair);
  }
  return pairs;
}

interface RouteCandidate {
  path: string[];
  pairs: string[];
  routeSymbols: string[];
}

/**
 * Quote one or more pre-discovered routes on a single verified DEX in one
 * batched RPC round. Used for multi-hop discovery so each hop's impact is
 * computed from its own reserves while only one allowance lookup is needed.
 */
async function quoteCandidatesOnDex(
  params: SwapQuoteParams,
  dex: DexConfig,
  candidates: RouteCandidate[],
): Promise<SwapQuote[]> {
  const { rpc, chain, tokenIn, tokenOut, amountIn, owner, slippageBps } = params;
  validateSwapInputs(params);
  if (!candidates.length) {
    return [];
  }
  await verifyDexRouter(rpc, chain, dex);

  const uniquePairs: string[] = [];
  const seenPairs = new Set<string>();
  for (const candidate of candidates) {
    if (candidate.path.length < 2 || candidate.path.length > 4) {
      throw new SwapUnavailableError('Unsupported swap route.');
    }
    if (candidate.pairs.length !== candidate.path.length - 1) {
      throw new SwapUnavailableError(`Incomplete ${dex.name} route.`);
    }
    for (const pair of candidate.pairs) {
      const lower = pair.toLowerCase();
      if (!seenPairs.has(lower)) {
        seenPairs.add(lower);
        uniquePairs.push(pair);
      }
    }
  }

  const calls = [];
  for (const candidate of candidates) {
    calls.push({
      method: 'eth_call',
      params: [
        {
          to: dex.router,
          data: routerInterface.encodeFunctionData('getAmountsOut', [amountIn, candidate.path]),
        },
        'latest',
      ],
    });
  }
  for (const pair of uniquePairs) {
    calls.push(
      {
        method: 'eth_call',
        params: [{ to: pair, data: pairInterface.encodeFunctionData('getReserves') }, 'latest'],
      },
      {
        method: 'eth_call',
        params: [{ to: pair, data: pairInterface.encodeFunctionData('token0') }, 'latest'],
      },
    );
  }
  if (!tokenIn.native) {
    calls.push({
      method: 'eth_call',
      params: [
        {
          to: tokenIn.address,
          data: erc20Interface.encodeFunctionData('allowance', [owner, dex.router]),
        },
        'latest',
      ],
    });
  }
  const results = await rpc.batch(calls);
  const amountCount = candidates.length;
  const pairStart = amountCount;
  const allowanceIndex = pairStart + uniquePairs.length * 2;

  let allowance = 0n;
  if (!tokenIn.native) {
    if (results[allowanceIndex]?.error) {
      throw new SwapUnavailableError('Unable to read token allowance right now.');
    }
    try {
      const [value] = erc20Interface.decodeFunctionResult('allowance', results[allowanceIndex].result);
      allowance = BigInt(value);
    } catch {
      throw new SwapUnavailableError('Unexpected allowance response from the token contract.');
    }
  }

  const pairInfo = new Map<string, { reserve0: bigint; reserve1: bigint; token0: string }>();
  for (let i = 0; i < uniquePairs.length; i++) {
    const reserveResult = results[pairStart + i * 2];
    const token0Result = results[pairStart + i * 2 + 1];
    if (reserveResult?.error || token0Result?.error) {
      continue;
    }
    try {
      const reserves = pairInterface.decodeFunctionResult('getReserves', reserveResult.result);
      const [token0] = pairInterface.decodeFunctionResult('token0', token0Result.result);
      if (typeof token0 !== 'string') {
        continue;
      }
      pairInfo.set(uniquePairs[i].toLowerCase(), {
        reserve0: BigInt(reserves[0]),
        reserve1: BigInt(reserves[1]),
        token0: token0.toLowerCase(),
      });
    } catch {
      // Skip candidates that depend on this unreadable pool.
    }
  }

  const quotes: SwapQuote[] = [];
  for (let ci = 0; ci < candidates.length; ci++) {
    const candidate = candidates[ci];
    const amountResult = results[ci];
    if (amountResult?.error) {
      continue;
    }
    let amounts: bigint[];
    try {
      const decoded = routerInterface.decodeFunctionResult('getAmountsOut', amountResult.result);
      amounts = (decoded[0] as bigint[]).map(a => BigInt(a));
    } catch {
      continue;
    }
    if (amounts.length < candidate.path.length) {
      continue;
    }
    const amountOut = amounts[amounts.length - 1];
    if (amountOut <= 0n) {
      continue;
    }

    const hopImpacts: number[] = [];
    const reservesIn: bigint[] = [];
    let valid = true;
    for (let hop = 0; hop < candidate.path.length - 1; hop++) {
      const info = pairInfo.get(candidate.pairs[hop].toLowerCase());
      const hopPathIn = candidate.path[hop].toLowerCase();
      const hopPathOut = candidate.path[hop + 1].toLowerCase();
      if (!info || (info.token0 !== hopPathIn && info.token0 !== hopPathOut)) {
        valid = false;
        break;
      }
      const reserveIn = info.token0 === hopPathIn ? info.reserve0 : info.reserve1;
      const impact = priceImpactBps(amounts[hop], reserveIn);
      if (impact == null) {
        valid = false;
        break;
      }
      reservesIn.push(reserveIn);
      hopImpacts.push(impact);
    }
    if (!valid) {
      continue;
    }

    quotes.push({
      tokenIn,
      tokenOut,
      amountIn,
      amountOut,
      minOut: minOutAfterSlippage(amountOut, slippageBps),
      priceImpactBps: impactFromHops(hopImpacts),
      reserveIn: reservesIn[0],
      path: [...candidate.path],
      pairs: [...candidate.pairs],
      pairAddress: candidate.pairs[0],
      routeSymbols: [...candidate.routeSymbols],
      hopCount: candidate.path.length - 1,
      hopPriceImpactsBps: hopImpacts,
      needsApproval: !tokenIn.native && allowance < amountIn,
      allowance,
      slippageBps,
      protocolFeeBps: dex.feeBps,
      quotedAt: Date.now(),
      router: dex.router,
      dexId: dex.id,
      dexName: dex.name,
    });
  }
  return quotes;
}

/** Discover and quote 2-hop routes (`in → hub → out`) on one verified DEX. */
async function quoteHopsOnDex(params: SwapQuoteParams, dex: DexConfig): Promise<SwapQuote[]> {
  const { rpc, chain, tokenIn, tokenOut } = params;
  validateSwapInputs(params);
  const pathIn = wrappedAddress(chain, tokenIn);
  const pathOut = wrappedAddress(chain, tokenOut);
  if (pathIn.toLowerCase() === pathOut.toLowerCase()) {
    return [];
  }
  const hubs = swapHubsForChain(chain).filter(
    hub =>
      hub.address.toLowerCase() !== pathIn.toLowerCase() &&
      hub.address.toLowerCase() !== pathOut.toLowerCase(),
  );
  if (!hubs.length) {
    return [];
  }
  await verifyDexRouter(rpc, chain, dex);

  const calls = [];
  for (const hub of hubs) {
    calls.push(
      {
        method: 'eth_call',
        params: [
          {
            to: dex.factory,
            data: factoryInterface.encodeFunctionData('getPair', [pathIn, hub.address]),
          },
          'latest',
        ],
      },
      {
        method: 'eth_call',
        params: [
          {
            to: dex.factory,
            data: factoryInterface.encodeFunctionData('getPair', [hub.address, pathOut]),
          },
          'latest',
        ],
      },
    );
  }
  const pairResults = await rpc.batch(calls);
  const candidates: RouteCandidate[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < hubs.length; i++) {
    const first = pairResults[i * 2];
    const second = pairResults[i * 2 + 1];
    if (first?.error || second?.error) {
      continue;
    }
    const pairA = decodePairResult(first?.result);
    const pairB = decodePairResult(second?.result);
    if (!pairA || !pairB || pairA.toLowerCase() === pairB.toLowerCase()) {
      continue;
    }
    const path = [pathIn, hubs[i].address, pathOut];
    const key = path.join(':').toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    candidates.push({
      path,
      pairs: [pairA, pairB],
      routeSymbols: [tokenIn.symbol, hubs[i].symbol, tokenOut.symbol],
    });
  }
  if (!candidates.length) {
    return [];
  }
  return quoteCandidatesOnDex(params, dex, candidates);
}

function pairEdgeKey(a: string, b: string): string {
  return [a.toLowerCase(), b.toLowerCase()].sort().join(':');
}

/**
 * Fallback 3-hop discovery (`in → hub A → hub B → out`) across two different
 * verified route hubs on the same DEX. This unlocks pairs that have no direct
 * or single-hub pool, while remaining a single-router atomic swap.
 */
async function quoteThreeHopOnDex(params: SwapQuoteParams, dex: DexConfig): Promise<SwapQuote[]> {
  const { rpc, chain, tokenIn, tokenOut } = params;
  validateSwapInputs(params);
  const pathIn = wrappedAddress(chain, tokenIn);
  const pathOut = wrappedAddress(chain, tokenOut);
  if (pathIn.toLowerCase() === pathOut.toLowerCase()) {
    return [];
  }
  const hubs = swapHubsForChain(chain).filter(
    hub =>
      hub.address.toLowerCase() !== pathIn.toLowerCase() &&
      hub.address.toLowerCase() !== pathOut.toLowerCase(),
  );
  if (hubs.length < 2) {
    return [];
  }
  await verifyDexRouter(rpc, chain, dex);

  const hubPairs: Array<[SwapHub, SwapHub]> = [];
  for (const first of hubs) {
    for (const second of hubs) {
      if (first.address.toLowerCase() !== second.address.toLowerCase()) {
        hubPairs.push([first, second]);
      }
    }
  }

  const edges = new Map<string, [string, string]>();
  const addEdge = (a: string, b: string) => {
    const key = pairEdgeKey(a, b);
    if (!edges.has(key)) {
      edges.set(key, [a, b]);
    }
  };
  for (const [first, second] of hubPairs) {
    addEdge(pathIn, first.address);
    addEdge(first.address, second.address);
    addEdge(second.address, pathOut);
  }
  const edgeList = Array.from(edges.entries());
  if (!edgeList.length) {
    return [];
  }
  const pairResults = await rpc.batch(
    edgeList.map(([, [a, b]]) => ({
      method: 'eth_call',
      params: [
        { to: dex.factory, data: factoryInterface.encodeFunctionData('getPair', [a, b]) },
        'latest',
      ],
    })),
  );
  const edgePairs = new Map<string, string | null>();
  edgeList.forEach(([key], index) => {
    const result = pairResults[index];
    edgePairs.set(key, result?.error ? null : decodePairResult(result?.result));
  });

  const candidates: RouteCandidate[] = [];
  const seen = new Set<string>();
  for (const [first, second] of hubPairs) {
    const pairA = edgePairs.get(pairEdgeKey(pathIn, first.address));
    const pairB = edgePairs.get(pairEdgeKey(first.address, second.address));
    const pairC = edgePairs.get(pairEdgeKey(second.address, pathOut));
    if (!pairA || !pairB || !pairC) {
      continue;
    }
    if (
      pairA.toLowerCase() === pairB.toLowerCase() ||
      pairB.toLowerCase() === pairC.toLowerCase() ||
      pairA.toLowerCase() === pairC.toLowerCase()
    ) {
      continue;
    }
    const path = [pathIn, first.address, second.address, pathOut];
    const key = path.join(':').toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    candidates.push({
      path,
      pairs: [pairA, pairB, pairC],
      routeSymbols: [tokenIn.symbol, first.symbol, second.symbol, tokenOut.symbol],
    });
  }
  if (!candidates.length) {
    return [];
  }
  return quoteCandidatesOnDex(params, dex, candidates);
}

async function quoteLockedRouteOnDex(
  params: SwapQuoteParams,
  dex: DexConfig,
  routePath: string[],
): Promise<SwapQuote> {
  const { rpc, chain, tokenIn, tokenOut } = params;
  validateSwapInputs(params);
  const pathIn = wrappedAddress(chain, tokenIn).toLowerCase();
  const pathOut = wrappedAddress(chain, tokenOut).toLowerCase();
  const path = routePath.map(a => a.toLowerCase());
  if (path[0] !== pathIn || path[path.length - 1] !== pathOut) {
    throw new SwapUnavailableError('The selected swap route does not match the token pair.');
  }
  if (path.length === 2) {
    return quoteDirectOnDex(params, dex);
  }
  if (path.length !== 3 && path.length !== 4) {
    throw new SwapUnavailableError('Unsupported swap route.');
  }
  if (new Set(path).size !== path.length) {
    throw new SwapUnavailableError('Unsupported swap route.');
  }
  const hubs = swapHubsForChain(chain);
  const routeSymbols = [tokenIn.symbol];
  for (const intermediate of path.slice(1, -1)) {
    const hub = hubs.find(h => h.address.toLowerCase() === intermediate);
    if (!hub) {
      throw new SwapUnavailableError('The selected swap route uses an unsupported hub token.');
    }
    routeSymbols.push(hub.symbol);
  }
  routeSymbols.push(tokenOut.symbol);
  await verifyDexRouter(rpc, chain, dex);
  const pairs = await fetchRoutePairs(rpc, chain, dex, path);
  const quotes = await quoteCandidatesOnDex(params, dex, [{ path, pairs, routeSymbols }]);
  if (!quotes.length) {
    throw new SwapUnavailableError(`The selected ${dex.name} route could not be quoted right now.`);
  }
  return quotes[0];
}

function isRouterVerificationError(error: unknown): boolean {
  return (
    error instanceof SwapUnavailableError &&
    /verification failed|could not be verified|unexpected response from the .* router/i.test(error.message)
  );
}

/** Direct + 2-hop quotes on one verified DEX, with a 3-hop fallback if none exist. */
async function quoteRoutesOnDex(params: SwapQuoteParams, dex: DexConfig): Promise<SwapQuote[]> {
  if (params.routePath?.length) {
    return [await quoteLockedRouteOnDex(params, dex, params.routePath)];
  }
  const [directRes, hopsRes] = await Promise.allSettled([
    quoteDirectOnDex(params, dex),
    quoteHopsOnDex(params, dex),
  ]);
  const quotes: SwapQuote[] = [];
  let directError: unknown = null;
  if (directRes.status === 'fulfilled') {
    quotes.push(directRes.value);
  } else {
    directError = directRes.reason;
  }
  if (hopsRes.status === 'fulfilled') {
    quotes.push(...hopsRes.value);
  }
  if (!quotes.length) {
    const canTryThreeHop =
      !directError ||
      (directError instanceof SwapUnavailableError && !isRouterVerificationError(directError));
    if (canTryThreeHop) {
      try {
        const threeHop = await quoteThreeHopOnDex(params, dex);
        if (threeHop.length) {
          return threeHop;
        }
      } catch (e) {
        if (!directError) {
          throw e;
        }
      }
    }
    if (directError) {
      throw directError;
    }
    throw hopsRes.status === 'rejected'
      ? hopsRes.reason
      : new SwapUnavailableError(`No ${dex.name} liquidity pool exists for this pair.`);
  }
  return quotes;
}

/**
 * Fetch a direct-pair quote from the primary PancakeSwap V2 router (read-only
 * RPC calls). Kept as the single-source direct API; `getBestSwapQuote` compares
 * all verified sources and routes.
 */
export async function getSwapQuote(params: SwapQuoteParams): Promise<SwapQuote> {
  const dex = pancakeDex(params.chain.chainId);
  if (params.routePath?.length && params.routePath.length > 2) {
    return quoteLockedRouteOnDex(params, dex, params.routePath);
  }
  return quoteDirectOnDex(params, dex);
}

/** Quote one specific DEX source (best direct/2-hop/3-hop route, or a locked route). */
export async function getSwapQuoteForDex(params: SwapQuoteParams, dexId: string): Promise<SwapQuote> {
  const dex = dexById(params.chain.chainId, dexId);
  if (!dex) {
    throw new SwapUnavailableError('That swap source is not available on the selected network.');
  }
  const quotes = await quoteRoutesOnDex(params, dex);
  if (params.routePath?.length) {
    return quotes[0];
  }
  quotes.sort((a, b) => {
    if (a.amountOut === b.amountOut) {
      return a.hopCount - b.hopCount;
    }
    return a.amountOut > b.amountOut ? -1 : 1;
  });
  return quotes[0];
}

/**
 * Compare direct, 2-hop and 3-hop fallback routes across every verified DEX
 * source available on the selected chain. Returns all successful quotes sorted
 * by highest output. Sources that fail verification or have no pool are
 * skipped. Any non-zero liquidity is considered (price-impact guards still run
 * in the UI/execution layer). Throws if no source can quote the pair.
 */
export async function getSwapQuotes(params: SwapQuoteParams): Promise<SwapQuote[]> {
  validateSwapInputs(params);
  const sources = dexesForChain(params.chain.chainId);
  const settled = await Promise.allSettled(sources.map(dex => quoteRoutesOnDex(params, dex)));
  const quotes = settled
    .filter((r): r is PromiseFulfilledResult<SwapQuote[]> => r.status === 'fulfilled')
    .flatMap(r => r.value)
    .filter(q => q.amountOut > 0n);
  if (!quotes.length) {
    const rejected = settled.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    const nonSwap = rejected.find(r => !(r.reason instanceof SwapUnavailableError));
    if (nonSwap) {
      throw nonSwap.reason;
    }
    const liquidityMissing = rejected.find(
      r => r.reason instanceof SwapUnavailableError && /no .*liquidity pool exists/i.test(r.reason.message),
    );
    if (liquidityMissing && rejected.length === sources.length) {
      throw new SwapUnavailableError(
        `No verified DEX route exists for this pair on ${params.chain.shortName}.`,
      );
    }
    throw rejected[0]?.reason ?? new SwapUnavailableError('No verified DEX pool can quote this pair right now.');
  }
  quotes.sort((a, b) => {
    if (a.amountOut === b.amountOut) {
      const dexOrder =
        sources.findIndex(s => s.id === a.dexId) - sources.findIndex(s => s.id === b.dexId);
      if (dexOrder !== 0) {
        return dexOrder;
      }
      return a.hopCount - b.hopCount;
    }
    return a.amountOut > b.amountOut ? -1 : 1;
  });
  return quotes;
}

/** Highest-output quote across every verified DEX source and route. */
export async function getBestSwapQuote(params: SwapQuoteParams): Promise<SwapQuote> {
  const quotes = await getSwapQuotes(params);
  return quotes[0];
}

export interface SwapRequest {
  to: string;
  data: string;
  value: bigint;
}

export function buildApprovalRequest(
  chain: ChainConfig,
  token: Token,
  amount: bigint,
  spender: string = chain.pancake.router,
): SwapRequest {
  if (token.native) {
    throw new Error('Native coin does not need approval');
  }
  return {
    to: token.address,
    data: erc20Interface.encodeFunctionData('approve', [spender, amount]),
    value: 0n,
  };
}

export interface BuildSwapRequestOptions {
  /**
   * Use the router's `*SupportingFeeOnTransferTokens` method, which measures
   * actual balance changes and enforces `minOut` on the recipient balance. This
   * is required for tokens that take a transfer tax but still works for
   * standard BEP-20 tokens where the router implements it.
   */
  feeOnTransfer?: boolean;
}

export function buildSwapRequest(
  chain: ChainConfig,
  quote: SwapQuote,
  recipient: string,
  deadlineSeconds: number,
  opts: BuildSwapRequestOptions = {},
): SwapRequest {
  const deadline = BigInt(Math.floor(deadlineSeconds));
  const { path, minOut, amountIn, tokenIn, tokenOut } = quote;
  const feeOnTransfer = opts.feeOnTransfer === true;
  let data: string;
  let value = 0n;

  if (tokenIn.native) {
    data = routerInterface.encodeFunctionData(
      feeOnTransfer
        ? 'swapExactETHForTokensSupportingFeeOnTransferTokens'
        : 'swapExactETHForTokens',
      [minOut, path, recipient, deadline],
    );
    value = amountIn;
  } else if (tokenOut.native) {
    data = routerInterface.encodeFunctionData(
      feeOnTransfer
        ? 'swapExactTokensForETHSupportingFeeOnTransferTokens'
        : 'swapExactTokensForETH',
      [amountIn, minOut, path, recipient, deadline],
    );
  } else {
    data = routerInterface.encodeFunctionData(
      feeOnTransfer
        ? 'swapExactTokensForTokensSupportingFeeOnTransferTokens'
        : 'swapExactTokensForTokens',
      [amountIn, minOut, path, recipient, deadline],
    );
  }
  return { to: quote.router, data, value };
}

export interface SwapGasEstimate {
  request: SwapRequest;
  gas: bigint;
  feeOnTransfer: boolean;
  deadline: number;
}

export interface EstimateSwapGasOptions {
  /** Force the fee-on-transfer-compatible method instead of trying standard first. */
  forceFeeOnTransfer?: boolean;
  /** Defaults to true: if standard estimation reverts, try the FOT-compatible method. */
  allowFeeOnTransferFallback?: boolean;
  deadlineSeconds?: number;
}

/**
 * Estimate the swap transaction with an automatic fee-on-transfer fallback.
 * Standard V2 swaps revert on taxed tokens because `getAmountsOut` cannot see
 * the transfer fee; the router's balance-checking method can still succeed
 * when the user's slippage covers the tax. The returned request is the exact
 * calldata that was estimated, so execution signs what passed the simulation.
 */
export async function estimateSwapGas(
  rpc: RpcClient,
  chain: ChainConfig,
  quote: SwapQuote,
  owner: string,
  opts: EstimateSwapGasOptions = {},
): Promise<SwapGasEstimate> {
  const forceFeeOnTransfer = opts.forceFeeOnTransfer === true;
  const allowFallback = opts.allowFeeOnTransferFallback !== false;
  const deadline = opts.deadlineSeconds ?? swapDeadline();
  const variants: boolean[] = forceFeeOnTransfer
    ? [true]
    : allowFallback
      ? [false, true]
      : [false];
  let lastError: unknown = null;
  for (const feeOnTransfer of variants) {
    const request = buildSwapRequest(chain, quote, owner, deadline, { feeOnTransfer });
    try {
      const estimate = await estimateGas(rpc, {
        from: owner,
        to: request.to,
        data: request.data,
        value: request.value,
      });
      return {
        request,
        gas: withGasBuffer(estimate, SWAP_GAS_BUFFER_BPS),
        feeOnTransfer,
        deadline,
      };
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new SwapUnavailableError('Unable to estimate the swap transaction.');
}

/**
 * Guard against executing a refreshed quote that fell below the minimum the
 * user reviewed. If the fresh output is still above that floor, the on-chain
 * `minOut` is tightened to never be lower than the reviewed minimum.
 */
export function enforceReviewedMinOut(fresh: SwapQuote, reviewedMinOut: bigint): SwapQuote {
  if (reviewedMinOut <= 0n) {
    return fresh;
  }
  if (fresh.amountOut < reviewedMinOut) {
    throw new SwapUnavailableError(
      'The live route now quotes less than the minimum output you reviewed. The swap was not signed or sent; refresh the quote and review again.',
    );
  }
  if (fresh.minOut >= reviewedMinOut) {
    return fresh;
  }
  return { ...fresh, minOut: reviewedMinOut };
}

export function swapDeadline(nowMs: number = Date.now(), minutes = 20): number {
  return Math.floor(nowMs / 1000) + minutes * 60;
}

/** Total BNB needed up-front for a trade (value + estimated network fees). */
export function swapBnbRequirement(quote: SwapQuote, gasFeeTotal: bigint): bigint {
  return (quote.tokenIn.native ? quote.amountIn : 0n) + gasFeeTotal;
}

export function isHighPriceImpact(bps: number): boolean {
  return bps >= 300;
}

export function isExtremePriceImpact(bps: number): boolean {
  return bps >= 1000;
}
