import {
  NetworkError,
  RPC_BATCH_CHUNK_SIZE,
  RpcClient,
  RpcError,
  getRpc,
  isNetworkError,
  resetRpcClients,
} from '../rpc';

interface MockRequest {
  url: string;
  body: any;
}

type Handler = (req: MockRequest) => any;

const originalFetch = global.fetch;

function installFetch(handler: Handler) {
  const mock = jest.fn(async (url: any, init: any) => {
    const body = JSON.parse(init.body);
    const payload = handler({ url: String(url), body });
    return {
      ok: true,
      status: 200,
      json: async () => payload,
    } as any;
  });
  (global as any).fetch = mock;
  return mock;
}

afterEach(() => {
  global.fetch = originalFetch;
  resetRpcClients();
});

describe('RpcClient', () => {
  it('verifies the chain ID per endpoint and fails over from a mismatched endpoint', async () => {
    const requests: MockRequest[] = [];
    const mock = installFetch(({ url, body }) => {
      requests.push({ url, body });
      if (url === 'https://a.test') {
        if (body.method === 'eth_chainId') {
          return { jsonrpc: '2.0', id: body.id, result: '0x1' }; // wrong chain (Ethereum)
        }
        return { jsonrpc: '2.0', id: body.id, result: '0xdead' };
      }
      if (body.method === 'eth_chainId') {
        return { jsonrpc: '2.0', id: body.id, result: '0x38' }; // 56
      }
      return { jsonrpc: '2.0', id: body.id, result: '0x10' };
    });

    const rpc = new RpcClient(56, ['https://a.test', 'https://b.test'], 2000);
    const block = await rpc.getBlockNumber();
    expect(block).toBe(16);
    expect(mock).toHaveBeenCalledTimes(3);
    expect(requests.map(r => `${r.url}:${r.body.method}`)).toEqual([
      'https://a.test:eth_chainId',
      'https://b.test:eth_chainId',
      'https://b.test:eth_blockNumber',
    ]);

    // The healthy endpoint is now preferred (cursor moved) and already verified.
    const block2 = await rpc.getBlockNumber();
    expect(block2).toBe(16);
    expect(mock).toHaveBeenCalledTimes(4);
    expect(requests[3]).toMatchObject({ url: 'https://b.test', body: { method: 'eth_blockNumber' } });
  });

  it('throws a NetworkError when every endpoint reports the wrong chain', async () => {
    installFetch(({ body }) => ({ jsonrpc: '2.0', id: body.id, result: '0x1' }));
    const rpc = new RpcClient(56, ['https://a.test', 'https://b.test'], 2000);
    await expect(rpc.getBlockNumber()).rejects.toBeInstanceOf(NetworkError);
    await expect(rpc.getBlockNumber()).rejects.toThrow(/Unable to reach BNB Smart Chain RPC endpoints/);
  });

  it('does not rotate on deterministic JSON-RPC errors (e.g. execution reverted)', async () => {
    const mock = installFetch(({ body }) => {
      if (body.method === 'eth_chainId') {
        return { jsonrpc: '2.0', id: body.id, result: '0x38' };
      }
      return {
        jsonrpc: '2.0',
        id: body.id,
        error: { code: 3, message: 'execution reverted: test reason', data: '0x08c379a0' },
      };
    });
    const rpc = new RpcClient(56, ['https://a.test', 'https://b.test'], 2000);
    await expect(rpc.call('eth_call', [{ to: '0x1' }, 'latest'])).rejects.toMatchObject({
      name: 'RpcError',
      code: 3,
      data: '0x08c379a0',
    });
    // Only a.test was contacted: chain check + eth_call. b.test was never tried.
    expect(mock).toHaveBeenCalledTimes(2);
    expect(mock.mock.calls.map(c => c[0])).toEqual(['https://a.test', 'https://a.test']);
  });

  it('rotates on retryable errors such as rate limiting', async () => {
    const mock = installFetch(({ url, body }) => {
      if (body.method === 'eth_chainId') {
        return { jsonrpc: '2.0', id: body.id, result: '0x61' }; // 97
      }
      if (url === 'https://a.test') {
        return { jsonrpc: '2.0', id: body.id, error: { code: -32005, message: 'rate limit exceeded' } };
      }
      return { jsonrpc: '2.0', id: body.id, result: '0x2a' };
    });
    const rpc = new RpcClient(97, ['https://a.test', 'https://b.test'], 2000);
    await expect(rpc.call('eth_gasPrice')).resolves.toBe('0x2a');
    // a: chain + rate-limited call, b: chain + success
    expect(mock).toHaveBeenCalledTimes(4);
  });

  it('handles JSON-RPC batches, including per-item errors', async () => {
    installFetch(({ url, body }) => {
      if (!Array.isArray(body)) {
        return { jsonrpc: '2.0', id: body.id, result: '0x38' };
      }
      if (url === 'https://a.test') {
        return { jsonrpc: '2.0', id: body[0].id, error: { code: -32000, message: 'temporarily unavailable' } };
      }
      return [
        { jsonrpc: '2.0', id: body[1].id, result: '0x2' },
        { jsonrpc: '2.0', id: body[0].id, result: '0x1' },
        { jsonrpc: '2.0', id: body[2].id, error: { code: 3, message: 'execution reverted' } },
      ];
    });
    const rpc = new RpcClient(56, ['https://a.test', 'https://b.test'], 2000);
    const results = await rpc.batch([
      { method: 'eth_blockNumber', params: [] },
      { method: 'eth_gasPrice', params: [] },
      { method: 'eth_call', params: [{ to: '0x1' }, 'latest'] },
    ]);
    expect(results[0]).toEqual({ result: '0x1' });
    expect(results[1]).toEqual({ result: '0x2' });
    expect(results[2].error).toBeInstanceOf(RpcError);
    expect(results[2].error?.message).toBe('execution reverted');
  });

  it('returns an empty array for an empty batch without network access', async () => {
    const mock = installFetch(() => ({}));
    const rpc = new RpcClient(56, ['https://a.test'], 2000);
    await expect(rpc.batch([])).resolves.toEqual([]);
    expect(mock).not.toHaveBeenCalled();
  });

  it('rotates to another endpoint when every item in a batch was rate-limited', async () => {
    const batchUrls: string[] = [];
    installFetch(({ url, body }) => {
      if (!Array.isArray(body)) {
        return { jsonrpc: '2.0', id: body.id, result: '0x38' };
      }
      batchUrls.push(url);
      if (url === 'https://a.test') {
        return body.map((item: any) => ({
          jsonrpc: '2.0',
          id: item.id,
          error: { code: 429, message: 'too many requests' },
        }));
      }
      return body.map((item: any) => ({ jsonrpc: '2.0', id: item.id, result: '0x1' }));
    });
    const rpc = new RpcClient(56, ['https://a.test', 'https://b.test'], 2000);
    const results = await rpc.batch([
      { method: 'eth_call', params: [] },
      { method: 'eth_call', params: [] },
    ]);
    expect(batchUrls).toEqual(['https://a.test', 'https://b.test']);
    expect(results).toEqual([{ result: '0x1' }, { result: '0x1' }]);
  });

  it('chunks large batches within the provider limit and preserves order', async () => {
    let batchRequests = 0;
    installFetch(({ body }) => {
      if (!Array.isArray(body)) {
        return { jsonrpc: '2.0', id: body.id, result: '0x38' };
      }
      batchRequests += 1;
      expect(body.length).toBeLessThanOrEqual(RPC_BATCH_CHUNK_SIZE);
      return body.map((item: any) => ({ jsonrpc: '2.0', id: item.id, result: String(item.id) }));
    });
    const rpc = new RpcClient(56, ['https://a.test'], 2000);
    const total = RPC_BATCH_CHUNK_SIZE * 2 + 1;
    const calls = Array.from({ length: total }, () => ({ method: 'eth_blockNumber', params: [] }));
    const results = await rpc.batch(calls);
    expect(batchRequests).toBe(3);
    expect(results).toHaveLength(total);
    expect(results.every(r => typeof r.result === 'string')).toBe(true);
  });

  it('queries every endpoint in parallel and returns per-endpoint results or errors', async () => {
    installFetch(({ url, body }) => {
      if (body.method === 'eth_chainId') {
        return { jsonrpc: '2.0', id: body.id, result: url === 'https://a.test' ? '0x1' : '0x38' };
      }
      if (url === 'https://b.test') {
        return { jsonrpc: '2.0', id: body.id, error: { code: 429, message: 'too many requests' } };
      }
      return { jsonrpc: '2.0', id: body.id, result: '0x2a' };
    });
    const rpc = new RpcClient(56, ['https://a.test', 'https://b.test', 'https://c.test'], 2000);
    const results = await rpc.callAll('eth_gasPrice');
    expect(results).toHaveLength(3);
    expect(results[0].error).toBeInstanceOf(NetworkError);
    expect(results[1].error).toBeInstanceOf(RpcError);
    expect(results[2].result).toBe('0x2a');
  });

  it('rejects an empty endpoint list', () => {
    expect(() => new RpcClient(56, [])).toThrow(/at least one endpoint/);
  });

  it('exposes cached clients per chain and error guards', () => {
    const a = getRpc(56);
    const b = getRpc(56);
    expect(a).toBe(b);
    expect(getRpc(97)).not.toBe(a);
    resetRpcClients();
    expect(getRpc(56)).not.toBe(a);

    expect(isNetworkError(new NetworkError('offline'))).toBe(true);
    expect(isNetworkError({ name: 'NetworkError' })).toBe(true);
    expect(isNetworkError(new RpcError('revert'))).toBe(false);
    expect(isNetworkError(new Error('x'))).toBe(false);
  });
});
