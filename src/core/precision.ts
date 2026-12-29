/**
 * Exact-amount helpers.
 *
 * Rule: balances and transaction amounts are always handled as integer base units
 * (bigint). "Display precision" only affects how many fractional digits are shown;
 * it never rounds the stored value, never affects parsing of transaction amounts,
 * and never changes on-chain state.
 */

export class AmountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AmountError';
  }
}

/** Clamp a display precision to the token's native decimals. */
export function clampPrecision(precision: number, decimals: number): number {
  if (!Number.isFinite(precision)) {
    return decimals;
  }
  return Math.max(0, Math.min(Math.floor(precision), decimals));
}

function formatScaledAmount(
  raw: bigint,
  decimals: number,
  precision: number,
  trimTrailingZeros: boolean,
): string {
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const digits = abs.toString().padStart(decimals + 1, '0');
  const intRaw = digits.slice(0, digits.length - decimals);
  let frac = digits.slice(digits.length - decimals);

  if (precision < frac.length) {
    frac = frac.slice(0, precision);
  } else if (precision > frac.length) {
    frac = frac.padEnd(precision, '0');
  }
  if (trimTrailingZeros) {
    frac = frac.replace(/0+$/, '');
  }

  const intGrouped = groupThousands(intRaw);
  const valueIsDust = abs > 0n && intRaw === '0' && frac.replace(/0/g, '') === '';

  if (valueIsDust) {
    // Value is positive but smaller than the smallest displayed unit.
    return precision > 0 ? `<0.${'0'.repeat(precision - 1)}1` : '<1';
  }
  const sign = negative ? '-' : '';
  const fraction = frac ? `.${frac}` : '';
  return `${sign}${intGrouped}${fraction}`;
}

/**
 * Truncate a scaled integer amount to `displayDecimals` fractional digits.
 * When `displayDecimals` is null the token's native precision is used in full.
 * Trailing fractional zeros are trimmed. Never rounds up (never overstates a balance).
 */
export function formatTokenAmount(
  raw: bigint,
  decimals: number,
  displayDecimals: number | null | undefined = null,
): string {
  const precision =
    displayDecimals == null ? decimals : clampPrecision(displayDecimals, decimals);
  return formatScaledAmount(raw, decimals, precision, true);
}

/**
 * Format a displayed token balance using the user's chosen display precision.
 * `null` keeps native precision with trailing zeros trimmed. An explicit
 * precision shows exactly that many fractional digits (padded with zeros) so
 * the selected decimal setting is visibly and consistently applied on the
 * dashboard and token displays. Stored/sent amounts are never altered.
 */
export function formatTokenBalance(
  raw: bigint,
  decimals: number,
  displayDecimals: number | null | undefined,
): string {
  if (displayDecimals == null) {
    return formatTokenAmount(raw, decimals, null);
  }
  return formatScaledAmount(raw, decimals, clampPrecision(displayDecimals, decimals), false);
}

/** Exact base-unit amount as a plain decimal string (no grouping, no truncation). */
export function rawToDecimalString(raw: bigint, decimals: number): string {
  const negative = raw < 0n;
  const abs = negative ? -raw : raw;
  const digits = abs.toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const frac = digits.slice(digits.length - decimals).replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole}${frac ? '.' + frac : ''}`;
}

/** Format a wei gas price as gwei with up to `digits` decimals. */
export function formatGwei(wei: bigint, digits = 2): string {
  if (digits <= 0) {
    return ((wei + 500_000_000n) / 1_000_000_000n).toString();
  }
  const scaled = (wei * 10n ** BigInt(digits) + 500_000_000n) / 1_000_000_000n;
  const s = scaled.toString().padStart(digits + 1, '0');
  const whole = s.slice(0, s.length - digits);
  const frac = s.slice(s.length - digits).replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole;
}

export function groupThousands(intPart: string): string {
  return intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Parse a human-entered decimal amount into exact integer base units.
 * Rejects malformed input, negative values, and more fractional digits than the
 * token supports. Display precision is intentionally NOT consulted here.
 */
export function parseTokenAmount(input: string, decimals: number): bigint {
  const value = (input ?? '').trim();
  if (!value) {
    throw new AmountError('Enter an amount');
  }
  if (!/^\d*(\.\d*)?$/.test(value)) {
    throw new AmountError('Enter a valid amount');
  }
  if (!/\d/.test(value)) {
    throw new AmountError('Enter a valid amount');
  }
  const [wholeRaw, fracRaw = ''] = value.split('.');
  const whole = wholeRaw === '' ? '0' : wholeRaw;
  const frac = fracRaw;
  if (frac.length > decimals) {
    throw new AmountError(
      decimals === 0
        ? 'This token has no fractional units'
        : `Too many decimal places (maximum ${decimals})`,
    );
  }
  const base = 10n ** BigInt(decimals);
  const wholeBig = BigInt(whole) * base;
  const fracBig = frac.length > 0 ? BigInt(frac.padEnd(decimals, '0')) : 0n;
  return wholeBig + fracBig;
}

export interface AmountValidation {
  valid: boolean;
  error?: string;
  raw?: bigint;
}

/** Validate an amount input against decimals and (optionally) an exact balance. */
export function validateAmountInput(
  input: string,
  decimals: number,
  balance?: bigint | null,
): AmountValidation {
  let raw: bigint;
  try {
    raw = parseTokenAmount(input, decimals);
  } catch (e) {
    return { valid: false, error: (e as Error).message };
  }
  if (raw <= 0n) {
    return { valid: false, error: 'Amount must be greater than zero' };
  }
  if (balance != null && raw > balance) {
    return { valid: false, error: 'Insufficient balance' };
  }
  return { valid: true, raw };
}

/**
 * Convert a USD value into the selected currency using USD-based rates.
 * Returns null when a rate is unavailable, so the UI can show a neutral placeholder
 * instead of a made-up number.
 */
export function convertFiat(
  usd: number | null | undefined,
  rate: number | null | undefined,
): number | null {
  if (usd == null || !Number.isFinite(usd) || rate == null || !Number.isFinite(rate)) {
    return null;
  }
  return usd * rate;
}

export interface Currency {
  code: string;
  symbol: string;
  name: string;
}

export const CURRENCIES: Currency[] = [
  { code: 'USD', symbol: '$', name: 'US Dollar' },
  { code: 'EUR', symbol: '€', name: 'Euro' },
  { code: 'GBP', symbol: '£', name: 'British Pound' },
  { code: 'JPY', symbol: '¥', name: 'Japanese Yen' },
  { code: 'CNY', symbol: '¥', name: 'Chinese Yuan' },
  { code: 'INR', symbol: '₹', name: 'Indian Rupee' },
  { code: 'NGN', symbol: '₦', name: 'Nigerian Naira' },
  { code: 'BRL', symbol: 'R$', name: 'Brazilian Real' },
  { code: 'TRY', symbol: '₺', name: 'Turkish Lira' },
  { code: 'ZAR', symbol: 'R', name: 'South African Rand' },
  { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar' },
  { code: 'AUD', symbol: 'A$', name: 'Australian Dollar' },
  { code: 'AED', symbol: 'د.إ', name: 'UAE Dirham' },
  { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar' },
  { code: 'KRW', symbol: '₩', name: 'South Korean Won' },
  { code: 'MXN', symbol: 'MX$', name: 'Mexican Peso' },
];

export function getCurrency(code: string): Currency {
  return CURRENCIES.find(c => c.code === code) ?? CURRENCIES[0];
}

/** Format a fiat value (already converted into the target currency). */
export function formatFiat(value: number | null, currency: Currency): string {
  if (value == null || !Number.isFinite(value)) {
    return '—';
  }
  if (value > 0 && value < 0.01) {
    return `<${currency.symbol}0.01`;
  }
  const negative = value < 0;
  const abs = Math.abs(value);
  const fixed = abs.toFixed(2);
  const [whole, frac] = fixed.split('.');
  return `${negative ? '-' : ''}${currency.symbol}${groupThousands(whole)}.${frac}`;
}

function trimExponential(value: number, digits = 3): string {
  const [mantissa, exponent] = value.toExponential(digits).split('e');
  const trimmed = mantissa.replace(/0+$/, '').replace(/\.$/, '');
  return `${trimmed}e${exponent}`;
}

function formatSubUnit(abs: number, currency: Currency): string {
  const sign = abs < 0 ? '-' : '';
  const magnitude = Math.abs(abs);
  if (magnitude === 0) {
    return `${currency.symbol}0.00`;
  }
  // Sub-unit values: show up to 4 significant digits. Below 1e-8 fixed notation
  // would round to zero, so switch to scientific notation and keep every digit.
  if (magnitude < 1e-8) {
    return `${sign}${currency.symbol}${trimExponential(magnitude, 3)}`;
  }
  const digits = Math.min(12, Math.max(2, Math.ceil(-Math.log10(magnitude)) + 3));
  const body = magnitude.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '');
  return `${sign}${currency.symbol}${body}`;
}

/** Format a fiat price for a single token (more precision for sub-dollar and tiny assets). */
export function formatPrice(usd: number | null | undefined, currency: Currency, rate: number | null | undefined): string {
  const value = convertFiat(usd, rate);
  if (value == null) {
    return '—';
  }
  if (Math.abs(value) >= 1) {
    return formatFiat(value, currency);
  }
  return formatSubUnit(value, currency);
}

/**
 * Format a fiat amount, keeping meaningful digits for tiny positive values
 * instead of collapsing everything below one cent to "<$0.01".
 */
export function formatFiatPrecise(value: number | null, currency: Currency): string {
  if (value == null || !Number.isFinite(value)) {
    return '—';
  }
  if (Math.abs(value) >= 0.01) {
    return formatFiat(value, currency);
  }
  return formatSubUnit(value, currency);
}

/**
 * Parse a user-typed decimal-places setting. Accepts only whole numbers from
 * 0 up to `maxDecimals`; anything else returns null so callers can show a
 * validation message instead of silently clamping a typo.
 */
export function parseDecimalPrecision(input: string, maxDecimals: number): number | null {
  const trimmed = (input ?? '').trim();
  if (!/^\d{1,3}$/.test(trimmed)) {
    return null;
  }
  const value = Number.parseInt(trimmed, 10);
  const max = Math.max(0, Math.min(255, Math.floor(Number.isFinite(maxDecimals) ? maxDecimals : 0)));
  if (!Number.isInteger(value) || value < 0 || value > max) {
    return null;
  }
  return value;
}

export function bpsToPercent(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}

/** Minimum received after slippage, rounded down (favours the protocol, never overstates). */
export function minOutAfterSlippage(amountOut: bigint, slippageBps: number): bigint {
  const bps = BigInt(Math.max(0, Math.min(9999, Math.floor(slippageBps))));
  return (amountOut * (10000n - bps)) / 10000n;
}

/**
 * Price impact for a direct constant-product pool trade, in basis points.
 * impact = amountIn / (reserveIn + amountIn). Returns null for empty pools.
 */
export function priceImpactBps(amountIn: bigint, reserveIn: bigint): number | null {
  if (reserveIn <= 0n || amountIn <= 0n) {
    return null;
  }
  return Number((amountIn * 10000n) / (reserveIn + amountIn));
}
