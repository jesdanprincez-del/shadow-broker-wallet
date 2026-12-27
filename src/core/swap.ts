import { Interface } from 'ethers';
import type { ChainConfig } from './chains';
import type { RpcClient } from './rpc';
import type { Token } from './tokens';
import { erc20Interface } from './evm';
import { minOutAfterSlippage, priceImpactBps } from './precision';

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
]);

export const factoryInterface = new Interface([
  'function getPair(address tokenA, address tokenB) view returns (address pair)',
]);

export const pairInterface = new Interface([
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
  'function token0() view returns (address)',
]);

const verifiedRouters = new Map<number, string>();

export function resetSwapVerificationCache(): void {
  verifiedRouters.clear();
}

/**
 * Verify on-chain that the configured router really belongs to the configured
 * PancakeSwap V2 factory and uses the configured WBNB. If this fails the swap
 * feature is reported unavailable instead of routing funds through an
 * unverified contract.
 */
export async function verifyPancakeRouter(rpc: RpcClient, chain: ChainConfig): Promise<void> {
  const cached = verifiedRouters.get(chain.chainId);
  if (cached) {
    return;
  }
  const router = chain.pancake.router;
  const results = await rpc.batch([
    { method: 'eth_call', params: [{ to: router, data: routerInterface.encodeFunctionData('factory') }, 'latest'] },
    { method: 'eth_call', params: [{ to: router, data: routerInterface.encodeFunctionData('WETH') }, 'latest'] },
  ]);
  if (results[0]?.error || results[1]?.error) {
    throw new SwapUnavailableError(
      `PancakeSwap router could not be verified on ${chain.shortName}. Swaps are unavailable.`,
    );
  }
  let factory = '';
  let weth = '';
  try {
    [factory] = routerInterface.decodeFunctionResult('factory', results[0].result);
    [weth] = routerInterface.decodeFunctionResult('WETH', results[1].result);
  } catch {
    throw new SwapUnavailableError('Unexpected response from the PancakeSwap router.');
  }
  if (
    factory.toLowerCase() !== chain.pancake.factory.toLowerCase() ||
    weth.toLowerCase() !== chain.pancake.wbnb.toLowerCase()
  ) {
    throw new SwapUnavailableError(
      `PancakeSwap router verification failed on ${chain.shortName}. Swaps are disabled to protect your funds.`,
    );
  }
  verifiedRouters.set(chain.chainId, router);
}

export function wrappedAddress(chain: ChainConfig, token: Token): string {
  return token.native ? chain.pancake.wbnb : token.address.toLowerCase();
}

export interface SwapQuoteParams {
  rpc: RpcClient;
  chain: ChainConfig;
  tokenIn: Token;
  tokenOut: Token;
  amountIn: bigint;
  owner: string;
  slippageBps: number;
}

export interface SwapQuote {
  tokenIn: Token;
  tokenOut: Token;
  amountIn: bigint;
  /** Output before slippage protection (already net of the 0.25% pool fee). */
  amountOut: bigint;
  minOut: bigint;
  priceImpactBps: number;
  reserveIn: bigint;
  path: [string, string];
  pairAddress: string;
  needsApproval: boolean;
  allowance: bigint;
  slippageBps: number;
  protocolFeeBps: number;
  quotedAt: number;
  router: string;
}

/** Fetch a direct-pair quote from PancakeSwap V2 (read-only RPC calls). */
export async function getSwapQuote(params: SwapQuoteParams): Promise<SwapQuote> {
  const { rpc, chain, tokenIn, tokenOut, amountIn, owner, slippageBps } = params;

  if (tokenIn.chainId !== chain.chainId || tokenOut.chainId !== chain.chainId) {
    throw new SwapUnavailableError('Tokens do not belong to the selected network.');
  }
  if (amountIn <= 0n) {
    throw new SwapUnavailableError('Enter an amount greater than zero.');
  }
  if (
    tokenIn.address.toLowerCase() === tokenOut.address.toLowerCase()
  ) {
    throw new SwapUnavailableError('Select two different tokens.');
  }

  await verifyPancakeRouter(rpc, chain);

  const pathIn = wrappedAddress(chain, tokenIn);
  const pathOut = wrappedAddress(chain, tokenOut);
  if (pathIn.toLowerCase() === pathOut.toLowerCase()) {
    throw new SwapUnavailableError('Select two different tokens.');
  }

  const pairHex = await rpc.call('eth_call', [
    {
      to: chain.pancake.factory,
      data: factoryInterface.encodeFunctionData('getPair', [pathIn, pathOut]),
    },
    'latest',
  ]);
  const [pairAddress] = factoryInterface.decodeFunctionResult('getPair', pairHex);
  if (!pairAddress || pairAddress === '0x0000000000000000000000000000000000000000') {
    throw new SwapUnavailableError(
      `No PancakeSwap V2 liquidity pool exists for this pair on ${chain.shortName}.`,
    );
  }

  const calls = [
    {
      method: 'eth_call',
      params: [
        {
          to: chain.pancake.router,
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
          data: erc20Interface.encodeFunctionData('allowance', [owner, chain.pancake.router]),
        },
        'latest',
      ],
    });
  }

  const results = await rpc.batch(calls);
  for (let i = 0; i < 3; i++) {
    if (results[i]?.error) {
      throw new SwapUnavailableError('Unable to fetch a swap quote from PancakeSwap right now.');
    }
  }

  let amounts: bigint[];
  try {
    const decoded = routerInterface.decodeFunctionResult('getAmountsOut', results[0].result);
    amounts = (decoded[0] as bigint[]).map(a => BigInt(a));
  } catch {
    throw new SwapUnavailableError('Unexpected quote response from PancakeSwap.');
  }
  const amountOut = amounts[amounts.length - 1] ?? 0n;
  if (amountOut <= 0n) {
    throw new SwapUnavailableError('Pool has no output liquidity for this trade.');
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
    throw new SwapUnavailableError('Unexpected pool response from PancakeSwap.');
  }
  const reserveIn = token0.toLowerCase() === pathIn.toLowerCase() ? reserve0 : reserve1;
  const impact = priceImpactBps(amountIn, reserveIn);
  if (impact == null) {
    throw new SwapUnavailableError('Pool has no liquidity for this trade.');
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
    pairAddress,
    needsApproval: !tokenIn.native && allowance < amountIn,
    allowance,
    slippageBps,
    protocolFeeBps: chain.swapFeeBps,
    quotedAt: Date.now(),
    router: chain.pancake.router,
  };
}

export interface SwapRequest {
  to: string;
  data: string;
  value: bigint;
}

export function buildApprovalRequest(chain: ChainConfig, token: Token, amount: bigint): SwapRequest {
  if (token.native) {
    throw new Error('Native coin does not need approval');
  }
  return {
    to: token.address,
    data: erc20Interface.encodeFunctionData('approve', [chain.pancake.router, amount]),
    value: 0n,
  };
}

export function buildSwapRequest(
  chain: ChainConfig,
  quote: SwapQuote,
  recipient: string,
  deadlineSeconds: number,
): SwapRequest {
  const deadline = BigInt(Math.floor(deadlineSeconds));
  const { path, minOut, amountIn, tokenIn, tokenOut } = quote;
  let data: string;
  let value = 0n;

  if (tokenIn.native) {
    data = routerInterface.encodeFunctionData('swapExactETHForTokens', [
      minOut,
      path,
      recipient,
      deadline,
    ]);
    value = amountIn;
  } else if (tokenOut.native) {
    data = routerInterface.encodeFunctionData('swapExactTokensForETH', [
      amountIn,
      minOut,
      path,
      recipient,
      deadline,
    ]);
  } else {
    data = routerInterface.encodeFunctionData('swapExactTokensForTokens', [
      amountIn,
      minOut,
      path,
      recipient,
      deadline,
    ]);
  }
  return { to: chain.pancake.router, data, value };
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
