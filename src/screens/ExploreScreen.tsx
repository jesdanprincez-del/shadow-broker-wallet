import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { isAddress } from 'ethers';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../state/ThemeProvider';
import { useChainData } from '../state/ChainDataContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, Header, Note, Pill, SectionTitle, Spinner } from '../components/ui';
import { Icon, type IconName } from '../components/Icon';
import { NetworkBadge } from '../components/NetworkBadge';
import { fonts, radius } from '../theme';
import { dexesForChain } from '../core/dexes';
import {
  DAPP_CATEGORIES,
  dappsForChain,
  isValidExternalUrl,
  type DappCategory,
} from '../core/dapps';
import { discoverOnChainPools, poolLiquidityUsd, type OnChainPool } from '../core/pools';
import { LOW_LIQUIDITY_USD } from '../core/poolPrices';
import {
  fetchDexScreenerPools,
  fetchGeckoTerminalPools,
  type ExternalPool,
} from '../core/externalPools';
import { getRpc, isNetworkError } from '../core/rpc';
import { formatTokenAmount } from '../core/precision';
import { keyOf } from '../core/tokens';
import { shortAddress } from '../core/validation';

type ExploreTab = 'dapps' | 'pools' | 'swap';

const TABS: Array<{ id: ExploreTab; label: string; icon: IconName }> = [
  { id: 'dapps', label: 'DApps', icon: 'globe' },
  { id: 'pools', label: 'Pools', icon: 'coins' },
  { id: 'swap', label: 'Swap sources', icon: 'swap' },
];

function openExternal(url: string): void {
  if (!isValidExternalUrl(url)) {
    return;
  }
  Linking.openURL(url).catch(() => undefined);
}

export function ExploreScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const data = useChainData();
  const nav = useNavigation();
  const { showToast } = useToast();
  const chain = data.chain;

  const [tab, setTab] = useState<ExploreTab>('dapps');
  const [category, setCategory] = useState<DappCategory | 'all'>('all');

  const dexes = useMemo(() => dexesForChain(chain.chainId), [chain.chainId]);
  const dapps = useMemo(() => {
    const list = dappsForChain(chain.chainId);
    return category === 'all' ? list : list.filter(d => d.category === category);
  }, [chain.chainId, category]);

  /* ── On-chain pools ─────────────────────────────────────────────── */
  const [pools, setPools] = useState<OnChainPool[]>([]);
  const [poolsLoading, setPoolsLoading] = useState(false);
  const [poolsError, setPoolsError] = useState<string | null>(null);
  const poolsSeq = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const tokenSig = useMemo(() => data.tokens.map(t => keyOf(t)).join('|'), [data.tokens]);

  const loadOnChainPools = useCallback(async () => {
    const seq = ++poolsSeq.current;
    setPoolsLoading(true);
    setPoolsError(null);
    try {
      const found = await discoverOnChainPools({
        rpc: getRpc(chain.chainId),
        chain,
        tokens: data.tokens,
      });
      if (seq !== poolsSeq.current || !mountedRef.current) {
        return;
      }
      setPools(found);
    } catch (e) {
      if (seq !== poolsSeq.current || !mountedRef.current) {
        return;
      }
      setPoolsError(
        isNetworkError(e)
          ? 'Unable to reach BNB Smart Chain RPC endpoints to scan pools.'
          : (e as Error)?.message || 'Pool discovery failed',
      );
    } finally {
      if (seq === poolsSeq.current && mountedRef.current) {
        setPoolsLoading(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chain.chainId, tokenSig]);

  useEffect(() => {
    setPools([]);
    setPoolsError(null);
    if (tab === 'pools') {
      void loadOnChainPools();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, chain.chainId, tokenSig]);

  const sortedPools = useMemo(() => {
    return [...pools].sort((a, b) => {
      const la = poolLiquidityUsd(a, data.pricesUsd) ?? 0;
      const lb = poolLiquidityUsd(b, data.pricesUsd) ?? 0;
      return lb - la;
    });
  }, [pools, data.pricesUsd]);

  /* ── Optional third-party pools ─────────────────────────────────── */
  const [external, setExternal] = useState<ExternalPool[]>([]);
  const [externalLoading, setExternalLoading] = useState(false);
  const [externalError, setExternalError] = useState<string | null>(null);
  const [externalLoaded, setExternalLoaded] = useState(false);

  const loadExternalPools = async () => {
    if (chain.isTestnet) {
      return;
    }
    setExternalLoading(true);
    setExternalError(null);
    const tokenAddresses = data.tokens
      .filter(t => !t.native && isAddress(t.address))
      .map(t => t.address)
      .slice(0, 30);
    const [gecko, dex] = await Promise.allSettled([
      fetchGeckoTerminalPools(),
      fetchDexScreenerPools(tokenAddresses),
    ]);
    if (!mountedRef.current) {
      return;
    }
    const merged: ExternalPool[] = [];
    const seen = new Set<string>();
    const add = (list: ExternalPool[]) => {
      for (const pool of list) {
        const key = pool.id;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(pool);
        }
      }
    };
    const errors: string[] = [];
    if (gecko.status === 'fulfilled') {
      add(gecko.value);
    } else {
      errors.push(`GeckoTerminal: ${(gecko.reason as Error)?.message || 'unavailable'}`);
    }
    if (dex.status === 'fulfilled') {
      add(dex.value);
    } else {
      errors.push(`DexScreener: ${(dex.reason as Error)?.message || 'unavailable'}`);
    }
    merged.sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0));
    setExternal(merged.slice(0, 60));
    setExternalError(errors.length && !merged.length ? errors.join(' · ') : errors.length ? `${errors.join(' · ')} (showing available source)` : null);
    setExternalLoaded(true);
    setExternalLoading(false);
  };

  const categoryLabel = (id: DappCategory) => DAPP_CATEGORIES.find(c => c.id === id)?.label ?? id;

  const renderDapps = () => (
    <>
      <Note tone="warning" icon="shield">
        These dApps open in your device browser as external websites. SHADOWLYNX does not connect to them, inject a wallet, or sign anything they request. Always check the URL and contracts before connecting a wallet elsewhere.
      </Note>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 14, paddingRight: 6 }}>
        {DAPP_CATEGORIES.map(cat => {
          const active = category === cat.id;
          return (
            <Pressable
              key={cat.id}
              onPress={() => setCategory(cat.id)}
              testID={`dapp-category-${cat.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[
                styles.chip,
                { backgroundColor: active ? colors.accentSoft : colors.surface, borderColor: active ? colors.accent : colors.border },
              ]}
            >
              <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: active ? colors.accent : colors.textSecondary }}>
                {cat.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={{ marginTop: 14, gap: 10 }}>
        {dapps.map(dapp => (
          <Card key={dapp.id} style={{ borderColor: colors.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={[styles.dappIcon, { backgroundColor: colors.accentSoft }]}>
                <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.accent }}>
                  {dapp.name.slice(0, 1).toUpperCase()}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.text }}>{dapp.name}</Text>
                  <Pill label={categoryLabel(dapp.category).toUpperCase()} tone="neutral" />
                  {dapp.inAppSwap ? <Pill label="IN-APP SWAP" tone="success" /> : null}
                </View>
              </View>
            </View>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textSecondary, marginTop: 9, lineHeight: 18.5 }}>
              {dapp.description}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              <Button
                title="Open website"
                icon="external"
                size="sm"
                variant="secondary"
                onPress={() => {
                  if (isValidExternalUrl(dapp.url)) {
                    openExternal(dapp.url);
                  } else {
                    showToast('Blocked unsafe external URL', 'danger');
                  }
                }}
                style={{ flex: 1 }}
                testID={`dapp-open-${dapp.id}`}
              />
              {dapp.inAppSwap ? (
                <Button
                  title="Swap in app"
                  icon="swap"
                  size="sm"
                  onPress={() => nav.openSwap(null)}
                  style={{ flex: 1 }}
                  testID={`dapp-swap-${dapp.id}`}
                />
              ) : null}
            </View>
          </Card>
        ))}
      </View>
    </>
  );

  const renderPools = () => (
    <>
      <SectionTitle
        title={`On-chain pools · ${chain.isTestnet ? 'Testnet' : 'Mainnet'}`}
        style={{ marginTop: 16 }}
        right={
          <Pressable onPress={() => void loadOnChainPools()} disabled={poolsLoading} hitSlop={8} accessibilityRole="button" accessibilityLabel="Refresh on-chain pools">
            <Icon name="refresh" size={17} color={poolsLoading ? colors.textMuted : colors.accent} />
          </Pressable>
        }
      />
      <Note tone="info" icon="info">
        Every token/WBNB/stable pair with non-zero reserves on the verified DEX factories is listed, no matter how little liquidity it holds. A tiny pool can be created by anyone and its ratio is not a reliable market price.
      </Note>

      {poolsLoading ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 20, justifyContent: 'center' }}>
          <Spinner size="small" color={colors.accent} />
          <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary }}>Scanning verified factories for pools…</Text>
        </View>
      ) : poolsError ? (
        <View style={{ marginTop: 12 }}>
          <Note tone="danger" icon="warning">{poolsError}</Note>
        </View>
      ) : sortedPools.length === 0 ? (
        <View style={{ paddingVertical: 20, alignItems: 'center' }}>
          <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.textSecondary }}>No pools found for your tracked tokens</Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 4, textAlign: 'center' }}>
            Pools are searched for every token in your asset list against WBNB and stablecoins on {dexes.length} verified DEXs.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10, marginTop: 12 }}>
          {sortedPools.slice(0, 40).map(pool => {
            const liquidity = poolLiquidityUsd(pool, data.pricesUsd);
            const low = liquidity != null && liquidity < LOW_LIQUIDITY_USD;
            return (
              <Card key={pool.id} testID={`pool-${pool.pairAddress}`}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text }}>
                    {pool.token0.symbol} / {pool.token1.symbol}
                  </Text>
                  <Pill label={pool.dexName.toUpperCase()} tone="info" />
                  {low ? <Pill label="LOW LIQUIDITY" tone="warning" icon="warning" /> : null}
                </View>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 5 }}>
                  Reserves: {formatTokenAmount(pool.reserve0, pool.token0.decimals, Math.min(pool.token0.decimals, 6))} {pool.token0.symbol} ·{' '}
                  {formatTokenAmount(pool.reserve1, pool.token1.decimals, Math.min(pool.token1.decimals, 6))} {pool.token1.symbol}
                </Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 3 }}>
                  Pool ratio: 1 {pool.token0.symbol} = {pool.price0In1 != null ? pool.price0In1.toPrecision(6) : '—'} {pool.token1.symbol}
                  {liquidity != null ? ` · ≈ $${liquidity.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : ''}
                </Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 3 }} selectable>
                  Pair {shortAddress(pool.pairAddress, 8)} · factory {shortAddress(pool.factory, 6)}
                </Text>
              </Card>
            );
          })}
          {sortedPools.length > 40 ? (
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, textAlign: 'center' }}>
              Showing 40 deepest of {sortedPools.length} pools with non-zero reserves.
            </Text>
          ) : null}
        </View>
      )}

      <SectionTitle title="Third-party pool feeds" style={{ marginTop: 24 }} />
      <Note tone="neutral" icon="globe">
        Optional. Loading these feeds contacts GeckoTerminal and DexScreener directly, which reveals your device IP address to them. Data is third-party and may be incomplete, delayed or wrong; it is never used to build transactions.
      </Note>
      {chain.isTestnet ? (
        <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 12 }}>
          Third-party pool feeds support BSC mainnet only. Switch to mainnet to use them.
        </Text>
      ) : (
        <>
          <Button
            title={externalLoading ? 'Loading external feeds…' : externalLoaded ? 'Refresh third-party pools' : 'Load third-party pools'}
            icon="globe"
            variant="secondary"
            loading={externalLoading}
            onPress={() => void loadExternalPools()}
            style={{ marginTop: 12 }}
            testID="load-external-pools"
          />
          {externalError ? (
            <View style={{ marginTop: 10 }}>
              <Note tone="warning" icon="warning">{externalError}</Note>
            </View>
          ) : null}
          {externalLoaded ? (
            <View style={{ gap: 10, marginTop: 12 }}>
              {external.length === 0 ? (
                <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted }}>
                  No external pools returned. The public feeds may be rate-limiting or unreachable; on-chain pools above still work.
                </Text>
              ) : (
                external.map(pool => (
                  <Card key={pool.id}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text }}>{pool.name}</Text>
                      <Pill label={pool.sourceName.toUpperCase()} tone="neutral" />
                      <Pill label={pool.dexName.toUpperCase()} tone="info" />
                    </View>
                    <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 5 }}>
                      {pool.priceUsd != null ? `Base price ≈ $${pool.priceUsd.toLocaleString(undefined, { maximumFractionDigits: 8 })} · ` : ''}
                      {pool.reserveUsd != null ? `Liquidity ≈ $${pool.reserveUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : 'Liquidity n/a'}
                      {pool.volume24hUsd != null ? ` · 24h vol ≈ $${pool.volume24hUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : ''}
                    </Text>
                    <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 3 }} selectable>
                      Pair {shortAddress(pool.address, 8)}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                      <Button
                        title={pool.source === 'geckoterminal' ? 'GeckoTerminal' : 'DexScreener'}
                        icon="external"
                        size="sm"
                        variant="secondary"
                        onPress={() => openExternal(pool.pairUrl)}
                        style={{ flex: 1 }}
                      />
                      <Button
                        title="Explorer"
                        icon="external"
                        size="sm"
                        variant="ghost"
                        onPress={() => openExternal(pool.explorerUrl)}
                        style={{ flex: 1 }}
                      />
                    </View>
                  </Card>
                ))
              )}
            </View>
          ) : null}
        </>
      )}
    </>
  );

  const renderSwapSources = () => (
    <>
      <Note tone="info" icon="shieldCheck">
        In-app swaps quote direct pairs and 2-hop routes (through WBNB{chain.chainId === 56 ? ', USDT and USDC' : ''}) on every verified {chain.shortName} source below and compare output across all of them, with no minimum-liquidity cutoff (price-impact guards still apply). Each router&apos;s factory() and WETH() are checked on-chain before it can quote or receive an approval, and the selected route is locked for approval and execution.
      </Note>

      <View style={{ gap: 10, marginTop: 14 }}>
        {dexes.map(dex => (
          <Card key={dex.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.text }}>{dex.name}</Text>
              <Pill label={`${dex.feeBps / 100}% FEE`} tone="gold" />
              {dex.id === 'pancakeswap-v2' ? <Pill label="DEFAULT" tone="info" /> : null}
            </View>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 6 }} selectable>
              Router {shortAddress(dex.router, 8)}
            </Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2 }} selectable>
              Factory {shortAddress(dex.factory, 8)}
            </Text>
            <Button
              title={`Swap via ${dex.name}`}
              icon="swap"
              size="sm"
              variant="secondary"
              onPress={() => nav.openSwap(null)}
              style={{ marginTop: 10 }}
              testID={`explore-swap-${dex.id}`}
            />
          </Card>
        ))}
      </View>

      <SectionTitle title="Sandbox swap lab" style={{ marginTop: 24 }} />
      <Card style={{ borderColor: colors.warning }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.text }}>Custom-output simulator</Text>
          <Pill label="SIMULATED" tone="warning" icon="warning" />
        </View>
        <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textSecondary, marginTop: 8, lineHeight: 18.5 }}>
          A local-only lab where you can define any token labels and choose an exact custom output amount, with no liquidity or balance checks. It never calls the chain, never signs, never moves funds, and invents no market value — every number is a simulation.
        </Text>
        <Button
          title="Open Sandbox Swap Lab"
          icon="grid"
          size="md"
          variant="secondary"
          onPress={() => nav.push('sandbox')}
          style={{ marginTop: 12 }}
          testID="open-sandbox"
        />
      </Card>
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 10, paddingHorizontal: 20, paddingBottom: 36 }}
        showsVerticalScrollIndicator={false}
      >
        <Header title="Explore" subtitle={`${chain.shortName} · dApps, pools & swap sources`} right={<NetworkBadge />} />

        <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
          {TABS.map(t => {
            const active = tab === t.id;
            return (
              <Pressable
                key={t.id}
                onPress={() => setTab(t.id)}
                testID={`explore-tab-${t.id}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[
                  styles.tabBtn,
                  { backgroundColor: active ? colors.accentSoft : colors.surface, borderColor: active ? colors.accent : colors.border },
                ]}
              >
                <Icon name={t.icon} size={15} color={active ? colors.accent : colors.textSecondary} />
                <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: active ? colors.accent : colors.textSecondary }} numberOfLines={1}>
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ marginTop: 14 }}>
          {tab === 'dapps' ? renderDapps() : tab === 'pools' ? renderPools() : renderSwapSources()}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  dappIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
