import {
  CHAINS,
  MAINNET,
  TESTNET,
  addressExplorerUrl,
  assertChainMatches,
  chainByKey,
  getChain,
  isSupportedChainId,
  txExplorerUrl,
} from '../chains';

describe('network definitions', () => {
  it('defines mainnet (56) and testnet (97) with public RPC endpoints', () => {
    expect(MAINNET.chainId).toBe(56);
    expect(MAINNET.isTestnet).toBe(false);
    expect(MAINNET.nativeSymbol).toBe('BNB');
    expect(MAINNET.explorerUrl).toBe('https://bscscan.com');
    expect(MAINNET.rpcUrls.length).toBeGreaterThanOrEqual(2);
    expect(MAINNET.rpcUrls.every(u => u.startsWith('https://'))).toBe(true);

    expect(TESTNET.chainId).toBe(97);
    expect(TESTNET.isTestnet).toBe(true);
    expect(TESTNET.nativeSymbol).toBe('tBNB');
    expect(TESTNET.explorerUrl).toBe('https://testnet.bscscan.com');
    expect(TESTNET.rpcUrls.every(u => u.startsWith('https://'))).toBe(true);

    expect(CHAINS[56]).toBe(MAINNET);
    expect(CHAINS[97]).toBe(TESTNET);
    expect(MAINNET.nativeDecimals).toBe(18);
    expect(TESTNET.nativeDecimals).toBe(18);
  });

  it('maps the settings network key to the right chain', () => {
    expect(chainByKey('mainnet')).toBe(MAINNET);
    expect(chainByKey('testnet')).toBe(TESTNET);
    expect(chainByKey('mainnet').pancake.router).toBe('0x10ED43C718714eb63d5aA57B78B54704E256024E');
    expect(chainByKey('testnet').pancake.router).toBe('0xD99D1c33F9fC3444f8101754aBC46c52416550D1');
  });

  it('looks up chains and rejects unsupported chain IDs', () => {
    expect(getChain(56)).toBe(MAINNET);
    expect(getChain(97)).toBe(TESTNET);
    expect(() => getChain(1)).toThrow(/Unsupported chain ID/);
    expect(() => getChain(0)).toThrow();
  });

  it('guards supported chain IDs', () => {
    expect(isSupportedChainId(56)).toBe(true);
    expect(isSupportedChainId(97)).toBe(true);
    for (const id of [1, 5, 137, 0, -1, 56.5, Number.NaN]) {
      expect(isSupportedChainId(id)).toBe(false);
    }
  });
});

describe('chain-mismatch guard', () => {
  it('accepts a matching chain ID', () => {
    expect(() => assertChainMatches(56, 56)).not.toThrow();
    expect(() => assertChainMatches(97, 97)).not.toThrow();
  });

  it('rejects a mismatched chain ID before signing', () => {
    expect(() => assertChainMatches(56, 97)).toThrow(/Network mismatch: expected chain 56 but RPC reported chain 97/);
    expect(() => assertChainMatches(97, 56)).toThrow(/Network mismatch/);
    expect(() => assertChainMatches(56, 1)).toThrow(/Network mismatch/);
  });
});

describe('explorer links', () => {
  it('builds transaction and address URLs for the selected chain', () => {
    expect(txExplorerUrl(MAINNET, '0xabc')).toBe('https://bscscan.com/tx/0xabc');
    expect(txExplorerUrl(TESTNET, '0xabc')).toBe('https://testnet.bscscan.com/tx/0xabc');
    expect(addressExplorerUrl(MAINNET, '0x123')).toBe('https://bscscan.com/address/0x123');
    expect(addressExplorerUrl(TESTNET, '0x123')).toBe('https://testnet.bscscan.com/address/0x123');
  });
});
