import { getAddress, id, isAddress } from 'ethers';
import type { ChainId } from './chains';
import { RpcClient, isNetworkError, toHexQuantity } from './rpc';
import { fetchTokenBalance, fetchTokenMetadata } from './evm';
import { keyOf, type Token } from './tokens';

/**
 * Sensitive incoming-asset detection.
 *
 * Native BNB arrivals are detected by the balance poller (ChainDataContext).
 * BEP-20 arrivals are detected by scanning recent `Transfer` logs whose
 * recipient topic is the active address. Every unknown token contract is then
 * identified on-chain (symbol / name / decimals / balanceOf) before it is
 * surfaced for manual review. Unknown tokens are never auto-imported and are
 * always shown with a spam/scam warning.
 */

export const TRANSFER_TOPIC = id('Transfer(address,address,uint256)').toLowerCase();
export const INCOMING_LOOKBACK_BLOCKS = 1200; // ~1 hour of BSC 3-second blocks
export const INCOMING_CHUNK_BLOCKS = 400;
export const INCOMING_MIN_CHUNK_BLOCKS = 50;
export const MAX_INCOMING_TOKENS = 20;
export const MAX_INCOMING_LOGS = 600;

export interface IncomingTransfer {
  tokenAddress: string;
  from: string;
  to: string;
  amount: bigint;
  txHash: string;
  blockNumber: number;
  logIndex: number;
}

export interface IncomingAsset {
  id: string;
  kind: 'token' | 'unverified';
  chainId: ChainId;
  token: Token | null;
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  /** Exact integer base units as a decimal string. */
  rawAmount: string;
  txHash?: string;
  blockNumber?: number;
  detectedAt: number;
  reason?: string;
}

export interface IncomingTokenFilter {
  /** `${chainId}:${lowercaseAddress}` keys already tracked by the wallet. */
  knownTokenKeys: Set<string>;
  /** Kinds already dismissed or added, keyed by `${chainId}:${lowercaseAddress}`. */
  hiddenTokenKeys?: Set<string>;
}

export function recipientTopic(address: string): string {
  if (!isAddress(address)) {
    throw new Error('Invalid recipient address');
  }
  return `0x${'0'.repeat(24)}${address.slice(2).toLowerCase()}`;
}

function topicAddress(topic: string): string | null {
  if (typeof topic !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(topic)) {
    return null;
  }
  const raw = `0x${topic.slice(-40)}`;
  return isAddress(raw) ? getAddress(raw) : null;
}

function parseBlockQuantity(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === 'string' && /^0x[0-9a-fA-F]+$/.test(value)) {
    const parsed = Number.parseInt(value, 16);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

/**
 * Parse eth_getLogs output into validated incoming Transfer records addressed to
 * `owner`. Anything malformed, removed or addressed to another account is dropped.
 */
export function parseTransferLogs(logs: unknown, owner: string): IncomingTransfer[] {
  if (!Array.isArray(logs) || !isAddress(owner)) {
    return [];
  }
  const ownerLower = owner.toLowerCase();
  const ownerTopic = recipientTopic(ownerLower);
  const seen = new Set<string>();
  const out: IncomingTransfer[] = [];
  for (const item of logs) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const log = item as Record<string, unknown>;
    if (log.removed === true) {
      continue;
    }
    if (typeof log.address !== 'string' || !isAddress(log.address)) {
      continue;
    }
    const topics = log.topics;
    if (!Array.isArray(topics) || topics.length < 3) {
      continue;
    }
    if (String(topics[0]).toLowerCase() !== TRANSFER_TOPIC) {
      continue;
    }
    if (String(topics[2]).toLowerCase() !== ownerTopic) {
      continue;
    }
    const from = topicAddress(String(topics[1]));
    if (!from) {
      continue;
    }
    if (typeof log.data !== 'string' || !/^0x[0-9a-fA-F]{1,64}$/.test(log.data)) {
      continue;
    }
    let amount: bigint;
    try {
      amount = BigInt(log.data);
    } catch {
      continue;
    }
    if (amount <= 0n) {
      continue;
    }
    const txHash = typeof log.transactionHash === 'string' && /^0x[0-9a-fA-F]{64}$/.test(log.transactionHash) ? log.transactionHash : '';
    const blockNumber = parseBlockQuantity(log.blockNumber);
    const logIndex = parseBlockQuantity(log.logIndex);
    if (!txHash || blockNumber == null || logIndex == null) {
      continue;
    }
    const dedupe = `${txHash.toLowerCase()}:${logIndex}`;
    if (seen.has(dedupe)) {
      continue;
    }
    seen.add(dedupe);
    if (out.length >= MAX_INCOMING_LOGS) {
      break;
    }
    out.push({
      tokenAddress: getAddress(log.address),
      from,
      to: getAddress(owner),
      amount,
      txHash,
      blockNumber,
      logIndex,
    });
  }
  return out;
}

async function fetchLogChunk(
  rpc: RpcClient,
  owner: string,
  fromBlock: number,
  toBlock: number,
): Promise<unknown[]> {
  const result = await rpc.call('eth_getLogs', [
    {
      fromBlock: toHexQuantity(fromBlock),
      toBlock: toHexQuantity(toBlock),
      topics: [TRANSFER_TOPIC, null, recipientTopic(owner)],
    },
  ]);
  if (!Array.isArray(result)) {
    return [];
  }
  return result.slice(0, MAX_INCOMING_LOGS);
}

async function fetchRangeResilient(
  rpc: RpcClient,
  owner: string,
  fromBlock: number,
  toBlock: number,
  minChunk: number,
): Promise<unknown[]> {
  const logs: unknown[] = [];
  let start = fromBlock;
  while (start <= toBlock && logs.length < MAX_INCOMING_LOGS) {
    let end = Math.min(toBlock, start + INCOMING_CHUNK_BLOCKS - 1);
    let collected = false;
    // Some public RPCs cap eth_getLogs ranges. Shrink the window on failure.
    while (end >= start) {
      try {
        const chunk = await fetchLogChunk(rpc, owner, start, end);
        logs.push(...chunk);
        start = end + 1;
        collected = true;
        break;
      } catch (e) {
        if (isNetworkError(e)) {
          throw e;
        }
        const size = end - start + 1;
        if (size <= minChunk) {
          // Give up on this small window; advance so one bad range cannot stall scanning.
          start = end + 1;
          collected = true;
          break;
        }
        end = start + Math.max(minChunk, Math.ceil(size / 2)) - 1;
      }
    }
    if (!collected) {
      start += 1;
    }
  }
  return logs.slice(0, MAX_INCOMING_LOGS);
}

/**
 * Scan recent blocks for incoming BEP-20 Transfer logs addressed to `owner`.
 * Ranges are chunked and automatically shrunk when an RPC rejects the range.
 * Individual log-range errors are skipped; a network outage throws.
 */
export async function fetchIncomingTransfers(
  rpc: RpcClient,
  owner: string,
  fromBlock: number,
  toBlock: number,
  opts: { minChunk?: number } = {},
): Promise<IncomingTransfer[]> {
  if (!isAddress(owner)) {
    return [];
  }
  const from = Math.max(0, Math.floor(fromBlock));
  const to = Math.max(from, Math.floor(toBlock));
  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    return [];
  }
  const minChunk = Math.max(1, opts.minChunk ?? INCOMING_MIN_CHUNK_BLOCKS);
  const logs = await fetchRangeResilient(rpc, owner, from, to, minChunk);
  return parseTransferLogs(logs, owner);
}

export interface DiscoverIncomingParams {
  rpc: RpcClient;
  chainId: ChainId;
  owner: string;
  transfers: IncomingTransfer[];
  filter: IncomingTokenFilter;
  now?: number;
  maxTokens?: number;
  fetchMetadataImpl?: typeof fetchTokenMetadata;
  fetchBalanceImpl?: typeof fetchTokenBalance;
}

/**
 * Identify unknown tokens that sent transfers to the active address. Each
 * candidate's metadata and current balance are read from the contract itself.
 * Tokens with zero current balance are skipped. A contract whose metadata
 * cannot be decoded is still surfaced as an unverified contract for review.
 */
export async function discoverIncomingTokens(params: DiscoverIncomingParams): Promise<IncomingAsset[]> {
  const {
    rpc,
    chainId,
    owner,
    transfers,
    filter,
    now = Date.now(),
    fetchMetadataImpl = fetchTokenMetadata,
    fetchBalanceImpl = fetchTokenBalance,
  } = params;
  const maxTokens = params.maxTokens ?? MAX_INCOMING_TOKENS;
  if (!transfers.length) {
    return [];
  }

  const grouped = new Map<string, { address: string; total: bigint; latest: IncomingTransfer }>();
  for (const transfer of transfers) {
    if (transfer.to.toLowerCase() !== owner.toLowerCase()) {
      continue;
    }
    const key = `${chainId}:${transfer.tokenAddress.toLowerCase()}`;
    if (filter.knownTokenKeys.has(key) || filter.hiddenTokenKeys?.has(key)) {
      continue;
    }
    const existing = grouped.get(key);
    if (existing) {
      existing.total += transfer.amount;
      if (
        transfer.blockNumber > existing.latest.blockNumber ||
        (transfer.blockNumber === existing.latest.blockNumber && transfer.logIndex > existing.latest.logIndex)
      ) {
        existing.latest = transfer;
      }
    } else {
      grouped.set(key, { address: transfer.tokenAddress, total: transfer.amount, latest: transfer });
    }
  }
  const candidates = Array.from(grouped.values())
    .sort((a, b) => b.latest.blockNumber - a.latest.blockNumber)
    .slice(0, maxTokens);

  const out: IncomingAsset[] = [];
  for (const candidate of candidates) {
    const key = `${chainId}:${candidate.address.toLowerCase()}`;
    const base = {
      id: `${key}:${candidate.latest.txHash.toLowerCase()}:${candidate.latest.logIndex}`,
      chainId,
      address: candidate.address,
      txHash: candidate.latest.txHash,
      blockNumber: candidate.latest.blockNumber,
      detectedAt: now,
    };
    let token: Token;
    try {
      token = await fetchMetadataImpl(rpc, chainId, candidate.address);
    } catch (e) {
      if (isNetworkError(e)) {
        throw e;
      }
      out.push({
        ...base,
        kind: 'unverified',
        token: null,
        symbol: 'UNKNOWN',
        name: 'Unidentified token contract',
        decimals: 0,
        rawAmount: candidate.total.toString(),
        reason: (e as Error)?.message || 'Token metadata could not be read',
      });
      continue;
    }
    let balance: bigint;
    try {
      balance = await fetchBalanceImpl(rpc, owner, token);
    } catch (e) {
      if (isNetworkError(e)) {
        throw e;
      }
      balance = candidate.total;
    }
    if (balance <= 0n) {
      continue;
    }
    out.push({
      ...base,
      id: `${keyOf(token)}:${candidate.latest.txHash.toLowerCase()}:${candidate.latest.logIndex}`,
      kind: 'token',
      token,
      symbol: token.symbol,
      name: token.name,
      decimals: token.decimals,
      rawAmount: balance.toString(),
    });
  }
  return out;
}

/** Maximum initial lookback window for a fresh scan. */
export function incomingScanRange(latestBlock: number, lastScanned: number | null): { from: number; to: number } | null {
  if (!Number.isFinite(latestBlock) || latestBlock <= 0) {
    return null;
  }
  if (lastScanned != null && lastScanned >= latestBlock) {
    return null;
  }
  const from =
    lastScanned != null
      ? lastScanned + 1
      : Math.max(0, latestBlock - INCOMING_LOOKBACK_BLOCKS + 1);
  return { from, to: latestBlock };
}
