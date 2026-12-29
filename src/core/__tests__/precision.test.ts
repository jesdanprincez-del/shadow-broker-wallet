import {
  bpsToPercent,
  clampPrecision,
  convertFiat,
  formatFiat,
  formatFiatPrecise,
  formatGwei,
  formatPrice,
  formatTokenAmount,
  formatTokenBalance,
  getCurrency,
  minOutAfterSlippage,
  parseDecimalPrecision,
  parseTokenAmount,
  priceImpactBps,
  rawToDecimalString,
  validateAmountInput,
} from '../precision';

const ONE_ETH = 10n ** 18n;

describe('display precision formatting', () => {
  it('uses each token’s native decimals when no display precision is given', () => {
    expect(formatTokenAmount(ONE_ETH, 18)).toBe('1');
    expect(formatTokenAmount(1_234_567_890_000_000_000n, 18)).toBe('1.23456789');
    expect(formatTokenAmount(123_456_789n, 6)).toBe('123.456789');
    expect(formatTokenAmount(0n, 18)).toBe('0');
  });

  it('truncates (never rounds up) to the requested display precision', () => {
    const raw = 1_999_999_999_999_999_999n; // 1.999999999999999999
    expect(formatTokenAmount(raw, 18, 2)).toBe('1.99');
    expect(formatTokenAmount(raw, 18, 4)).toBe('1.9999');
    expect(formatTokenAmount(raw, 18, 0)).toBe('1');
    expect(formatTokenAmount(99_999_999n, 6, 2)).toBe('99.99');
    expect(formatTokenAmount(1_234_567n, 6, 8)).toBe('1.234567');
  });

  it('trims trailing zeros and groups thousands', () => {
    expect(formatTokenAmount(1_500_000_000_000_000_000_000n, 18, 4)).toBe('1,500');
    expect(formatTokenAmount(1_230_000_000_000_000_000n, 18, 4)).toBe('1.23');
    expect(formatTokenAmount(123_456_789_012_345_678_901_234_567n, 18, 6)).toBe('123,456,789.012345');
  });

  it('never displays a positive dust amount as zero', () => {
    expect(formatTokenAmount(1_000_000_000_000_000n, 18, 2)).toBe('<0.01');
    expect(formatTokenAmount(1n, 18, 6)).toBe('<0.000001');
    expect(formatTokenAmount(9_999n, 6, 0)).toBe('<1');
    expect(formatTokenAmount(0n, 18, 2)).toBe('0');
  });

  it('applies exact chosen decimals for large displayed balances (dashboard precision)', () => {
    const large = parseTokenAmount('123456789012345.678901234567890123', 18);
    expect(formatTokenBalance(large, 18, null)).toBe('123,456,789,012,345.678901234567890123');
    expect(formatTokenBalance(large, 18, 2)).toBe('123,456,789,012,345.67');
    expect(formatTokenBalance(large, 18, 8)).toBe('123,456,789,012,345.67890123');
    expect(formatTokenBalance(large, 18, 0)).toBe('123,456,789,012,345');

    const whole = parseTokenAmount('1234.5', 18);
    expect(formatTokenBalance(whole, 18, 2)).toBe('1,234.50');
    expect(formatTokenBalance(whole, 18, 4)).toBe('1,234.5000');
    expect(formatTokenBalance(whole, 18, null)).toBe('1,234.5');
    expect(formatTokenBalance(123_000n, 6, 8)).toBe('0.123000');
    expect(formatTokenBalance(1n, 18, 2)).toBe('<0.01');
    expect(formatTokenBalance(0n, 18, 4)).toBe('0.0000');
  });

  it('handles negative amounts and clamps precision to native decimals', () => {
    expect(formatTokenAmount(-1_500_000_000_000_000_000n, 18, 2)).toBe('-1.5');
    expect(clampPrecision(8, 6)).toBe(6);
    expect(clampPrecision(2, 18)).toBe(2);
    expect(clampPrecision(-3, 18)).toBe(0);
    expect(clampPrecision(2.9, 18)).toBe(2);
    expect(clampPrecision(Number.NaN, 6)).toBe(6);
  });

  it('rawToDecimalString returns an exact, non-truncated plain decimal', () => {
    expect(rawToDecimalString(1_234_567_890_000_000_000n, 18)).toBe('1.23456789');
    expect(rawToDecimalString(1n, 18)).toBe('0.000000000000000001');
    expect(rawToDecimalString(ONE_ETH, 18)).toBe('1');
    expect(rawToDecimalString(0n, 18)).toBe('0');
    expect(rawToDecimalString(-2_500_000n, 6)).toBe('-2.5');
  });

  it('formatGwei rounds to the requested decimals', () => {
    expect(formatGwei(50_000_000_000n, 2)).toBe('50');
    expect(formatGwei(1_234_567_890n, 2)).toBe('1.23');
    expect(formatGwei(1_235_000_000n, 2)).toBe('1.24');
    expect(formatGwei(1_500_000_000n, 0)).toBe('2');
  });
});

describe('exact transaction amount parsing', () => {
  it('converts human decimals to exact integer base units', () => {
    expect(parseTokenAmount('1', 18)).toBe(ONE_ETH);
    expect(parseTokenAmount('1.23', 18)).toBe(1_230_000_000_000_000_000n);
    expect(parseTokenAmount('0.000000000000000001', 18)).toBe(1n);
    expect(parseTokenAmount('.5', 6)).toBe(500_000n);
    expect(parseTokenAmount('5.', 6)).toBe(5_000_000n);
    expect(parseTokenAmount('  42  ', 0)).toBe(42n);
    expect(parseTokenAmount('123456789012345678901234567890', 18)).toBe(123456789012345678901234567890n * ONE_ETH);
  });

  it('does not lose precision on values that exceed IEEE-754 safe integers', () => {
    const raw = parseTokenAmount('123456.789012345678901234', 18);
    expect(raw).toBe(123456789012345678901234n);
    expect(raw.toString()).toBe('123456789012345678901234');
    expect(parseTokenAmount(rawToDecimalString(raw, 18), 18)).toBe(raw);
  });

  it('rejects malformed, negative and over-precise inputs', () => {
    for (const bad of ['', '   ', 'abc', '-1', '1.2.3', '1e18', '1,000', '.', '+1', '0x10']) {
      expect(() => parseTokenAmount(bad, 18)).toThrow();
    }
    expect(() => parseTokenAmount('0.0000001', 6)).toThrow(/Too many decimal places/);
    expect(() => parseTokenAmount('1.1', 0)).toThrow(/no fractional units/);
  });

  it('validateAmountInput rejects zero, insufficient balance and invalid input', () => {
    expect(validateAmountInput('5', 6, 5_000_000n)).toEqual({ valid: true, raw: 5_000_000n });
    expect(validateAmountInput('0', 18, ONE_ETH)).toMatchObject({ valid: false, error: 'Amount must be greater than zero' });
    expect(validateAmountInput('1.1', 6, 1_000_000n)).toMatchObject({ valid: false, error: 'Insufficient balance' });
    expect(validateAmountInput('1.0000001', 6, 2_000_000n).valid).toBe(false);
    expect(validateAmountInput('1', 18, null).valid).toBe(true);
  });
});

describe('fiat and swap math', () => {
  it('converts and formats fiat values without inventing data', () => {
    expect(convertFiat(10, 0.5)).toBe(5);
    expect(convertFiat(10, null)).toBeNull();
    expect(convertFiat(null, 1)).toBeNull();
    expect(formatFiat(null, getCurrency('USD'))).toBe('—');
    expect(formatFiat(1234.5, getCurrency('USD'))).toBe('$1,234.50');
    expect(formatFiat(0, getCurrency('EUR'))).toBe('€0.00');
    expect(formatFiat(0.001, getCurrency('USD'))).toBe('<$0.01');
    expect(formatFiat(-12.3, getCurrency('GBP'))).toBe('-£12.30');
    expect(getCurrency('NOT_A_CODE').code).toBe('USD');
  });

  it('formats token prices with extra digits below one unit', () => {
    expect(formatPrice(650.12, getCurrency('USD'), 1)).toBe('$650.12');
    expect(formatPrice(0.0523, getCurrency('USD'), 1)).toBe('$0.0523');
    expect(formatPrice(650, getCurrency('EUR'), 0.5)).toBe('€325.00');
    expect(formatPrice(650, getCurrency('EUR'), null)).toBe('—');
  });

  it('keeps tiny positive prices visible instead of rounding them to zero', () => {
    const usd = getCurrency('USD');
    expect(formatPrice(0.00000001, usd, 1)).toBe('$0.00000001');
    expect(formatPrice(1e-9, usd, 1)).toBe('$1e-9');
    expect(formatPrice(1.234e-18, usd, 1)).toBe('$1.234e-18');
    expect(formatPrice(6e-25, usd, 1)).toBe('$6e-25');
    expect(formatPrice(1e-300, usd, 1)).toBe('$1e-300');
    expect(formatPrice(0, usd, 1)).toBe('$0.00');
    expect(formatPrice(-1e-9, usd, 1)).toBe('-$1e-9');
  });

  it('formats tiny fiat values precisely when requested', () => {
    const usd = getCurrency('USD');
    expect(formatFiat(0.001, usd)).toBe('<$0.01');
    expect(formatFiatPrecise(0.001, usd)).toBe('$0.001');
    expect(formatFiatPrecise(0.0000000123, usd)).toBe('$0.0000000123');
    expect(formatFiatPrecise(1e-18, usd)).toBe('$1e-18');
    expect(formatFiatPrecise(12.5, usd)).toBe('$12.50');
    expect(formatFiatPrecise(null, usd)).toBe('—');
  });

  it('parses custom decimal precision inputs strictly', () => {
    expect(parseDecimalPrecision('0', 18)).toBe(0);
    expect(parseDecimalPrecision('12', 18)).toBe(12);
    expect(parseDecimalPrecision(' 18 ', 18)).toBe(18);
    expect(parseDecimalPrecision('255', 255)).toBe(255);
    expect(parseDecimalPrecision('19', 18)).toBeNull();
    expect(parseDecimalPrecision('-1', 18)).toBeNull();
    expect(parseDecimalPrecision('1.5', 18)).toBeNull();
    expect(parseDecimalPrecision('abc', 18)).toBeNull();
    expect(parseDecimalPrecision('', 18)).toBeNull();
    expect(parseDecimalPrecision('1000', 255)).toBeNull();
  });

  it('minOutAfterSlippage always rounds in the protocol’s favour', () => {
    expect(minOutAfterSlippage(10_000n, 50)).toBe(9_950n);
    expect(minOutAfterSlippage(100n, 50)).toBe(99n); // 99.5 → 99, never 100
    expect(minOutAfterSlippage(100n, 0)).toBe(100n);
    expect(minOutAfterSlippage(100n, 10_000)).toBe(0n); // clamped to 99.99%, never negative
    expect(minOutAfterSlippage(10_000n, 10_000)).toBe(1n);
    expect(minOutAfterSlippage(10_000n, 20_000)).toBe(1n);
  });

  it('computes price impact in basis points', () => {
    expect(priceImpactBps(100n, 9_900n)).toBe(100); // 1%
    expect(priceImpactBps(1000n, 9_000n)).toBe(1000); // 10%
    expect(priceImpactBps(50n, 0n)).toBeNull();
    expect(priceImpactBps(0n, 100n)).toBeNull();
    expect(bpsToPercent(25)).toBe('0.25%');
    expect(bpsToPercent(50)).toBe('0.50%');
  });
});
