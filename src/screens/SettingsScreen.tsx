import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../state/ThemeProvider';
import { useSettings, type AppearanceMode } from '../state/SettingsContext';
import { useWallet } from '../state/WalletContext';
import { useChainData } from '../state/ChainDataContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import {
  Button,
  Card,
  Divider,
  Header,
  Input,
  ListRow,
  Note,
  Pill,
  SheetModal,
  ToggleRow,
} from '../components/ui';
import { Icon } from '../components/Icon';
import { NetworkBadge } from '../components/NetworkBadge';
import { TokenIcon } from '../components/TokenIcon';
import {
  buildColors,
  DASHBOARD_DESIGNS,
  fonts,
  LOGO_STYLES,
  PALETTES,
  radius,
  type DashboardDesign,
  type PaletteId,
} from '../theme';
import { APP_VERSION } from '../core/config';
import { CURRENCIES, formatFiat, parseDecimalPrecision } from '../core/precision';
import { shortAddress } from '../core/validation';
import { addressColor } from '../core/format';

const PRECISION_OPTIONS: Array<{ value: number | null; label: string; hint: string }> = [
  { value: null, label: 'Native (full)', hint: 'Show each token with all of its own decimals, trailing zeros trimmed' },
  { value: 0, label: '0 decimals', hint: 'Whole tokens only — e.g. 1,234' },
  { value: 2, label: '2 decimals', hint: 'Exactly 2 decimal places — e.g. 1,234.50' },
  { value: 4, label: '4 decimals', hint: 'Exactly 4 decimal places — e.g. 1,234.5000' },
  { value: 6, label: '6 decimals', hint: 'Exactly 6 decimal places — e.g. 1,234.500000' },
  { value: 8, label: '8 decimals', hint: 'Exactly 8 decimal places — e.g. 1,234.50000000' },
];

const APPEARANCE_OPTIONS: Array<{ value: AppearanceMode; label: string; icon: 'globe' | 'sun' | 'moon' }> = [
  { value: 'system', label: 'System', icon: 'globe' },
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
];

const LOGO_PREVIEW_TOKEN = { symbol: 'CAKE', color: '#1FC7D4' };

function DashboardMiniPreview({ design, palette }: { design: DashboardDesign; palette: PaletteId }) {
  const c = buildColors(true, palette);
  return (
    <View style={[styles.miniHero, { backgroundColor: c.heroBg, borderColor: design === 'minimal' ? 'rgba(255,255,255,0.16)' : c.heroBorder }]}>
      {design === 'classic' || design === 'aurora' ? (
        <>
          <View
            style={[
              styles.miniOrbA,
              { backgroundColor: c.heroOrbA },
              design === 'aurora' && { width: 46, height: 46, borderRadius: 23, top: -14, right: -10 },
            ]}
          />
          <View
            style={[
              styles.miniOrbB,
              { backgroundColor: c.heroOrbB },
              design === 'aurora' && { width: 42, height: 42, borderRadius: 21, bottom: -16, left: -10 },
            ]}
          />
        </>
      ) : null}
      {design === 'grid' ? (
        <>
          {[1, 2, 3].map(i => (
            <View key={`h${i}`} style={[styles.miniGridH, { top: i * 12 }]} />
          ))}
          {[1, 2, 3].map(i => (
            <View key={`v${i}`} style={[styles.miniGridV, { left: i * 20 }]} />
          ))}
        </>
      ) : null}
      <View style={[styles.miniLineLg, { backgroundColor: c.heroText }]} />
      <View style={[styles.miniLineSm, { backgroundColor: c.heroSubtext }]} />
    </View>
  );
}

export function SettingsScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const settings = useSettings();
  const wallet = useWallet();
  const data = useChainData();
  const nav = useNavigation();
  const { showToast } = useToast();

  const { settings: s, currency, updateSettings, chainId } = settings;

  const [nameOpen, setNameOpen] = useState(false);
  const [nameText, setNameText] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [precisionOpen, setPrecisionOpen] = useState(false);
  const [customPrecision, setCustomPrecision] = useState('');
  const [precisionError, setPrecisionError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const openName = () => {
    setNameText(wallet.walletName);
    setNameError(null);
    setNameOpen(true);
  };

  const saveName = async () => {
    const clean = nameText.trim();
    if (!clean) {
      setNameError('Enter a wallet name');
      return;
    }
    try {
      await wallet.setWalletName(clean);
      setNameOpen(false);
      showToast('Wallet name updated', 'success');
    } catch (e) {
      setNameError((e as Error)?.message || 'Could not update the wallet name');
    }
  };

  const doReset = async () => {
    setResetBusy(true);
    try {
      await wallet.resetWallet();
      setResetOpen(false);
    } catch (e) {
      showToast((e as Error)?.message || 'Could not reset the wallet', 'danger');
    } finally {
      setResetBusy(false);
    }
  };

  const appearanceLabel = APPEARANCE_OPTIONS.find(a => a.value === s.appearance)?.label ?? 'Dark';
  const hdCount = wallet.accounts.filter(a => a.kind === 'hd').length;
  const importedCount = wallet.accounts.filter(a => a.kind === 'privateKey').length;
  const precisionLabel = s.defaultPrecision == null ? 'Native (full)' : `${s.defaultPrecision} decimals`;

  const openPrecision = () => {
    setCustomPrecision('');
    setPrecisionError(null);
    setPrecisionOpen(true);
  };

  const applyCustomPrecision = () => {
    const parsed = parseDecimalPrecision(customPrecision, 255);
    if (parsed == null) {
      setPrecisionError('Enter a whole number from 0 to 255');
      return;
    }
    updateSettings({ defaultPrecision: parsed });
    setPrecisionError(null);
    setCustomPrecision('');
    setPrecisionOpen(false);
    showToast(`Default display precision set to ${parsed} ${parsed === 1 ? 'decimal' : 'decimals'}`, 'success');
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 10, paddingHorizontal: 20, paddingBottom: 36 }}
        showsVerticalScrollIndicator={false}
      >
        <Header
          title="Settings"
          subtitle={wallet.walletName}
          right={
            <Pressable
              onPress={() => wallet.lock()}
              accessibilityRole="button"
              accessibilityLabel="Lock wallet"
              testID="settings-lock"
              style={[styles.lockBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <Icon name="lock" size={16} color={colors.textSecondary} />
              <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: colors.textSecondary }}>Lock</Text>
            </Pressable>
          }
        />

        {/* Profile card */}
        <Card style={{ marginBottom: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={[styles.avatar, { backgroundColor: addressColor(wallet.activeAccount?.address ?? '') }]}>
              <Text style={styles.avatarText}>{(wallet.activeAccount?.label ?? 'A').slice(0, 2).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.display, fontSize: 17, color: colors.text }} numberOfLines={1}>{wallet.walletName}</Text>
              <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.textMuted, marginTop: 2 }} numberOfLines={1}>
                {wallet.unlockMode === 'pin' ? 'App PIN' : 'Device authentication'} · {wallet.accounts.length} {wallet.accounts.length === 1 ? 'account' : 'accounts'}
              </Text>
            </View>
            <NetworkBadge onPress={() => nav.push('network')} />
          </View>
        </Card>

        {/* Wallet section */}
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>WALLET</Text>
        <Card padded={false} style={{ paddingHorizontal: 14 }}>
          <ListRow
            icon="edit"
            title="Wallet name"
            subtitle="Shown on the dashboard and settings. Stored only on this device."
            right={<Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textSecondary }} numberOfLines={1}>{wallet.walletName}</Text>}
            onPress={openName}
            testID="settings-wallet-name"
          />
          <ListRow
            icon="wallet"
            title="Accounts"
            subtitle={`${hdCount} derived · ${importedCount} imported · labels are local`}
            onPress={() => nav.push('accounts')}
            testID="settings-accounts"
          />
          <ListRow
            icon="grid"
            title="Network"
            subtitle={`${data.chain.name} · chain ${data.chain.chainId}${data.chain.isTestnet ? ' · test coins only' : ''}`}
            right={<Pill label={data.chain.isTestnet ? 'TESTNET' : 'MAINNET'} tone={data.chain.isTestnet ? 'testnet' : 'success'} />}
            onPress={() => nav.push('network')}
            testID="settings-network"
          />
          <ListRow
            icon="fingerprint"
            title="Security & unlock"
            subtitle="Change unlock method, PIN settings, reveal secrets"
            onPress={() => nav.push('security')}
            testID="settings-security"
            last
          />
        </Card>

        {/* Display section */}
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>DISPLAY & CURRENCY</Text>
        <Card padded={false} style={{ paddingHorizontal: 14 }}>
          <ListRow
            icon="globe"
            title="Currency"
            subtitle={data.chain.isTestnet ? 'Fiat values apply on mainnet only' : 'Fiat estimates are shown in this currency'}
            right={<Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textSecondary }}>{currency.code}</Text>}
            onPress={() => setCurrencyOpen(true)}
            testID="settings-currency"
          />
          <ToggleRow
            title="Show fiat estimates"
            subtitle={data.chain.isTestnet ? 'Testnet assets have no fiat value' : 'Approximate values from public price feeds. Unavailable data is shown as “—”.'}
            value={s.showFiat}
            onValueChange={v => updateSettings({ showFiat: v })}
          />
          <ToggleRow
            title="On-chain pool prices"
            subtitle="If no market price exists, derive a price from DEX pool reserves — no liquidity minimum. Shallow pools (< $1,000) are marked and excluded from your total."
            value={s.showOnchainPrices}
            onValueChange={v => updateSettings({ showOnchainPrices: v })}
            testID="onchain-prices-toggle"
          />
          <Divider />
          <ListRow
            icon="coins"
            title="Default display precision"
            subtitle="Applied on the dashboard and token screens — display only, never changes balances or transaction amounts"
            right={<Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textSecondary }}>{precisionLabel}</Text>}
            onPress={openPrecision}
            testID="settings-precision"
          />
          <ToggleRow
            title="Dark mode"
            subtitle={s.appearance === 'system' ? `Following system theme (currently ${colors.dark ? 'dark' : 'light'})` : 'Use the dark SHADOWLYNX theme. Turn off for light mode.'}
            value={colors.dark}
            onValueChange={v => updateSettings({ appearance: v ? 'dark' : 'light' })}
            testID="dark-mode-toggle"
          />
          <Divider />
          <ListRow
            icon="palette"
            title="Appearance"
            subtitle="Dark default, light, or follow the system theme"
            right={<Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textSecondary }}>{appearanceLabel}</Text>}
          />
          <View style={{ flexDirection: 'row', gap: 8, paddingBottom: 14 }}>
            {APPEARANCE_OPTIONS.map(opt => {
              const active = s.appearance === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  onPress={() => updateSettings({ appearance: opt.value })}
                  testID={`appearance-${opt.value}`}
                  style={[
                    styles.appearanceOption,
                    { backgroundColor: active ? colors.accentSoft : colors.surfaceAlt, borderColor: active ? colors.accent : colors.border },
                  ]}
                >
                  <Icon name={opt.icon} size={16} color={active ? colors.accent : colors.textSecondary} />
                  <Text style={{ fontFamily: fonts.semibold, fontSize: 13, color: active ? colors.accent : colors.textSecondary }}>{opt.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <Divider />
          <ToggleRow
            title="Load real coin logos"
            subtitle="Resolve logos by contract address from public token registries (PancakeSwap, Trust Wallet, CoinGecko, ApeSwap, SushiSwap) over allowlisted hosts. Off = locally drawn monogram badges only."
            value={s.showCoinLogos}
            onValueChange={v => updateSettings({ showCoinLogos: v })}
            testID="coin-logos-toggle"
          />

          <Divider />
          <View style={{ paddingVertical: 14 }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14.5, color: colors.text }}>Coin logo style</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 3, lineHeight: 17 }}>
              Shape and framing for coin logos across the app. Per-token private logo URLs are set on the token detail screen.
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 10, paddingRight: 4 }}>
              {LOGO_STYLES.map(opt => {
                const active = s.logoStyle === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    onPress={() => updateSettings({ logoStyle: opt.id })}
                    testID={`logo-style-${opt.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Logo style ${opt.name}`}
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.logoStyleCard,
                      { backgroundColor: active ? colors.accentSoft : colors.surfaceAlt, borderColor: active ? colors.accent : colors.border },
                    ]}
                  >
                    <TokenIcon token={LOGO_PREVIEW_TOKEN} size={34} style={opt.id} />
                    <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: active ? colors.accent : colors.textSecondary, marginTop: 6 }}>
                      {opt.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 8 }}>
              {LOGO_STYLES.find(x => x.id === s.logoStyle)?.description}
            </Text>
          </View>

          <Divider />
          <View style={{ paddingVertical: 14 }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14.5, color: colors.text }}>Color design</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 3, lineHeight: 17 }}>
              Accent, surfaces and dashboard hero colours used across the whole app.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {PALETTES.map(p => {
                const active = s.palette === p.id;
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => updateSettings({ palette: p.id })}
                    testID={`palette-${p.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Color design ${p.name}`}
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.paletteCard,
                      { backgroundColor: active ? colors.accentSoft : colors.surfaceAlt, borderColor: active ? colors.accent : colors.border },
                    ]}
                  >
                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      {p.swatches.map(sw => (
                        <View key={sw} style={[styles.swatchDot, { backgroundColor: sw }]} />
                      ))}
                    </View>
                    <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: active ? colors.accent : colors.text, marginTop: 7 }} numberOfLines={1}>
                      {p.name}
                    </Text>
                    <Text style={{ fontFamily: fonts.regular, fontSize: 10.5, color: colors.textMuted, marginTop: 1 }} numberOfLines={1}>
                      {p.description}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <Divider />
          <View style={{ paddingVertical: 14 }}>
            <Text style={{ fontFamily: fonts.medium, fontSize: 14.5, color: colors.text }}>Dashboard design</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 3, lineHeight: 17 }}>
              Backdrop style for the balance hero card on the home dashboard.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {DASHBOARD_DESIGNS.map(d => {
                const active = s.dashboardDesign === d.id;
                return (
                  <Pressable
                    key={d.id}
                    onPress={() => updateSettings({ dashboardDesign: d.id })}
                    testID={`dashboard-design-${d.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Dashboard design ${d.name}`}
                    accessibilityState={{ selected: active }}
                    style={[
                      styles.designCard,
                      { backgroundColor: active ? colors.accentSoft : colors.surfaceAlt, borderColor: active ? colors.accent : colors.border },
                    ]}
                  >
                    <DashboardMiniPreview design={d.id} palette={s.palette} />
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}>
                      <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: active ? colors.accent : colors.text }}>{d.name}</Text>
                      {active ? <Icon name="checkCircle" size={13} color={colors.accent} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
            <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 8 }}>
              {DASHBOARD_DESIGNS.find(x => x.id === s.dashboardDesign)?.description}
            </Text>
          </View>
        </Card>

        {/* Tokens section */}
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>TOKENS</Text>
        <Card padded={false} style={{ paddingHorizontal: 14 }}>
          <ListRow
            icon="plus"
            title="Import & manage tokens"
            subtitle="Search curated BEP-20 tokens, import any contract, hide or pin assets"
            onPress={() => nav.push('tokenImport')}
            testID="settings-tokens"
            last
          />
        </Card>

        {/* Security section */}
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>SECURITY & RECOVERY</Text>
        <Card padded={false} style={{ paddingHorizontal: 14 }}>
          {wallet.hasRecoveryPhrase ? (
            <ListRow
              icon="eye"
              title="Reveal recovery phrase"
              subtitle="Requires authentication · never covers imported private keys"
              onPress={() => nav.push('revealSecret', { kind: 'mnemonic' })}
              testID="settings-reveal-phrase"
            />
          ) : null}
          <ListRow
            icon="key"
            title="Reveal private key"
            subtitle={`Active account (${shortAddress(wallet.activeAccount?.address ?? '', 4)})${wallet.activeAccount?.kind === 'privateKey' ? ' · imported' : ''}`}
            onPress={() => nav.push('revealSecret', { kind: 'privateKey' })}
            testID="settings-reveal-key"
          />
          <ListRow
            icon="shieldCheck"
            title="Security center"
            subtitle="Unlock mode, PIN management, Keystore protection"
            onPress={() => nav.push('security')}
          />
          <ListRow
            icon="trash"
            title="Remove wallet from this device"
            subtitle={wallet.hasRecoveryPhrase
              ? 'Deletes the encrypted vault and Keystore keys. Requires your recovery phrase (and imported keys) to restore.'
              : 'Deletes the encrypted vault and Keystore keys. Requires your private keys to restore.'}
            tone={colors.danger}
            onPress={() => setResetOpen(true)}
            testID="settings-reset"
            last
          />
        </Card>

        {/* About */}
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>ABOUT</Text>
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text }}>SHADOWLYNX WALLET</Text>
            <Pill label={`v${APP_VERSION}`} tone="gold" />
          </View>
          <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 8, lineHeight: 18 }}>
            Self-custody wallet for BNB Smart Chain (56) and BSC Testnet (97). Non-custodial, no accounts, no telemetry. RPC endpoints are public and keyless.
          </Text>
          <View style={{ marginTop: 12 }}>
            <Note tone="neutral" icon="shield">
              This is an early release. Always test on testnet with small amounts first, keep an offline backup of your recovery phrase and any imported private keys, and have the app independently security-reviewed before relying on it for significant funds.
            </Note>
          </View>
        </Card>

        <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, textAlign: 'center', marginTop: 20, lineHeight: 17 }}>
          SHADOWLYNX WALLET does not create, deploy or sell tokens.{'\n'}It only stores, sends and swaps existing BEP-20 assets.
        </Text>
      </ScrollView>

      {/* Wallet name */}
      <SheetModal
        visible={nameOpen}
        onClose={() => setNameOpen(false)}
        title="Wallet name"
        footer={<Button title="Save name" onPress={saveName} testID="save-wallet-name" />}
      >
        <Input
          label="Display name"
          value={nameText}
          onChangeText={t => {
            setNameText(t);
            setNameError(null);
          }}
          maxLength={32}
          placeholder="SHADOWLYNX WALLET"
          error={nameError}
          hint="Up to 32 characters. This is only a local display name — it does not change any address or key."
          autoFocus
          testID="wallet-name-input"
        />
        <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 12, lineHeight: 18 }}>
          Stored inside your encrypted vault. Changing it does not affect your accounts, balances or recovery phrase.
        </Text>
      </SheetModal>

      {/* Currency */}
      <SheetModal visible={currencyOpen} onClose={() => setCurrencyOpen(false)} title="Display currency" testID="currency-sheet">
        <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginBottom: 10, lineHeight: 18 }}>
          Applies to fiat estimates on mainnet. Exchange rates come from a public keyless feed; unavailable rates show “—”.
        </Text>
        {CURRENCIES.map(c => {
          const active = c.code === s.currency;
          return (
            <Pressable
              key={c.code}
              onPress={() => {
                settings.setCurrency(c.code);
                setCurrencyOpen(false);
                showToast(`Currency set to ${c.code}`);
              }}
              testID={`currency-${c.code}`}
              style={[
                styles.optionRow,
                { backgroundColor: active ? colors.accentSoft : colors.surface, borderColor: active ? colors.accent : colors.border },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text }}>{c.code}</Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2 }}>{c.name}</Text>
              </View>
              <Text style={{ fontFamily: fonts.display, fontSize: 16, color: colors.textSecondary, marginRight: 10 }}>{c.symbol}</Text>
              {active ? <Icon name="checkCircle" size={19} color={colors.accent} /> : null}
            </Pressable>
          );
        })}
        <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 6 }}>
          Example: {formatFiat(1234.5, currency)}
        </Text>
      </SheetModal>

      {/* Default precision */}
      <SheetModal visible={precisionOpen} onClose={() => setPrecisionOpen(false)} title="Default display precision" testID="precision-sheet">
        <Note tone="info" icon="info" style={{ marginBottom: 12 }}>
          This only changes how many decimal places are shown on the dashboard and token screens. Chosen decimals are shown exactly (padded with zeros where needed); Native shows each token&apos;s full precision with trailing zeros trimmed. Stored balances, exact amounts you send and on-chain values are never rounded or altered. Per-token settings override this default.
        </Note>
        {PRECISION_OPTIONS.map(opt => {
          const active = s.defaultPrecision === opt.value;
          return (
            <Pressable
              key={String(opt.value)}
              onPress={() => {
                updateSettings({ defaultPrecision: opt.value });
                setPrecisionOpen(false);
              }}
              testID={`default-precision-${opt.value == null ? 'native' : opt.value}`}
              style={[
                styles.optionRow,
                { backgroundColor: active ? colors.accentSoft : colors.surface, borderColor: active ? colors.accent : colors.border },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 14.5, color: colors.text }}>{opt.label}</Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2, lineHeight: 17 }}>{opt.hint}</Text>
              </View>
              {active ? <Icon name="checkCircle" size={19} color={colors.accent} /> : null}
            </Pressable>
          );
        })}
        <View style={{ marginTop: 8 }}>
          <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.textSecondary, marginBottom: 7, marginLeft: 2 }}>
            Custom default decimals (0–255)
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <Input
              value={customPrecision}
              onChangeText={text => {
                setCustomPrecision(text.replace(/[^\d]/g, '').slice(0, 3));
                setPrecisionError(null);
              }}
              placeholder="e.g. 12"
              keyboardType="number-pad"
              maxLength={3}
              error={precisionError}
              containerStyle={{ flex: 1 }}
              testID="default-precision-custom-input"
              accessibilityLabel="Custom default display decimals"
            />
            <Button
              title="Apply"
              variant="secondary"
              size="md"
              fullWidth={false}
              onPress={applyCustomPrecision}
              style={{ marginTop: 3 }}
              testID="default-precision-custom-apply"
            />
          </View>
        </View>
        <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 10 }}>
          Tokens with fewer decimals (e.g. 6) show at most their own native precision. Chosen decimals apply to the dashboard token list and balances; per-token overrides are set from each token&apos;s detail screen. Network: chain {chainId}.
        </Text>
      </SheetModal>

      {/* Reset */}
      <SheetModal
        visible={resetOpen}
        onClose={() => !resetBusy && setResetOpen(false)}
        title="Remove wallet from this device?"
        footer={
          <>
            <Button title="Remove wallet from this device" variant="danger" onPress={doReset} loading={resetBusy} testID="confirm-settings-reset" />
            <Button title="Cancel" variant="ghost" size="md" onPress={() => setResetOpen(false)} disabled={resetBusy} style={{ marginTop: 6 }} />
          </>
        }
      >
        <Note tone="warning" icon="warning">
          This permanently deletes the encrypted vault, its Android Keystore keys, custom tokens and settings from this device. It cannot be undone.
        </Note>
        <Text style={{ fontFamily: fonts.regular, fontSize: 13.5, color: colors.textSecondary, marginTop: 12, lineHeight: 20 }}>
          {wallet.hasRecoveryPhrase
            ? 'Make sure you have your 12 or 24-word recovery phrase and every imported private key written down offline. Without them you will lose access to your funds permanently. Nobody — including the developers of this app — can recover them for you.'
            : 'You have no recovery phrase in this wallet. Make sure you have every imported private key written down offline. Without them you will lose access to your funds permanently. Nobody — including the developers of this app — can recover them for you.'}
        </Text>
        <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 10, lineHeight: 18 }}>
          {data.chain.isTestnet ? 'You are currently on testnet. The same keys also control your mainnet accounts.' : 'Your local activity journal is kept; it contains only public transaction hashes.'}
        </Text>
      </SheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  lockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
  },
  sectionLabel: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    letterSpacing: 1.3,
    marginTop: 22,
    marginBottom: 8,
    marginLeft: 2,
  },
  avatar: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.bold, fontSize: 14, color: '#0B111B' },
  appearanceOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 12,
    marginBottom: 8,
  },
  logoStyleCard: {
    width: 74,
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  paletteCard: {
    width: '48%',
    flexGrow: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 10,
  },
  swatchDot: { width: 15, height: 15, borderRadius: 7.5, borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  designCard: {
    width: '48%',
    flexGrow: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: 8,
  },
  miniHero: {
    height: 58,
    borderRadius: radius.md,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  miniOrbA: { position: 'absolute', top: -12, right: -10, width: 36, height: 36, borderRadius: 18 },
  miniOrbB: { position: 'absolute', bottom: -14, left: -8, width: 32, height: 32, borderRadius: 16 },
  miniGridH: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: 'rgba(255,255,255,0.07)' },
  miniGridV: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: 'rgba(255,255,255,0.07)' },
  miniLineLg: { width: 34, height: 6, borderRadius: 3, opacity: 0.9 },
  miniLineSm: { width: 22, height: 4, borderRadius: 2, opacity: 0.65, marginTop: 5 },
});
