/**
 * Network definitions for BNB Smart Chain mainnet (56) and testnet (97).
 * All endpoints are public, keyless RPCs. Nothing here is secret.
 */

export type NetworkKey = 'mainnet' | 'testnet';
export type ChainId = 56 | 97;

export interface PancakeConfig {
  router: string;
  factory: string;
  wbnb: string;
}

export interface ChainConfig {
  chainId: ChainId;
  key: NetworkKey;
  name: string;
  shortName: string;
  isTestnet: boolean;
  nativeSymbol: string;
  nativeName: string;
  nativeDecimals: number;
  rpcUrls: string[];
  explorerUrl: string;
  faucetUrl: string;
  pancake: PancakeConfig;
  /** PancakeSwap V2 protocol fee, in basis points (0.25% = 25 bps). */
  swapFeeBps: number;
}

export const MAINNET: ChainConfig = {
  chainId: 56,
  key: 'mainnet',
  name: 'BNB Smart Chain',
  shortName: 'BSC Mainnet',
  isTestnet: false,
  nativeSymbol: 'BNB',
  nativeName: 'BNB',
  nativeDecimals: 18,
  rpcUrls: [
    'https://bsc-dataseed.bnbchain.org',
    'https://bsc-dataseed2.bnbchain.org',
    'https://bsc-dataseed3.bnbchain.org',
    'https://bsc-dataseed4.bnbchain.org',
    'https://bsc-rpc.publicnode.com',
    'https://bsc-dataseed1.defibit.io',
    'https://bsc-dataseed1.ninicoin.io',
    'https://1rpc.io/bnb',
  ],
  explorerUrl: 'https://bscscan.com',
  faucetUrl: 'https://www.bnbchain.org/en/testnet-faucet',
  pancake: {
    router: '0x10ED43C718714eb63d5aA57B78B54704E256024E',
    factory: '0xca143ce32fe78f1f7019d7d551a6402fc5350c73',
    wbnb: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  },
  swapFeeBps: 25,
};

export const TESTNET: ChainConfig = {
  chainId: 97,
  key: 'testnet',
  name: 'BNB Smart Chain Testnet',
  shortName: 'BSC Testnet',
  isTestnet: true,
  nativeSymbol: 'tBNB',
  nativeName: 'Test BNB',
  nativeDecimals: 18,
  rpcUrls: [
    'https://bsc-testnet-rpc.publicnode.com',
    'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
    'https://bsc-testnet.drpc.org',
    'https://data-seed-prebsc-2-s1.bnbchain.org:8545',
  ],
  explorerUrl: 'https://testnet.bscscan.com',
  faucetUrl: 'https://www.bnbchain.org/en/testnet-faucet',
  pancake: {
    // PancakeSwap V2 testnet deployment (verified on-chain: factory() and WETH() match).
    router: '0xD99D1c33F9fC3444f8101754aBC46c52416550D1',
    factory: '0x6725f303b657a9451d8ba641348b6761a6cc7a17',
    wbnb: '0xae13d989dac2f0debff460ac112a837c89baa7cd',
  },
  swapFeeBps: 25,
};

export const CHAINS: Record<ChainId, ChainConfig> = { 56: MAINNET, 97: TESTNET };

export function getChain(chainId: number): ChainConfig {
  const chain = CHAINS[chainId as ChainId];
  if (!chain) {
    throw new Error(`Unsupported chain ID: ${chainId}`);
  }
  return chain;
}

export function isSupportedChainId(chainId: number): chainId is ChainId {
  return chainId === 56 || chainId === 97;
}

export function chainByKey(key: NetworkKey): ChainConfig {
  return key === 'testnet' ? TESTNET : MAINNET;
}

export function txExplorerUrl(chain: ChainConfig, hash: string): string {
  return `${chain.explorerUrl}/tx/${hash}`;
}

export function addressExplorerUrl(chain: ChainConfig, address: string): string {
  return `${chain.explorerUrl}/address/${address}`;
}

/**
 * Guard used before signing: the RPC endpoint's reported chain ID must match the
 * network the user selected. Prevents signing a mainnet transaction while the UI
 * is showing testnet (or vice versa).
 */
export function assertChainMatches(expected: ChainId, reportedChainId: number): void {
  if (expected !== reportedChainId) {
    throw new Error(
      `Network mismatch: expected chain ${expected} but RPC reported chain ${reportedChainId}`,
    );
  }
}
