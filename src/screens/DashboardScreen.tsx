import React, { useMemo, useState } from 'react';
import {
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { useTheme } from '../state/ThemeProvider';
import { useSettings } from '../state/SettingsContext';
import { useWallet } from '../state/WalletContext';
import { useChainData } from '../state/ChainDataContext';
import { useActivity } from '../state/ActivityContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import { LogoMark } from '../components/Logo';
import { Icon, IconName } from '../components/Icon';
import { TokenIcon } from '../components/TokenIcon';
import { NetworkBadge, TestnetRibbon } from '../components/NetworkBadge';
import { Button, Note, Pill, SheetModal } from '../components/ui';
import { IncomingReview } from '../components/IncomingReview';
import { fonts, radius, type DashboardDesign, type ThemeColors } from '../theme';
import { keyOf, type Token } from '../core/tokens';
import { formatTokenBalance, formatFiat, formatFiatPrecise } from '../core/precision';
import { shortAddress } from '../core/validation';
import { addressColor } from '../core/format';

function HeroBackdrop({ design, colors }: { design: DashboardDesign; colors: ThemeColors }) {
  if (design === 'minimal') {
    return null;
  }
  const aurora = design === 'aurora';
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {design === 'grid' ? (
        <View style={StyleSheet.absoluteFill}>
          {[1, 2, 3, 4, 5, 6].map(i => (
            <View key={`h${i}`} style={[styles.heroGridLine, { top: `${i * 14}%` }]} />
          ))}
          {[1, 2, 3, 4, 5].map(i => (
            <View key={`v${i}`} style={[styles.heroGridLineV, { left: `${i * 16}%` }]} />
          ))}
        </View>
      ) : null}
      <View
        style={[
          styles.heroOrbA,
          { backgroundColor: colors.heroOrbA },
          aurora && { top: -110, right: -70, width: 250, height: 250, borderRadius: 125 },
        ]}
      />
      <View
        style={[
          styles.heroOrbB,
          { backgroundColor: colors.heroOrbB },
          aurora && { bottom: -110, left: -65, width: 230, height: 230, borderRadius: 115 },
        ]}
      />
      {aurora || design === 'grid' ? (
        <View
          style={[
            styles.heroOrbC,
            { backgroundColor: colors.heroOrbC },
            design === 'grid' && { top: -40, right: 20, width: 120, height: 120, borderRadius: 60 },
          ]}
        />
      ) : null}
      {design === 'classic' || aurora ? (
        <View style={styles.heroMark}>
          <LogoMark size={168} />
        </View>
      ) : null}
    </View>
  );
}

export function DashboardScreen() {
  const { colors, dashboardDesign } = useTheme();
  const insets = useSafeAreaInsets();
  const { settings, currency, precisionFor, toggleFavorite, updateSettings } = useSettings();
  const wallet = useWallet();
  const data = useChainData();
  const activity = useActivity();
  const nav = useNavigation();
  const { showToast } = useToast();

  const [hideBalances, setHideBalances] = useState(false);
  const [search, setSearch] = useState('');
  const [accountSheet, setAccountSheet] = useState(false);
  const [addingAccount, setAddingAccount] = useState(false);

  const account = wallet.activeAccount;
  const address = account?.address ?? '';
  const pending = address ? activity.pendingCount(data.chain.chainId, address) : 0;

  const visibleTokens = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return data.tokens
      .filter(t => !settings.hidden[keyOf(t)])
      .filter(t => {
        if (!needle) {
          return true;
        }
        return (
          t.symbol.toLowerCase().includes(needle) ||
          t.name.toLowerCase().includes(needle) ||
          t.address.toLowerCase().includes(needle)
        );
      })
      .sort((a, b) => {
        const fa = settings.favorites[keyOf(a)] ? 1 : 0;
        const fb = settings.favorites[keyOf(b)] ? 1 : 0;
        if (fa !== fb) {
          return fb - fa;
        }
        return 0;
      });
  }, [data.tokens, settings.hidden, settings.favorites, search]);

  const hiddenCount = data.tokens.filter(t => settings.hidden[keyOf(t)]).length;

  const copyAddress = () => {
    if (!address) {
      return;
    }
    Clipboard.setString(address);
    showToast('Address copied to clipboard', 'success');
  };

  const totalDisplay = hideBalances
    ? '••••'
    : data.totalFiatValue != null
      ? formatFiat(data.totalFiatValue, currency)
      : '—';

  const nativeToken = data.tokens.find(t => t.native);
  const nativeBalance = nativeToken ? data.balanceOf(nativeToken) : undefined;
  const nativeDisplay =
    nativeBalance == null
      ? '—'
      : hideBalances
        ? '••••'
        : `${formatTokenBalance(nativeBalance, nativeToken!.decimals, precisionFor(nativeToken!))} ${nativeToken!.symbol}`;

  const showLoadingBalances = data.status === 'loading' && data.lastUpdated == null;

  const quickActions: Array<{ icon: IconName; label: string; onPress: () => void; badge?: number; testID?: string }> = [
    { icon: 'send', label: 'Send', onPress: () => nav.push('send'), testID: 'quick-send' },
    { icon: 'receive', label: 'Receive', onPress: () => nav.push('receive'), testID: 'quick-receive' },
    { icon: 'swap', label: 'Swap', onPress: () => nav.openSwap(null), testID: 'quick-swap' },
    { icon: 'history', label: 'Activity', onPress: () => nav.setTab('activity'), badge: pending, testID: 'quick-activity' },
  ];

  const handleAddAccount = async () => {
    if (addingAccount) {
      return;
    }
    setAddingAccount(true);
    try {
      const created = await wallet.addAccount();
      setAccountSheet(false);
      showToast(`${created.label} added · ${shortAddress(created.address)}`, 'success');
    } catch (e) {
      showToast((e as Error)?.message || 'Could not add an account', 'danger');
    } finally {
      setAddingAccount(false);
    }
  };

  const renderTokenRow = (token: Token) => {
    const key = keyOf(token);
    const balance = data.balanceOf(token);
    const favorite = !!settings.favorites[key];
    const info = data.priceInfoOf(token);
    const fiat = hideBalances ? null : data.fiatValueOf(token);
    const formatted =
      balance == null
        ? '—'
        : hideBalances
          ? '••••'
          : formatTokenBalance(balance, token.decimals, precisionFor(token));
    return (
      <Pressable
        key={key}
        onPress={() => nav.push('tokenDetail', { tokenKey: key })}
        testID={`token-row-${token.symbol}`}
        style={({ pressed }) => [
          styles.tokenRow,
          { backgroundColor: pressed ? colors.surfaceAlt : colors.surface, borderColor: colors.border },
        ]}
      >
        <TokenIcon token={token} size={42} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.text }} numberOfLines={1}>
              {token.symbol}
            </Text>
            {token.native ? <Pill label="NATIVE" tone="gold" /> : null}
            {!token.curated && !token.native ? <Pill label="IMPORTED" tone="info" /> : null}
            {info?.source === 'onchain' ? (
              <Pill label={info.lowLiquidity ? 'POOL · LOW LIQ' : 'ON-CHAIN PRICE'} tone={info.lowLiquidity ? 'warning' : 'info'} />
            ) : null}
          </View>
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>
            {token.name}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', marginLeft: 8, flexShrink: 1, maxWidth: '56%' }}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.55}
            style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text, textAlign: 'right' }}
            testID={`balance-${token.symbol}`}
          >
            {formatted}
          </Text>
          <Text numberOfLines={1} style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 3, textAlign: 'right' }}>
            {data.fiatEnabled
              ? formatted === '—' || hideBalances
                ? '—'
                : fiat != null
                  ? formatFiatPrecise(fiat, currency)
                  : '—'
              : token.symbol}
          </Text>
        </View>
        <Pressable
          onPress={() => {
            toggleFavorite(key);
            if (!favorite) {
              showToast(`${token.symbol} pinned to top`);
            }
          }}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={favorite ? `Unpin ${token.symbol}` : `Pin ${token.symbol}`}
          style={{ marginLeft: 8, padding: 4 }}
        >
          <Icon name="star" size={18} color={favorite ? colors.accent : colors.textMuted} fill={favorite ? colors.accent : 'none'} />
        </Pressable>
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 10, paddingHorizontal: 20, paddingBottom: 36 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={data.refreshing && !showLoadingBalances}
            onRefresh={() => {
              data.refresh();
              activity.refreshPending(data.chain.chainId);
            }}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.surface}
          />
        }
      >
        {/* Top bar */}
        <View style={styles.topBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 }}>
            <LogoMark size={34} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.text }} numberOfLines={1} testID="wallet-name">
                {wallet.walletName}
              </Text>
              <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 1 }}>
                Self-custody · BNB Smart Chain
              </Text>
            </View>
          </View>
          <NetworkBadge onPress={() => nav.push('network')} />
          <Pressable
            onPress={() => updateSettings({ appearance: colors.dark ? 'light' : 'dark' })}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={colors.dark ? 'Switch to light mode' : 'Switch to dark mode'}
            testID="toggle-theme"
            style={[styles.lockBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <Icon name={colors.dark ? 'sun' : 'moon'} size={17} color={colors.textSecondary} />
          </Pressable>
          <Pressable
            onPress={() => wallet.lock()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Lock wallet"
            testID="lock-wallet"
            style={[styles.lockBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <Icon name="lock" size={17} color={colors.textSecondary} />
          </Pressable>
        </View>

        <View style={{ height: 14 }} />
        <TestnetRibbon />

        {/* Account selector */}
        <Pressable
          onPress={() => setAccountSheet(true)}
          testID="account-selector"
          style={({ pressed }) => [
            styles.accountChip,
            { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <View style={[styles.accountAvatar, { backgroundColor: addressColor(address) }]}>
            <Text style={styles.accountAvatarText}>{account?.label?.trim().slice(0, 2).toUpperCase() || 'A'}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.text }} numberOfLines={1}>
              {account?.label ?? 'Account'}
            </Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted, marginTop: 1 }} numberOfLines={1}>
              {shortAddress(address, 6)}
            </Text>
          </View>
          <Icon name="chevronDown" size={18} color={colors.textMuted} />
        </Pressable>

        {data.error ? (
          <View style={[styles.errorBanner, { backgroundColor: colors.dangerSoft, borderColor: colors.danger }]}>
            <Icon name={data.offline ? 'globe' : 'warning'} size={16} color={colors.danger} />
            <Text style={{ flex: 1, fontFamily: fonts.regular, fontSize: 12.5, color: colors.danger, lineHeight: 18 }}>
              {data.offline ? 'Offline — showing last loaded balances. ' : `${data.error} `}
              {data.lastUpdated ? `Last updated ${new Date(data.lastUpdated).toLocaleTimeString()}.` : ''}
            </Text>
            <Pressable onPress={() => data.refresh()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Retry">
              <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: colors.danger }}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Hero balance card */}
        <View
          style={[
            styles.hero,
            {
              backgroundColor: colors.heroBg,
              borderColor: dashboardDesign === 'minimal' ? 'rgba(255,255,255,0.14)' : colors.heroBorder,
            },
          ]}
        >
          <HeroBackdrop design={dashboardDesign} colors={colors} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={[styles.heroLabel, { color: colors.heroLabel }]}>
              {data.fiatEnabled ? `Total value · ${currency.code}` : `Native balance · ${data.chain.shortName}`}
            </Text>
            <Pressable
              onPress={() => setHideBalances(v => !v)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={hideBalances ? 'Show balances' : 'Hide balances'}
              style={[styles.heroEye, { backgroundColor: colors.heroChip }]}
            >
              <Icon name={hideBalances ? 'eyeOff' : 'eye'} size={17} color={colors.heroSubtext} />
            </Pressable>
          </View>

          {showLoadingBalances ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 10 }}>
              <View style={[styles.heroSkeleton, { backgroundColor: colors.heroChip }]} />
              <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.heroLabel }}>Loading on-chain balances…</Text>
            </View>
          ) : (
            <Text style={[styles.heroValue, { color: colors.heroText }]} testID="total-balance" adjustsFontSizeToFit numberOfLines={1}>
              {hideBalances ? '••••••' : data.fiatEnabled ? totalDisplay : nativeDisplay}
            </Text>
          )}

          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 8 }}>
            {data.fiatEnabled ? (
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                style={[styles.heroSub, { color: colors.heroSubtext, flexShrink: 1 }]}
                testID="hero-native"
              >
                {nativeDisplay}
                {data.fiatRate != null && !hideBalances && nativeBalance != null && nativeToken
                  ? ` · ${data.usdValueOf(nativeToken) != null ? formatFiatPrecise(data.fiatValueOf(nativeToken), currency) : '—'}`
                  : ''}
              </Text>
            ) : (
              <Text style={[styles.heroSub, { color: colors.heroSubtext }]}>
                {data.chain.isTestnet ? 'Testnet coins have no fiat value' : 'Native coin balance'}
              </Text>
            )}
          </View>

          <View style={styles.heroFooter}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
              <View
                style={[
                  styles.statusDot,
                  {
                    backgroundColor:
                      data.status === 'ready' ? (data.offline ? colors.warning : colors.success) : data.status === 'error' ? colors.danger : '#8C9BB0',
                  },
                ]}
              />
              <Text style={[styles.heroStatus, { color: colors.heroMuted }]} numberOfLines={1}>
                {data.status === 'loading'
                  ? 'Syncing with BNB Smart Chain…'
                  : data.status === 'error'
                    ? 'Unable to load balances'
                    : data.blockNumber != null
                      ? `Block #${data.blockNumber.toLocaleString()}`
                      : 'Connected'}
                {data.lastUpdated && !data.refreshing
                  ? ` · ${new Date(data.lastUpdated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : ''}
              </Text>
            </View>
            {data.fiatEnabled && data.status === 'ready' && !data.pricesAvailable && totalDisplay === '—' ? (
              <Text style={[styles.heroStatus, { color: colors.heroMuted }]}>Fiat feed unavailable</Text>
            ) : null}
            {data.refreshing && !showLoadingBalances ? (
              <Text style={[styles.heroStatus, { color: colors.heroMuted }]}>Updating…</Text>
            ) : null}
          </View>
        </View>

        {/* Address row */}
        <View style={[styles.addressRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.regular, fontSize: 11, color: colors.textMuted, letterSpacing: 0.6 }}>
              YOUR ADDRESS
            </Text>
            <Text style={{ fontFamily: fonts.medium, fontSize: 13.5, color: colors.text, marginTop: 3 }} numberOfLines={1} ellipsizeMode="middle">
              {address}
            </Text>
          </View>
          <Pressable
            onPress={copyAddress}
            accessibilityRole="button"
            accessibilityLabel="Copy address"
            testID="copy-address"
            style={({ pressed }) => [styles.addrBtn, { backgroundColor: colors.surfaceAlt, opacity: pressed ? 0.7 : 1 }]}
          >
            <Icon name="copy" size={17} color={colors.accent} />
          </Pressable>
          <Pressable
            onPress={() => nav.push('receive')}
            accessibilityRole="button"
            accessibilityLabel="Show receive QR code"
            style={({ pressed }) => [styles.addrBtn, { backgroundColor: colors.accent, opacity: pressed ? 0.75 : 1 }]}
          >
            <Icon name="qr" size={17} color={colors.accentText} />
          </Pressable>
        </View>

        {/* Quick actions */}
        <View style={styles.quickRow}>
          {quickActions.map(action => (
            <Pressable
              key={action.label}
              onPress={action.onPress}
              testID={action.testID}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              style={({ pressed }) => [styles.quickItem, { opacity: pressed ? 0.7 : 1 }]}
            >
              <View style={[styles.quickIcon, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Icon name={action.icon} size={21} color={colors.accent} />
                {action.badge ? (
                  <View style={[styles.quickBadge, { backgroundColor: colors.info }]}>
                    <Text style={styles.quickBadgeText}>{action.badge > 9 ? '9+' : action.badge}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.textSecondary, marginTop: 7 }}>{action.label}</Text>
            </Pressable>
          ))}
        </View>

        {data.fiatEnabled && data.onchainPriceCount > 0 ? (
          <View style={{ marginTop: 14 }}>
            <Note tone={data.lowLiquidityPriceCount > 0 ? 'warning' : 'info'} icon="info">
              {data.onchainPriceCount === 1 ? '1 token price is' : `${data.onchainPriceCount} token prices are`} derived from on-chain DEX pool reserves because no market price was available. Pool prices can be manipulated, especially in shallow pools
              {data.lowLiquidityPriceCount > 0
                ? `; ${data.lowLiquidityPriceCount} low-liquidity price${data.lowLiquidityPriceCount === 1 ? ' is' : 's are'} marked and excluded from your portfolio total.`
                : '.'}
            </Note>
          </View>
        ) : null}

        <IncomingReview />

        {/* Assets */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 }}>
          <Text style={{ fontFamily: fonts.semibold, fontSize: 11.5, letterSpacing: 1.3, color: colors.textMuted }}>
            ASSETS · {data.chain.isTestnet ? 'BSC TESTNET' : 'BSC MAINNET'}
          </Text>
          <Pressable
            onPress={() => nav.push('tokenImport')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Manage tokens"
            testID="manage-tokens"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
          >
            <Icon name="plus" size={14} color={colors.accent} strokeWidth={2.2} />
            <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: colors.accent }}>
              {hiddenCount > 0 ? `Manage (${hiddenCount} hidden)` : 'Import / manage'}
            </Text>
          </Pressable>
        </View>

        <View style={[styles.searchBox, { backgroundColor: colors.inputBg, borderColor: colors.border }]}>
          <Icon name="search" size={16} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search name, symbol or address"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ flex: 1, marginLeft: 8, fontFamily: fonts.regular, fontSize: 14, color: colors.text, paddingVertical: 0 }}
          />
          {search ? (
            <Pressable onPress={() => setSearch('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
              <Icon name="close" size={15} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        <View style={{ marginTop: 12, gap: 8 }}>
          {visibleTokens.length === 0 ? (
            <View style={{ alignItems: 'center', paddingVertical: 26 }}>
              <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.textSecondary }}>
                {search ? `No tokens match “${search}”` : 'All tokens are hidden'}
              </Text>
              <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 4, textAlign: 'center' }}>
                {search ? 'Try a different name or contract address.' : 'Open Import / manage to show tokens again.'}
              </Text>
            </View>
          ) : (
            visibleTokens.map(renderTokenRow)
          )}
        </View>

        {data.chain.isTestnet ? (
          <Pressable
            onPress={() => Linking.openURL(data.chain.faucetUrl).catch(() => undefined)}
            style={[styles.faucet, { borderColor: colors.border, backgroundColor: colors.surface }]}
          >
            <Icon name="external" size={15} color={colors.testnet} />
            <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.textSecondary, flex: 1, lineHeight: 18 }}>
              Need testnet tBNB? Open the BNB Chain faucet (external website).
            </Text>
          </Pressable>
        ) : null}

        <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, textAlign: 'center', marginTop: 22, lineHeight: 17 }}>
          Balances are read directly from public BNB Smart Chain RPC endpoints.{'\n'}Only you can move your funds.
        </Text>
      </ScrollView>

      {/* Account selector sheet */}
      <SheetModal
        visible={accountSheet}
        onClose={() => setAccountSheet(false)}
        title="Accounts"
        testID="account-sheet"
        footer={
          <>
            {wallet.hasRecoveryPhrase ? (
              <Button
                title={addingAccount ? 'Deriving account…' : 'Add new account'}
                icon="plus"
                variant="secondary"
                onPress={handleAddAccount}
                loading={addingAccount}
                testID="add-account"
              />
            ) : null}
            <Button
              title="Import private key"
              icon="key"
              variant={wallet.hasRecoveryPhrase ? 'secondary' : 'primary'}
              onPress={() => {
                setAccountSheet(false);
                nav.push('accounts', { importPrivateKey: true });
              }}
              style={wallet.hasRecoveryPhrase ? { marginTop: 8 } : undefined}
              testID="add-account-import-key"
            />
            <Button
              title="Manage accounts & labels"
              variant="ghost"
              size="md"
              icon="edit"
              onPress={() => {
                setAccountSheet(false);
                nav.push('accounts');
              }}
              style={{ marginTop: 4 }}
            />
          </>
        }
      >
        <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, lineHeight: 18, marginBottom: 8 }}>
          {wallet.hasRecoveryPhrase
            ? "HD accounts are derived from your recovery phrase at m/44'/60'/0'/0/index. Imported accounts use their own private key, stored encrypted on this device."
            : "Imported private-key accounts. Each key is stored encrypted only on this device — there is no recovery phrase. Back up every key offline."}
        </Text>
        {wallet.accounts.map(acc => {
          const selected = acc.id === wallet.activeAccountId;
          return (
            <Pressable
              key={acc.id}
              onPress={async () => {
                await wallet.selectAccount(acc.id);
                setAccountSheet(false);
                showToast(`Switched to ${acc.label}`);
              }}
              testID={`account-option-${acc.id}`}
              style={({ pressed }) => [
                styles.accountOption,
                {
                  backgroundColor: selected ? colors.accentSoft : colors.surface,
                  borderColor: selected ? colors.accent : colors.border,
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <View style={[styles.accountAvatar, { backgroundColor: addressColor(acc.address) }]}>
                <Text style={styles.accountAvatarText}>{acc.label.trim().slice(0, 2).toUpperCase() || 'A'}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text, flexShrink: 1 }} numberOfLines={1}>
                    {acc.label}
                  </Text>
                  {acc.kind === 'privateKey' ? <Pill label="IMPORTED" tone="info" /> : null}
                </View>
                <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                  {shortAddress(acc.address, 8)} · {acc.kind === 'hd' ? `m/44'/60'/0'/0/${acc.index}` : 'Imported key'}
                </Text>
              </View>
              {selected ? <Icon name="checkCircle" size={20} color={colors.accent} /> : null}
            </Pressable>
          );
        })}
      </SheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lockBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
  accountChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    gap: 10,
  },
  accountAvatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  accountAvatarText: { fontFamily: fonts.bold, fontSize: 12, color: '#0B111B' },
  accountOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    marginBottom: 8,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginTop: 10,
  },
  hero: {
    marginTop: 14,
    borderRadius: radius.xxl,
    borderWidth: 1,
    padding: 20,
    overflow: 'hidden',
    minHeight: 176,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  heroOrbA: {
    position: 'absolute',
    top: -70,
    right: -50,
    width: 190,
    height: 190,
    borderRadius: 95,
  },
  heroOrbB: {
    position: 'absolute',
    bottom: -80,
    left: -40,
    width: 170,
    height: 170,
    borderRadius: 85,
  },
  heroOrbC: {
    position: 'absolute',
    top: -50,
    left: 70,
    width: 150,
    height: 150,
    borderRadius: 75,
  },
  heroGridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.045)',
  },
  heroGridLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255,255,255,0.045)',
  },
  heroMark: { position: 'absolute', right: -34, bottom: -34, opacity: 0.16 },
  heroLabel: { fontFamily: fonts.semibold, fontSize: 11.5, letterSpacing: 1.1 },
  heroEye: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroValue: { fontFamily: fonts.displayBold, fontSize: 38, marginTop: 8, letterSpacing: -0.6 },
  heroSub: { fontFamily: fonts.medium, fontSize: 13.5 },
  heroFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 18,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.1)',
    gap: 8,
  },
  heroStatus: { fontFamily: fonts.regular, fontSize: 11.5 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  heroSkeleton: { width: 170, height: 34, borderRadius: 10 },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 10,
  },
  addrBtn: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  quickRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16, paddingHorizontal: 4 },
  quickItem: { alignItems: 'center', width: 76 },
  quickIcon: {
    width: 54,
    height: 54,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 19,
    height: 19,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickBadgeText: { fontFamily: fonts.bold, fontSize: 10, color: '#FFFFFF' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 44,
  },
  tokenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingLeft: 12,
    paddingRight: 10,
    borderRadius: radius.xl,
    borderWidth: 1,
  },
  faucet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 16,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    padding: 12,
  },
});
