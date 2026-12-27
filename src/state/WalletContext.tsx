import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import type { HDNodeWallet } from 'ethers';
import { SheetModal, Button } from '../components/ui';
import { PinPad } from '../components/PinPad';
import { fonts } from '../theme';
import { useTheme } from '../state/ThemeProvider';
import {
  DEFAULT_WALLET_NAME,
  autoLockDelayMs,
} from '../core/config';
import {
  generateMnemonic,
  validateMnemonic,
  deriveRoot,
  deriveAccountFromRoot,
  privateKeyFromRoot,
  defaultAccountLabel,
} from '../core/wallet';
import type { UnlockMode, VaultData, VaultMeta } from '../core/vault';
import {
  VaultError,
  PIN_LENGTH,
  createVaultStorage,
  enableBiometricMode,
  enablePinMode,
  readVaultMeta,
  reauthenticate,
  resetVaultStorage,
  unlockWithBiometric,
  unlockWithPin,
  updateVaultData,
  changePin as rewrapVaultPin,
} from '../core/vault';

export interface AccountInfo {
  index: number;
  label: string;
  address: string;
}

export type WalletPhase = 'loading' | 'no-wallet' | 'locked' | 'unlocked';

interface PinPromptState {
  title: string;
  subtitle?: string;
}

interface WalletContextValue {
  phase: WalletPhase;
  unlockMode: UnlockMode | null;
  walletName: string;
  accounts: AccountInfo[];
  activeIndex: number;
  activeAccount: AccountInfo | null;
  createWallet: (opts: {
    words: 12 | 24;
    unlockMode: UnlockMode;
    pin?: string;
    /** Phrase already shown to and verified by the user. */
    phrase?: string;
  }) => Promise<void>;
  importWallet: (phrase: string, opts: { unlockMode: UnlockMode; pin?: string }) => Promise<void>;
  unlockWithPinAction: (pin: string) => Promise<void>;
  unlockWithBiometricAction: () => Promise<void>;
  lock: () => void;
  addAccount: () => Promise<AccountInfo>;
  renameAccount: (index: number, label: string) => Promise<void>;
  selectAccount: (index: number) => Promise<void>;
  setWalletName: (name: string) => Promise<void>;
  resetWallet: () => Promise<void>;
  /** Re-authenticate (biometric or PIN) and return the recovery phrase. Never log the result. */
  authorizeMnemonic: (reason: string) => Promise<string>;
  /** Re-authenticate and derive a private key. Never log the result. */
  authorizePrivateKey: (index: number, reason: string) => Promise<string>;
  changePin: (oldPin: string, newPin: string) => Promise<void>;
  switchUnlockMode: (mode: UnlockMode, newPin?: string) => Promise<void>;
}


const WalletContext = createContext<WalletContextValue | null>(null);

function isCancel(err: unknown): boolean {
  return err instanceof VaultError && err.code === 'CANCELLED';
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const [phase, setPhase] = useState<WalletPhase>('loading');
  const [meta, setMeta] = useState<VaultMeta | null>(null);
  const [vaultData, setVaultData] = useState<VaultData | null>(null);

  const dekRef = useRef<Uint8Array | null>(null);
  const rootRef = useRef<HDNodeWallet | null>(null);
  const hiddenAtRef = useRef<number | null>(null);

  // PIN re-authentication prompt state (used while unlocked for sensitive actions).
  const [pinPrompt, setPinPrompt] = useState<PinPromptState | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinReset, setPinReset] = useState(0);
  const [pinBusy, setPinBusy] = useState(false);
  const pinResolver = useRef<{
    resolve: (result: { data: VaultData; dek: Uint8Array }) => void;
    reject: (err: Error) => void;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stored = await readVaultMeta();
        if (cancelled) {
          return;
        }
        setMeta(stored);
        setPhase(stored ? 'locked' : 'no-wallet');
      } catch {
        if (!cancelled) {
          setMeta(null);
          setPhase('no-wallet');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const clearSecrets = useCallback(() => {
    if (dekRef.current) {
      dekRef.current.fill(0);
    }
    dekRef.current = null;
    rootRef.current = null;
  }, []);

  const applyUnlocked = useCallback((unlocked: { data: VaultData; dek: Uint8Array; meta: VaultMeta }) => {
    clearSecrets();
    dekRef.current = unlocked.dek;
    rootRef.current = deriveRoot(unlocked.data.mnemonic);
    setVaultData(unlocked.data);
    setMeta(unlocked.meta);
    setPhase('unlocked');
  }, [clearSecrets]);

  const lock = useCallback(() => {
    clearSecrets();
    hiddenAtRef.current = null;
    setVaultData(null);
    setPhase(prev => (prev === 'unlocked' ? 'locked' : prev));
  }, [clearSecrets]);

  // Auto-lock after the app has been in the background for the configured delay.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background') {
        hiddenAtRef.current = Date.now();
      } else if (state === 'active' && hiddenAtRef.current != null) {
        const elapsed = Date.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (phase === 'unlocked' && elapsed >= autoLockDelayMs()) {
          lock();
        }
      }
    });
    return () => sub.remove();
  }, [phase, lock]);

  const persistData = useCallback(async (next: VaultData) => {
    const dek = dekRef.current;
    if (!dek) {
      throw new Error('Wallet is locked');
    }
    await updateVaultData(dek, next);
    setVaultData(next);
  }, []);

  const createWallet = useCallback(
    async (opts: {
      words: 12 | 24;
      unlockMode: UnlockMode;
      pin?: string;
      phrase?: string;
    }) => {
      const existing = await readVaultMeta();
      if (existing) {
        throw new Error('A wallet already exists on this device');
      }
      let phrase: string;
      if (opts.phrase) {
        const check = validateMnemonic(opts.phrase);
        if (!check.valid || !check.normalized) {
          throw new Error(check.error ?? 'Invalid recovery phrase');
        }
        if (check.wordCount !== opts.words) {
          throw new Error('Recovery phrase word count mismatch');
        }
        phrase = check.normalized;
      } else {
        phrase = generateMnemonic(opts.words);
      }
      const now = new Date().toISOString();
      const data: VaultData = {
        version: 1,
        mnemonic: phrase,
        accounts: [{ index: 0, label: defaultAccountLabel(0) }],
        activeIndex: 0,
        walletName: DEFAULT_WALLET_NAME,
        createdAt: now,
        wordCount: opts.words,
      };
      const unlocked = await createVaultStorage(data, { unlockMode: opts.unlockMode, pin: opts.pin });
      applyUnlocked(unlocked);
    },
    [applyUnlocked],
  );

  const importWallet = useCallback(
    async (phrase: string, opts: { unlockMode: UnlockMode; pin?: string }) => {
      const existing = await readVaultMeta();
      if (existing) {
        throw new Error('A wallet already exists on this device');
      }
      const check = validateMnemonic(phrase);
      if (!check.valid || !check.normalized) {
        throw new Error(check.error ?? 'Invalid recovery phrase');
      }
      const now = new Date().toISOString();
      const data: VaultData = {
        version: 1,
        mnemonic: check.normalized,
        accounts: [{ index: 0, label: defaultAccountLabel(0) }],
        activeIndex: 0,
        walletName: DEFAULT_WALLET_NAME,
        createdAt: now,
        wordCount: check.wordCount,
      };
      const unlocked = await createVaultStorage(data, { unlockMode: opts.unlockMode, pin: opts.pin });
      applyUnlocked(unlocked);
    },
    [applyUnlocked],
  );

  const unlockWithPinAction = useCallback(
    async (pin: string) => {
      const unlocked = await unlockWithPin(pin);
      applyUnlocked(unlocked);
    },
    [applyUnlocked],
  );

  const unlockWithBiometricAction = useCallback(async () => {
    const unlocked = await unlockWithBiometric('Unlock Shadow Broker Wallet');
    applyUnlocked(unlocked);
  }, [applyUnlocked]);

  const addAccount = useCallback(async (): Promise<AccountInfo> => {
    if (!vaultData || !rootRef.current) {
      throw new Error('Wallet is locked');
    }
    const nextIndex = vaultData.accounts.reduce((max, a) => Math.max(max, a.index), -1) + 1;
    const account: AccountInfo = {
      index: nextIndex,
      label: defaultAccountLabel(nextIndex),
      address: deriveAccountFromRoot(rootRef.current, nextIndex).address,
    };
    const next: VaultData = {
      ...vaultData,
      accounts: [...vaultData.accounts, { index: nextIndex, label: account.label }],
      activeIndex: nextIndex,
    };
    await persistData(next);
    return account;
  }, [vaultData, persistData]);

  const renameAccount = useCallback(
    async (index: number, label: string) => {
      if (!vaultData) {
        throw new Error('Wallet is locked');
      }
      const clean = label.trim().slice(0, 32);
      if (!clean) {
        throw new Error('Account label cannot be empty');
      }
      const next: VaultData = {
        ...vaultData,
        accounts: vaultData.accounts.map(a => (a.index === index ? { ...a, label: clean } : a)),
      };
      await persistData(next);
    },
    [vaultData, persistData],
  );

  const selectAccount = useCallback(
    async (index: number) => {
      if (!vaultData) {
        throw new Error('Wallet is locked');
      }
      if (!vaultData.accounts.some(a => a.index === index)) {
        throw new Error('Unknown account');
      }
      if (vaultData.activeIndex === index) {
        return;
      }
      await persistData({ ...vaultData, activeIndex: index });
    },
    [vaultData, persistData],
  );

  const setWalletName = useCallback(
    async (name: string) => {
      if (!vaultData) {
        throw new Error('Wallet is locked');
      }
      const clean = name.trim().slice(0, 32);
      if (!clean) {
        throw new Error('Wallet name cannot be empty');
      }
      await persistData({ ...vaultData, walletName: clean });
    },
    [vaultData, persistData],
  );

  const resetWallet = useCallback(async () => {
    await resetVaultStorage();
    clearSecrets();
    setVaultData(null);
    setMeta(null);
    setPhase('no-wallet');
  }, [clearSecrets]);

  /** Ask the user for the PIN and resolve with the freshly unlocked vault. */
  const requestPinUnlock = useCallback((title: string, subtitle?: string) => {
    return new Promise<{ data: VaultData; dek: Uint8Array }>((resolve, reject) => {
      pinResolver.current = { resolve, reject };
      setPinError(null);
      setPinReset(r => r + 1);
      setPinPrompt({ title, subtitle });
    });
  }, []);

  const closePinPrompt = useCallback((error?: Error) => {
    const resolver = pinResolver.current;
    pinResolver.current = null;
    setPinPrompt(null);
    setPinBusy(false);
    setPinError(null);
    if (error && resolver) {
      resolver.reject(error);
    }
  }, []);

  const handlePinComplete = useCallback(
    async (pin: string) => {
      if (pinBusy) {
        return;
      }
      setPinBusy(true);
      setPinError(null);
      try {
        const unlocked = await unlockWithPin(pin);
        const resolver = pinResolver.current;
        pinResolver.current = null;
        setPinPrompt(null);
        setPinBusy(false);
        resolver?.resolve({ data: unlocked.data, dek: unlocked.dek });
      } catch (e) {
        setPinBusy(false);
        setPinReset(r => r + 1);
        const code = e instanceof VaultError ? e.code : 'ERROR';
        if (code === 'WRONG_PIN') {
          setPinError('Incorrect PIN. Try again.');
        } else {
          closePinPrompt(e as Error);
        }
      }
    },
    [pinBusy, closePinPrompt],
  );

  const authorize = useCallback(
    async (reason: string): Promise<VaultData> => {
      if (meta?.unlockMode === 'biometric') {
        try {
          const unlocked = await reauthenticate('biometric', reason);
          return unlocked.data;
        } catch (e) {
          if (isCancel(e)) {
            throw new VaultError('CANCELLED', 'Authentication was cancelled');
          }
          throw e;
        }
      }
      const unlocked = await requestPinUnlock(reason);
      return unlocked.data;
    },
    [meta, requestPinUnlock],
  );

  const authorizeMnemonic = useCallback(
    async (reason: string): Promise<string> => {
      const data = await authorize(reason);
      return data.mnemonic;
    },
    [authorize],
  );

  const authorizePrivateKey = useCallback(
    async (index: number, reason: string): Promise<string> => {
      const data = await authorize(reason);
      const root = deriveRoot(data.mnemonic);
      return privateKeyFromRoot(root, index);
    },
    [authorize],
  );

  const changePin = useCallback(async (oldPin: string, newPin: string) => {
    if (!newPin || newPin.length !== PIN_LENGTH || !/^\d+$/.test(newPin)) {
      throw new VaultError('WEAK_PIN', `Your PIN must be exactly ${PIN_LENGTH} digits`);
    }
    // Verifies oldPin by unwrapping the DEK, then re-wraps the same DEK with the
    // new PIN and a fresh Keystore pepper. The encrypted vault itself is unchanged.
    await rewrapVaultPin(oldPin, newPin);
  }, []);

  const switchUnlockMode = useCallback(
    async (mode: UnlockMode, newPin?: string) => {
      if (!dekRef.current || !meta) {
        throw new Error('Wallet is locked');
      }
      if (mode === meta.unlockMode) {
        return;
      }
      if (mode === 'biometric') {
        await enableBiometricMode(dekRef.current);
      } else {
        await enablePinMode(dekRef.current, newPin ?? '');
      }
      const nextMeta = await readVaultMeta();
      setMeta(nextMeta);
    },
    [meta],
  );

  const accounts = useMemo<AccountInfo[]>(() => {
    if (!vaultData || !rootRef.current) {
      return [];
    }
    return vaultData.accounts.map(a => ({
      index: a.index,
      label: a.label,
      address: deriveAccountFromRoot(rootRef.current!, a.index).address,
    }));
  }, [vaultData]);

  const activeAccount = useMemo(
    () => accounts.find(a => a.index === vaultData?.activeIndex) ?? accounts[0] ?? null,
    [accounts, vaultData],
  );

  const value = useMemo<WalletContextValue>(
    () => ({
      phase,
      unlockMode: meta?.unlockMode ?? null,
      walletName: vaultData?.walletName ?? DEFAULT_WALLET_NAME,
      accounts,
      activeIndex: vaultData?.activeIndex ?? 0,
      activeAccount,
      createWallet,
      importWallet,
      unlockWithPinAction,
      unlockWithBiometricAction,
      lock,
      addAccount,
      renameAccount,
      selectAccount,
      setWalletName,
      resetWallet,
      authorizeMnemonic,
      authorizePrivateKey,
      changePin,
      switchUnlockMode,
    }),
    [
      phase,
      meta,
      vaultData,
      accounts,
      activeAccount,
      createWallet,
      importWallet,
      unlockWithPinAction,
      unlockWithBiometricAction,
      lock,
      addAccount,
      renameAccount,
      selectAccount,
      setWalletName,
      resetWallet,
      authorizeMnemonic,
      authorizePrivateKey,
      changePin,
      switchUnlockMode,
    ],
  );

  return (
    <WalletContext.Provider value={value}>
      {children}
      <SheetModal
        visible={pinPrompt != null}
        onClose={() => closePinPrompt(new VaultError('CANCELLED', 'Authentication was cancelled'))}
        title={pinPrompt?.title ?? 'Enter PIN'}
        testID="pin-prompt"
      >
        <View style={{ alignItems: 'center', paddingTop: 4 }}>
          <View
            style={{
              width: 54,
              height: 54,
              borderRadius: 27,
              backgroundColor: colors.accentSoft,
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 12,
            }}
          >
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 18, color: colors.accent }}>•••</Text>
          </View>
          <Text style={[styles.promptSubtitle, { color: colors.textSecondary }]}>
            {pinPrompt?.subtitle ?? 'Confirm your 6-digit app PIN to authorize this action.'}
          </Text>
          {pinError ? (
            <Text style={{ fontFamily: fonts.medium, fontSize: 13, color: colors.danger, marginTop: 10 }}>{pinError}</Text>
          ) : null}
          <View style={{ height: 16 }} />
          <PinPad onComplete={handlePinComplete} resetSignal={pinReset} disabled={pinBusy} />
          <Button
            title="Cancel"
            variant="ghost"
            size="md"
            onPress={() => closePinPrompt(new VaultError('CANCELLED', 'Authentication was cancelled'))}
            style={{ marginTop: 4, alignSelf: 'center' }}
            fullWidth={false}
          />
        </View>
      </SheetModal>
    </WalletContext.Provider>
  );
}

const styles = StyleSheet.create({
  promptSubtitle: {
    fontFamily: fonts.regular,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 290,
  },
});

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error('useWallet must be used inside WalletProvider');
  }
  return ctx;
}
