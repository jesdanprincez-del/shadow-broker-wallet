import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../state/ThemeProvider';
import { useWallet } from '../state/WalletContext';
import { useNavigation } from '../state/NavigationContext';
import { useToast } from '../state/ToastContext';
import { Button, Card, Header, Note, Pill, Screen, SheetModal } from '../components/ui';
import { PinPad } from '../components/PinPad';
import { Icon, IconName } from '../components/Icon';
import { fonts } from '../theme';
import { VaultError } from '../core/vault';

type PinFlowState = { kind: 'closed' } | { kind: 'switch-to-pin'; stage: 'enter' | 'confirm'; first: string } | { kind: 'change'; stage: 'old' | 'new' | 'confirm'; oldPin: string; newPin: string };

export function SecurityScreen() {
  const { colors } = useTheme();
  const wallet = useWallet();
  const nav = useNavigation();
  const { showToast } = useToast();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pinFlow, setPinFlow] = useState<PinFlowState>({ kind: 'closed' });
  const [pinReset, setPinReset] = useState(0);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);

  const isPin = wallet.unlockMode === 'pin';

  const switchToBiometric = async () => {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await wallet.switchUnlockMode('biometric');
      showToast('Device authentication enabled', 'success');
    } catch (e) {
      setError((e as Error)?.message || 'Could not switch the unlock method');
    } finally {
      setBusy(false);
    }
  };

  const openPinFlow = () => {
    setPinError(null);
    setPinReset(r => r + 1);
    if (isPin) {
      setPinFlow({ kind: 'change', stage: 'old', oldPin: '', newPin: '' });
    } else {
      setPinFlow({ kind: 'switch-to-pin', stage: 'enter', first: '' });
    }
  };

  const closePinFlow = () => {
    if (pinBusy) {
      return;
    }
    setPinFlow({ kind: 'closed' });
    setPinError(null);
  };

  const finishSwitchToPin = async (pin: string) => {
    setPinBusy(true);
    setPinError(null);
    try {
      await wallet.switchUnlockMode('pin', pin);
      setPinFlow({ kind: 'closed' });
      showToast('App PIN enabled', 'success');
    } catch (e) {
      setPinError((e as Error)?.message || 'Could not enable the app PIN');
      setPinFlow({ kind: 'switch-to-pin', stage: 'enter', first: '' });
      setPinReset(r => r + 1);
    } finally {
      setPinBusy(false);
    }
  };

  const finishChangePin = async (oldPin: string, newPin: string) => {
    setPinBusy(true);
    setPinError(null);
    try {
      await wallet.changePin(oldPin, newPin);
      setPinFlow({ kind: 'closed' });
      showToast('PIN changed', 'success');
    } catch (e) {
      if (e instanceof VaultError && e.code === 'WRONG_PIN') {
        setPinError('Current PIN is incorrect. Start again.');
        setPinFlow({ kind: 'change', stage: 'old', oldPin: '', newPin: '' });
      } else {
        setPinError((e as Error)?.message || 'Could not change the PIN');
        setPinFlow({ kind: 'change', stage: 'old', oldPin: '', newPin: '' });
      }
      setPinReset(r => r + 1);
    } finally {
      setPinBusy(false);
    }
  };

  const onPinComplete = async (pin: string) => {
    if (pinBusy) {
      return;
    }
    setPinError(null);
    if (pinFlow.kind === 'switch-to-pin') {
      if (pinFlow.stage === 'enter') {
        setPinFlow({ kind: 'switch-to-pin', stage: 'confirm', first: pin });
        setPinReset(r => r + 1);
        return;
      }
      if (pin !== pinFlow.first) {
        setPinError('PINs did not match. Choose a new PIN.');
        setPinFlow({ kind: 'switch-to-pin', stage: 'enter', first: '' });
        setPinReset(r => r + 1);
        return;
      }
      await finishSwitchToPin(pin);
      return;
    }
    if (pinFlow.kind === 'change') {
      if (pinFlow.stage === 'old') {
        setPinFlow({ ...pinFlow, stage: 'new', oldPin: pin });
        setPinReset(r => r + 1);
        return;
      }
      if (pinFlow.stage === 'new') {
        setPinFlow({ ...pinFlow, stage: 'confirm', newPin: pin });
        setPinReset(r => r + 1);
        return;
      }
      if (pin !== pinFlow.newPin) {
        setPinError('New PINs did not match. Enter a new PIN again.');
        setPinFlow({ kind: 'change', stage: 'new', oldPin: pinFlow.oldPin, newPin: '' });
        setPinReset(r => r + 1);
        return;
      }
      await finishChangePin(pinFlow.oldPin, pin);
    }
  };

  const features: Array<{ icon: IconName; title: string; text: string }> = [
    {
      icon: 'key',
      title: 'AES-256-GCM vault',
      text: 'Your recovery phrase is encrypted on-device with a random 256-bit key. Private keys are derived only when signing and are never stored.',
    },
    {
      icon: 'shieldCheck',
      title: 'Android Keystore',
      text: isPin
        ? 'In PIN mode the vault key is wrapped with PBKDF2-SHA256 (150,000 iterations) using your PIN plus a random 256-bit secret sealed in Android Keystore.'
        : 'The vault key is sealed in Android Keystore and only released after biometric or device credential authentication.',
    },
    {
      icon: 'eyeOff',
      title: 'No screenshots or backups',
      text: 'Screenshots, screen recordings and the recent-apps preview are blocked. The vault is excluded from Android cloud backup and device transfer.',
    },
    {
      icon: 'clock',
      title: 'Automatic locking',
      text: 'The wallet locks two minutes after the app goes to the background, and every sensitive action asks for authentication again.',
    },
  ];

  const flowTitle =
    pinFlow.kind === 'switch-to-pin'
      ? pinFlow.stage === 'enter'
        ? 'Choose a 6-digit PIN'
        : 'Re-enter your PIN'
      : pinFlow.kind === 'change'
        ? pinFlow.stage === 'old'
          ? 'Enter your current PIN'
          : pinFlow.stage === 'new'
            ? 'Choose a new PIN'
            : 'Re-enter the new PIN'
        : '';
  const flowSubtitle =
    pinFlow.kind === 'switch-to-pin'
      ? 'The PIN encrypts your vault together with a secret held in Android Keystore. Avoid guessable codes.'
      : pinFlow.kind === 'change'
        ? pinFlow.stage === 'old'
          ? 'Confirm the PIN you use to unlock the app.'
          : pinFlow.stage === 'new'
            ? 'Pick a new 6-digit PIN you have not used before.'
            : 'Enter the new PIN once more to confirm.'
        : '';

  return (
    <Screen scroll>
      <Header title="Security center" subtitle="How your wallet is protected" onBack={nav.pop} />

      <Card tone={isPin ? 'accent' : 'default'}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={[styles.bigIcon, { backgroundColor: isPin ? colors.surface : colors.accentSoft }]}>
            <Icon name={isPin ? 'lock' : 'fingerprint'} size={24} color={colors.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, letterSpacing: 0.7 }}>UNLOCK METHOD</Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 19, color: colors.text, marginTop: 2 }}>
              {isPin ? 'App PIN' : 'Device authentication'}
            </Text>
          </View>
          <Pill label={isPin ? 'PIN' : 'BIOMETRIC'} tone={isPin ? 'gold' : 'success'} />
        </View>
        <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary, marginTop: 12, lineHeight: 19.5 }}>
          {isPin
            ? 'You unlock the app with a 6-digit PIN that you chose. The vault key is wrapped with a key derived from your PIN and a Keystore-protected secret, so copying the encrypted vault off the device is not enough to guess the PIN offline.'
            : 'Unlocking uses your device screen lock — fingerprint, face or device PIN/pattern/password — through Android Keystore. Only after you authenticate does the system release the vault key.'}
        </Text>
      </Card>

      {error ? (
        <View style={{ marginTop: 12 }}>
          <Note tone="danger" icon="warning">{error}</Note>
        </View>
      ) : null}

      <View style={{ height: 14 }} />
      {isPin ? (
        <>
          <Button title="Change app PIN" icon="lock" variant="secondary" onPress={openPinFlow} testID="change-pin" />
          <View style={{ height: 10 }} />
          <Button title="Switch to device authentication" icon="fingerprint" onPress={switchToBiometric} loading={busy} testID="switch-biometric" />
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 8, textAlign: 'center', lineHeight: 18 }}>
            Device authentication needs a secure screen lock on this device. If it is not available, the switch is cancelled without changing anything.
          </Text>
        </>
      ) : (
        <>
          <Button title="Switch to app PIN" icon="lock" variant="secondary" onPress={openPinFlow} testID="switch-pin" />
          <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 8, textAlign: 'center', lineHeight: 18 }}>
            Useful if biometrics are unreliable or you want a wallet-specific secret. Your encrypted vault and accounts stay the same.
          </Text>
        </>
      )}

      <View style={{ height: 18 }} />
      <Button
        title="Lock wallet now"
        icon="lock"
        variant="outline"
        onPress={() => wallet.lock()}
        testID="lock-now"
      />

      <Text style={[styles.section, { color: colors.textMuted }]}>WHAT PROTECTS YOU</Text>
      <Card>
        {features.map((f, idx) => (
          <View key={f.title} style={{ flexDirection: 'row', gap: 12, marginBottom: idx === features.length - 1 ? 0 : 16 }}>
            <View style={[styles.featureIcon, { backgroundColor: colors.surfaceAlt }]}>
              <Icon name={f.icon} size={18} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.text }}>{f.title}</Text>
              <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 3, lineHeight: 18.5 }}>{f.text}</Text>
            </View>
          </View>
        ))}
      </Card>

      <Text style={[styles.section, { color: colors.textMuted }]}>BACKUP & RECOVERY</Text>
      <Card padded={false} style={{ padding: 14 }}>
        <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary, lineHeight: 19.5 }}>
          The only backup that matters is your recovery phrase, written down offline. Android backup is disabled on purpose, and changing your screen lock or biometrics can invalidate Keystore-sealed keys. If that happens, remove the wallet and restore it from your recovery phrase.
        </Text>
        <View style={{ height: 12 }} />
        <Button
          title="Show recovery phrase"
          icon="eye"
          variant="secondary"
          size="md"
          onPress={() => nav.push('revealSecret', { kind: 'mnemonic' })}
        />
        <View style={{ height: 8 }} />
        <Button
          title="Show active account private key"
          icon="key"
          variant="ghost"
          size="md"
          onPress={() => nav.push('revealSecret', { kind: 'privateKey' })}
        />
      </Card>

      <View style={{ marginTop: 14 }}>
        <Note tone="warning" icon="warning">
          Never share your recovery phrase or private keys. Anyone who has them can take your funds. This app never asks for them outside the import screen, and no support agent will ever request them.
        </Note>
      </View>

      {/* PIN flow sheet */}
      <SheetModal
        visible={pinFlow.kind !== 'closed'}
        onClose={closePinFlow}
        title={flowTitle}
        testID="pin-flow-sheet"
      >
        <View style={{ alignItems: 'center', paddingTop: 2 }}>
          <View style={[styles.bigIcon, { backgroundColor: colors.accentSoft, width: 52, height: 52, borderRadius: 26, marginBottom: 10 }]}>
            <Icon name="lock" size={22} color={colors.accent} />
          </View>
          <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary, textAlign: 'center', lineHeight: 19, maxWidth: 300 }}>
            {flowSubtitle}
          </Text>
          {pinError ? (
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.danger, marginTop: 10, textAlign: 'center' }} testID="pin-flow-error">
              {pinError}
            </Text>
          ) : null}
          <View style={{ height: 14 }} />
          {pinBusy ? (
            <Text style={{ fontFamily: fonts.medium, fontSize: 13.5, color: colors.textMuted, paddingVertical: 60 }}>Securing…</Text>
          ) : (
            <PinPad onComplete={onPinComplete} resetSignal={pinReset} disabled={pinBusy} />
          )}
          <Button title="Cancel" variant="ghost" size="md" onPress={closePinFlow} disabled={pinBusy} style={{ marginTop: 2, alignSelf: 'center' }} fullWidth={false} />
        </View>
      </SheetModal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  bigIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  section: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    letterSpacing: 1.3,
    marginTop: 24,
    marginBottom: 10,
    marginLeft: 2,
  },
  featureIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
