import {
  fetchDexScreenerPools,
  fetchGeckoTerminalPools,
  parseDexScreenerPairs,
  parseGeckoTerminalPools,
  parseOptionalNumber,
} from '../externalPools';
import { DAPP_CATEGORIES, DAPP_DIRECTORY, dappsForChain, isValidExternalUrl } from '../dapps';

const PAIR = '0x0ed7e52944161450477ee417de9cd3a859b14fd0';

describe('GeckoTerminal parser', () => {
  it('parses valid pool entries and constructs trusted links', () => {
    const parsed = parseGeckoTerminalPools({
      data: [
        {
          id: `bsc_${PAIR}`,
          attributes: {
            address: PAIR,
            name: 'CAKE / WBNB',
            base_token_price_usd: '1.49',
            reserve_in_usd: '664532.97',
            volume_usd: { h24: '576309.52' },
          },
          relationships: {
            dex: { data: { id: 'pancakeswap-v2' } },
            base_token: { data: { id: 'bsc_0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82' } },
            quote_token: { data: { id: 'bsc_0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c' } },
          },
        },
        { attributes: { address: 'bad', name: 'Bad' } },
        null,
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      source: 'geckoterminal',
      sourceName: 'GeckoTerminal',
      name: 'CAKE / WBNB',
      baseSymbol: 'CAKE',
      quoteSymbol: 'WBNB',
      dexName: 'pancakeswap v2',
      priceUsd: 1.49,
      reserveUsd: 664532.97,
      volume24hUsd: 576309.52,
      baseAddress: '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82',
    });
    expect(parsed[0].pairUrl).toBe(`https://www.geckoterminal.com/bsc/pools/${PAIR}`);
    expect(parsed[0].explorerUrl).toBe(`https://bscscan.com/address/${PAIR}`);
  });

  it('returns an empty list for malformed payloads', () => {
    expect(parseGeckoTerminalPools(null)).toEqual([]);
    expect(parseGeckoTerminalPools({ data: 'nope' })).toEqual([]);
  });
});

describe('DexScreener parser', () => {
  it('keeps only BSC pairs and uses constructed URLs', () => {
    const parsed = parseDexScreenerPairs({
      pairs: [
        {
          chainId: 'bsc',
          dexId: 'pancakeswap',
          pairAddress: PAIR,
          baseToken: { address: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', symbol: 'Cake', name: 'PancakeSwap' },
          quoteToken: { address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', symbol: 'WBNB', name: 'WBNB' },
          priceUsd: '1.49',
          liquidity: { usd: 664532.97 },
          volume: { h24: 576309.52 },
          url: 'https://evil.example/phish',
        },
        { chainId: 'ethereum', pairAddress: PAIR, baseToken: {}, quoteToken: {} },
        { chainId: 'bsc', pairAddress: 'bad' },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      source: 'dexscreener',
      sourceName: 'DexScreener',
      dexName: 'pancakeswap',
      name: 'Cake / WBNB',
      priceUsd: 1.49,
      reserveUsd: 664532.97,
    });
    expect(parsed[0].pairUrl).toBe(`https://dexscreener.com/bsc/${PAIR}`);
    expect(parsed[0].pairUrl).not.toContain('evil');
  });

  it('parses numeric helpers safely', () => {
    expect(parseOptionalNumber('12.5')).toBe(12.5);
    expect(parseOptionalNumber('-1')).toBeNull();
    expect(parseOptionalNumber('abc')).toBeNull();
    expect(parseOptionalNumber(null)).toBeNull();
  });
});

describe('external fetch helpers', () => {
  it('fetch DexScreener pools for valid token addresses and deduplicate pairs', async () => {
    const mockFetch = jest.fn(async (url: string) => {
      expect(url).toContain('api.dexscreener.com/latest/dex/tokens/');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          pairs: [
            { chainId: 'bsc', dexId: 'pancakeswap', pairAddress: PAIR, baseToken: { symbol: 'A' }, quoteToken: { symbol: 'B' } },
            { chainId: 'bsc', dexId: 'biswap', pairAddress: PAIR, baseToken: { symbol: 'A' }, quoteToken: { symbol: 'B' } },
          ],
        }),
      };
    });
    const pools = await fetchDexScreenerPools(
      ['0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', 'bad'],
      { fetchImpl: mockFetch as any },
    );
    expect(pools).toHaveLength(1);
    expect(mockFetch.mock.calls[0][0]).toContain('0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82');
  });

  it('throws on HTTP errors and handles no valid addresses without fetching', async () => {
    const mockFetch = jest.fn(async () => ({ ok: false, status: 429 }));
    await expect(fetchGeckoTerminalPools({ fetchImpl: mockFetch as any })).rejects.toThrow('HTTP 429');
    const unused = jest.fn();
    await expect(fetchDexScreenerPools(['bad'], { fetchImpl: unused as any })).resolves.toEqual([]);
    expect(unused).not.toHaveBeenCalled();
  });
});

describe('dApp directory', () => {
  it('contains only https external links and valid categories', () => {
    expect(DAPP_DIRECTORY.length).toBeGreaterThan(8);
    const categoryIds = DAPP_CATEGORIES.map(c => c.id);
    for (const dapp of DAPP_DIRECTORY) {
      expect(isValidExternalUrl(dapp.url)).toBe(true);
      expect(categoryIds).toContain(dapp.category);
      expect(dappsForChain(56).some(d => d.id === dapp.id)).toBe(true);
    }
    expect(DAPP_DIRECTORY.filter(d => d.inAppSwap).map(d => d.id)).toEqual(
      expect.arrayContaining(['pancakeswap', 'biswap', 'apeswap', 'sushiswap']),
    );
  });

  it('rejects non-https URLs', () => {
    expect(isValidExternalUrl('http://example.com')).toBe(false);
    expect(isValidExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isValidExternalUrl('https://pancakeswap.finance')).toBe(true);
  });
});
