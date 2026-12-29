import { describeTxError, errorInterface, waitForAllowance, waitForReceipt } from '../evm';
import { RpcError } from '../rpc';
import type { RpcClient } from '../rpc';

describe('describeTxError', () => {
  it('maps common router revert reasons to actionable messages', () => {
    const data = errorInterface.encodeErrorResult('Error', ['INSUFFICIENT_OUTPUT_AMOUNT']);
    const err = new RpcError('execution reverted', 3, data);
    expect(describeTxError(err)).toMatch(/slippage tolerance/i);

    expect(describeTxError(new RpcError('execution reverted: EXPIRED', 3))).toMatch(/deadline expired/i);
    expect(describeTxError(new RpcError('execution reverted: K', 3))).toMatch(/fee-on-transfer/i);
    expect(describeTxError(new RpcError('execution reverted: TransferHelper: TRANSFER_FROM_FAILED', 3))).toMatch(
      /balance and allowance/i,
    );
    expect(describeTxError(new RpcError('execution reverted: TRANSFER_FAILED', 3))).toMatch(
      /fee-on-transfer mode/,
    );
  });

  it('keeps unknown custom revert reasons readable', () => {
    const data = errorInterface.encodeErrorResult('Error', ['CustomPoolPaused']);
    expect(describeTxError(new RpcError('execution reverted', 3, data))).toBe('Reverted: CustomPoolPaused');
    expect(describeTxError(new RpcError('execution reverted', 3))).toBe('Transaction reverted by the contract');
  });

  it('preserves fee and nonce hints', () => {
    expect(describeTxError(new Error('insufficient funds for gas * price + value'))).toMatch(/Insufficient BNB/);
    expect(describeTxError(new RpcError('nonce too low', -32000))).toMatch(/nonce is out of date/i);
    expect(describeTxError(new Error('gas required exceeds allowance or always failing transaction'))).toMatch(
      /ran out of gas or would revert/i,
    );
    expect(describeTxError(new Error('txpool is full'))).toMatch(/transaction pool is full/i);
    expect(describeTxError(new Error('transaction underpriced'))).toMatch(/rejected as too low/i);
  });
});

describe('waitForAllowance', () => {
  function allowanceRpc(responses: Array<bigint | Error>): { rpc: RpcClient; calls: () => number } {
    let calls = 0;
    const rpc = {
      async call(_method: string, _params: unknown[]) {
        const next = responses[Math.min(calls, responses.length - 1)];
        calls += 1;
        if (next instanceof Error) {
          throw next;
        }
        return '0x' + next.toString(16);
      },
    } as unknown as RpcClient;
    return { rpc, calls: () => calls };
  }

  it('returns true immediately when no allowance is needed', async () => {
    const { rpc, calls } = allowanceRpc([0n]);
    await expect(waitForAllowance(rpc, '0x0000000000000000000000000000000000000001', '0x0000000000000000000000000000000000000002', '0x0000000000000000000000000000000000000003', 0n)).resolves.toBe(true);
    expect(calls()).toBe(0);
  });

  it('polls through lagging reads and transient RPC errors until the allowance appears', async () => {
    const { rpc, calls } = allowanceRpc([0n, new Error('missing trie node'), 123n]);
    await expect(
      waitForAllowance(rpc, '0x0000000000000000000000000000000000000001', '0x0000000000000000000000000000000000000002', '0x0000000000000000000000000000000000000003', 123n, {
        timeoutMs: 500,
        pollMs: 1,
      }),
    ).resolves.toBe(true);
    expect(calls()).toBe(3);
  });

  it('returns false when the allowance never becomes visible before timeout', async () => {
    const { rpc, calls } = allowanceRpc([0n]);
    await expect(
      waitForAllowance(rpc, '0x0000000000000000000000000000000000000001', '0x0000000000000000000000000000000000000002', '0x0000000000000000000000000000000000000003', 10n, {
        timeoutMs: 20,
        pollMs: 1,
      }),
    ).resolves.toBe(false);
    expect(calls()).toBeGreaterThanOrEqual(1);
  });

  it('queries every endpoint and succeeds when a lagging preferred node reports zero', async () => {
    const encode = (value: bigint) =>
      '0x' + value.toString(16).padStart(64, '0');
    let polls = 0;
    const rpc = {
      async callAll() {
        polls += 1;
        return [
          { url: 'https://stale.test', result: encode(0n) },
          { url: 'https://broken.test', error: new Error('rate limited') },
          { url: 'https://fresh.test', result: encode(500n) },
        ];
      },
    } as unknown as RpcClient;
    await expect(
      waitForAllowance(
        rpc,
        '0x0000000000000000000000000000000000000001',
        '0x0000000000000000000000000000000000000002',
        '0x0000000000000000000000000000000000000003',
        123n,
        { timeoutMs: 500, pollMs: 1 },
      ),
    ).resolves.toBe(true);
    expect(polls).toBe(1);
  });
});

describe('waitForReceipt', () => {
  const receipt = {
    status: '0x1',
    blockNumber: '0x10',
    gasUsed: '0x5208',
    effectiveGasPrice: '0x3b9aca00',
  };

  it('returns a receipt reported by any endpoint even if another endpoint lags or fails', async () => {
    const calls: string[] = [];
    const rpc = {
      async callAll(method: string) {
        calls.push(method);
        return [
          { url: 'https://lagging.test', result: null },
          { url: 'https://broken.test', error: new Error('rate limited') },
          { url: 'https://fresh.test', result: receipt },
        ];
      },
    } as unknown as RpcClient;
    const res = await waitForReceipt(rpc, '0xabc', { timeoutMs: 200, pollMs: 1 });
    expect(calls).toEqual(['eth_getTransactionReceipt']);
    expect(res).toEqual({
      status: 'confirmed',
      blockNumber: 16,
      gasUsed: 21000n,
      effectiveGasPrice: 1_000_000_000n,
      fee: 21000n * 1_000_000_000n,
    });
  });

  it('returns null after timeout when no endpoint has the receipt', async () => {
    let calls = 0;
    const rpc = {
      async callAll() {
        calls += 1;
        return [
          { url: 'https://a.test', result: null },
          { url: 'https://b.test', result: null },
        ];
      },
    } as unknown as RpcClient;
    await expect(waitForReceipt(rpc, '0xabc', { timeoutMs: 20, pollMs: 1 })).resolves.toBeNull();
    expect(calls).toBeGreaterThanOrEqual(1);
  });
});
