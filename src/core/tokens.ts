import type { ChainId } from './chains';

export const NATIVE_ADDRESS = 'native';

export interface Token {
  chainId: ChainId;
  /** Contract address, or 'native' for the chain's native coin. */
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  native?: boolean;
  /** CoinGecko id for the native coin (used with the DefiLlama price API). */
  coingeckoId?: string;
  /** Accent colour for the locally rendered token badge. */
  color: string;
  /** Curated tokens ship with the app; custom tokens are imported by the user. */
  curated?: boolean;
}

export function tokenKey(chainId: number, address: string): string {
  return `${chainId}:${address.toLowerCase()}`;
}

export function keyOf(token: Pick<Token, 'chainId' | 'address'>): string {
  return tokenKey(token.chainId, token.address);
}

export function sameToken(a: Token, b: Token): boolean {
  return a.chainId === b.chainId && a.address.toLowerCase() === b.address.toLowerCase();
}

export const NATIVE_BNB: Token = {
  chainId: 56,
  address: NATIVE_ADDRESS,
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
  native: true,
  coingeckoId: 'binancecoin',
  color: '#F3BA2F',
  curated: true,
};

export const NATIVE_TBNB: Token = {
  chainId: 97,
  address: NATIVE_ADDRESS,
  symbol: 'tBNB',
  name: 'Test BNB',
  decimals: 18,
  native: true,
  coingeckoId: 'binancecoin',
  color: '#F3BA2F',
  curated: true,
};

/** Curated BSC mainnet BEP-20 tokens. Symbols/names/decimals verified on-chain. */
export const MAINNET_TOKENS: Token[] = [
  {
    chainId: 56,
    address: '0x55d398326f99059fF775485246999027B3197955',
    symbol: 'USDT',
    name: 'Tether USD',
    decimals: 18,
    color: '#26A17B',
    curated: true,
  },
  {
    chainId: 56,
    address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
    symbol: 'USDC',
    name: 'USD Coin',
    decimals: 18,
    color: '#2775CA',
    curated: true,
  },
  {
    chainId: 56,
    address: '0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409',
    symbol: 'FDUSD',
    name: 'First Digital USD',
    decimals: 18,
    color: '#2BB673',
    curated: true,
  },
  {
    chainId: 56,
    address: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82',
    symbol: 'CAKE',
    name: 'PancakeSwap Token',
    decimals: 18,
    color: '#1FC7D4',
    curated: true,
  },
  {
    chainId: 56,
    address: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c',
    symbol: 'BTCB',
    name: 'BTCB Token',
    decimals: 18,
    color: '#F7931A',
    curated: true,
  },
  {
    chainId: 56,
    address: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
    symbol: 'ETH',
    name: 'Ethereum Token',
    decimals: 18,
    color: '#627EEA',
    curated: true,
  },
  {
    chainId: 56,
    address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
    symbol: 'WBNB',
    name: 'Wrapped BNB',
    decimals: 18,
    color: '#D9A21B',
    curated: true,
  },
  {
    chainId: 56,
    address: '0xF8A0BF9cF54Bb92F17374d9e9A321E6a111a51bD',
    symbol: 'LINK',
    name: 'ChainLink Token',
    decimals: 18,
    color: '#2A5ADA',
    curated: true,
  },
  {
    chainId: 56,
    address: '0x1D2F0da169ceB9fC7B3144628dB156f3F6c60dBE',
    symbol: 'XRP',
    name: 'XRP Token',
    decimals: 18,
    color: '#23292F',
    curated: true,
  },
];

/**
 * Curated testnet tokens. Testnet has no real-value assets; Wrapped BNB is listed
 * because it is the router's WETH and is useful for testing swaps and custom tokens.
 */
export const TESTNET_TOKENS: Token[] = [
  {
    chainId: 97,
    address: '0xae13d989daC2f0dEbFf460aC112a837C89BAa7cd',
    symbol: 'WBNB',
    name: 'Wrapped BNB (Testnet)',
    decimals: 18,
    color: '#D9A21B',
    curated: true,
  },
];

export function nativeToken(chainId: ChainId): Token {
  return chainId === 97 ? { ...NATIVE_TBNB } : { ...NATIVE_BNB };
}

export function curatedTokens(chainId: ChainId): Token[] {
  return chainId === 97 ? TESTNET_TOKENS.map(t => ({ ...t })) : MAINNET_TOKENS.map(t => ({ ...t }));
}

/** Native coin first, then curated tokens, then user-imported tokens (deduplicated). */
export function registryTokens(chainId: ChainId, custom: Token[] = []): Token[] {
  const seen = new Set<string>();
  const out: Token[] = [];
  for (const token of [nativeToken(chainId), ...curatedTokens(chainId), ...custom]) {
    if (token.chainId !== chainId) {
      continue;
    }
    const key = keyOf(token);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(token);
  }
  return out;
}

export function findToken(tokens: Token[], chainId: ChainId, address: string): Token | undefined {
  const needle = address.toLowerCase();
  return tokens.find(t => t.chainId === chainId && t.address.toLowerCase() === needle);
}

/**
 * Validate a user-supplied custom token before it is persisted.
 * On-chain metadata is always fetched from the contract, never invented.
 */
export function sanitizeCustomToken(input: Token): Token | null {
  if (input.native) {
    return null;
  }
  const address = input.address.toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) {
    return null;
  }
  if (!Number.isInteger(input.decimals) || input.decimals < 0 || input.decimals > 255) {
    return null;
  }
  const symbol = (input.symbol || '').trim().slice(0, 16);
  const name = (input.name || '').trim().slice(0, 48);
  if (!symbol || !name) {
    return null;
  }
  return {
    chainId: input.chainId,
    address: input.address,
    symbol,
    name,
    decimals: input.decimals,
    color: input.color || '#7C8DA6',
    curated: false,
  };
}
