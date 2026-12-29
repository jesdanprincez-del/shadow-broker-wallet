import React, { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { useTheme } from '../state/ThemeProvider';
import { useSettings } from '../state/SettingsContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, Header, Note, Pill, Screen, SheetModal } from '../components/ui';
import { Icon } from '../components/Icon';
import { fonts } from '../theme';
import { CHAINS, type ChainId, type NetworkKey } from '../core/chains';
import { dexesForChain } from '../core/dexes';

const ORDER: NetworkKey[] = ['mainnet', 'testnet'];

export function NetworkScreen() {
  const { colors } = useTheme();
  const { settings, setNetwork } = useSettings();
  const nav = useNavigation();
  const { showToast } = useToast();
  const [pending, setPending] = useState<NetworkKey | null>(null);

  const target = pending ? CHAINS[pending === 'testnet' ? 97 : 56] : null;

  const confirmSwitch = () => {
    if (!pending) {
      return;
    }
    setNetwork(pending);
    const name = CHAINS[pending === 'testnet' ? 97 : 56].name;
    setPending(null);
    showToast(`Switched to ${name}`, 'success');
    nav.pop();
  };

  return (
    <Screen scroll>
      <Header title="Network" subtitle="Choose where transactions are read and sent" onBack={nav.pop} />

      <Note tone="info" icon="info">
        The same wallet address exists on both networks, but balances, tokens, activity and swaps are separate. Fiat estimates are shown on mainnet only. Your recovery phrase never leaves this device when switching.
      </Note>

      <View style={{ height: 16 }} />

      {ORDER.map(key => {
        const chain = CHAINS[(key === 'testnet' ? 97 : 56) as ChainId];
        const selected = settings.network === key;
        return (
          <Pressable
            key={key}
            testID={`network-option-${key}`}
            onPress={() => {
              if (!selected) {
                setPending(key);
              }
            }}
            style={({ pressed }) => [
              {
                backgroundColor: selected ? colors.accentSoft : colors.surface,
                borderColor: selected ? colors.accent : colors.border,
                borderWidth: 1,
                borderRadius: 22,
                padding: 16,
                marginBottom: 12,
                opacity: pressed ? 0.82 : 1,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: chain.isTestnet ? colors.testnetSoft : colors.successSoft,
                }}
              >
                <Icon name={chain.isTestnet ? 'warning' : 'shieldCheck'} size={20} color={chain.isTestnet ? colors.testnet : colors.success} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.display, fontSize: 17, color: colors.text }}>{chain.name}</Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 2 }}>
                  Chain ID {chain.chainId} · {chain.rpcUrls.length} public RPC endpoints
                </Text>
              </View>
              {selected ? (
                <Icon name="checkCircle" size={22} color={colors.accent} />
              ) : (
                <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: colors.borderStrong }} />
              )}
            </View>

            <View style={{ marginTop: 12, gap: 6 }}>
              <Row label="Native coin" value={chain.nativeName} />
              <Row label="Explorer" value={chain.explorerUrl.replace('https://', '')} />
              <Row
                label="Swaps"
                value={`${dexesForChain(chain.chainId).length} verified DEX router${dexesForChain(chain.chainId).length === 1 ? '' : 's'} · direct & 2-hop`}
              />
              <Row label="Fiat values" value={chain.isTestnet ? 'Not available on testnet' : 'Available (public price feeds)'} />
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              {chain.isTestnet ? <Pill label="TEST COINS ONLY" tone="testnet" icon="warning" /> : <Pill label="REAL FUNDS" tone="success" icon="shield" />}
              {selected ? <Pill label="CURRENT NETWORK" tone="gold" /> : null}
            </View>
          </Pressable>
        );
      })}

      <Card>
        <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.text }}>Links</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <Button
            title="Testnet faucet"
            icon="external"
            variant="secondary"
            size="md"
            style={{ flex: 1 }}
            onPress={() => Linking.openURL(CHAINS[97].faucetUrl).catch(() => showToast('Could not open the browser', 'danger'))}
          />
          <Button
            title="BscScan"
            icon="external"
            variant="secondary"
            size="md"
            style={{ flex: 1 }}
            onPress={() => Linking.openURL(CHAINS[settings.network === 'testnet' ? 97 : 56].explorerUrl).catch(() => showToast('Could not open the browser', 'danger'))}
          />
        </View>
        <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 10, lineHeight: 18 }}>
          External websites are opened in your browser. Never enter your recovery phrase or private key into a website — neither is ever needed to request testnet funds or view a transaction.
        </Text>
      </Card>

      <SheetModal
        visible={pending != null}
        onClose={() => setPending(null)}
        title={target ? `Switch to ${target.shortName}?` : 'Switch network'}
        testID="network-confirm-sheet"
        footer={<Button title={target ? `Switch to ${target.shortName}` : 'Switch'} onPress={confirmSwitch} testID="confirm-network-switch" />}
      >
        {target ? (
          <>
            <Note tone={target.isTestnet ? 'warning' : 'info'} icon={target.isTestnet ? 'warning' : 'info'}>
              {target.isTestnet
                ? 'Testnet is for testing only. Test BNB (tBNB) and test tokens have no real value. Do not expect real prices or liquidity.'
                : 'Mainnet uses real BNB and real BEP-20 tokens. Transactions cost real money and cannot be reversed.'}
            </Note>
            <Text style={{ fontFamily: fonts.regular, fontSize: 13.5, color: colors.textSecondary, marginTop: 12, lineHeight: 20 }}>
              {target.isTestnet
                ? 'You will see your testnet balances and testnet activity. Swaps use the verified PancakeSwap V2 testnet router (direct & 2-hop). To try swaps you may need testnet liquidity — the faucet gives you tBNB.'
                : 'You will see your mainnet balances and mainnet activity. Double-check the network badge before every transaction.'}
            </Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 10, lineHeight: 18 }}>
              Token display settings apply per token and stay as configured. The wallet address does not change.
            </Text>
          </>
        ) : null}
      </SheetModal>
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted }}>{label}</Text>
      <Text style={{ fontFamily: fonts.medium, fontSize: 12.5, color: colors.textSecondary, flex: 1, textAlign: 'right' }}>{value}</Text>
    </View>
  );
}
