import type { ChainId } from './chains';

/**
 * Curated on-chain DEX sources for BSC mainnet / testnet.
 *
 * Every router is treated as untrusted until `factory()` and `WETH()` are
 * verified on-chain against the configured factory/WBNB by `swap.ts`. Mainnet
 * entries have been verified live; only V2-compatible routers that can be
 * simulated and executed through the wallet's local signing flow are included.
 */
export interface DexConfig {
  id: string;
  /** Human-readable venue name shown in quotes and confirmations. */
  name: string;
  /** Informational pool fee in basis points (the quote itself comes from getAmountsOut). */
  feeBps: number;
  router: string;
  factory: string;
  website: string;
}

export const MAINNET_DEXES: DexConfig[] = [
  {
    id: 'pancakeswap-v2',
    name: 'PancakeSwap V2',
    feeBps: 25,
    router: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
    factory: '0xcA143Ce32Fe78f1f7019d7d551a6402fC5350c73',
    website: 'https://pancakeswap.finance',
  },
  {
    id: 'biswap-v2',
    name: 'BiSwap V2',
    feeBps: 10,
    router: '0x3a6d8cA21D1CF76F653A67577FA0D27453350dD8',
    factory: '0x858E3312ed3A876947EA49d572A7C42DE08af7EE',
    website: 'https://biswap.org',
  },
  {
    id: 'apeswap-v2',
    name: 'ApeSwap V2',
    feeBps: 20,
    router: '0xC0788A3aD43d79aa53B09c2EaCc313A787d1d607',
    factory: '0x0841BD0B734E4F5853f0dD8d7Ea041c241fb0Da6',
    website: 'https://apeswap.finance',
  },
  {
    id: 'sushiswap-bsc',
    name: 'SushiSwap BSC',
    feeBps: 30,
    router: '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506',
    factory: '0xc35DADB65012eC5796536bD9864eD8773aBc74C4',
    website: 'https://www.sushi.com',
  },
  {
    id: 'pancakeswap-v1',
    name: 'PancakeSwap V1',
    feeBps: 25,
    router: '0x05fF2B0DB69458A0750badebc4f9e13aDd608C7F',
    factory: '0xBCfCcbde45cE874adCB698cC183deBcF17952812',
    website: 'https://pancakeswap.finance',
  },
  {
    id: 'babyswap-v2',
    name: 'BabySwap',
    feeBps: 25,
    router: '0x325E343f1dE602396E256B67eFd1F61C3A6B38Bd',
    factory: '0x86407bEa2078ea5f5EB5A52B2caA963bC1F889Da',
    website: 'https://babyswap.fi',
  },
  {
    id: 'babydogeswap',
    name: 'BabyDogeSwap',
    feeBps: 25,
    router: '0xC9a0F685F39d05D835c369036251ee3aEaaF3c47',
    factory: '0x4693B62E5fc9c0a45F89D62e6300a03C85f43137',
    website: 'https://babydogeswap.com',
  },
  {
    id: 'uniswap-v2-bsc',
    name: 'Uniswap V2 (BSC)',
    feeBps: 30,
    router: '0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24',
    factory: '0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6',
    website: 'https://uniswap.org',
  },
];

export const TESTNET_DEXES: DexConfig[] = [
  {
    id: 'pancakeswap-v2-testnet',
    name: 'PancakeSwap V2 (Testnet)',
    feeBps: 25,
    router: '0xD99D1c33F9fC3444f8101754aBC46c52416550D1',
    factory: '0x6725f303b657a9451d8ba641348b6761a6cc7a17',
    website: 'https://pancakeswap.finance',
  },
];

export function dexesForChain(chainId: ChainId): DexConfig[] {
  return chainId === 56 ? MAINNET_DEXES : TESTNET_DEXES;
}

export function dexById(chainId: ChainId, id: string): DexConfig | null {
  return dexesForChain(chainId).find(dex => dex.id === id) ?? null;
}

export function pancakeDex(chainId: ChainId): DexConfig {
  return dexesForChain(chainId)[0];
}
