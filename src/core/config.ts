export const APP_VERSION = '1.0.0';
export const DEFAULT_WALLET_NAME = 'Shadow Broker Wallet';
export const AUTO_LOCK_MS = 2 * 60 * 1000;
export const BALANCE_POLL_MS = 20_000;
export const PENDING_POLL_MS = 8_000;
export const ACTIVITY_KEY_PREFIX = 'sbw.activity.v1.';
export const MAX_GAS_SLIPPAGE_BUFFER_BPS = 1500; // +15% gas limit headroom on transfers
export const SWAP_GAS_BUFFER_BPS = 2500; // +25% gas limit headroom on swaps
export const APPROVAL_GAS_BUFFER_BPS = 2000;

export function autoLockDelayMs(): number {
  return AUTO_LOCK_MS;
}

export const GITHUB_REPO_PLACEHOLDER = 'OWNER/REPO';
export const RELEASE_TAG_PLACEHOLDER = 'v1.0.0';
export const RELEASE_ASSET_NAME = 'SHADOW-BROKER-WALLET.apk';
