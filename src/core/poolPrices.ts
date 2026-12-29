import { Interface, isAddress } from 'ethers';
import type { ChainConfig } from './chains';
import { dexesForChain, type DexConfig } from './dexes';
import { factoryInterface } from './swap';
import type { RpcClient, RpcCall } from './rpc';
import { keyOf, type Token } from './tokens';

/**
 * On-chain pool pricing fallback.
 *
 * When no public market price is available for a token, the wallet can derive
 * a USD price directly from BEP-20 pool reserves on verified BSC DEX factories.
 * There is deliberately NO minimum-liquidity cutoff: even a pool with 1 wei of
 * reserves yields a price when that is the only pool available.
 *
 * Pricing is a depth-first graph search rather than a direct-only lookup:
 * - tokens are matched against WBNB and stablecoin anchors (USDT, USDC, FDUSD,
 *   BUSD), plus well-known bridge tokens (CAKE, BTCB, ETH) and any tracked
 *   token that already has a public market price;
 * - a token with no direct anchor pool can be priced through another priced
 *   token (2-hop and deeper), and tokens priced this way become bridges for
 *   further tokens in later rounds.
 *
 * Every price produced here is labelled as on-chain, reports its route, and is
 * flagged when the pool is shallow, because tiny pools are trivial to
 * manipulate or create with a fake price.
 */

export const LOW_LIQUIDITY_USD = 1000;

export type AnchorSource = 'market' | 'stable-1usd' | 'onchain';

export interface OnChainPrice {
  priceUsd: number;
  dexId: string;
  dexName: string;
  poolAddress: string;
  anchorSymbol: string;
  anchorAddress: string;
  anchorSource: AnchorSource;
  /** Reserves in human units (not raw base units). */
  tokenReserve: number;
  anchorReserve: number;
  /** Both sides of the pool valued at the derived price, in USD. */
  liquidityUsd: number;
  /** True when the pool is worth less than LOW_LIQUIDITY_USD; such prices are easily manipulated. */
  lowLiquidity: boolean;
  /** Symbols along the pricing route, e.g. ['TKN', 'CAKE', 'WBNB']. */
  routeSymbols: string[];
  /** Number of pool hops used to derive the price (1 = direct pool). */
  hopCount: number;
}

export interface PriceInfo {
  source: 'market' | 'onchain';
  priceUsd: number;
  lowLiquidity?: boolean;
  dexName?: string;
  poolAddress?: string;
  poolLiquidityUsd?: number;
  anchorSymbol?: string;
  anchorSource?: AnchorSource;
  /** Symbols along the on-chain pricing route, when derived from pools. */
  routeSymbols?: string[];
  /** Number of pool hops for an on-chain price (1 = direct). */
  hopCount?: number;
}

const poolPairInterface = new Interface([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
]);

export const MAINNET_STABLE_ANCHORS: Array<{ address: string; symbol: string }> = [
  { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT' },
  { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', symbol: 'USDC' },
  { address: '0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409', symbol: 'FDUSD' },
  { address: '0xe9e7CEA3DedcA5984780Bafc599bD69ADd087D56', symbol: 'BUSD' },
];

/**
 * Well-known BSC bridge tokens used as intermediate pricing hubs even when the
 * user does not hold them. They are still only priced from verified pools.
 */
const MAINNET_BRIDGE_TOKENS: Array<{ address: string; symbol: string; name: string }> = [
  { address: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', symbol: 'CAKE', name: 'PancakeSwap Token' },
  { address: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', symbol: 'BTCB', name: 'BTCB Token' },
  { address: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8', symbol: 'ETH', name: 'Ethereum Token' },
];

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const MAX_BATCH = 200;
const MAX_TARGET_TOKENS = 80;
const MAX_HUBS = 12;
const MAX_ROUNDS = 3;
const MAX_RELAX_PASSES = 8;

/** Convert raw integer base units to a finite JS number without BigInt overflow. */
export function normalizeReserve(raw: bigint, decimals: number): number | null {
  if (raw < 0n || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    return null;
  }
  const text = raw.toString();
  if (text.length <= decimals) {
    // Keep full significant digits for tiny values (1 wei at 18+ decimals).
    const value = Number(`0.${'0'.repeat(decimals - text.length)}${text}`);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  const split = text.length - decimals;
  const value = Number(decimals > 0 ? `${text.slice(0, split)}.${text.slice(split)}` : text);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/** price of base token in quote-token units from reserves. */
export function poolPriceInQuote(
  baseReserveRaw: bigint,
  baseDecimals: number,
  quoteReserveRaw: bigint,
  quoteDecimals: number,
): { price: number; baseReserve: number; quoteReserve: number } | null {
  if (baseReserveRaw <= 0n || quoteReserveRaw <= 0n) {
    return null;
  }
  const baseReserve = normalizeReserve(baseReserveRaw, baseDecimals);
  const quoteReserve = normalizeReserve(quoteReserveRaw, quoteDecimals);
  if (baseReserve == null || quoteReserve == null || baseReserve <= 0 || quoteReserve <= 0) {
    return null;
  }
  const price = quoteReserve / baseReserve;
  if (!Number.isFinite(price) || price <= 0) {
    return null;
  }
  return { price, baseReserve, quoteReserve };
}

interface Node {
  token: Token;
  key: string;
}

interface PoolEdge {
  tokenA: Token;
  tokenB: Token;
  reserveA: bigint;
  reserveB: bigint;
  poolAddress: string;
  dex: DexConfig;
}

interface PricedNode {
  usd: number;
  /** How this node's own price was obtained. */
  source: AnchorSource;
  /** The terminal source at the end of the pricing route (market feed or $1 stable peg). */
  rootSource: AnchorSource;
  routeSymbols: string[];
}

interface PriceCandidate {
  token: Token;
  targetReserve: number;
  anchorReserve: number;
  anchorReserveUsd: number;
  priceUsd: number;
  liquidityUsd: number;
  anchorSource: AnchorSource;
  routeSymbols: string[];
  edge: PoolEdge;
  knownToken: Token;
}

async function batchAll(rpc: RpcClient, calls: RpcCall[]): Promise<Array<{ result?: any; error?: any }>> {
  const out: Array<{ result?: any; error?: any }> = [];
  for (let i = 0; i < calls.length; i += MAX_BATCH) {
    const chunk = calls.slice(i, i + MAX_BATCH);
    const results = await rpc.batch(chunk);
    out.push(...results);
  }
  return out;
}

function syntheticToken(chain: ChainConfig, address: string, symbol: string, name = symbol): Token {
  return {
    chainId: chain.chainId,
    address,
    symbol,
    name,
    decimals: 18,
    color: '#7C8DA6',
    curated: true,
  };
}

function buildAnchors(chain: ChainConfig, tokens: Token[]): Token[] {
  const anchors: Token[] = [];
  const seen = new Set<string>();
  const add = (token: Token) => {
    if (token.native || !isAddress(token.address)) {
      return;
    }
    const key = keyOf(token);
    if (seen.has(key.toLowerCase())) {
      return;
    }
    seen.add(key.toLowerCase());
    anchors.push(token);
  };

  const wbnb =
    tokens.find(t => !t.native && t.address.toLowerCase() === chain.pancake.wbnb.toLowerCase()) ??
    syntheticToken(chain, chain.pancake.wbnb, 'WBNB', 'Wrapped BNB');
  add(wbnb);

  if (chain.chainId === 56) {
    for (const stable of MAINNET_STABLE_ANCHORS) {
      const known = tokens.find(t => !t.native && t.address.toLowerCase() === stable.address.toLowerCase());
      add(known ?? syntheticToken(chain, stable.address, stable.symbol));
    }
  } else {
    for (const token of tokens) {
      // On testnet only explicit stablecoin symbols are used as $1 anchors; no fiat is shown there anyway.
      if (!token.native && /^(USDT|USDC|BUSD)$/i.test(token.symbol)) {
        add(token);
      }
    }
  }
  return anchors;
}

function isStableAnchor(chain: ChainConfig, token: Token): boolean {
  if (chain.chainId === 56) {
    return MAINNET_STABLE_ANCHORS.some(s => s.address.toLowerCase() === token.address.toLowerCase());
  }
  return /^(USDT|USDC|BUSD)$/i.test(token.symbol);
}

function externalUsdFor(
  chain: ChainConfig,
  token: Token,
  externalPrices: Record<string, number>,
): number | null {
  const direct = externalPrices[keyOf(token)];
  if (direct != null && Number.isFinite(direct) && direct > 0) {
    return direct;
  }
  if (token.address.toLowerCase() === chain.pancake.wbnb.toLowerCase()) {
    const native = externalPrices[`${chain.chainId}:native`];
    if (native != null && Number.isFinite(native) && native > 0) {
      return native;
    }
  }
  return null;
}

export interface OnChainPriceParams {
  rpc: RpcClient;
  chain: ChainConfig;
  tokens: Token[];
  /** Prices already known from public market feeds, keyed by tokenKey(). */
  externalPrices?: Record<string, number>;
  dexes?: DexConfig[];
}

/**
 * Derive USD prices for tokens that have no external market price, using
 * reserves from every verified DEX factory. Returns a map keyed by tokenKey().
 * Failures are per-pair; a network failure throws so callers can keep old data.
 */
export async function fetchOnChainPrices(params: OnChainPriceParams): Promise<Record<string, OnChainPrice>> {
  const { rpc, chain, tokens } = params;
  const externalPrices: Record<string, number> = {};
  for (const [key, price] of Object.entries(params.externalPrices ?? {})) {
    if (Number.isFinite(price) && price > 0) {
      externalPrices[key] = price;
    }
  }
  const dexes = params.dexes ?? dexesForChain(chain.chainId);
  if (!dexes.length) {
    return {};
  }
  const anchors = buildAnchors(chain, tokens);
  if (!anchors.length) {
    return {};
  }

  /* 0 — build the universe of tokens: tracked tokens, anchors, and bridge hubs. */
  const nodes = new Map<string, Node>();
  const addNode = (token: Token): Node | null => {
    if (token.native || !isAddress(token.address)) {
      return null;
    }
    const key = keyOf(token);
    const existing = nodes.get(key);
    if (existing) {
      return existing;
    }
    const node = { token, key };
    nodes.set(key, node);
    return node;
  };
  const userNodes: Node[] = [];
  for (const token of tokens) {
    const node = addNode(token);
    if (node && !token.native) {
      userNodes.push(node);
    }
  }
  const anchorNodes: Node[] = [];
  for (const anchor of anchors) {
    const node = addNode(anchor);
    if (node) {
      anchorNodes.push(node);
    }
  }
  const bridgeNodes: Node[] = [];
  if (chain.chainId === 56) {
    for (const bridge of MAINNET_BRIDGE_TOKENS) {
      const known = tokens.find(t => !t.native && t.address.toLowerCase() === bridge.address.toLowerCase());
      const node = addNode(known ?? syntheticToken(chain, bridge.address, bridge.symbol, bridge.name));
      if (node) {
        bridgeNodes.push(node);
      }
    }
  }

  const wbnbKey = `${chain.chainId}:${chain.pancake.wbnb.toLowerCase()}`;

  /* 1 — seed prices from public feeds and stablecoin $1 anchors. */
  const priced = new Map<string, PricedNode>();
  for (const node of nodes.values()) {
    const ext = externalUsdFor(chain, node.token, externalPrices);
    if (ext != null) {
      priced.set(node.key, {
        usd: ext,
        source: 'market',
        rootSource: 'market',
        routeSymbols: [node.token.symbol],
      });
    }
  }
  for (const anchor of anchorNodes) {
    if (!priced.has(anchor.key) && isStableAnchor(chain, anchor.token)) {
      priced.set(anchor.key, {
        usd: 1,
        source: 'stable-1usd',
        rootSource: 'stable-1usd',
        routeSymbols: [anchor.token.symbol],
      });
    }
  }

  /* emitted records are only for user-tracked tokens (plus WBNB to price native BNB). */
  const emitKeys = new Set<string>();
  for (const node of userNodes) {
    if (externalPrices[node.key] == null) {
      emitKeys.add(node.key);
    }
  }
  if (externalPrices[wbnbKey] == null && nodes.has(wbnbKey)) {
    emitKeys.add(wbnbKey);
  }

  const bridgeKeySet = new Set(bridgeNodes.map(n => n.key));
  const allTargets: Node[] = Array.from(nodes.values())
    .filter(node => !priced.has(node.key))
    .sort((a, b) => {
      const au = emitKeys.has(a.key) ? 0 : bridgeKeySet.has(a.key) ? 2 : 1;
      const bu = emitKeys.has(b.key) ? 0 : bridgeKeySet.has(b.key) ? 2 : 1;
      return au - bu;
    })
    .slice(0, MAX_TARGET_TOKENS);
  if (!allTargets.length) {
    return {};
  }
  const targetKeySet = new Set(allTargets.map(t => t.key));

  /* 2 — graph-based pool discovery and iterative relaxation. */
  const edges: PoolEdge[] = [];
  const seenPairs = new Set<string>();
  const records = new Map<string, OnChainPrice>();

  const discoverEdges = async (targets: Node[], hubs: Node[]): Promise<void> => {
    const queries: Array<{ target: Node; hub: Node; dex: DexConfig }> = [];
    const getPairCalls: RpcCall[] = [];
    for (const target of targets) {
      if (priced.has(target.key)) {
        continue;
      }
      for (const hub of hubs) {
        if (target.key === hub.key) {
          continue;
        }
        for (const dex of dexes) {
          const pairAddresses = [target.token.address.toLowerCase(), hub.token.address.toLowerCase()].sort();
          const dedupe = `${dex.factory.toLowerCase()}:${pairAddresses.join(':')}`;
          if (seenPairs.has(dedupe)) {
            continue;
          }
          seenPairs.add(dedupe);
          queries.push({ target, hub, dex });
          getPairCalls.push({
            method: 'eth_call',
            params: [
              {
                to: dex.factory,
                data: factoryInterface.encodeFunctionData('getPair', [target.token.address, hub.token.address]),
              },
              'latest',
            ],
          });
        }
      }
    }
    if (!getPairCalls.length) {
      return;
    }
    const pairResults = await batchAll(rpc, getPairCalls);
    const poolQueries: Array<{ query: { target: Node; hub: Node; dex: DexConfig }; poolAddress: string }> = [];
    pairResults.forEach((res, index) => {
      if (res?.error || typeof res?.result !== 'string') {
        return;
      }
      try {
        const [pairAddress] = factoryInterface.decodeFunctionResult('getPair', res.result);
        if (
          typeof pairAddress === 'string' &&
          isAddress(pairAddress) &&
          pairAddress.toLowerCase() !== ZERO_ADDRESS.toLowerCase()
        ) {
          poolQueries.push({ query: queries[index], poolAddress: pairAddress });
        }
      } catch {
        // ignore malformed response for this pair
      }
    });
    if (!poolQueries.length) {
      return;
    }

    const reserveCalls: RpcCall[] = [];
    for (const item of poolQueries) {
      reserveCalls.push(
        {
          method: 'eth_call',
          params: [{ to: item.poolAddress, data: poolPairInterface.encodeFunctionData('token0') }, 'latest'],
        },
        {
          method: 'eth_call',
          params: [{ to: item.poolAddress, data: poolPairInterface.encodeFunctionData('token1') }, 'latest'],
        },
        {
          method: 'eth_call',
          params: [{ to: item.poolAddress, data: poolPairInterface.encodeFunctionData('getReserves') }, 'latest'],
        },
      );
    }
    const reserveResults = await batchAll(rpc, reserveCalls);
    for (let i = 0; i < poolQueries.length; i++) {
      const t0 = reserveResults[i * 3];
      const t1 = reserveResults[i * 3 + 1];
      const rv = reserveResults[i * 3 + 2];
      if (t0?.error || t1?.error || rv?.error) {
        continue;
      }
      try {
        const [token0] = poolPairInterface.decodeFunctionResult('token0', t0.result);
        const [token1] = poolPairInterface.decodeFunctionResult('token1', t1.result);
        const reserves = poolPairInterface.decodeFunctionResult('getReserves', rv.result);
        const reserve0 = BigInt(reserves[0]);
        const reserve1 = BigInt(reserves[1]);
        if (reserve0 <= 0n || reserve1 <= 0n) {
          continue;
        }
        const { query, poolAddress } = poolQueries[i];
        const aAddr = query.target.token.address.toLowerCase();
        const bAddr = query.hub.token.address.toLowerCase();
        const token0Lower = String(token0).toLowerCase();
        const token1Lower = String(token1).toLowerCase();
        if (token0Lower === aAddr && token1Lower === bAddr) {
          edges.push({
            tokenA: query.target.token,
            tokenB: query.hub.token,
            reserveA: reserve0,
            reserveB: reserve1,
            poolAddress,
            dex: query.dex,
          });
        } else if (token0Lower === bAddr && token1Lower === aAddr) {
          edges.push({
            tokenA: query.target.token,
            tokenB: query.hub.token,
            reserveA: reserve1,
            reserveB: reserve0,
            poolAddress,
            dex: query.dex,
          });
        }
      } catch {
        // skip malformed pair data
      }
    }
  };

  const evaluateCandidate = (edge: PoolEdge, targetSide: 'A' | 'B', known: PricedNode): PriceCandidate | null => {
    const targetToken = targetSide === 'A' ? edge.tokenA : edge.tokenB;
    const knownToken = targetSide === 'A' ? edge.tokenB : edge.tokenA;
    const targetReserveRaw = targetSide === 'A' ? edge.reserveA : edge.reserveB;
    const knownReserveRaw = targetSide === 'A' ? edge.reserveB : edge.reserveA;
    const derived = poolPriceInQuote(
      targetReserveRaw,
      targetToken.decimals,
      knownReserveRaw,
      knownToken.decimals,
    );
    if (!derived) {
      return null;
    }
    const priceUsd = derived.price * known.usd;
    const anchorReserveUsd = derived.quoteReserve * known.usd;
    if (!Number.isFinite(priceUsd) || priceUsd <= 0 || !Number.isFinite(anchorReserveUsd) || anchorReserveUsd < 0) {
      return null;
    }
    const tokenSideUsd = derived.baseReserve * priceUsd;
    const liquidityUsd = tokenSideUsd + anchorReserveUsd;
    if (!Number.isFinite(liquidityUsd)) {
      return null;
    }
    return {
      token: targetToken,
      targetReserve: derived.baseReserve,
      anchorReserve: derived.quoteReserve,
      anchorReserveUsd,
      priceUsd,
      liquidityUsd,
      anchorSource: known.rootSource,
      routeSymbols: [targetToken.symbol, ...known.routeSymbols],
      edge,
      knownToken,
    };
  };

  const relaxPass = (newlyPriced: string[]): boolean => {
    const best = new Map<string, PriceCandidate>();
    for (const edge of edges) {
      for (const targetSide of ['A', 'B'] as const) {
        const targetToken = targetSide === 'A' ? edge.tokenA : edge.tokenB;
        const knownToken = targetSide === 'A' ? edge.tokenB : edge.tokenA;
        const targetKey = keyOf(targetToken);
        const knownKey = keyOf(knownToken);
        if (!targetKeySet.has(targetKey) || priced.has(targetKey)) {
          continue;
        }
        const known = priced.get(knownKey);
        if (!known) {
          continue;
        }
        const candidate = evaluateCandidate(edge, targetSide, known);
        if (!candidate) {
          continue;
        }
        const existing = best.get(targetKey);
        if (existing && candidate.anchorReserveUsd <= existing.anchorReserveUsd) {
          continue;
        }
        best.set(targetKey, candidate);
      }
    }
    if (!best.size) {
      return false;
    }
    for (const [targetKey, candidate] of best.entries()) {
      if (priced.has(targetKey)) {
        continue;
      }
      const targetNode = nodes.get(targetKey);
      if (!targetNode) {
        continue;
      }
      priced.set(targetKey, {
        usd: candidate.priceUsd,
        source: 'onchain',
        rootSource: candidate.anchorSource,
        routeSymbols: candidate.routeSymbols,
      });
      newlyPriced.push(targetKey);
      if (!emitKeys.has(targetKey)) {
        continue;
      }
      records.set(targetKey, {
        priceUsd: candidate.priceUsd,
        dexId: candidate.edge.dex.id,
        dexName: candidate.edge.dex.name,
        poolAddress: candidate.edge.poolAddress,
        anchorSymbol: candidate.knownToken.symbol,
        anchorAddress: candidate.knownToken.address,
        anchorSource: candidate.anchorSource,
        tokenReserve: candidate.targetReserve,
        anchorReserve: candidate.anchorReserve,
        liquidityUsd: candidate.liquidityUsd,
        lowLiquidity: candidate.liquidityUsd < LOW_LIQUIDITY_USD,
        routeSymbols: candidate.routeSymbols,
        hopCount: candidate.routeSymbols.length - 1,
      });
    }
    return true;
  };

  const buildInitialHubs = (): Node[] => {
    const hubs: Node[] = [];
    const seen = new Set<string>();
    const add = (node: Node) => {
      if (hubs.length >= MAX_HUBS || seen.has(node.key)) {
        return;
      }
      seen.add(node.key);
      hubs.push(node);
    };
    for (const node of anchorNodes) {
      add(node);
    }
    for (const node of bridgeNodes) {
      add(node);
    }
    for (const node of userNodes) {
      if (priced.get(node.key)?.source === 'market') {
        add(node);
      }
    }
    return hubs;
  };

  let hubs = buildInitialHubs();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const remainingTargets = allTargets.filter(t => !priced.has(t.key));
    if (!remainingTargets.length || !hubs.length) {
      break;
    }
    await discoverEdges(remainingTargets, hubs);
    const beforeSize = priced.size;
    const newlyPriced: string[] = [];
    for (let pass = 0; pass < MAX_RELAX_PASSES; pass++) {
      if (!relaxPass(newlyPriced)) {
        break;
      }
    }
    if (priced.size === beforeSize) {
      break;
    }
    const nextHubs: Node[] = [];
    const seenNext = new Set<string>();
    for (const key of newlyPriced) {
      const node = nodes.get(key);
      if (!node || seenNext.has(key)) {
        continue;
      }
      seenNext.add(key);
      nextHubs.push(node);
      if (nextHubs.length >= MAX_HUBS) {
        break;
      }
    }
    hubs = nextHubs;
  }

  const out: Record<string, OnChainPrice> = {};
  for (const key of emitKeys) {
    const record = records.get(key);
    if (record) {
      out[key] = record;
    }
  }
  return out;
}

/** Convert an on-chain price record into the label shown in the UI. */
export function priceInfoFromOnChain(record: OnChainPrice): PriceInfo {
  return {
    source: 'onchain',
    priceUsd: record.priceUsd,
    lowLiquidity: record.lowLiquidity,
    dexName: record.dexName,
    poolAddress: record.poolAddress,
    poolLiquidityUsd: record.liquidityUsd,
    anchorSymbol: record.anchorSymbol,
    anchorSource: record.anchorSource,
    routeSymbols: record.routeSymbols,
    hopCount: record.hopCount,
  };
}
