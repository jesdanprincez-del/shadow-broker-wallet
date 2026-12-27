import React, { useMemo, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { useTheme } from '../state/ThemeProvider';
import { useWallet } from '../state/WalletContext';
import { useChainData } from '../state/ChainDataContext';
import { useActivity, type ActivityItem, type ActivityType } from '../state/ActivityContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import { Button, EmptyState, Header, Note } from '../components/ui';
import { Icon, IconName } from '../components/Icon';
import { NetworkBadge, TestnetRibbon } from '../components/NetworkBadge';
import { fonts, radius } from '../theme';
import { formatTokenAmount } from '../core/precision';
import { shortAddress, shortHash } from '../core/validation';
import { formatDateTime, formatTimeAgo } from '../core/format';
import { txExplorerUrl } from '../core/chains';

type Filter = 'all' | ActivityType;

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'send', label: 'Sends' },
  { key: 'swap', label: 'Swaps' },
  { key: 'approve', label: 'Approvals' },
];

function titleFor(item: ActivityItem): string {
  if (item.type === 'swap') {
    return `Swapped ${item.symbol} → ${item.toSymbol ?? 'token'}`;
  }
  if (item.type === 'approve') {
    return `Approved ${item.symbol} for PancakeSwap`;
  }
  return `Sent ${item.symbol}`;
}

function AmountBlock({ item, color }: { item: ActivityItem; color: string }) {
  const amount = formatTokenAmount(BigInt(item.amount), item.decimals, Math.min(item.decimals, 8));
  if (item.type === 'swap') {
    const out =
      item.toAmount != null && item.toDecimals != null
        ? formatTokenAmount(BigInt(item.toAmount), item.toDecimals, Math.min(item.toDecimals, 8))
        : null;
    return (
      <>
        <Text style={[styles.amount, { color }]} numberOfLines={1}>
          −{amount} {item.symbol}
        </Text>
        <Text style={[styles.amountSub, { color: item.status === 'failed' ? color : '#34D3A6' }]} numberOfLines={1}>
          {item.status === 'failed' ? 'not filled' : out ? `+${out} ${item.toSymbol}` : 'quoted output'}
        </Text>
      </>
    );
  }
  if (item.type === 'approve') {
    return (
      <>
        <Text style={[styles.amount, { color }]} numberOfLines={1}>
          {amount} {item.symbol}
        </Text>
        <Text style={[styles.amountSub, { color }]} numberOfLines={1}>
          allowance
        </Text>
      </>
    );
  }
  return (
    <Text style={[styles.amount, { color }]} numberOfLines={1}>
      −{amount} {item.symbol}
    </Text>
  );
}

export function ActivityScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const wallet = useWallet();
  const data = useChainData();
  const activity = useActivity();
  const nav = useNavigation();
  const { showToast } = useToast();

  const [filter, setFilter] = useState<Filter>('all');
  const [refreshing, setRefreshing] = useState(false);

  const account = wallet.activeAccount;
  const chain = data.chain;
  const all = useMemo(
    () => (account ? activity.activitiesFor(chain.chainId, account.address) : []),
    [activity, chain.chainId, account],
  );
  const items = useMemo(() => (filter === 'all' ? all : all.filter(i => i.type === filter)), [all, filter]);
  const pending = all.filter(i => i.status === 'pending').length;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([activity.refreshPending(chain.chainId), data.refresh()]);
    } finally {
      setRefreshing(false);
    }
  };

  const iconFor = (item: ActivityItem): { name: IconName; bg: string; fg: string } => {
    if (item.type === 'approve') {
      return { name: 'key', bg: colors.infoSoft, fg: colors.info };
    }
    if (item.type === 'swap') {
      return { name: 'swap', bg: colors.accentSoft, fg: colors.accent };
    }
    return { name: 'send', bg: colors.surfaceAlt, fg: colors.textSecondary };
  };

  const statusPill = (item: ActivityItem) => {
    if (item.status === 'confirmed') {
      return { label: 'Confirmed', color: colors.success, bg: colors.successSoft };
    }
    if (item.status === 'failed') {
      return { label: 'Failed', color: colors.danger, bg: colors.dangerSoft };
    }
    return { label: 'Pending', color: colors.warning, bg: colors.warningSoft };
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 10, paddingHorizontal: 20, paddingBottom: 36 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.surface} />
        }
      >
        <Header
          title="Activity"
          subtitle={`${account?.label ?? 'Account'} · ${chain.shortName}`}
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <NetworkBadge />
              <Pressable
                onPress={refresh}
                accessibilityRole="button"
                accessibilityLabel="Refresh activity"
                hitSlop={8}
                style={[styles.refreshBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Icon name="refresh" size={16} color={colors.textSecondary} />
              </Pressable>
            </View>
          }
        />
        <TestnetRibbon />

        <View style={styles.summaryRow}>
          <View>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted }}>
              {all.length} {all.length === 1 ? 'transaction' : 'transactions'} on this device
            </Text>
            {pending > 0 ? (
              <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.warning, marginTop: 2 }}>
                {pending} pending — checked automatically every few seconds
              </Text>
            ) : null}
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
          {FILTERS.map(f => {
            const active = filter === f.key;
            const count = f.key === 'all' ? all.length : all.filter(i => i.type === f.key).length;
            return (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                style={[
                  styles.filterChip,
                  { backgroundColor: active ? colors.accentSoft : colors.surface, borderColor: active ? colors.accent : colors.border },
                ]}
              >
                <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: active ? colors.accent : colors.textSecondary }}>
                  {f.label}
                </Text>
                <Text style={{ fontFamily: fonts.medium, fontSize: 11, color: active ? colors.accent : colors.textMuted }}>{count}</Text>
              </Pressable>
            );
          })}
        </View>

        {items.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <EmptyState
              icon="history"
              title={filter === 'all' ? 'No activity yet' : `No ${filter === 'swap' ? 'swaps' : filter === 'approve' ? 'approvals' : 'sends'} yet`}
              message={
                filter === 'all'
                  ? 'Transactions you send, approve or swap from this device will appear here with their live on-chain status.'
                  : 'Try another filter or make a transaction from this device.'
              }
              action={
                filter === 'all' ? (
                  <Button
                    title="Send or swap"
                    icon="swap"
                    size="md"
                    variant="secondary"
                    fullWidth={false}
                    onPress={() => nav.openSwap(null)}
                  />
                ) : undefined
              }
            />
          </View>
        ) : (
          items.map(item => {
            const ic = iconFor(item);
            const st = statusPill(item);
            const amountColor = item.status === 'failed' ? colors.textMuted : colors.text;
            return (
              <View key={item.id} style={[styles.item, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={[styles.itemIcon, { backgroundColor: ic.bg }]}>
                    <Icon name={ic.name} size={19} color={ic.fg} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text }} numberOfLines={1}>
                      {titleFor(item)}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 }}>
                      <View style={[styles.statusPill, { backgroundColor: st.bg }]}>
                        <Text style={{ fontFamily: fonts.bold, fontSize: 9.5, color: st.color, letterSpacing: 0.5 }}>{st.label.toUpperCase()}</Text>
                      </View>
                      <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted }}>
                        {formatTimeAgo(item.timestamp)}
                      </Text>
                    </View>
                  </View>
                  <View style={{ alignItems: 'flex-end', marginLeft: 8, maxWidth: 132 }}>
                    <AmountBlock item={item} color={amountColor} />
                  </View>
                </View>

                <View style={[styles.itemFooter, { borderTopColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted }} numberOfLines={1}>
                      {item.type === 'send' ? `To ${shortAddress(item.to, 5)}` : item.type === 'approve' ? 'Router allowance · exact amount' : `Account ${shortAddress(item.to, 4)}`}
                      {' · '}
                      {formatDateTime(item.timestamp)}
                    </Text>
                    <Text style={{ fontFamily: fonts.medium, fontSize: 11.5, color: colors.textSecondary, marginTop: 2 }} numberOfLines={1}>
                      {shortHash(item.hash, 8)}
                      {item.fee ? ` · fee ${formatTokenAmount(BigInt(item.fee), 18, 6)} ${chain.nativeSymbol}` : ''}
                      {item.note ? ` · ${item.note}` : ''}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => {
                      Clipboard.setString(item.hash);
                      showToast('Transaction hash copied', 'success');
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Copy transaction hash"
                    style={{ padding: 6 }}
                  >
                    <Icon name="copy" size={15} color={colors.textMuted} />
                  </Pressable>
                  <Pressable
                    onPress={() => Linking.openURL(txExplorerUrl(chain, item.hash)).catch(() => showToast('Could not open the browser', 'danger'))}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Open transaction in explorer"
                    style={{ padding: 6 }}
                  >
                    <Icon name="external" size={15} color={colors.accent} />
                  </Pressable>
                </View>
              </View>
            );
          })
        )}

        <View style={{ marginTop: 16 }}>
          <Note tone="neutral" icon="info">
            This activity list is a local journal stored only on this device, built from transactions signed here. Statuses and fees are refreshed from the blockchain. Incoming transfers are not listed automatically — check your balance or the explorer. Switching networks shows that network&apos;s own history.
          </Note>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  refreshBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2, marginBottom: 12 },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  emptyCard: { borderRadius: radius.xxl, borderWidth: 1 },
  item: { borderRadius: radius.xl, borderWidth: 1, padding: 12, marginBottom: 9 },
  itemIcon: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  statusPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
  amount: { fontFamily: fonts.semibold, fontSize: 13.5 },
  amountSub: { fontFamily: fonts.regular, fontSize: 11.5, marginTop: 2 },
  itemFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 10,
    paddingTop: 8,
  },
});
