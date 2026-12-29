import { describeTxError, errorInterface, waitForAllowance } from '../evm';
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
});
