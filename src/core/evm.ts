import {
  Interface,
  Wallet,
  decodeBytes32String,
  getAddress,
  isAddress,
  keccak256,
  toUtf8Bytes,
  toUtf8String,
} from 'ethers';
import type { ChainId } from './chains';
import { assertChainMatches } from './chains';
import type { Token } from './tokens';
import { keyOf } from './tokens';
import { RpcClient, RpcError, hexToBigInt, toHexQuantity } from './rpc';

export const erc20Interface = new Interface([
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function name() view returns (string)',
  'function transfer(address to, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
]);

export const errorInterface = new Interface([
  'function Error(string)',
  'function Panic(uint256)',
]);

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function mapRevertReason(reason: string): string {
  const trimmed = reason.trim();
  const upper = trimmed.toUpperCase();
  if (/INSUFFICIENT_OUTPUT_AMOUNT|INSUFFICIENT_OUTPUT/.test(upper)) {
    return 'Price moved beyond your slippage tolerance. Refresh the quote, raise slippage slightly, or retry.';
  }
  if (/\bEXPIRED\b/.test(upper)) {
    return 'The swap deadline expired before confirmation. Refresh the quote and try again.';
  }
  if (/INSUFFICIENT_LIQUIDITY/.test(upper)) {
    return 'Pool liquidity is insufficient for this trade. Try a smaller amount.';
  }
  if (/INSUFFICIENT_AMOUNT/.test(upper)) {
    return 'The trade amount is too small for this pool. Try a larger amount.';
  }
  if (/OUT OF GAS|GAS REQUIRED EXCEEDS ALLOWANCE|ALWAYS FAILING TRANSACTION/.test(upper)) {
    return 'The swap simulation ran out of gas or would revert. Refresh the quote, check slippage and try again.';
  }
  if (/INSUFFICIENT_ALLOWANCE|ALLOWANCE/.test(upper) && /INSUFFICIENT|LOW|EXCEED/.test(upper)) {
    return 'Token allowance is too low. Approve the token again and retry.';
  }
  if (/TRANSFER_FROM_FAILED/.test(upper)) {
    return 'Token transfer failed. Check your balance and allowance, then retry.';
  }
  if (/TRANSFER_FAILED/.test(upper)) {
    return 'Token transfer failed. This token may charge a transfer fee; enable fee-on-transfer mode and raise slippage.';
  }
  if (/TRANSFER AMOUNT EXCEEDS BALANCE/.test(upper)) {
    return 'Token balance is insufficient for this swap.';
  }
  if (/^(?:[A-Z0-9_]+:\s*)?K$/.test(upper)) {
    return 'The pool rejected the trade (K check). A transfer fee or a price move beyond slippage may have caused it; try fee-on-transfer mode or higher slippage.';
  }
  return trimmed;
}

function presentRevertReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) {
    return 'Transaction reverted by the contract';
  }
  const mapped = mapRevertReason(trimmed);
  return mapped === trimmed ? `Reverted: ${trimmed}` : mapped;
}

/** Decode a revert / RPC error into a short, user-presentable message. */
export function describeTxError(e: unknown): string {
  const err = e as any;
  if (!err) {
    return 'Transaction failed';
  }
  if (err instanceof RpcError || err.name === 'RpcError') {
    const data: string | undefined = err.data;
    if (data && data.startsWith('0x') && data.length >= 10) {
      try {
        const parsed = errorInterface.parseError(data);
        if (parsed?.name === 'Error') {
          return presentRevertReason(String(parsed.args[0]));
        }
        if (parsed?.name === 'Panic') {
          return `Reverted (Panic 0x${BigInt(parsed.args[0]).toString(16)})`;
        }
      } catch {
        // fall through to message parsing
      }
    }
    const message = String(err.message || '');
    const reasonMatch = message.match(/execution reverted:?\s*(.*)$/i);
    if (reasonMatch) {
      return presentRevertReason(reasonMatch[1] ?? '');
    }
  }
  const message = String(err.message || err);
  const mappedMessage = mapRevertReason(message);
  if (mappedMessage !== message) {
    return mappedMessage;
  }
  const lower = message.toLowerCase();
  if (lower.includes('insufficient funds')) {
    return 'Insufficient BNB to cover the amount plus the network fee';
  }
  if (lower.includes('nonce too low')) {
    return 'Transaction nonce is out of date. Refresh and try again.';
  }
  if (lower.includes('replacement transaction underpriced')) {
    return 'A previous transaction with this nonce is still pending.';
  }
  if (lower.includes('transaction underpriced') || lower.includes('fee too low')) {
    return 'The network fee was rejected as too low. Refresh the estimate and try again.';
  }
  if (lower.includes('intrinsic gas too low')) {
    return 'Network fee limit too low. Refresh the estimate and try again.';
  }
  if (lower.includes('txpool is full') || lower.includes('transaction pool is full') || lower.includes('pool is full')) {
    return 'The network transaction pool is full right now. Wait a few seconds and try again.';
  }
  if (lower.includes('already known') || lower.includes('already exists')) {
    return 'Transaction is already pending on the network.';
  }
  if (err.name === 'NetworkError') {
    return message;
  }
  return message || 'Transaction failed';
}

function decodeStringOrBytes32(hex: string): string {
  // Standard ABI-encoded string
  try {
    const [value] = erc20Interface.decodeFunctionResult('symbol', hex);
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  } catch {
    // try bytes32 below
  }
  try {
    const bytes = hex.startsWith('0x') ? hex.slice(2) : hex;
    if (bytes.length === 64) {
      const raw = '0x' + bytes;
      const decoded = decodeBytes32String(raw).replace(/\0+$/, '');
      if (decoded) {
        return decoded;
      }
    }
  } catch {
    // ignore
  }
  return '';
}

function decodeName(hex: string): string {
  try {
    const [value] = erc20Interface.decodeFunctionResult('name', hex);
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  } catch {
    // ignore
  }
  return '';
}

const BADGE_COLORS = ['#4CC9F0', '#7BE495', '#B392F0', '#FF8FA3', '#FFB86B', '#59C3C3', '#8AB4F8', '#E8B44A'];

function badgeColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return BADGE_COLORS[hash % BADGE_COLORS.length];
}

/**
 * Look up a BEP-20 contract on-chain. Throws descriptive errors if the address
 * has no code or does not implement the required metadata methods.
 */
export async function fetchTokenMetadata(
  rpc: RpcClient,
  chainId: ChainId,
  rawAddress: string,
): Promise<Token> {
  if (!isAddress(rawAddress)) {
    throw new Error('Enter a valid contract address');
  }
  const address = getAddress(rawAddress);
  const code = await rpc.call('eth_getCode', [address, 'latest']);
  if (!code || code === '0x' || code === '0x0') {
    throw new Error('No contract found at this address on this network');
  }
  const results = await rpc.batch([
    { method: 'eth_call', params: [{ to: address, data: erc20Interface.encodeFunctionData('symbol') }, 'latest'] },
    { method: 'eth_call', params: [{ to: address, data: erc20Interface.encodeFunctionData('decimals') }, 'latest'] },
    { method: 'eth_call', params: [{ to: address, data: erc20Interface.encodeFunctionData('name') }, 'latest'] },
  ]);
  const [symbolRes, decimalsRes, nameRes] = results;
  if (symbolRes.error || typeof symbolRes.result !== 'string') {
    throw new Error('Contract does not expose BEP-20 symbol() metadata');
  }
  if (decimalsRes.error || typeof decimalsRes.result !== 'string') {
    throw new Error('Contract does not expose BEP-20 decimals() metadata');
  }
  const symbol = decodeStringOrBytes32(symbolRes.result).trim();
  const name = typeof nameRes.result === 'string' ? decodeName(nameRes.result).trim() : '';
  const decimalsBig = hexToBigInt(decimalsRes.result);
  if (!symbol) {
    throw new Error('Could not read a token symbol from this contract');
  }
  if (decimalsBig > 255n) {
    throw new Error('Invalid decimals value returned by contract');
  }
  const decimals = Number(decimalsBig);
  return {
    chainId,
    address,
    symbol: symbol.slice(0, 16),
    name: (name || symbol).slice(0, 48),
    decimals,
    color: badgeColor(address.toLowerCase()),
    curated: false,
  };
}

export interface BalanceResult {
  /** Keyed by tokenKey(chainId, address); missing keys mean the call failed. */
  balances: Record<string, bigint>;
  nativeBalance: bigint;
}

/** Fetch native BNB plus all BEP-20 balances using JSON-RPC batching. */
export async function fetchBalances(
  rpc: RpcClient,
  owner: string,
  tokens: Token[],
): Promise<BalanceResult> {
  const nativeHex = await rpc.call('eth_getBalance', [owner, 'latest']);
  const nativeBalance = hexToBigInt(nativeHex);

  const erc20Tokens = tokens.filter(t => !t.native);
  const balances: Record<string, bigint> = {};
  const CHUNK = 40;
  for (let i = 0; i < erc20Tokens.length; i += CHUNK) {
    const chunk = erc20Tokens.slice(i, i + CHUNK);
    const results = await rpc.batch(
      chunk.map(t => ({
        method: 'eth_call',
        params: [
          {
            to: t.address,
            data: erc20Interface.encodeFunctionData('balanceOf', [owner]),
          },
          'latest',
        ],
      })),
    );
    results.forEach((res, idx) => {
      if (!res.error && typeof res.result === 'string') {
        try {
          balances[keyOf(chunk[idx])] = hexToBigInt(res.result);
        } catch {
          // leave missing
        }
      }
    });
  }
  return { balances, nativeBalance };
}

export async function fetchTokenBalance(
  rpc: RpcClient,
  owner: string,
  token: Token,
): Promise<bigint> {
  if (token.native) {
    return hexToBigInt(await rpc.call('eth_getBalance', [owner, 'latest']));
  }
  const hex = await rpc.call('eth_call', [
    { to: token.address, data: erc20Interface.encodeFunctionData('balanceOf', [owner]) },
    'latest',
  ]);
  return hexToBigInt(hex);
}

export async function fetchAllowance(
  rpc: RpcClient,
  tokenAddress: string,
  owner: string,
  spender: string,
): Promise<bigint> {
  const hex = await rpc.call('eth_call', [
    {
      to: tokenAddress,
      data: erc20Interface.encodeFunctionData('allowance', [owner, spender]),
    },
    'latest',
  ]);
  return hexToBigInt(hex);
}

/**
 * Poll the ERC-20 allowance after an approval receipt. Public RPC nodes can be
 * a block behind and the preferred endpoint can stay stale, so every poll asks
 * all configured endpoints in parallel and succeeds as soon as any one of them
 * reports enough allowance.
 */
export async function waitForAllowance(
  rpc: RpcClient,
  tokenAddress: string,
  owner: string,
  spender: string,
  required: bigint,
  opts: { timeoutMs?: number; pollMs?: number } = {},
): Promise<boolean> {
  if (required <= 0n) {
    return true;
  }
  const timeoutMs = opts.timeoutMs ?? 30000;
  const pollMs = opts.pollMs ?? 1500;
  const started = Date.now();
  const data = erc20Interface.encodeFunctionData('allowance', [owner, spender]);
  const probe = async (): Promise<boolean> => {
    if (typeof rpc.callAll === 'function') {
      const results = await rpc.callAll(
        'eth_call',
        [{ to: tokenAddress, data }, 'latest'],
        { timeoutMs: 3500 },
      );
      for (const item of results) {
        if (item.error || typeof item.result !== 'string') {
          continue;
        }
        try {
          const [value] = erc20Interface.decodeFunctionResult('allowance', item.result);
          if (BigInt(value) >= required) {
            return true;
          }
        } catch {
          // Ignore malformed responses from one endpoint; other endpoints may agree.
        }
      }
      return false;
    }
    try {
      return (await fetchAllowance(rpc, tokenAddress, owner, spender)) >= required;
    } catch {
      return false;
    }
  };
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      if (await probe()) {
        return true;
      }
    } catch {
      // transient RPC error: keep polling until timeout
    }
    if (Date.now() - started >= timeoutMs) {
      return false;
    }
    await sleep(pollMs);
  }
}

export async function fetchGasPrice(rpc: RpcClient): Promise<bigint> {
  return hexToBigInt(await rpc.call('eth_gasPrice', []));
}

export interface EstimateRequest {
  from: string;
  to: string;
  data?: string;
  value?: bigint;
}

export async function estimateGas(rpc: RpcClient, tx: EstimateRequest): Promise<bigint> {
  const payload: Record<string, string> = {
    from: tx.from,
    to: tx.to,
    data: tx.data && tx.data !== '0x' ? tx.data : '0x',
  };
  if (tx.value != null && tx.value > 0n) {
    payload.value = toHexQuantity(tx.value);
  }
  const hex = await rpc.call('eth_estimateGas', [payload, 'latest']);
  return hexToBigInt(hex);
}

/** Add a safety buffer to a gas estimate (rounded up). */
export function withGasBuffer(estimate: bigint, bps: number): bigint {
  return (estimate * BigInt(10000 + bps) + 9999n) / 10000n;
}

export async function fetchNativeBalance(rpc: RpcClient, owner: string): Promise<bigint> {
  return hexToBigInt(await rpc.call('eth_getBalance', [owner, 'latest']));
}

export interface SendRequest {
  to: string;
  data?: string;
  value?: bigint;
  /** Gas limit computed during preview. */
  gasLimit: bigint;
  gasPrice?: bigint;
}

export interface SendResult {
  hash: string;
  nonce: number;
  gasPrice: bigint;
  gasLimit: bigint;
}

/**
 * Sign a legacy transaction locally and broadcast the raw bytes.
 * Chain ID is embedded in the signature (EIP-155) and re-checked against both
 * the RPC endpoint and the caller's selected network before signing.
 */
export async function signAndBroadcast(
  rpc: RpcClient,
  privateKey: string,
  expectedChainId: ChainId,
  req: SendRequest,
): Promise<SendResult> {
  assertChainMatches(expectedChainId, rpc.chainId);
  const wallet = new Wallet(privateKey);
  if (!rpc.urls.length) {
    throw new Error('No RPC endpoints configured');
  }
  // Verify the endpoint is actually on the expected chain right before signing.
  const reportedHex = await rpc.call('eth_chainId', [], { skipChainCheck: true });
  assertChainMatches(expectedChainId, Number(parseInt(reportedHex, 16)));

  const [nonceHex, gasPrice] = await Promise.all([
    rpc.call('eth_getTransactionCount', [wallet.address, 'pending']),
    req.gasPrice != null ? Promise.resolve(req.gasPrice) : fetchGasPrice(rpc),
  ]);
  const nonce = Number(hexToBigInt(nonceHex));
  const to = getAddress(req.to);

  const raw = await wallet.signTransaction({
    type: 0,
    chainId: expectedChainId,
    nonce,
    gasPrice,
    gasLimit: req.gasLimit,
    to,
    value: req.value ?? 0n,
    data: req.data ?? '0x',
  });
  const localHash = keccak256(raw);

  try {
    const returned = await rpc.call('eth_sendRawTransaction', [raw]);
    return {
      hash: typeof returned === 'string' && returned.startsWith('0x') ? returned : localHash,
      nonce,
      gasPrice,
      gasLimit: req.gasLimit,
    };
  } catch (e) {
    const msg = String((e as Error)?.message || '').toLowerCase();
    if (msg.includes('already known') || msg.includes('already exists')) {
      return { hash: localHash, nonce, gasPrice, gasLimit: req.gasLimit };
    }
    throw e;
  }
}

export interface ReceiptInfo {
  status: 'confirmed' | 'failed';
  blockNumber: number;
  gasUsed: bigint;
  effectiveGasPrice: bigint;
  fee: bigint;
}

function parseReceipt(receipt: any): ReceiptInfo | null {
  if (!receipt || typeof receipt !== 'object') {
    return null;
  }
  const gasUsed = hexToBigInt(receipt.gasUsed);
  const effectiveGasPrice = hexToBigInt(receipt.effectiveGasPrice ?? receipt.gasPrice);
  return {
    status: hexToBigInt(receipt.status) === 1n ? 'confirmed' : 'failed',
    blockNumber: Number(hexToBigInt(receipt.blockNumber)),
    gasUsed,
    effectiveGasPrice,
    fee: gasUsed * effectiveGasPrice,
  };
}

export async function fetchReceipt(rpc: RpcClient, hash: string): Promise<ReceiptInfo | null> {
  const receipt = await rpc.call('eth_getTransactionReceipt', [hash]);
  return parseReceipt(receipt);
}

export async function waitForReceipt(
  rpc: RpcClient,
  hash: string,
  opts: { timeoutMs?: number; pollMs?: number } = {},
): Promise<ReceiptInfo | null> {
  const timeoutMs = opts.timeoutMs ?? 90000;
  const pollMs = opts.pollMs ?? 2500;
  const started = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      if (typeof rpc.callAll === 'function') {
        // Receipts can also lag on one node; any endpoint reporting the
        // receipt is enough because the hash commits to the signed payload.
        const results = await rpc.callAll('eth_getTransactionReceipt', [hash], { timeoutMs: 4000 });
        for (const item of results) {
          if (!item.error && item.result) {
            const receipt = parseReceipt(item.result);
            if (receipt) {
              return receipt;
            }
          }
        }
      } else {
        const receipt = await fetchReceipt(rpc, hash);
        if (receipt) {
          return receipt;
        }
      }
    } catch {
      // transient RPC error: keep polling until timeout
    }
    if (Date.now() - started >= timeoutMs) {
      return null;
    }
    await sleep(pollMs);
  }
}

export function utf8ToHex(text: string): string {
  return keccak256(toUtf8Bytes(text));
}

export function hexToUtf8(hex: string): string {
  return toUtf8String(hex);
}
