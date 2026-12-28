import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { useTheme } from '../state/ThemeProvider';
import { useWallet } from '../state/WalletContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, Header, Note, Screen } from '../components/ui';
import { Icon } from '../components/Icon';
import { fonts, radius } from '../theme';
import { VaultError } from '../core/vault';
import { shortAddress } from '../core/validation';

export function RevealSecretScreen({ params }: { params?: Record<string, unknown> }) {
  const { colors } = useTheme();
  const wallet = useWallet();
  const nav = useNavigation();
  const { showToast } = useToast();
  const kind = params?.kind === 'privateKey' ? 'privateKey' : 'mnemonic';
  const isMnemonic = kind === 'mnemonic';

  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Clear the secret from component state whenever the screen unmounts.
  useEffect(() => {
    return () => {
      setSecret(null);
    };
  }, []);

  const account = wallet.activeAccount;
  const isImported = account?.kind === 'privateKey';
  const mnemonicUnavailable = isMnemonic && !wallet.hasRecoveryPhrase;

  const reveal = async () => {
    if (busy) {
      return;
    }
    if (mnemonicUnavailable) {
      setError('This wallet has no recovery phrase because it was imported from a private key.');
      return;
    }
    if (!account) {
      setError('No active account.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const value = isMnemonic
        ? await wallet.authorizeMnemonic('Authenticate to reveal your recovery phrase')
        : await wallet.authorizePrivateKey(account.id, `Authenticate to reveal the private key for ${account.label}`);
      setSecret(value);
    } catch (e) {
      if (e instanceof VaultError && e.code === 'CANCELLED') {
        setError(null);
      } else {
        setError((e as Error)?.message || 'Authentication failed. Nothing was revealed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const goBack = () => {
    setSecret(null);
    nav.pop();
  };

  const words = secret && isMnemonic ? secret.split(' ') : [];

  return (
    <Screen scroll>
      <Header
        title={isMnemonic ? 'Recovery phrase' : 'Private key'}
        subtitle={isMnemonic ? 'Secret backup — never share' : `${account?.label ?? 'Account'}${isImported ? ' · imported' : ''} · ${shortAddress(account?.address ?? '', 5)}`}
        onBack={goBack}
      />

      {mnemonicUnavailable ? (
        <Note tone="warning" icon="warning">
          This wallet contains imported private keys only, so there is no recovery phrase to reveal. Back up each private key offline instead.
        </Note>
      ) : (
      <Note tone="danger" icon="warning">
        {isMnemonic
          ? 'Anyone who has these words can steal every asset in every account derived from this wallet, on any chain. Write them on paper offline and never type them into websites, chat apps or support forms.'
          : isImported
            ? 'Anyone who has this private key can move every asset in this account. This imported key is stored only inside the encrypted vault on this device.'
            : 'Anyone who has this private key can move every asset in this account. It is derived from your recovery phrase and is never stored in plaintext.'}
      </Note>
      )}

      {error ? (
        <View style={{ marginTop: 12 }}>
          <Note tone="danger" icon="warning">{error}</Note>
        </View>
      ) : null}

      <View style={{ marginTop: 16 }} />

      {secret ? (
        <>
          {isMnemonic ? (
            <>
              <View style={styles.wordGrid}>
                {words.map((word, i) => (
                  <View
                    key={`${i}-${word}`}
                    style={[
                      styles.wordChip,
                      {
                        flexBasis: words.length > 12 ? '47.8%' : '31.5%',
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <Text style={{ fontFamily: fonts.medium, fontSize: 11, color: colors.accent, width: 20 }}>{i + 1}</Text>
                    <Text selectable style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.text }} testID={`reveal-word-${i + 1}`}>{word}</Text>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <Card>
              <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, letterSpacing: 0.7 }}>PRIVATE KEY · {account?.label}</Text>
              <Text selectable testID="reveal-private-key" style={{ fontFamily: fonts.medium, fontSize: 14, color: colors.text, lineHeight: 22, marginTop: 8 }}>
                {secret}
              </Text>
              <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 10, lineHeight: 18 }}>
                {isImported
                  ? `This key controls ${account?.address}. It was imported and is stored encrypted inside this device's vault — never share it or store it unencrypted.`
                  : `This key controls ${account?.address}. It is derived from your recovery phrase on demand and is not stored in plaintext.`}
              </Text>
            </Card>
          )}

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
            <Button
              title="Copy"
              icon="copy"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => {
                Clipboard.setString(secret);
                showToast('Copied — paste carefully and clear your clipboard afterwards', 'success');
              }}
            />
            <Button
              title="Hide"
              icon="eyeOff"
              variant="outline"
              style={{ flex: 1 }}
              onPress={() => setSecret(null)}
              testID="hide-secret"
            />
          </View>

          <Pressable
            onPress={() => {
              Clipboard.setString(' ');
              setSecret(null);
              showToast('Cleared the clipboard');
            }}
            style={{ alignItems: 'center', paddingVertical: 14 }}
          >
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textSecondary }}>Clear clipboard &amp; hide</Text>
          </Pressable>
        </>
      ) : !mnemonicUnavailable ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
          <View style={[styles.lockCircle, { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder }]}>
            <Icon name={isMnemonic ? 'eye' : 'key'} size={28} color={colors.accent} />
          </View>
          <Text style={{ fontFamily: fonts.display, fontSize: 18, color: colors.text, marginTop: 16, textAlign: 'center' }}>
            {isMnemonic ? 'Reveal your recovery phrase?' : 'Reveal this account’s private key?'}
          </Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, marginTop: 8, textAlign: 'center', lineHeight: 19.5, maxWidth: 300 }}>
            {isMnemonic
              ? 'Your recovery phrase restores every derived account in this wallet. Imported private-key accounts are not covered by it. Make sure nobody can see your screen and you are somewhere private.'
              : isImported
                ? 'A private key controls only this account. You may need it to restore the account in another wallet. Back it up offline — it is not part of any recovery phrase.'
                : 'A private key controls only this account. You may need it to import the account into another wallet that does not support recovery phrases.'}
          </Text>
          <View style={{ height: 18 }} />
          <Button
            title={wallet.unlockMode === 'pin' ? 'Verify PIN to reveal' : 'Authenticate to reveal'}
            icon={wallet.unlockMode === 'pin' ? 'lock' : 'fingerprint'}
            onPress={reveal}
            loading={busy}
            style={{ alignSelf: 'stretch' }}
            testID="reveal-secret"
          />
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 12, textAlign: 'center', lineHeight: 18 }}>
            You will be asked to {wallet.unlockMode === 'pin' ? 'enter your app PIN' : 'confirm with biometrics or device authentication'} right now. The secret is never sent anywhere.
          </Text>
        </Card>
      ) : null}

      <View style={{ height: 8 }} />
      <Note tone="neutral" icon="shieldCheck">
        Screenshots, screen recordings and the recent-apps preview are blocked in this app. That does not stop someone from photographing your screen — always reveal secrets in private.
      </Note>
    </Screen>
  );
}

const styles = StyleSheet.create({
  lockCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  wordChip: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    borderWidth: 1,
  },
});
