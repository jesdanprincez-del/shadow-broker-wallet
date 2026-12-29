import { SandboxValidationError, buildSandboxSwap } from '../sandbox';

const baseRequest = {
  tokenIn: { symbol: 'TEST', name: 'Test Token', decimals: 18, simulatedPriceUsd: 2 },
  amountIn: '2.5',
  tokenOut: { symbol: 'FAKE', name: 'Custom Output', decimals: 6, simulatedPriceUsd: 0.5, address: 'not-a-real-contract' },
  amountOut: '1234.56789',
};

describe('sandbox swap simulator', () => {
  it('accepts any token labels and honours a custom output amount with no liquidity or balance logic', () => {
    const receipt = buildSandboxSwap(baseRequest, { now: 1000, sequence: 3 });
    expect(receipt).toMatchObject({
      id: 'sim-rs-3',
      createdAt: 1000,
      simulated: true,
      liquidityChecked: false,
      realMarketData: false,
    });
    expect(receipt.tokenIn.rawAmount).toBe((25n * 10n ** 17n).toString());
    expect(receipt.tokenIn.amount).toBe('2.5');
    expect(receipt.tokenIn.simulatedValueUsd).toBe(5);
    expect(receipt.tokenOut.rawAmount).toBe('1234567890');
    expect(receipt.tokenOut.amount).toBe('1234.56789');
    expect(receipt.tokenOut.simulatedValueUsd).toBeCloseTo(617.283945, 6);
    expect(receipt.rate).toBe('1 TEST = 493.827156 FAKE');
    expect(receipt.tokenOut.address).toBe('not-a-real-contract');
  });

  it('leaves simulated USD values empty when no demo price is supplied', () => {
    const receipt = buildSandboxSwap({
      tokenIn: { symbol: 'A', decimals: 0 },
      amountIn: '3',
      tokenOut: { symbol: 'B', decimals: 2 },
      amountOut: '7',
    });
    expect(receipt.tokenIn.simulatedPriceUsd).toBeNull();
    expect(receipt.tokenOut.simulatedValueUsd).toBeNull();
    expect(receipt.tokenIn.amount).toBe('3');
    expect(receipt.tokenOut.amount).toBe('7');
    expect(receipt.rate).toBe('1 A = 2.33333333 B');
  });

  it('supports arbitrary decimals including zero and 255', () => {
    const zeroDecimals = buildSandboxSwap({
      tokenIn: { symbol: 'WHOLE', decimals: 0 },
      amountIn: '10',
      tokenOut: { symbol: 'WEI', decimals: 255 },
      amountOut: '1',
    });
    expect(zeroDecimals.tokenIn.amount).toBe('10');
    expect(zeroDecimals.tokenOut.rawAmount).toBe((10n ** 255n).toString());
    expect(zeroDecimals.tokenOut.amount).toBe('1');
  });

  it('rejects malformed amounts, symbols, decimals and negative demo prices', () => {
    const bad = (patch: object) => () => buildSandboxSwap({ ...baseRequest, ...patch } as any);
    expect(bad({ amountIn: '0' })).toThrow(SandboxValidationError);
    expect(bad({ amountOut: 'abc' })).toThrow(/Custom output amount/);
    expect(bad({ amountIn: '1.0000000000000000000' })).toThrow(/Too many decimal places/);
    expect(bad({ tokenOut: { ...baseRequest.tokenOut, symbol: '   ' } })).toThrow(/needs a symbol/);
    expect(bad({ tokenOut: { ...baseRequest.tokenOut, decimals: 256 } })).toThrow(/decimals/);
    expect(bad({ tokenIn: { ...baseRequest.tokenIn, simulatedPriceUsd: -1 } })).toThrow(/simulated price/);
    expect(bad({ tokenOut: { ...baseRequest.tokenOut, decimals: 2 }, amountOut: '1.234' })).toThrow(/Too many decimal places/);
  });
});
