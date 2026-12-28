import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { wordlists } from 'ethers';
import { Screen, Header, Card, Button, Note, Input, Spinner } from '../components/ui';
import { Icon, IconName } from '../components/Icon';
import { LogoLockup } from '../components/Logo';
import { PinPad } from '../components/PinPad';
import { fonts, radius } from '../theme';
import { useTheme } from '../state/ThemeProvider';
import { useWallet } from '../state/WalletContext';
import { generateMnemonic, validateMnemonic, deriveAddress, validatePrivateKey } from '../core/wallet';
import { VaultError, type UnlockMode } from '../core/vault';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Step = 'welcome' | 'create-options' | 'show-phrase' | 'verify' | 'import' | 'import-key' | 'unlock';

interface QuizQuestion {
  index: number;
  options: string[];
  correct: string;
}

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function buildQuiz(phrase: string): QuizQuestion[] {
  const list = phrase.split(' ');
  const positions = shuffled(list.map((_, i) => i))
    .slice(0, 3)
    .sort((a, b) => a - b);
  return positions.map(pos => {
    const correct = list[pos];
    const options = new Set<string>([correct]);
    let guard = 0;
    while (options.size < 4 && guard < 200) {
      guard += 1;
      const candidate = wordlists.en.getWord(Math.floor(Math.random() * 2048));
      if (!list.includes(candidate)) {
        options.add(candidate);
      }
    }
    return { index: pos, options: shuffled(Array.from(options)), correct };
  });
}

export function OnboardingScreen() {
  const { colors } = useTheme();
  const wallet = useWallet();
  const insets = useSafeAreaInsets();

  const [step, setStep] = useState<Step>('welcome');
  const [flow, setFlow] = useState<'create' | 'import' | 'privateKey'>('create');
  const [words, setWords] = useState<12 | 24>(12);
  const [phrase, setPhrase] = useState('');
  const [quiz, setQuiz] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Array<string | null>>([]);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
  const [keyText, setKeyText] = useState('');
  const [keyLabel, setKeyLabel] = useState('');
  const [keyVisible, setKeyVisible] = useState(false);
  const [method, setMethod] = useState<UnlockMode>('biometric');
  const [pinStage, setPinStage] = useState<'enter' | 'confirm'>('enter');
  const [firstPin, setFirstPin] = useState('');
  const [pinReset, setPinReset] = useState(0);
  const [pinError, setPinError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const importCheck = useMemo(() => (importText.trim() ? validateMnemonic(importText) : null), [importText]);
  const keyCheck = useMemo(() => (keyText.trim() ? validatePrivateKey(keyText) : null), [keyText]);
  const importAddress = useMemo(() => {
    if (importCheck?.valid && importCheck.normalized) {
      try {
        return deriveAddress(importCheck.normalized, 0);
      } catch {
        return null;
      }
    }
    return null;
  }, [importCheck]);

  const resetQuiz = () => {
    const q = buildQuiz(phrase);
    setQuiz(q);
    setAnswers(q.map(() => null));
    setQuizError(null);
  };

  const startCreate = () => {
    setFlow('create');
    setWords(12);
    setSubmitError(null);
    setStep('create-options');
  };

  const generateAndShow = (wordCount: 12 | 24) => {
    setWords(wordCount);
    setPhrase(generateMnemonic(wordCount));
    setStep('show-phrase');
  };

  const startImport = () => {
    setFlow('import');
    setImportText('');
    setSubmitError(null);
    setMethod('biometric');
    setStep('import');
  };

  const startImportKey = () => {
    setFlow('privateKey');
    setKeyText('');
    setKeyLabel('');
    setKeyVisible(false);
    setSubmitError(null);
    setMethod('biometric');
    setStep('import-key');
  };

  const importKeyContinue = () => {
    if (!keyCheck?.valid) {
      return;
    }
    setMethod('biometric');
    setPinStage('enter');
    setFirstPin('');
    setSubmitError(null);
    setPinError(null);
    setStep('unlock');
  };

  const importContinue = () => {
    if (!importCheck?.valid || !importCheck.normalized) {
      return;
    }
    setPhrase(importCheck.normalized);
    setWords(importCheck.wordCount === 24 ? 24 : 12);
    setMethod('biometric');
    setPinStage('enter');
    setFirstPin('');
    setSubmitError(null);
    setPinError(null);
    setStep('unlock');
  };

  const createContinue = () => {
    resetQuiz();
    setStep('verify');
  };

  const selectAnswer = (qIndex: number, option: string) => {
    if (answers[qIndex] != null) {
      return;
    }
    const next = [...answers];
    next[qIndex] = option;
    setAnswers(next);
    if (option !== quiz[qIndex].correct) {
      setQuizError('That word is not at this position. Check your written backup and try again.');
      return;
    }
    setQuizError(null);
    if (next.every((a, i) => a === quiz[i].correct)) {
      setMethod('biometric');
      setPinStage('enter');
      setFirstPin('');
      setSubmitError(null);
      setPinError(null);
      setStep('unlock');
    }
  };

  const retryQuiz = () => {
    resetQuiz();
  };

  const submit = async (pin?: string) => {
    if (busy) {
      return;
    }
    setBusy(true);
    setSubmitError(null);
    try {
      if (flow === 'create') {
        await wallet.createWallet({ words, phrase, unlockMode: method, pin });
      } else if (flow === 'import') {
        await wallet.importWallet(phrase, { unlockMode: method, pin });
      } else {
        await wallet.importPrivateKeyWallet(keyText, {
          label: keyLabel,
          unlockMode: method,
          pin,
        });
      }
      // On success the root switches to the unlocked app; clear local secrets.
      setPhrase('');
      setImportText('');
      setKeyText('');
      setKeyLabel('');
    } catch (e) {
      const err = e as VaultError;
      setSubmitError(err?.message || 'Could not create or import the wallet. Please try again.');
      setKeyVisible(false);
      setPinStage('enter');
      setFirstPin('');
      setPinReset(r => r + 1);
    } finally {
      setBusy(false);
    }
  };

  const onPinComplete = (entered: string) => {
    setPinError(null);
    if (pinStage === 'enter') {
      setFirstPin(entered);
      setPinStage('confirm');
      setPinReset(r => r + 1);
      return;
    }
    if (entered !== firstPin) {
      setPinError('PINs did not match. Choose a new PIN.');
      setPinStage('enter');
      setFirstPin('');
      setPinReset(r => r + 1);
      return;
    }
    submit(entered);
  };

  const backFromUnlock = () => {
    setSubmitError(null);
    setPinError(null);
    setFirstPin('');
    setPinStage('enter');
    setStep(flow === 'create' ? 'show-phrase' : flow === 'import' ? 'import' : 'import-key');
  };

  /* ── Welcome ─────────────────────────────────────────────────────────── */
  if (step === 'welcome') {
    const features: Array<{ icon: IconName; title: string; text: string }> = [
      { icon: 'shieldCheck', title: 'Self-custody by design', text: 'Keys are generated or imported and encrypted on this device — never uploaded.' },
      { icon: 'globe', title: 'BNB Smart Chain', text: 'Mainnet (chain 56) and testnet (chain 97), with BEP-20 tokens and swaps.' },
      { icon: 'fingerprint', title: 'Keystore protection', text: 'Unlock with biometrics or your device PIN, or an app PIN.' },
    ];
    return (
      <View style={[styles.welcome, { backgroundColor: colors.bg, paddingTop: insets.top + 36, paddingBottom: insets.bottom + 20 }]}>
        <View style={{ alignItems: 'center' }}>
          <LogoLockup size="lg" align="column" showTagline />
        </View>
        <View style={{ marginTop: 34, gap: 12 }}>
          {features.map(f => (
            <View key={f.title} style={[styles.featureRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={[styles.featureIcon, { backgroundColor: colors.accentSoft }]}>
                <Icon name={f.icon} size={19} color={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.text }}>{f.title}</Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 2, lineHeight: 18 }}>{f.text}</Text>
              </View>
            </View>
          ))}
        </View>
        <View style={{ flex: 1, minHeight: 20 }} />
        <Button title="Create new wallet" icon="plus" onPress={startCreate} testID="create-wallet" style={{ marginBottom: 10 }} />
        <Button title="Import recovery phrase" icon="key" variant="secondary" onPress={startImport} testID="import-wallet" style={{ marginBottom: 10 }} />
        <Button title="Import private key" icon="key" variant="outline" onPress={startImportKey} testID="import-private-key-wallet" />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 16, gap: 6 }}>
          <Icon name="lock" size={13} color={colors.textMuted} />
          <Text style={{ fontFamily: fonts.regular, fontSize: 11.5, color: colors.textMuted, textAlign: 'center', flexShrink: 1 }}>
            You alone control your recovery phrase, private keys and funds.
          </Text>
        </View>
      </View>
    );
  }

  /* ── Create options ──────────────────────────────────────────────────── */
  if (step === 'create-options') {
    return (
      <Screen scroll>
        <Header title="Create a new wallet" subtitle="Choose your recovery phrase length" onBack={() => setStep('welcome')} />
        <View style={{ height: 12 }} />
        {([12, 24] as const).map(count => {
          const selected = words === count;
          return (
            <Pressable
              key={count}
              onPress={() => setWords(count)}
              style={[
                styles.optionCard,
                { backgroundColor: selected ? colors.accentSoft : colors.surface, borderColor: selected ? colors.accent : colors.border },
              ]}
            >
              <View style={[styles.optionRadio, { borderColor: selected ? colors.accent : colors.borderStrong }]}>
                {selected ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent }} /> : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.semibold, fontSize: 16, color: colors.text }}>
                  {count} words {count === 12 ? '· Standard' : '· Maximum security'}
                </Text>
                <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 4, lineHeight: 18 }}>
                  {count === 12
                    ? '128 bits of entropy. Easy to write down and restore on any BEP-20 wallet.'
                    : '256 bits of entropy. Longer to write down, the strongest backup option.'}
                </Text>
              </View>
            </Pressable>
          );
        })}
        <Note tone="warning" icon="warning" style={{ marginTop: 14 }}>
          Your recovery phrase is the only way to restore this wallet. If you lose it, nobody — including us — can recover your funds.
        </Note>
        <View style={{ height: 22 }} />
        <Button title={`Generate ${words}-word phrase`} icon="shield" onPress={() => generateAndShow(words)} testID="generate-phrase" />
      </Screen>
    );
  }

  /* ── Show phrase ─────────────────────────────────────────────────────── */
  if (step === 'show-phrase') {
    const list = phrase.split(' ');
    return (
      <Screen scroll>
        <Header
          title="Your recovery phrase"
          subtitle={`${words} words · write down in order`}
          onBack={() => {
            setPhrase('');
            setStep('create-options');
          }}
        />
        <Note tone="warning" icon="warning" style={{ marginTop: 8 }}>
          Write these words on paper, in order, and store them offline. Never type them into a website, share them in chat, or save them as a screenshot or photo.
        </Note>
        <View style={styles.wordGrid}>
          {list.map((word, i) => (
            <View
              key={`${i}-${word}`}
              style={[
                styles.wordChip,
                {
                  flexBasis: words === 12 ? '31.5%' : '47.8%',
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text style={{ fontFamily: fonts.medium, fontSize: 11, color: colors.accent, width: 20 }}>{i + 1}</Text>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 14, color: colors.text }}>{word}</Text>
            </View>
          ))}
        </View>
        <Note tone="neutral" icon="info" style={{ marginTop: 12 }}>
          Copying to the clipboard is disabled for your protection. Screenshots are blocked across the app.
        </Note>
        <View style={{ height: 20 }} />
        <Button title="I have written it down" icon="check" onPress={createContinue} testID="phrase-written" />
      </Screen>
    );
  }

  /* ── Verify backup ───────────────────────────────────────────────────── */
  if (step === 'verify') {
    const allCorrect = answers.length > 0 && answers.every((a, i) => a === quiz[i]?.correct);
    return (
      <Screen scroll>
        <Header
          title="Verify your backup"
          subtitle="Select the correct word for each position"
          onBack={() => {
            setStep('show-phrase');
          }}
        />
        <View style={{ height: 6 }} />
        {quiz.map((q, qi) => (
          <Card key={q.index} style={{ marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
              <Text style={{ fontFamily: fonts.display, fontSize: 16, color: colors.text, flex: 1 }}>
                Word #{q.index + 1}
              </Text>
              {answers[qi] === q.correct ? <Icon name="checkCircle" size={18} color={colors.success} /> : null}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {q.options.map(opt => {
                const chosen = answers[qi] === opt;
                const isWrong = chosen && opt !== q.correct;
                const isRight = chosen && opt === q.correct;
                return (
                  <Pressable
                    key={opt}
                    onPress={() => selectAnswer(qi, opt)}
                    disabled={answers[qi] != null}
                    style={{
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      borderRadius: radius.md,
                      borderWidth: 1,
                      backgroundColor: isRight ? colors.successSoft : isWrong ? colors.dangerSoft : colors.surfaceAlt,
                      borderColor: isRight ? colors.success : isWrong ? colors.danger : colors.border,
                      opacity: answers[qi] != null && !chosen ? 0.45 : 1,
                    }}
                  >
                    <Text style={{ fontFamily: fonts.medium, fontSize: 14, color: isWrong ? colors.danger : colors.text }}>{opt}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Card>
        ))}
        {quizError ? (
          <View style={{ marginBottom: 10 }}>
            <Note tone="danger" icon="warning">{quizError}</Note>
          </View>
        ) : null}
        {answers.some((a, i) => a != null && a !== quiz[i].correct) || answers.some(a => a == null && quizError) ? (
          <Button title="Start verification again" variant="secondary" icon="refresh" onPress={retryQuiz} />
        ) : null}
        {allCorrect ? <Text style={{ fontFamily: fonts.medium, color: colors.success, textAlign: 'center' }}>Backup verified</Text> : null}
      </Screen>
    );
  }

  /* ── Import phrase ───────────────────────────────────────────────────── */
  if (step === 'import') {
    const canContinue = !!importCheck?.valid;
    return (
      <Screen scroll>
        <Header title="Import a wallet" subtitle="Enter your 12 or 24-word recovery phrase" onBack={() => setStep('welcome')} />
        <View style={{ height: 8 }} />
        <Input
          label="Recovery phrase"
          value={importText}
          onChangeText={setImportText}
          placeholder="word1 word2 word3 …"
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          secureTextEntry={false}
          inputStyle={{ fontFamily: fonts.medium, fontSize: 15, lineHeight: 24 }}
          right={
            <Pressable
              onPress={async () => {
                try {
                  const text = await Clipboard.getString();
                  if (text) {
                    setImportText(text);
                  }
                } catch {
                  // clipboard unavailable
                }
              }}
              style={{ paddingHorizontal: 10, paddingVertical: 8 }}
            >
              <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.accent }}>Paste</Text>
            </Pressable>
          }
          hint={importText.trim() ? `${importText.trim().split(/\s+/).filter(Boolean).length} words entered` : 'Separate each word with a space. Usually 12 or 24 words.'}
          error={importText.trim() && importCheck && !importCheck.valid ? importCheck.error : null}
        />
        {canContinue && importCheck?.normalized ? (
          <Card style={{ marginTop: 14 }} tone="accent">
            <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.accent, letterSpacing: 0.5 }}>FIRST ACCOUNT · m/44'/60'/0'/0/0</Text>
            <Text selectable style={{ fontFamily: fonts.medium, fontSize: 13.5, color: colors.text, marginTop: 6 }}>{importAddress}</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, marginTop: 6, lineHeight: 17 }}>
              Check that this address matches the wallet you are restoring before continuing.
            </Text>
          </Card>
        ) : null}
        <Note tone="info" icon="lock" style={{ marginTop: 14 }}>
          Your phrase is validated and encrypted entirely on this device. It is never sent to a server.
        </Note>
        <View style={{ height: 20 }} />
        <Button title="Continue" icon="chevronRight" disabled={!canContinue} onPress={importContinue} testID="import-continue" />
      </Screen>
    );
  }

  /* ── Import private key ──────────────────────────────────────────────── */
  if (step === 'import-key') {
    const canContinue = !!keyCheck?.valid;
    const formatError = keyText.trim() && keyCheck && !keyCheck.valid ? keyCheck.error : null;
    return (
      <Screen scroll>
        <Header title="Import private key" subtitle="Restore a single account from its private key" onBack={() => setStep('welcome')} />
        <View style={{ height: 8 }} />
        <Note tone="danger" icon="warning" style={{ marginBottom: 12 }}>
          A private key gives full control of this account. Never share it, and never type it into a website or chat. It is validated and encrypted on this device and never sent to a server.
        </Note>
        <Input
          label="Private key"
          value={keyText}
          onChangeText={setKeyText}
          placeholder="0x… or 64 hex characters"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          secureTextEntry={!keyVisible}
          error={formatError}
          hint={
            keyText.trim()
              ? keyCheck?.valid
                ? 'Valid private key format — check the address below.'
                : '64 hexadecimal characters; a leading 0x is optional.'
              : '64 hexadecimal characters; a leading 0x is optional.'
          }
          inputStyle={{ fontFamily: fonts.medium, fontSize: 14 }}
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Pressable
                onPress={async () => {
                  try {
                    const text = await Clipboard.getString();
                    if (text) {
                      setKeyText(text.trim());
                    }
                  } catch {
                    // clipboard unavailable
                  }
                }}
                style={{ paddingHorizontal: 8, paddingVertical: 11 }}
                accessibilityRole="button"
                accessibilityLabel="Paste private key"
              >
                <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.accent }}>Paste</Text>
              </Pressable>
              <Pressable
                onPress={() => setKeyVisible(v => !v)}
                style={{ paddingHorizontal: 8, paddingVertical: 11 }}
                accessibilityRole="button"
                accessibilityLabel={keyVisible ? 'Hide private key' : 'Show private key'}
              >
                <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: colors.textSecondary }}>{keyVisible ? 'Hide' : 'Show'}</Text>
              </Pressable>
            </View>
          }
        />
        {keyCheck?.valid && keyCheck.address ? (
          <Card style={{ marginTop: 14 }} tone="accent">
            <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: colors.accent, letterSpacing: 0.5 }}>DERIVED ADDRESS</Text>
            <Text selectable style={{ fontFamily: fonts.medium, fontSize: 13.5, color: colors.text, marginTop: 6 }} testID="onboarding-key-address">{keyCheck.address}</Text>
            <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, marginTop: 6, lineHeight: 17 }}>
              Check that this address matches the account you want to import before continuing.
            </Text>
          </Card>
        ) : null}
        <View style={{ height: 12 }} />
        <Input
          label="Account label (optional)"
          value={keyLabel}
          onChangeText={setKeyLabel}
          maxLength={32}
          placeholder="Imported Account 1"
          hint="Local nickname only. Up to 32 characters."
          testID="onboarding-key-label"
        />
        <Note tone="warning" icon="warning" style={{ marginTop: 12 }}>
          This creates a private-key-only wallet. There is no recovery phrase, so back up the private key offline — if you lose this device or the vault, only the private key can restore the account.
        </Note>
        <View style={{ height: 20 }} />
        <Button title="Continue" icon="chevronRight" disabled={!canContinue} onPress={importKeyContinue} testID="import-key-continue" />
      </Screen>
    );
  }

  /* ── Unlock method + PIN setup ───────────────────────────────────────── */
  const isPin = method === 'pin';
  return (
    <Screen scroll>
      <Header
        title="Secure your wallet"
        subtitle="Choose how to unlock this device"
        onBack={isPin && pinStage === 'confirm' ? backFromUnlock : backFromUnlock}
      />
      {pinStage === 'enter' && !busy ? (
        <>
          <Pressable
            onPress={() => {
              setMethod('biometric');
              setPinError(null);
              setSubmitError(null);
            }}
            style={[styles.optionCard, { backgroundColor: !isPin ? colors.accentSoft : colors.surface, borderColor: !isPin ? colors.accent : colors.border }]}
          >
            <View style={[styles.featureIcon, { backgroundColor: colors.accentSoft, marginRight: 12 }]}>
              <Icon name="fingerprint" size={20} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.text }}>Device authentication</Text>
              <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 3, lineHeight: 18 }}>
                Fingerprint, face or device screen lock. The vault key is sealed in Android Keystore. Recommended.
              </Text>
            </View>
            <View style={[styles.optionRadio, { borderColor: !isPin ? colors.accent : colors.borderStrong, marginLeft: 8 }]}>
              {!isPin ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent }} /> : null}
            </View>
          </Pressable>
          <Pressable
            onPress={() => {
              setMethod('pin');
              setPinError(null);
              setSubmitError(null);
              setPinStage('enter');
              setFirstPin('');
              setPinReset(r => r + 1);
            }}
            style={[styles.optionCard, { backgroundColor: isPin ? colors.accentSoft : colors.surface, borderColor: isPin ? colors.accent : colors.border }]}
          >
            <View style={[styles.featureIcon, { backgroundColor: colors.accentSoft, marginRight: 12 }]}>
              <Icon name="lock" size={20} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 15, color: colors.text }}>App PIN</Text>
              <Text style={{ fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted, marginTop: 3, lineHeight: 18 }}>
                A 6-digit PIN encrypts your vault together with a secret held in Android Keystore. Works without biometrics.
              </Text>
            </View>
            <View style={[styles.optionRadio, { borderColor: isPin ? colors.accent : colors.borderStrong, marginLeft: 8 }]}>
              {isPin ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent }} /> : null}
            </View>
          </Pressable>

          {submitError ? (
            <View style={{ marginTop: 12 }}>
              <Note tone="danger" icon="warning">{submitError}</Note>
            </View>
          ) : null}

          {!isPin ? (
            <>
              <View style={{ height: 14 }} />
              <Button
                title={
                  busy
                    ? 'Securing wallet…'
                    : flow === 'create'
                      ? 'Create wallet'
                      : flow === 'import'
                        ? 'Import wallet'
                        : 'Import private key wallet'
                }
                icon={busy ? undefined : 'fingerprint'}
                loading={busy}
                onPress={() => submit()}
                testID="submit-biometric"
              />
              <Text style={{ fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, textAlign: 'center', marginTop: 12, lineHeight: 18 }}>
                Your device must have a screen lock (PIN, pattern, password or biometrics) for this option.
              </Text>
            </>
          ) : null}
        </>
      ) : null}

      {isPin ? (
        <View style={{ alignItems: 'center', paddingTop: 8 }}>
          <View style={[styles.featureIcon, { backgroundColor: colors.accentSoft, width: 52, height: 52, borderRadius: 26, marginBottom: 12 }]}>
            <Icon name="lock" size={22} color={colors.accent} />
          </View>
          <Text style={{ fontFamily: fonts.display, fontSize: 19, color: colors.text }}>
            {pinStage === 'enter' ? 'Choose a 6-digit PIN' : 'Re-enter your PIN'}
          </Text>
          <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, marginTop: 6, textAlign: 'center', lineHeight: 19 }}>
            {pinStage === 'enter'
              ? 'Avoid guessable codes like 123456 or your birth year.'
              : 'Enter the same PIN once more to confirm.'}
          </Text>
          {pinError ? (
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.danger, marginTop: 10 }}>{pinError}</Text>
          ) : null}
          {submitError ? (
            <View style={{ marginTop: 10, width: '100%' }}>
              <Note tone="danger" icon="warning">{submitError}</Note>
            </View>
          ) : null}
          <View style={{ height: 14 }} />
          {busy ? (
            <View style={{ paddingVertical: 40, alignItems: 'center' }}>
              <Spinner size="large" />
              <Text style={{ fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, marginTop: 12 }}>
                Encrypting your vault…
              </Text>
            </View>
          ) : (
            <>
              <PinPad onComplete={onPinComplete} resetSignal={pinReset} />
              <Pressable onPress={backFromUnlock} hitSlop={8} style={{ marginTop: 10, padding: 8 }}>
                <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textSecondary }}>Use device authentication instead</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  setPinStage('enter');
                  setFirstPin('');
                  setPinError(null);
                  setPinReset(r => r + 1);
                }}
                hitSlop={8}
                style={{ marginTop: 2, padding: 8 }}
              >
                <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted }}>Start PIN over</Text>
              </Pressable>
            </>
          )}
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  welcome: { flex: 1, paddingHorizontal: 22 },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  featureIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: radius.xl,
    borderWidth: 1,
    marginBottom: 12,
  },
  optionRadio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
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
