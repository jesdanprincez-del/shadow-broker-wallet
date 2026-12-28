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
import { fonts, radius } from '../theme';
import { APP_VERSION } from '../core/config';
import { CURRENCIES, formatFiat } from '../core/precision';
import { shortAddress } from '../core/validation';
import { addressColor } from '../core/format';

const PRECISION_OPTIONS: Array<{ value: number | null; label: string; hint: string }> = [
  { value: null, label: 'Native (full)', hint: 'Show each token with all of its own decimals, trailing zeros trimmed' },
  { value: 0, label: '0 decimals', hint: 'Whole tokens only' },
  { value: 2, label: '2 decimals', hint: 'e.g. 1.23' },
  { value: 4, label: '4 decimals', hint: 'e.g. 1.2345' },
  { value: 6, label: '6 decimals', hint: 'e.g. 1.234567' },
  { value: 8, label: '8 decimals', hint: 'e.g. 1.23456789' },
];

const APPEARANCE_OPTIONS: Array<{ value: AppearanceMode; label: string; icon: 'globe' | 'sun' | 'moon' }> = [
  { value: 'system', label: 'System', icon: 'globe' },
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
];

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
          <Divider />
          <ListRow
            icon="coins"
            title="Default display precision"
            subtitle="Display only — never changes balances or transaction amounts"
            right={<Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textSecondary }}>{precisionLabel}</Text>}
            onPress={() => setPrecisionOpen(true)}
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
            last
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
          This only changes how many decimal places are shown. Stored balances, exact amounts you send and on-chain values are never rounded or altered. Per-token settings override this default.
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
        <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, marginTop: 4 }}>
          Tokens with fewer decimals (e.g. 6) show at most their own native precision. Custom per-token precision is set from each token&apos;s detail screen. Network: chain {chainId}.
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
});
