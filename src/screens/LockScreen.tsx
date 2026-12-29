import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Note, SheetModal, Spinner } from '../components/ui';
import { LogoLockup } from '../components/Logo';
import { PinPad } from '../components/PinPad';
import { Icon } from '../components/Icon';
import { fonts } from '../theme';
import { useTheme } from '../state/ThemeProvider';
import { useWallet } from '../state/WalletContext';
import { VaultError } from '../core/vault';

export function LockScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const wallet = useWallet();
  const isPin = wallet.unlockMode === 'pin';

  const [pinReset, setPinReset] = useState(0);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);
  const [bioError, setBioError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const attemptedAuto = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const unlockBiometric = useCallback(async () => {
    if (bioBusy) {
      return;
    }
    setBioBusy(true);
    setBioError(null);
    try {
      await wallet.unlockWithBiometricAction();
    } catch (e) {
      if (!mounted.current) {
        return;
      }
      if (e instanceof VaultError && e.code === 'CANCELLED') {
        setBioError(null);
      } else {
        setBioError((e as Error)?.message || 'Device authentication failed. Try again.');
      }
      setBioBusy(false);
    }
  }, [bioBusy, wallet]);

  // Offer the system biometric / device-credential prompt as soon as the lock screen appears.
  useEffect(() => {
    if (!isPin && !attemptedAuto.current) {
      attemptedAuto.current = true;
      const timer = setTimeout(() => {
        unlockBiometric();
      }, 350);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isPin, unlockBiometric]);

  const onPinComplete = async (pin: string) => {
    if (pinBusy) {
      return;
    }
    setPinBusy(true);
    setPinError(null);
    try {
      await wallet.unlockWithPinAction(pin);
    } catch (e) {
      setPinBusy(false);
      setPinReset(r => r + 1);
      if (e instanceof VaultError && e.code === 'WRONG_PIN') {
        setPinError('Incorrect PIN. Try again.');
      } else {
        setPinError((e as Error)?.message || 'Unable to unlock the wallet.');
      }
    }
  };

  const handleReset = async () => {
    setResetBusy(true);
    try {
      await wallet.resetWallet();
      setResetOpen(false);
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.bg, paddingTop: insets.top + 16 }]}>
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', paddingHorizontal: 24, paddingBottom: insets.bottom + 20 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ marginTop: 14 }}>
          <LogoLockup size="md" align="column" />
        </View>

        <View style={[styles.lockBadge, { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder }]}>
          <Icon name={isPin ? 'lock' : 'fingerprint'} size={18} color={colors.accent} />
        </View>

        <Text style={[styles.title, { color: colors.text }]}>{isPin ? 'Enter your PIN' : 'Wallet locked'}</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>
          {isPin
            ? 'Enter your 6-digit app PIN to decrypt your vault.'
            : 'Authenticate with your fingerprint, face or device screen lock to decrypt your vault.'}
        </Text>

        {isPin ? (
          <>
            <View style={{ height: 18 }} />
            {pinBusy ? (
              <View style={{ alignItems: 'center', paddingVertical: 28 }}>
                <Spinner size="large" color={colors.accent} />
                <Text style={[styles.smallNote, { color: colors.textMuted }]}>Unlocking your vault…</Text>
              </View>
            ) : (
              <>
                {pinError ? (
                  <Text style={[styles.error, { color: colors.danger }]}>{pinError}</Text>
                ) : null}
                <PinPad onComplete={onPinComplete} resetSignal={pinReset} disabled={pinBusy} />
              </>
            )}
          </>
        ) : (
          <View style={{ alignItems: 'center', marginTop: 26, width: '100%' }}>
            {bioError ? (
              <View style={{ width: '100%', marginBottom: 14 }}>
                <Note tone="danger" icon="warning">{bioError}</Note>
              </View>
            ) : null}
            <Button
              title={bioBusy ? 'Waiting for authentication…' : 'Unlock with device authentication'}
              icon="fingerprint"
              onPress={unlockBiometric}
              loading={bioBusy}
              testID="unlock-biometric"
            />
            <Text style={[styles.smallNote, { color: colors.textMuted }]}>
              The vault key is sealed in Android Keystore and only released after you authenticate.
            </Text>
          </View>
        )}

        <View style={{ flex: 1, minHeight: 26 }} />

        <Button
          title="Forgot PIN or need to reset?"
          variant="ghost"
          size="sm"
          onPress={() => setResetOpen(true)}
          disabled={pinBusy}
          testID="forgot-pin"
        />
        <View style={[styles.secureRow, { marginTop: 4 }]}>
          <Icon name="shieldCheck" size={13} color={colors.textMuted} />
          <Text style={[styles.secureText, { color: colors.textMuted }]}>
            Locked after 2 minutes in the background · Screenshots blocked
          </Text>
        </View>
      </ScrollView>

      <SheetModal
        visible={resetOpen}
        onClose={() => !resetBusy && setResetOpen(false)}
        title="Reset this wallet?"
        footer={
          <>
            <Button title="Yes, remove wallet from this device" variant="danger" onPress={handleReset} loading={resetBusy} testID="confirm-reset" />
            <Button title="Cancel" variant="ghost" size="md" onPress={() => setResetOpen(false)} disabled={resetBusy} style={{ marginTop: 6 }} />
          </>
        }
      >
        <Note tone="warning" icon="warning">
          This permanently deletes the encrypted vault, its Keystore keys and all local account labels on this device. It cannot be undone.
        </Note>
        <Text style={[styles.sheetText, { color: colors.textSecondary }]}>
          Your funds are NOT lost as long as you have your recovery phrase. After resetting you can import the same recovery phrase to restore every account and balance.
        </Text>
        <Text style={[styles.sheetText, { color: colors.textMuted }]}>
          If you do not have the recovery phrase, do not reset — the funds cannot be recovered without it. The local activity journal is kept as a record of past transactions.
        </Text>
      </SheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  lockBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
  },
  title: { fontFamily: fonts.display, fontSize: 23, marginTop: 14, textAlign: 'center' },
  subtitle: { fontFamily: fonts.regular, fontSize: 13.5, marginTop: 8, textAlign: 'center', lineHeight: 20, maxWidth: 310 },
  error: { fontFamily: fonts.medium, fontSize: 13, marginBottom: 6, textAlign: 'center' },
  smallNote: { fontFamily: fonts.regular, fontSize: 12.5, textAlign: 'center', marginTop: 16, lineHeight: 18, maxWidth: 310 },
  secureRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  secureText: { fontFamily: fonts.regular, fontSize: 11.5, textAlign: 'center' },
  sheetText: { fontFamily: fonts.regular, fontSize: 13.5, lineHeight: 20, marginTop: 12 },
});
