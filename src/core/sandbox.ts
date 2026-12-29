import { formatTokenAmount, parseTokenAmount, rawToDecimalString } from './precision';

/**
 * Sandbox Swap Lab — a local, clearly labelled simulator.
 *
 * This module deliberately NEVER touches the network, the vault, account keys,
 * balances or the chain. It lets a user experiment with arbitrary token labels
 * and a custom output amount with any decimals (no liquidity or balance checks),
 * but every result is marked `simulated: true`, no market data is invented and
 * nothing here can move funds. It exists so the wallet interface can demonstrate
 * a custom-output swap without pretending it is a real trade or real value.
 */
export class SandboxValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SandboxValidationError';
  }
}

export interface SandboxTokenSpec {
  /** Optional free-form contract address/label. Not required and never resolved on-chain. */
  address?: string;
  symbol: string;
  name?: string;
  decimals: number;
  /** Optional demo price in USD supplied by the user; never fetched from a market feed. */
  simulatedPriceUsd?: number | null;
}

export interface SandboxSwapRequest {
  tokenIn: SandboxTokenSpec;
  amountIn: string;
  tokenOut: SandboxTokenSpec;
  amountOut: string;
}

export interface SandboxLeg {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  /** Human amount exactly as simulated (trimmed). */
  amount: string;
  /** Exact integer base units as a decimal string. */
  rawAmount: string;
  simulatedPriceUsd: number | null;
  simulatedValueUsd: number | null;
}

export interface SandboxSwapReceipt {
  id: string;
  createdAt: number;
  /** Always true. There is no code path that creates a real sandbox transaction. */
  simulated: true;
  tokenIn: SandboxLeg;
  tokenOut: SandboxLeg;
  /** e.g. "1 TEST = 250 FAKE" — computed only from the custom numbers entered. */
  rate: string;
  /** Informational: liquidity and balance checks are intentionally not performed in this simulator. */
  liquidityChecked: false;
  realMarketData: false;
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';
}

function cleanToken(spec: SandboxTokenSpec, label: string): { address: string; symbol: string; name: string; decimals: number; price: number | null } {
  if (!spec || typeof spec !== 'object') {
    throw new SandboxValidationError(`${label} token is missing`);
  }
  const symbol = cleanText(spec.symbol, 16);
  if (!symbol) {
    throw new SandboxValidationError(`${label} token needs a symbol`);
  }
  if (!Number.isInteger(spec.decimals) || spec.decimals < 0 || spec.decimals > 255) {
    throw new SandboxValidationError(`${label} decimals must be a whole number from 0 to 255`);
  }
  const name = cleanText(spec.name, 48) || symbol;
  const address = cleanText(spec.address, 80);
  let price: number | null = null;
  if (spec.simulatedPriceUsd != null) {
    const n = Number(spec.simulatedPriceUsd);
    if (!Number.isFinite(n) || n < 0) {
      throw new SandboxValidationError(`${label} simulated price must be a non-negative number`);
    }
    price = n;
  }
  return { address, symbol, name, decimals: spec.decimals, price };
}

function toFiniteNumber(raw: bigint, decimals: number): number | null {
  const n = Number(rawToDecimalString(raw, decimals));
  return Number.isFinite(n) ? n : null;
}

function formatRate(
  rawIn: bigint,
  decIn: number,
  rawOut: bigint,
  decOut: number,
): string {
  // Compute (out human / in human) with 18 decimal places of precision using BigInt.
  const SCALE = 10n ** 18n;
  const numerator = rawOut * 10n ** BigInt(decIn) * SCALE;
  const denominator = rawIn * 10n ** BigInt(decOut);
  if (denominator <= 0n) {
    return '—';
  }
  const scaled = numerator / denominator;
  return formatTokenAmount(scaled, 18, 8);
}

/** Build a purely local simulated receipt. Never performs network, balance or liquidity checks. */
export function buildSandboxSwap(
  request: SandboxSwapRequest,
  opts: { now?: number; sequence?: number } = {},
): SandboxSwapReceipt {
  const now = opts.now ?? Date.now();
  const sequence = opts.sequence ?? 0;
  const inToken = cleanToken(request.tokenIn, 'Input');
  const outToken = cleanToken(request.tokenOut, 'Output');

  let rawIn: bigint;
  try {
    rawIn = parseTokenAmount(request.amountIn, inToken.decimals);
  } catch (e) {
    throw new SandboxValidationError(`Input amount: ${(e as Error).message}`);
  }
  if (rawIn <= 0n) {
    throw new SandboxValidationError('Input amount must be greater than zero');
  }
  let rawOut: bigint;
  try {
    rawOut = parseTokenAmount(request.amountOut, outToken.decimals);
  } catch (e) {
    throw new SandboxValidationError(`Custom output amount: ${(e as Error).message}`);
  }
  if (rawOut <= 0n) {
    throw new SandboxValidationError('Custom output amount must be greater than zero');
  }

  const inHuman = toFiniteNumber(rawIn, inToken.decimals);
  const outHuman = toFiniteNumber(rawOut, outToken.decimals);
  const inValueUsd =
    inHuman != null && inToken.price != null && Number.isFinite(inHuman * inToken.price)
      ? inHuman * inToken.price
      : null;
  const outValueUsd =
    outHuman != null && outToken.price != null && Number.isFinite(outHuman * outToken.price)
      ? outHuman * outToken.price
      : null;

  const inLeg: SandboxLeg = {
    address: inToken.address,
    symbol: inToken.symbol,
    name: inToken.name,
    decimals: inToken.decimals,
    amount: rawToDecimalString(rawIn, inToken.decimals),
    rawAmount: rawIn.toString(),
    simulatedPriceUsd: inToken.price,
    simulatedValueUsd: inValueUsd,
  };
  const outLeg: SandboxLeg = {
    address: outToken.address,
    symbol: outToken.symbol,
    name: outToken.name,
    decimals: outToken.decimals,
    amount: rawToDecimalString(rawOut, outToken.decimals),
    rawAmount: rawOut.toString(),
    simulatedPriceUsd: outToken.price,
    simulatedValueUsd: outValueUsd,
  };

  const rateValue = formatRate(rawIn, inToken.decimals, rawOut, outToken.decimals);
  return {
    id: `sim-${now.toString(36)}-${sequence.toString(36)}`,
    createdAt: now,
    simulated: true,
    tokenIn: inLeg,
    tokenOut: outLeg,
    rate: `1 ${inToken.symbol} = ${rateValue} ${outToken.symbol}`,
    liquidityChecked: false,
    realMarketData: false,
  };
}
