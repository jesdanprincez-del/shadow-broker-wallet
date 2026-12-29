import { Interface } from 'ethers';
import type { RpcClient } from '../rpc';
import { MAINNET } from '../chains';
import { dexesForChain } from '../dexes';
import { factoryInterface } from '../swap';
import { discoverOnChainPools, poolLiquidityUsd } from '../pools';
import type { Token } from '../tokens';

const ZERO = '0x0000000000000000000000000000000000000000';
const TOKEN: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'TKN',
  name: 'Test Token',
  decimals: 18,
  color: '#fff',
  curated: false,
};
const USDT_ADDR = '0x55d398326f99059fF775485246999027B3197955';
const WBNB_ADDR = MAINNET.pancake.wbnb;
const poolInterface = new Interface([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
]);

function fakeRpc(pairs: Array<{ factory: string; a: string; b: string; pair: string; token0: string; token1: string; r0: bigint; r1: bigint }>): RpcClient {
  const pairMap = new Map(pairs.map(p => [p.pair.toLowerCase(), p]));
  const byFactory = new Map(pairs.map(p => [`${p.factory.toLowerCase()}:${[p.a.toLowerCase(), p.b.toLowerCase()].sort().join(':')}`, p]));
  return {
    async batch(calls: any[]) {
      return calls.map(call => {
        const to = String(call.params[0].to).toLowerCase();
        const data = String(call.params[0].data);
        const selector = data.slice(0, 10);
        if (pairMap.has(to)) {
          const p = pairMap.get(to)!;
          if (selector === poolInterface.getFunction('token0')!.selector) {
            return { result: poolInterface.encodeFunctionResult('token0', [p.token0]) };
          }
          if (selector === poolInterface.getFunction('token1')!.selector) {
            return { result: poolInterface.encodeFunctionResult('token1', [p.token1]) };
          }
          return { result: poolInterface.encodeFunctionResult('getReserves', [p.r0, p.r1, 0]) };
        }
        if (selector === factoryInterface.getFunction('getPair')!.selector) {
          const [a, b] = factoryInterface.decodeFunctionData('getPair', data);
          const pool = byFactory.get(`${to}:${[String(a).toLowerCase(), String(b).toLowerCase()].sort().join(':')}`);
          return { result: factoryInterface.encodeFunctionResult('getPair', [pool?.pair ?? ZERO]) };
        }
        return { error: { message: 'unexpected' } };
      });
    },
  } as unknown as RpcClient;
}

describe('discoverOnChainPools', () => {
  it('discovers a pool with tiny reserves across a verified factory', async () => {
    const pair = '0x00000000000000000000000000000000000000aa';
    const rpc = fakeRpc([
      {
        factory: dexesForChain(56)[0].factory,
        a: TOKEN.address,
        b: WBNB_ADDR,
        pair,
        token0: WBNB_ADDR,
        token1: TOKEN.address,
        r0: 10n ** 12n,
        r1: 10n ** 18n,
      },
    ]);
    const pools = await discoverOnChainPools({ rpc, chain: MAINNET, tokens: [TOKEN] });
    expect(pools).toHaveLength(1);
    expect(pools[0]).toMatchObject({
      dexId: 'pancakeswap-v2',
      pairAddress: pair.toUpperCase().replace('0X', '0x'),
      reserve0: 10n ** 12n,
      reserve1: 10n ** 18n,
      token0: expect.objectContaining({ symbol: 'WBNB' }),
      token1: expect.objectContaining({ symbol: 'TKN' }),
    });
    expect(pools[0].price1In0).toBeCloseTo(1e-6, 12);
    expect(pools[0].price0In1).toBeCloseTo(1e6, 3);
  });

  it('skips zero-reserve pools and values liquidity when prices are known', async () => {
    const pair = '0x00000000000000000000000000000000000000bb';
    const rpc = fakeRpc([
      {
        factory: dexesForChain(56)[0].factory,
        a: TOKEN.address,
        b: USDT_ADDR,
        pair,
        token0: TOKEN.address,
        token1: USDT_ADDR,
        r0: 2n * 10n ** 18n,
        r1: 500n * 10n ** 18n,
      },
    ]);
    const pools = await discoverOnChainPools({ rpc, chain: MAINNET, tokens: [TOKEN] });
    expect(pools).toHaveLength(1);
    const liquidity = poolLiquidityUsd(pools[0], {
      [`56:${TOKEN.address.toLowerCase()}`]: 250,
      [`56:${USDT_ADDR.toLowerCase()}`]: 1,
    });
    expect(liquidity).toBeCloseTo(1000, 6);
    expect(poolLiquidityUsd(pools[0], {})).toBeNull();

    const empty = await discoverOnChainPools({ rpc: fakeRpc([]), chain: MAINNET, tokens: [TOKEN] });
    expect(empty).toEqual([]);
  });
});
