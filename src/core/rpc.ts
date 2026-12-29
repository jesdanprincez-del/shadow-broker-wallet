import { ChainId, getChain } from './chains';

export class RpcError extends Error {
  code?: number;
  data?: string;

  constructor(message: string, code?: number, data?: unknown) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
    if (typeof data === 'string') {
      this.data = data;
    } else if (data && typeof data === 'object' && typeof (data as any).data === 'string') {
      this.data = (data as any).data;
    }
  }
}

/** Network / transport failure after trying every endpoint. */
export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}

export function toHexQuantity(value: bigint | number): string {
  return '0x' + BigInt(value).toString(16);
}

export function hexToBigInt(hex: string | null | undefined): bigint {
  if (!hex || hex === '0x' || hex === '0x0') {
    return 0n;
  }
  return BigInt(hex);
}

export interface RpcCall {
  method: string;
  params: unknown[];
}

export interface BatchResult {
  result?: any;
  error?: RpcError;
}

/** Per-endpoint result returned by `callAll`. */
export interface EndpointCallResult {
  url: string;
  result?: any;
  error?: Error;
}

/** Keep JSON-RPC batches within common public-provider limits. */
export const RPC_BATCH_CHUNK_SIZE = 80;

const DEFAULT_TIMEOUT = 12000;

function isRetryableRpcError(err: RpcError): boolean {
  const msg = (err.message || '').toLowerCase();
  if (err.code === -32005 || err.code === 429) {
    return true;
  }
  return /rate limit|too many requests|limit exceeded|timed? ?out|temporarily|upstream|unavailable|busy|connection|try again|internal error/.test(
    msg,
  );
}

interface JsonRpcResponse {
  jsonrpc?: string;
  id?: number;
  result?: any;
  error?: { code?: number; message?: string; data?: unknown };
}

function toRpcError(error: JsonRpcResponse['error'], fallback: string): RpcError {
  const message = error?.message || fallback;
  return new RpcError(message, error?.code, error?.data);
}

/**
 * Minimal, dependency-free JSON-RPC client with endpoint failover, request
 * timeouts and per-endpoint chain-ID verification.
 */
export class RpcClient {
  private cursor = 0;
  private verified = new Map<string, ChainId>();
  private nextId = 1;

  constructor(
    public readonly chainId: ChainId,
    public readonly urls: string[],
    private readonly timeoutMs: number = DEFAULT_TIMEOUT,
  ) {
    if (!urls.length) {
      throw new Error('RpcClient requires at least one endpoint');
    }
  }

  private async post(url: string, body: unknown, timeoutMs: number): Promise<any> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal as any,
      });
    } catch (e) {
      const msg = (e as Error)?.name === 'AbortError' ? 'request timed out' : 'network request failed';
      throw new NetworkError(`${msg} (${url})`);
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      throw new NetworkError(`RPC HTTP ${response.status} (${url})`);
    }
    try {
      return await response.json();
    } catch {
      throw new NetworkError(`Invalid RPC response (${url})`);
    }
  }

  private async ensureChain(url: string): Promise<void> {
    if (this.verified.get(url) === this.chainId) {
      return;
    }
    const json: JsonRpcResponse = await this.post(
      url,
      { jsonrpc: '2.0', id: this.nextId++, method: 'eth_chainId', params: [] },
      this.timeoutMs,
    );
    if (json.error) {
      throw toRpcError(json.error, 'eth_chainId failed');
    }
    const reported = Number(parseInt(String(json.result), 16));
    if (reported !== this.chainId) {
      throw new NetworkError(
        `Endpoint ${url} is on chain ${reported}, expected ${this.chainId}`,
      );
    }
    this.verified.set(url, this.chainId);
  }

  async call(
    method: string,
    params: unknown[] = [],
    opts: { timeoutMs?: number; skipChainCheck?: boolean } = {},
  ): Promise<any> {
    const timeoutMs = opts.timeoutMs ?? this.timeoutMs;
    const count = this.urls.length;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < count; attempt++) {
      const index = (this.cursor + attempt) % count;
      const url = this.urls[index];

      // Send eth_chainId directly for verification without recursion.
      const verifyFirst = !opts.skipChainCheck && method !== 'eth_chainId';
      try {
        if (verifyFirst) {
          await this.ensureChain(url);
        }
        const json: JsonRpcResponse = await this.post(
          url,
          { jsonrpc: '2.0', id: this.nextId++, method, params },
          timeoutMs,
        );
        if (json.error) {
          throw toRpcError(json.error, `${method} failed`);
        }
        this.cursor = index;
        return json.result;
      } catch (e) {
        lastError = e as Error;
        if (e instanceof RpcError && !isRetryableRpcError(e)) {
          // Deterministic node response (e.g. revert, nonce error): do not rotate.
          throw e;
        }
      }
    }

    if (lastError instanceof RpcError) {
      throw lastError;
    }
    const chain = getChain(this.chainId);
    throw new NetworkError(
      `Unable to reach ${chain.name} RPC endpoints. Check your connection and try again.`,
    );
  }

  /** JSON-RPC batch request. Individual call failures are returned per item. */
  async batch(calls: RpcCall[]): Promise<BatchResult[]> {
    if (!calls.length) {
      return [];
    }
    const results: BatchResult[] = [];
    for (let start = 0; start < calls.length; start += RPC_BATCH_CHUNK_SIZE) {
      const chunk = calls.slice(start, start + RPC_BATCH_CHUNK_SIZE);
      results.push(...(await this.batchChunk(chunk)));
    }
    return results;
  }

  private async batchChunk(calls: RpcCall[]): Promise<BatchResult[]> {
    const count = this.urls.length;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < count; attempt++) {
      const index = (this.cursor + attempt) % count;
      const url = this.urls[index];
      try {
        await this.ensureChain(url);
        const baseId = this.nextId;
        this.nextId += calls.length;
        const payload = calls.map((c, i) => ({
          jsonrpc: '2.0',
          id: baseId + i,
          method: c.method,
          params: c.params,
        }));
        const json = await this.post(url, payload, this.timeoutMs);
        if (!Array.isArray(json)) {
          if (json?.error) {
            throw toRpcError(json.error, 'Batch request failed');
          }
          throw new NetworkError(`Unexpected batch response (${url})`);
        }
        const byId = new Map<number, JsonRpcResponse>();
        for (const item of json as JsonRpcResponse[]) {
          if (typeof item?.id === 'number') {
            byId.set(item.id, item);
          }
        }
        const mapped: BatchResult[] = calls.map((_, i) => {
          const item = byId.get(baseId + i);
          if (!item) {
            return { error: new RpcError('Missing batch response') };
          }
          if (item.error) {
            return { error: toRpcError(item.error, 'Batch item failed') };
          }
          return { result: item.result };
        });
        // If a provider rate-limited every call in the chunk, treat it like a
        // provider-level failure and rotate instead of accepting an empty quote.
        const firstError = mapped[0]?.error;
        if (
          mapped.length > 0 &&
          firstError &&
          mapped.every(item => item.error && isRetryableRpcError(item.error))
        ) {
          throw firstError;
        }
        this.cursor = index;
        return mapped;
      } catch (e) {
        lastError = e as Error;
        if (e instanceof RpcError && !isRetryableRpcError(e)) {
          throw e;
        }
      }
    }

    if (lastError instanceof RpcError) {
      throw lastError;
    }
    const chain = getChain(this.chainId);
    throw new NetworkError(
      `Unable to reach ${chain.name} RPC endpoints. Check your connection and try again.`,
    );
  }

  /**
   * Query every configured endpoint in parallel and return each result/error.
   * Used for reads that must not trust a single lagging node (allowance and
   * receipt polling after an approval or swap is broadcast).
   */
  async callAll(
    method: string,
    params: unknown[] = [],
    opts: { timeoutMs?: number } = {},
  ): Promise<EndpointCallResult[]> {
    const timeoutMs = opts.timeoutMs ?? this.timeoutMs;
    const baseId = this.nextId;
    this.nextId += this.urls.length;
    return Promise.all(
      this.urls.map(async (url, i) => {
        try {
          await this.ensureChain(url);
          const json: JsonRpcResponse = await this.post(
            url,
            { jsonrpc: '2.0', id: baseId + i, method, params },
            timeoutMs,
          );
          if (json?.error) {
            throw toRpcError(json.error, `${method} failed`);
          }
          return { url, result: json?.result };
        } catch (e) {
          return { url, error: e as Error };
        }
      }),
    );
  }

  async getBlockNumber(): Promise<number> {
    const hex = await this.call('eth_blockNumber', []);
    return Number(parseInt(hex, 16));
  }
}

const clients = new Map<ChainId, RpcClient>();

export function getRpc(chainId: ChainId): RpcClient {
  let client = clients.get(chainId);
  if (!client) {
    client = new RpcClient(chainId, getChain(chainId).rpcUrls);
    clients.set(chainId, client);
  }
  return client;
}

/** Test hook: clears cached clients. */
export function resetRpcClients(): void {
  clients.clear();
}

export function isNetworkError(e: unknown): boolean {
  return e instanceof NetworkError || (e as any)?.name === 'NetworkError';
}

export function isUserRejection(e: unknown): boolean {
  const msg = String((e as any)?.message || e || '').toLowerCase();
  return /cancel|denied|user_canceled|user canceled|negative button/.test(msg);
}
