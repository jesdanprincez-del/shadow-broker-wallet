import type { RpcClient } from '../rpc';
import { NetworkError } from '../rpc';
import type { Token } from '../tokens';
import {
  TRANSFER_TOPIC,
  discoverIncomingTokens,
  fetchIncomingTransfers,
  incomingScanRange,
  parseTransferLogs,
  recipientTopic,
} from '../incoming';

const OWNER = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const OTHER = '0x000000000000000000000000000000000000dEaD';
const TOKEN = '0x1111111111111111111111111111111111111111';
const TX = '0x' + 'ab'.repeat(32);
const pad = (addr: string) => '0x' + '0'.repeat(24) + addr.slice(2).toLowerCase();

function transferLog(overrides: Record<string, unknown> = {}) {
  return {
    address: TOKEN,
    topics: [TRANSFER_TOPIC, pad(OTHER), pad(OWNER)],
    data: '0x' + (123n * 10n ** 18n).toString(16),
    transactionHash: TX,
    blockNumber: '0x64',
    logIndex: '0x1',
    removed: false,
    ...overrides,
  };
}

describe('parseTransferLogs', () => {
  it('parses incoming transfers addressed to the owner', () => {
    const parsed = parseTransferLogs([transferLog()], OWNER);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      tokenAddress: '0x1111111111111111111111111111111111111111',
      from: '0x000000000000000000000000000000000000dEaD',
      to: OWNER,
      amount: 123n * 10n ** 18n,
      blockNumber: 100,
      logIndex: 1,
    });
  });

  it('ignores outgoing transfers, other recipients, removed logs, malformed data and duplicates', () => {
    expect(
      parseTransferLogs(
        [
          transferLog({ topics: [TRANSFER_TOPIC, pad(OWNER), pad(OTHER)] }),
          transferLog({ removed: true }),
          transferLog({ data: '0x', logIndex: '0x2' }),
          transferLog({ address: 'not-an-address', logIndex: '0x3' }),
          transferLog({ topics: ['0x' + '00'.repeat(32), pad(OTHER), pad(OWNER)], logIndex: '0x4' }),
          transferLog(),
          transferLog(),
          null,
        ],
        OWNER,
      ),
    ).toHaveLength(1);
    expect(recipientTopic(OWNER)).toBe(pad(OWNER));
  });
});

describe('fetchIncomingTransfers', () => {
  it('requests Transfer logs to the recipient topic over the requested range', async () => {
    const calls: any[] = [];
    const rpc = {
      async call(method: string, params: any[]) {
        calls.push({ method, params });
        return [transferLog()];
      },
    } as unknown as RpcClient;
    const transfers = await fetchIncomingTransfers(rpc, OWNER, 100, 150);
    expect(transfers).toHaveLength(1);
    expect(calls[0].method).toBe('eth_getLogs');
    expect(calls[0].params[0]).toEqual({
      fromBlock: '0x64',
      toBlock: '0x96',
      topics: [TRANSFER_TOPIC, null, recipientTopic(OWNER)],
    });
  });

  it('splits a range when the RPC rejects a wide eth_getLogs window', async () => {
    const ranges: string[] = [];
    const rpc = {
      async call(_method: string, params: any[]) {
        const from = parseInt(params[0].fromBlock, 16);
        const to = parseInt(params[0].toBlock, 16);
        ranges.push(`${from}-${to}`);
        if (to - from + 1 > 100) {
          throw new Error('block range too large');
        }
        return [transferLog()];
      },
    } as unknown as RpcClient;
    const transfers = await fetchIncomingTransfers(rpc, OWNER, 0, 399, { minChunk: 50 });
    expect(ranges.some(r => r === '0-399')).toBe(true);
    expect(ranges).toContain('0-199');
    expect(ranges.filter(r => r.split('-').map(Number).reduce((a, b) => b - a + 1, 0) <= 100).length).toBeGreaterThan(0);
    expect(transfers.length).toBeGreaterThan(0);
  });

  it('propagates network failures', async () => {
    const rpc = {
      async call() {
        throw new NetworkError('offline');
      },
    } as unknown as RpcClient;
    await expect(fetchIncomingTransfers(rpc, OWNER, 1, 10)).rejects.toBeInstanceOf(NetworkError);
  });
});

describe('discoverIncomingTokens', () => {
  const transfer = {
    tokenAddress: '0x1111111111111111111111111111111111111111',
    from: OTHER,
    to: OWNER,
    amount: 5n,
    txHash: TX,
    blockNumber: 100,
    logIndex: 1,
  };
  const meta: Token = {
    chainId: 56,
    address: '0x1111111111111111111111111111111111111111',
    symbol: 'SCAM',
    name: 'Suspicious Token',
    decimals: 18,
    color: '#fff',
    curated: false,
  };
  const base = {
    rpc: {} as RpcClient,
    chainId: 56 as const,
    owner: OWNER,
    transfers: [transfer],
    filter: { knownTokenKeys: new Set<string>() },
  };

  it('identifies an unknown token on-chain and uses the live balance', async () => {
    const assets = await discoverIncomingTokens({
      ...base,
      fetchMetadataImpl: async () => meta,
      fetchBalanceImpl: async () => 42n,
      now: 1234,
    });
    expect(assets).toHaveLength(1);
    expect(assets[0]).toMatchObject({
      kind: 'token',
      symbol: 'SCAM',
      rawAmount: '42',
      decimals: 18,
      txHash: TX,
      blockNumber: 100,
      detectedAt: 1234,
    });
  });

  it('skips known tokens, hidden/dismissed tokens and zero-balance tokens', async () => {
    const fetchMetadataImpl = jest.fn(async () => meta);
    expect(
      await discoverIncomingTokens({
        ...base,
        filter: { knownTokenKeys: new Set([`56:${TOKEN}`]) },
        fetchMetadataImpl,
      }),
    ).toEqual([]);
    expect(
      await discoverIncomingTokens({
        ...base,
        filter: { knownTokenKeys: new Set(), hiddenTokenKeys: new Set([`56:${TOKEN}`]) },
        fetchMetadataImpl,
      }),
    ).toEqual([]);
    const zero = await discoverIncomingTokens({
      ...base,
      fetchMetadataImpl,
      fetchBalanceImpl: async () => 0n,
    });
    expect(zero).toEqual([]);
  });

  it('surfaces a contract whose metadata is unreadable as unverified, but propagates network errors', async () => {
    const unverified = await discoverIncomingTokens({
      ...base,
      fetchMetadataImpl: async () => {
        throw new Error('no symbol');
      },
    });
    expect(unverified).toHaveLength(1);
    expect(unverified[0]).toMatchObject({ kind: 'unverified', token: null, symbol: 'UNKNOWN' });
    expect(unverified[0].reason).toMatch(/no symbol/);

    await expect(
      discoverIncomingTokens({
        ...base,
        fetchMetadataImpl: async () => {
          throw new NetworkError('offline');
        },
      }),
    ).rejects.toBeInstanceOf(NetworkError);
  });

  it('computes incremental scan ranges and caps the first lookback', () => {
    expect(incomingScanRange(0, null)).toBeNull();
    expect(incomingScanRange(5000, null)).toEqual({ from: 5000 - 1200 + 1, to: 5000 });
    expect(incomingScanRange(5000, 4998)).toEqual({ from: 4999, to: 5000 });
    expect(incomingScanRange(5000, 5000)).toBeNull();
  });
});
