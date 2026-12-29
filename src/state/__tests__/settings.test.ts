import {
  cleanCustomTokens,
  cleanDismissedIncoming,
  cleanLogoUrls,
  cleanPrecisionOverrides,
  cleanTokenFlagMap,
  DEFAULT_SETTINGS,
  normalizeSettings,
  resolveDisplayPrecision,
} from '../SettingsContext';

describe('appearance, logo and dashboard settings', () => {
  it('defaults to dark mode, automatic coin logos and the original designs', () => {
    expect(DEFAULT_SETTINGS.appearance).toBe('dark');
    expect(normalizeSettings(null).appearance).toBe('dark');
    expect(normalizeSettings({}).appearance).toBe('dark');
    expect(DEFAULT_SETTINGS.logoStyle).toBe('circle');
    expect(DEFAULT_SETTINGS.showCoinLogos).toBe(true);
    expect(DEFAULT_SETTINGS.logoUrls).toEqual({});
    expect(DEFAULT_SETTINGS.palette).toBe('gold');
    expect(DEFAULT_SETTINGS.dashboardDesign).toBe('classic');
  });

  it('preserves explicit system, light and dark choices', () => {
    expect(normalizeSettings({ appearance: 'dark' }).appearance).toBe('dark');
    expect(normalizeSettings({ appearance: 'light' }).appearance).toBe('light');
    expect(normalizeSettings({ appearance: 'system' }).appearance).toBe('system');
  });

  it('falls back for invalid appearance, logo style, palette and dashboard design values', () => {
    expect(normalizeSettings({ appearance: 'neon' as never }).appearance).toBe('dark');
    expect(normalizeSettings({ logoStyle: 'hexagon' as never }).logoStyle).toBe('circle');
    expect(normalizeSettings({ palette: 'neon' as never }).palette).toBe('gold');
    expect(normalizeSettings({ dashboardDesign: 'holo' as never }).dashboardDesign).toBe('classic');
  });

  it('accepts every supported logo style, palette and dashboard design', () => {
    for (const logoStyle of ['circle', 'rounded', 'squircle', 'ring', 'glass'] as const) {
      expect(normalizeSettings({ logoStyle }).logoStyle).toBe(logoStyle);
    }
    for (const palette of ['gold', 'ocean', 'violet', 'emerald', 'sunset', 'mono'] as const) {
      expect(normalizeSettings({ palette }).palette).toBe(palette);
    }
    for (const dashboardDesign of ['classic', 'aurora', 'grid', 'minimal'] as const) {
      expect(normalizeSettings({ dashboardDesign }).dashboardDesign).toBe(dashboardDesign);
    }
  });

  it('persists logo loading only as a boolean and defaults invalid values to on', () => {
    expect(normalizeSettings({ showCoinLogos: false }).showCoinLogos).toBe(false);
    expect(normalizeSettings({ showCoinLogos: true }).showCoinLogos).toBe(true);
    expect(normalizeSettings({ showCoinLogos: 'yes' as never }).showCoinLogos).toBe(true);
  });

  it('keeps only valid https private logo URLs and normalizes token keys', () => {
    expect(
      cleanLogoUrls({
        '56:0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82': 'https://example.com/cake.png',
        '56:0xDEADBEEF': 'http://insecure.example/x.png',
        '97:0xabc': 'javascript:alert(1)',
        bad: 'https://example.com/x.png',
        '56:0x123': 42,
      }),
    ).toEqual({
      '56:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82': 'https://example.com/cake.png',
    });
    expect(cleanLogoUrls(null)).toEqual({});
    expect(cleanLogoUrls({})).toEqual({});
    expect(normalizeSettings({ logoUrls: { '56:0xdead': 'ftp://x/y.png' } as never }).logoUrls).toEqual({});
  });
});

describe('on-chain prices and incoming-token settings', () => {
  it('defaults on-chain pool prices on and normalizes invalid values', () => {
    expect(DEFAULT_SETTINGS.showOnchainPrices).toBe(true);
    expect(normalizeSettings(null).showOnchainPrices).toBe(true);
    expect(normalizeSettings({ showOnchainPrices: false }).showOnchainPrices).toBe(false);
    expect(normalizeSettings({ showOnchainPrices: 'no' as never }).showOnchainPrices).toBe(true);
    expect(DEFAULT_SETTINGS.dismissedIncoming).toEqual({});
  });

  it('keeps only valid dismissed incoming token keys', () => {
    expect(
      cleanDismissedIncoming({
        '56:0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82': true,
        '97:0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD': true,
        '56:0xdead': true,
        '56:native': true,
        '1:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82': true,
        '56:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82': false,
      }),
    ).toEqual({
      '56:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82': true,
      '97:0xabcdefabcdefabcdefabcdefabcdefabcdefabcd': true,
    });
    expect(cleanDismissedIncoming(null)).toEqual({});
  });
});

describe('display precision settings', () => {
  it('accepts global precision values up to 255 and rejects invalid ones', () => {
    expect(normalizeSettings({ defaultPrecision: 0 }).defaultPrecision).toBe(0);
    expect(normalizeSettings({ defaultPrecision: 12 }).defaultPrecision).toBe(12);
    expect(normalizeSettings({ defaultPrecision: 255 }).defaultPrecision).toBe(255);
    expect(normalizeSettings({ defaultPrecision: 256 }).defaultPrecision).toBeNull();
    expect(normalizeSettings({ defaultPrecision: -1 }).defaultPrecision).toBeNull();
    expect(normalizeSettings({ defaultPrecision: 2.5 }).defaultPrecision).toBeNull();
    expect(normalizeSettings({ defaultPrecision: '8' as never }).defaultPrecision).toBeNull();
  });

  it('resolves the precision used by the dashboard from per-token overrides then the global default', () => {
    const token = { chainId: 56 as const, address: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', decimals: 18 };
    const key = '56:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82';
    expect(resolveDisplayPrecision(token, {}, null)).toBeNull();
    expect(resolveDisplayPrecision(token, {}, 4)).toBe(4);
    expect(resolveDisplayPrecision(token, { [key]: 8 }, 4)).toBe(8);
    expect(resolveDisplayPrecision(token, { [key]: 255 }, null)).toBe(18);
    expect(resolveDisplayPrecision({ ...token, decimals: 6 }, {}, 18)).toBe(6);
  });

  it('cleans persisted token flag maps without discarding valid entries', () => {
    expect(
      cleanTokenFlagMap({
        '56:0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82': true,
        '56:native': true,
        '97:0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD': true,
        '56:0xdead': true,
        '1:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82': true,
        '56:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82': false,
      }),
    ).toEqual({
      '56:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82': true,
      '56:native': true,
      '97:0xabcdefabcdefabcdefabcdefabcdefabcdefabcd': true,
    });
    expect(cleanTokenFlagMap(null)).toEqual({});
    expect(cleanTokenFlagMap(['bad'] as never)).toEqual({});
  });

  it('cleans persisted custom-token structures and drops malformed entries safely', () => {
    const valid = {
      chainId: 56,
      address: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82',
      symbol: 'CAKE',
      name: 'PancakeSwap Token',
      decimals: 18,
      color: '#1FC7D4',
      curated: false,
    };
    const cleaned = cleanCustomTokens({
      '56': [valid, { ...valid }, { ...valid, address: 'bad' }, { ...valid, chainId: 97 }],
      '97': [{ ...valid, chainId: 97, address: '0x1111111111111111111111111111111111111111', symbol: 'T97' }],
      '1': [valid],
      bad: [valid],
    });
    expect(Object.keys(cleaned)).toEqual(['56', '97']);
    expect(cleaned['56']).toHaveLength(1);
    expect(cleaned['56'][0]).toMatchObject({ symbol: 'CAKE', chainId: 56, address: valid.address });
    expect(cleaned['97'][0]).toMatchObject({ symbol: 'T97', chainId: 97 });
    expect(cleanCustomTokens({ '56': 'not-an-array' })).toEqual({});
  });

  it('survives malformed persisted settings structures without losing defaults', () => {
    const normalized = normalizeSettings({
      showFiat: 'yes' as never,
      defaultPrecision: null,
      hidden: ['bad'] as never,
      favorites: null as never,
      customTokens: { '56': 'bad' } as never,
      precisionOverrides: 'bad' as never,
      logoUrls: [] as never,
      dismissedIncoming: null as never,
    });
    expect(normalized.showFiat).toBe(true);
    expect(normalized.hidden).toEqual({});
    expect(normalized.favorites).toEqual({});
    expect(normalized.customTokens).toEqual({});
    expect(normalized.precisionOverrides).toEqual({});
    expect(normalized.logoUrls).toEqual({});
    expect(normalized.dismissedIncoming).toEqual({});
    expect(normalized.network).toBe('mainnet');
    expect(normalized.defaultPrecision).toBeNull();
  });

  it('keeps only valid per-token precision overrides and normalizes keys', () => {
    expect(
      cleanPrecisionOverrides({
        '56:0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82': 12,
        '97:native': 0,
        '56:native': 255,
        '56:0xdead': 4,
        '56:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82': 12.5,
        '56:0x1111111111111111111111111111111111111111': -1,
        '56:0x2222222222222222222222222222222222222222': '6' as never,
        bad: 3,
      }),
    ).toEqual({
      '56:0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82': 12,
      '97:native': 0,
      '56:native': 255,
    });
    expect(cleanPrecisionOverrides(null)).toEqual({});
    expect(normalizeSettings({ precisionOverrides: { '56:0xdead': 4 } as never }).precisionOverrides).toEqual({});
  });
});
