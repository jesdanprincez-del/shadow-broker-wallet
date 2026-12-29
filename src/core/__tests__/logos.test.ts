import {
  fetchTokenListLogos,
  parseTokenListLogos,
  resolveLogoCandidates,
  trustWalletLogoUrl,
  validateLogoUrl,
} from '../logos';

const CAKE = '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82';

describe('validateLogoUrl', () => {
  it('accepts https image URLs and trims surrounding whitespace', () => {
    expect(validateLogoUrl('https://example.com/logo.png')).toEqual({
      valid: true,
      url: 'https://example.com/logo.png',
    });
    expect(validateLogoUrl('  https://cdn.example.org/images/0xabc.png?v=2  ')).toEqual({
      valid: true,
      url: 'https://cdn.example.org/images/0xabc.png?v=2',
    });
    expect(validateLogoUrl('HTTPS://EXAMPLE.COM/logo.png')).toEqual({
      valid: true,
      url: 'https://EXAMPLE.COM/logo.png',
    });
  });

  it('rejects empty, insecure and malformed URLs', () => {
    expect(validateLogoUrl('').valid).toBe(false);
    expect(validateLogoUrl('example.com/logo.png').valid).toBe(false);
    expect(validateLogoUrl('http://example.com/logo.png').valid).toBe(false);
    expect(validateLogoUrl('javascript:alert(1)').valid).toBe(false);
    expect(validateLogoUrl('data:image/png;base64,AAAA').valid).toBe(false);
    expect(validateLogoUrl('https://user:pass@example.com/logo.png').valid).toBe(false);
    expect(validateLogoUrl('https://example.com/logo image.png').valid).toBe(false);
    expect(validateLogoUrl('https://localhost/logo.png').valid).toBe(false);
    expect(validateLogoUrl('https://example.com/' + 'a'.repeat(600)).valid).toBe(false);
  });
});

describe('trustWalletLogoUrl', () => {
  it('builds a checksummed asset URL for mainnet BEP-20 contracts', () => {
    expect(trustWalletLogoUrl({ chainId: 56, address: CAKE.toLowerCase(), native: false })).toBe(
      `https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/smartchain/assets/${CAKE}/logo.png`,
    );
  });

  it('returns the native logo URL for BNB / tBNB and null for unsupported inputs', () => {
    expect(trustWalletLogoUrl({ chainId: 56, address: 'native', native: true })).toContain('smartchain/info/logo.png');
    expect(trustWalletLogoUrl({ chainId: 97, address: 'native', native: true })).toContain('smartchain/info/logo.png');
    expect(trustWalletLogoUrl({ chainId: 97, address: CAKE, native: false })).toBeNull();
    expect(trustWalletLogoUrl({ chainId: 56, address: 'not-an-address', native: false })).toBeNull();
  });
});

describe('parseTokenListLogos', () => {
  it('keeps only valid https logos keyed by chain and lowercased contract address', () => {
    const parsed = parseTokenListLogos({
      tokens: [
        { chainId: 56, address: CAKE, logoURI: 'https://tokens.pancakeswap.finance/images/cake.png' },
        { chainId: 56, address: CAKE, logoURI: 'http://insecure.example/logo.png' },
        { chainId: 'bad', address: CAKE, logoURI: 'https://example.com/a.png' },
        { chainId: 56, address: '0x1234', logoURI: 'https://example.com/b.png' },
        { chainId: 97, address: '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd', logoURI: 'https://example.com/testnet.png' },
        { chainId: 97, address: '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd', logoURI: 'https://raw.githubusercontent.com/trustwallet/assets/master/testnet.png' },
        null,
      ],
    });
    expect(parsed).toEqual({
      [`56:${CAKE.toLowerCase()}`]: 'https://tokens.pancakeswap.finance/images/cake.png',
      '97:0xae13d989dac2f0debff460ac112a837c89baa7cd': 'https://raw.githubusercontent.com/trustwallet/assets/master/testnet.png',
    });
  });

  it('returns an empty map for malformed payloads', () => {
    expect(parseTokenListLogos(null)).toEqual({});
    expect(parseTokenListLogos({ tokens: 'nope' })).toEqual({});
  });
});

describe('resolveLogoCandidates', () => {
  const token = { chainId: 56 as const, address: CAKE, native: false };
  const listUrl = 'https://tokens.pancakeswap.finance/images/cake.png';
  const registry = { [`56:${CAKE.toLowerCase()}`]: listUrl };

  it('prefers a private custom URL, then the token list, then Trust Wallet assets', () => {
    const custom = 'https://my.example.org/custom-cake.png';
    const result = resolveLogoCandidates({ token, customUrl: custom, registry, autoLogos: true });
    expect(result[0]).toBe(custom);
    expect(result[1]).toBe(listUrl);
    expect(result[2]).toContain('raw.githubusercontent.com/trustwallet/assets');
    expect(new Set(result).size).toBe(result.length);
  });

  it('uses only a valid private URL when automatic public logos are disabled', () => {
    expect(
      resolveLogoCandidates({
        token,
        customUrl: 'https://my.example.org/custom-cake.png',
        registry,
        autoLogos: false,
      }),
    ).toEqual(['https://my.example.org/custom-cake.png']);
    expect(
      resolveLogoCandidates({
        token,
        customUrl: 'http://insecure.example/cake.png',
        registry,
        autoLogos: false,
      }),
    ).toEqual([]);
  });

  it('falls back to Trust Wallet directly when the token list has no entry', () => {
    const result = resolveLogoCandidates({ token, registry: {}, autoLogos: true });
    expect(result).toHaveLength(1);
    expect(result[0]).toContain(`/assets/${CAKE}/logo.png`);
  });
});

describe('fetchTokenListLogos', () => {
  it('fetches, merges and parses every configured public token-list source', async () => {
    const originalFetch = global.fetch;
    const mockFetch = jest.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () =>
        url.includes('trustwallet')
          ? {
              tokens: [
                { chainId: 56, address: CAKE, logoURI: 'https://raw.githubusercontent.com/trustwallet/assets/master/cake.png' },
                { chainId: 56, address: '0x1111111111111111111111111111111111111111', logoURI: 'https://assets-cdn.trustwallet.com/x.png' },
              ],
            }
          : {
              tokens: [{ chainId: 56, address: CAKE, logoURI: 'https://tokens.pancakeswap.finance/images/cake.png' }],
            },
    }));
    (global as any).fetch = mockFetch;
    try {
      const logos = await fetchTokenListLogos(1000);
      expect(mockFetch).toHaveBeenCalledTimes(5);
      expect(logos[`56:${CAKE.toLowerCase()}`]).toBe('https://tokens.pancakeswap.finance/images/cake.png');
      expect(logos['56:0x1111111111111111111111111111111111111111']).toBe('https://assets-cdn.trustwallet.com/x.png');
    } finally {
      (global as any).fetch = originalFetch;
    }
  });

  it('keeps working when one source fails and retries a transient failure', async () => {
    const originalFetch = global.fetch;
    let pancakeCalls = 0;
    const mockFetch = jest.fn(async (url: string) => {
      if (url.includes('pancakeswap')) {
        pancakeCalls += 1;
        if (pancakeCalls === 1) {
          return { ok: false, status: 503 };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            tokens: [{ chainId: 56, address: CAKE, logoURI: 'https://tokens.pancakeswap.finance/images/cake.png' }],
          }),
        };
      }
      if (url.includes('trustwallet')) {
        return { ok: false, status: 404 };
      }
      return { ok: true, status: 200, json: async () => ({ tokens: [] }) };
    });
    (global as any).fetch = mockFetch;
    try {
      const logos = await fetchTokenListLogos(1000);
      expect(pancakeCalls).toBe(2);
      expect(logos[`56:${CAKE.toLowerCase()}`]).toBe('https://tokens.pancakeswap.finance/images/cake.png');
    } finally {
      (global as any).fetch = originalFetch;
    }
  });

  it('filters automatic logos to allowlisted hosts and throws only when every source fails', async () => {
    const originalFetch = global.fetch;
    (global as any).fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tokens: [{ chainId: 56, address: CAKE, logoURI: 'https://evil.example/cake.png' }],
      }),
    }));
    try {
      await expect(fetchTokenListLogos(1000)).resolves.toEqual({});
    } finally {
      (global as any).fetch = originalFetch;
    }
    (global as any).fetch = jest.fn(async () => ({ ok: false, status: 404 }));
    try {
      await expect(fetchTokenListLogos(1000)).rejects.toThrow(/Token lists unavailable/);
    } finally {
      (global as any).fetch = originalFetch;
    }
  });
});
