import type { ChainId } from './chains';

/**
 * Curated directory of external BNB Smart Chain dApps.
 *
 * These links open in the device browser. SHADOWLYNX does not inject a wallet
 * provider, does not connect to these sites and never signs anything they ask
 * for. Contracts and pool data shown in-app come only from the verified DEX
 * factories in `dexes.ts`.
 */
export type DappCategory = 'dex' | 'lending' | 'yield' | 'bridge';

export interface DappEntry {
  id: string;
  name: string;
  category: DappCategory;
  /** Public website opened externally with the system browser. */
  url: string;
  description: string;
  chainIds: ChainId[];
  /** True when this venue's V2 router is used by the in-app swap engine. */
  inAppSwap?: boolean;
}

export const DAPP_CATEGORIES: Array<{ id: DappCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'dex', label: 'DEX / Swap' },
  { id: 'yield', label: 'Pools / Yield' },
  { id: 'lending', label: 'Lending' },
  { id: 'bridge', label: 'Bridge' },
];

export const DAPP_DIRECTORY: DappEntry[] = [
  {
    id: 'pancakeswap',
    name: 'PancakeSwap',
    category: 'dex',
    url: 'https://pancakeswap.finance/swap?chain=bsc',
    description: 'BSC DEX with V2/V3 pools, farms and lottery. V2 router is verified and used for in-app swaps.',
    chainIds: [56, 97],
    inAppSwap: true,
  },
  {
    id: 'pancakeswap-farms',
    name: 'PancakeSwap Farms & Pools',
    category: 'yield',
    url: 'https://pancakeswap.finance/farms?chain=bsc',
    description: 'Yield farms and syrup pools. External website; returns are variable and contracts are not audited by this wallet.',
    chainIds: [56],
  },
  {
    id: 'biswap',
    name: 'BiSwap',
    category: 'dex',
    url: 'https://swap.biswap.org/',
    description: 'Low-fee BSC DEX and launchpad. V2 router is verified and used for in-app swaps.',
    chainIds: [56],
    inAppSwap: true,
  },
  {
    id: 'biswap-farms',
    name: 'BiSwap Farms',
    category: 'yield',
    url: 'https://farm.biswap.org/',
    description: 'BiSwap liquidity farms. External website.',
    chainIds: [56],
  },
  {
    id: 'apeswap',
    name: 'ApeSwap',
    category: 'dex',
    url: 'https://apeswap.finance/',
    description: 'Community BSC DEX with pools and farms. V2 router is verified and used for in-app swaps.',
    chainIds: [56],
    inAppSwap: true,
  },
  {
    id: 'apeswap-pools',
    name: 'ApeSwap Pools',
    category: 'yield',
    url: 'https://apeswap.finance/pools',
    description: 'ApeSwap staking pools. External website.',
    chainIds: [56],
  },
  {
    id: 'sushiswap',
    name: 'SushiSwap',
    category: 'dex',
    url: 'https://www.sushi.com/bsc/swap',
    description: 'Multi-chain DEX with BSC pools. BSC V2 router is verified and used for in-app swaps.',
    chainIds: [56],
    inAppSwap: true,
  },
  {
    id: 'sushiswap-pools',
    name: 'SushiSwap Pools',
    category: 'yield',
    url: 'https://www.sushi.com/bsc/pool',
    description: 'Provide liquidity and earn fees on SushiSwap BSC pools. External website.',
    chainIds: [56],
  },
  {
    id: 'thena',
    name: 'THENA',
    category: 'dex',
    url: 'https://thena.fi/',
    description: 'BSC-native liquidity hub and ve(3,3) DEX. External website; not connected to in-app swaps.',
    chainIds: [56],
  },
  {
    id: 'dodo',
    name: 'DODO',
    category: 'dex',
    url: 'https://app.dodoex.io/',
    description: 'PMM-based DEX aggregator with BSC pools. External website.',
    chainIds: [56],
  },
  {
    id: 'wombat',
    name: 'Wombat Exchange',
    category: 'dex',
    url: 'https://app.wombat.exchange/',
    description: 'Stablecoin-focused BSC DEX. External website.',
    chainIds: [56],
  },
  {
    id: 'venus',
    name: 'Venus Protocol',
    category: 'lending',
    url: 'https://app.venus.io/',
    description: 'BSC money market for supplying and borrowing assets. External website; liquidation and smart-contract risk apply.',
    chainIds: [56],
  },
  {
    id: 'alpaca',
    name: 'Alpaca Finance',
    category: 'yield',
    url: 'https://app.alpacafinance.org/',
    description: 'BSC leveraged yield farming. External website; high risk.',
    chainIds: [56],
  },
  {
    id: 'beefy',
    name: 'Beefy Finance',
    category: 'yield',
    url: 'https://app.beefy.com/',
    description: 'Multi-chain auto-compounding vaults with BSC strategies. External website; smart-contract risk applies.',
    chainIds: [56],
  },
  {
    id: 'belt',
    name: 'Belt Finance',
    category: 'yield',
    url: 'https://belt.fi/',
    description: 'BSC yield optimizers and stable-swap pools. External website.',
    chainIds: [56],
  },
];

export function dappsForChain(chainId: ChainId): DappEntry[] {
  return DAPP_DIRECTORY.filter(entry => entry.chainIds.includes(chainId));
}

export function isValidExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
