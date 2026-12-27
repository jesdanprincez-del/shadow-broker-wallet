import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import QRCode from 'react-native-qrcode-svg';
import { useTheme } from '../state/ThemeProvider';
import { useSettings } from '../state/SettingsContext';
import { useWallet } from '../state/WalletContext';
import { useChainData } from '../state/ChainDataContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, Header, Note, Pill, Screen } from '../components/ui';
import { TokenIcon } from '../components/TokenIcon';
import { Icon } from '../components/Icon';
import { NetworkBadge } from '../components/NetworkBadge';
import { fonts, radius } from '../theme';
import { keyOf } from '../core/tokens';

export function ReceiveScreen({ params }: { params?: Record<string, unknown> }) {
  const { colors } = useTheme();
  const { tokens } = useSettings();
  const wallet = useWallet();
  const data = useChainData();
  const nav = useNavigation();
  const { showToast } = useToast();

  const initialKey = typeof params?.tokenKey === 'string' ? params.tokenKey : null;
  const [selectedKey, setSelectedKey] = useState<string>(() => {
    if (initialKey) {
      return initialKey;
    }
    const native = tokens.find(t => t.native);
    return native ? keyOf(native) : '';
  });

  const address = wallet.activeAccount?.address ?? '';
  const token = useMemo(() => tokens.find(t => keyOf(t) === selectedKey) ?? tokens.find(t => t.native) ?? tokens[0], [tokens, selectedKey]);
  const chain = data.chain;

  const copy = () => {
    if (!address) {
      return;
    }
    Clipboard.setString(address);
    showToast('Address copied to clipboard', 'success');
  };

  const caption = token
    ? token.native
      ? `Only send ${chain.nativeName} (${token.symbol}) on ${chain.name} to this address.`
      : `Only send ${token.name} (${token.symbol}), a BEP-20 token on ${chain.name}, to this address.`
    : `Only send assets on ${chain.name} to this address.`;

  return (
    <Screen scroll>
      <Header title="Receive" subtitle={chain.name} onBack={nav.pop} right={<NetworkBadge />} />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 4 }} style={{ marginBottom: 12, flexGrow: 0 }}>
        {tokens.map(t => {
          const key = keyOf(t);
          const active = key === (token ? keyOf(token) : '');
          return (
            <Pressable
              key={key}
              onPress={() => setSelectedKey(key)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 7,
                paddingVertical: 6,
                paddingLeft: 6,
                paddingRight: 12,
                borderRadius: radius.pill,
                borderWidth: 1,
                backgroundColor: active ? colors.accentSoft : colors.surface,
                borderColor: active ? colors.accent : colors.border,
              }}
            >
              <TokenIcon token={t} size={24} />
              <Text style={{ fontFamily: fonts.semibold, fontSize: 12.5, color: active ? colors.accent : colors.textSecondary }}>{t.symbol}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={[styles.qrCard, { backgroundColor: '#FFFFFF', borderColor: colors.border }]}>
        <View style={styles.qrInner}>
          {address ? <QRCode value={address} size={218} color="#06090E" backgroundColor="#FFFFFF" ecl="M" /> : null}
        </View>
        <View style={{ alignItems: 'center', marginTop: 16, paddingHorizontal: 10 }}>
          <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: '#5B6B80', letterSpacing: 0.8 }}>WALLET ADDRESS</Text>
          <Text
            selectable
            testID="receive-address"
            style={{ fontFamily: fonts.medium, fontSize: 13.5, color: '#0B1220', textAlign: 'center', marginTop: 6, lineHeight: 20 }}
          >
            {address}
          </Text>
        </View>
      </View>

      <View style={{ marginTop: 14 }}>
        <Button title="Copy address" icon="copy" onPress={copy} testID="receive-copy" />
      </View>

      <Card tone="accent" style={{ marginTop: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {token ? <TokenIcon token={token} size={34} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.text }}>Send on {chain.shortName}</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2 }}>Chain ID {chain.chainId} · {token?.symbol}</Text>
          </View>
          <Pill label={chain.isTestnet ? 'TESTNET' : 'MAINNET'} tone={chain.isTestnet ? 'testnet' : 'success'} />
        </View>
        <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary, marginTop: 10, lineHeight: 19 }}>{caption}</Text>
      </Card>

      <View style={{ marginTop: 12 }}>
        <Note tone="warning" icon="warning">
          {chain.isTestnet
            ? 'Testnet assets are worthless and only for testing. Do not send real funds to this address on testnet. To receive real assets, switch the app to Mainnet (chain 56) first.'
            : 'Send only BNB Smart Chain (BEP-20 / BSC) assets to this address. Tokens sent from other networks or via unsupported bridges may be lost permanently.'}
        </Note>
      </View>

      <View style={{ marginTop: 12 }}>
        <Note tone="neutral" icon="info">
          This QR code encodes your public address only. It contains no private key or recovery phrase and is safe to share. Always verify the first and last characters before sending.
        </Note>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 18 }}>
        <Icon name="shieldCheck" size={13} color={colors.textMuted} />
        <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted }}>Account: {wallet.activeAccount?.label}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  qrCard: {
    borderRadius: radius.xxl,
    borderWidth: 1,
    paddingVertical: 24,
    paddingHorizontal: 18,
    alignItems: 'center',
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  qrInner: {
    padding: 14,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: '#E3E9F1',
    backgroundColor: '#FFFFFF',
  },
});
