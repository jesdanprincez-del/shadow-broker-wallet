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
import { getAddress } from 'ethers';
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
  deriveRootAsync,
  deriveAccountFromRoot,
  privateKeyFromRoot,
  defaultAccountLabel,
  validatePrivateKey,
  hdAccountId,
  privateKeyAccountId,
} from '../core/wallet';
import type { UnlockMode, VaultAccountRecord, VaultData, VaultMeta } from '../core/vault';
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

export type AccountKind = 'hd' | 'privateKey';

export interface AccountInfo {
  /** Stable account id: `hd:<index>` or `pk:<lowercase address>`. */
  id: string;
  kind: AccountKind;
  /** BIP-44 index for derived accounts; null for imported private-key accounts. */
  index: number | null;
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
  activeAccountId: string;
  activeAccount: AccountInfo | null;
  /** True when the vault has a BIP-39 recovery phrase. Private-key-only wallets do not. */
  hasRecoveryPhrase: boolean;
  createWallet: (opts: {
    words: 12 | 24;
    unlockMode: UnlockMode;
    pin?: string;
    /** Phrase already shown to and verified by the user. */
    phrase?: string;
  }) => Promise<void>;
  importWallet: (phrase: string, opts: { unlockMode: UnlockMode; pin?: string }) => Promise<void>;
  /** Create a new private-key-only wallet from a raw private key. */
  importPrivateKeyWallet: (
    privateKey: string,
    opts: { label?: string; unlockMode: UnlockMode; pin?: string },
  ) => Promise<void>;
  unlockWithPinAction: (pin: string) => Promise<void>;
  unlockWithBiometricAction: () => Promise<void>;
  lock: () => void;
  addAccount: () => Promise<AccountInfo>;
  /** Add an imported private-key account to the current wallet. */
  importPrivateKey: (privateKey: string, label?: string) => Promise<AccountInfo>;
  renameAccount: (id: string, label: string) => Promise<void>;
  selectAccount: (id: string) => Promise<void>;
  setWalletName: (name: string) => Promise<void>;
  resetWallet: () => Promise<void>;
  /** Re-authenticate (biometric or PIN) and return the recovery phrase. Never log the result. */
  authorizeMnemonic: (reason: string) => Promise<string>;
  /** Re-authenticate and return the private key for an account (derived on demand or imported). Never log the result. */
  authorizePrivateKey: (accountId: string, reason: string) => Promise<string>;
  changePin: (oldPin: string, newPin: string) => Promise<void>;
  switchUnlockMode: (mode: UnlockMode, newPin?: string) => Promise<void>;
}


const WalletContext = createContext<WalletContextValue | null>(null);

function isCancel(err: unknown): boolean {
  return err instanceof VaultError && err.code === 'CANCELLED';
}

function cleanAccountLabel(label: string | undefined, fallback: string): string {
  const clean = (label ?? '').trim().slice(0, 32);
  return clean || fallback;
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const [phase, setPhase] = useState<WalletPhase>('loading');
  const [meta, setMeta] = useState<VaultMeta | null>(null);
  const [vaultData, setVaultData] = useState<VaultData | null>(null);

  const dekRef = useRef<Uint8Array | null>(null);
  const rootRef = useRef<HDNodeWallet | null>(null);
  const addressCacheRef = useRef<Map<string, string>>(new Map());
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
    addressCacheRef.current.clear();
  }, []);

  const applyUnlocked = useCallback(async (unlocked: { data: VaultData; dek: Uint8Array; meta: VaultMeta }) => {
    const root = unlocked.data.mnemonic ? await deriveRootAsync(unlocked.data.mnemonic) : null;
    clearSecrets();
    dekRef.current = unlocked.dek;
    rootRef.current = root;
    addressCacheRef.current.clear();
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

  const accounts = useMemo<AccountInfo[]>(() => {
    if (!vaultData) {
      return [];
    }
    const cache = addressCacheRef.current;
    return vaultData.accounts.map(a => {
      if (a.kind === 'hd') {
        if (!rootRef.current || a.index == null) {
          throw new Error('Wallet is locked');
        }
        let address = cache.get(a.id);
        if (!address) {
          address = deriveAccountFromRoot(rootRef.current, a.index).address;
          cache.set(a.id, address);
        }
        return {
          id: a.id,
          kind: 'hd' as const,
          index: a.index,
          label: a.label,
          address,
        };
      }
      // The account id (`pk:<lowercase address>`) is validated against the
      // imported key when the vault is unlocked; checksum it cheaply instead of
      // re-running secp256k1 address derivation on every render.
      return {
        id: a.id,
        kind: 'privateKey' as const,
        index: null,
        label: a.label,
        address: getAddress(a.id.slice(3)),
      };
    });
  }, [vaultData]);

  const activeAccount = useMemo(
    () => accounts.find(a => a.id === vaultData?.activeAccountId) ?? accounts[0] ?? null,
    [accounts, vaultData],
  );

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
        version: 2,
        mnemonic: phrase,
        accounts: [{ id: hdAccountId(0), kind: 'hd', label: defaultAccountLabel(0), index: 0 }],
        activeAccountId: hdAccountId(0),
        walletName: DEFAULT_WALLET_NAME,
        createdAt: now,
        wordCount: opts.words,
      };
      const unlocked = await createVaultStorage(data, { unlockMode: opts.unlockMode, pin: opts.pin });
      await applyUnlocked(unlocked);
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
        version: 2,
        mnemonic: check.normalized,
        accounts: [{ id: hdAccountId(0), kind: 'hd', label: defaultAccountLabel(0), index: 0 }],
        activeAccountId: hdAccountId(0),
        walletName: DEFAULT_WALLET_NAME,
        createdAt: now,
        wordCount: check.wordCount,
      };
      const unlocked = await createVaultStorage(data, { unlockMode: opts.unlockMode, pin: opts.pin });
      await applyUnlocked(unlocked);
    },
    [applyUnlocked],
  );

  const importPrivateKeyWallet = useCallback(
    async (
      privateKey: string,
      opts: { label?: string; unlockMode: UnlockMode; pin?: string },
    ) => {
      const existing = await readVaultMeta();
      if (existing) {
        throw new Error('A wallet already exists on this device');
      }
      const check = validatePrivateKey(privateKey);
      if (!check.valid || !check.normalized || !check.address) {
        throw new Error(check.error ?? 'Invalid private key');
      }
      const id = privateKeyAccountId(check.address);
      const label = cleanAccountLabel(opts.label, 'Imported Account 1');
      const now = new Date().toISOString();
      const data: VaultData = {
        version: 2,
        mnemonic: null,
        accounts: [{ id, kind: 'privateKey', label, privateKey: check.normalized }],
        activeAccountId: id,
        walletName: DEFAULT_WALLET_NAME,
        createdAt: now,
        wordCount: 0,
      };
      const unlocked = await createVaultStorage(data, { unlockMode: opts.unlockMode, pin: opts.pin });
      await applyUnlocked(unlocked);
    },
    [applyUnlocked],
  );

  const unlockWithPinAction = useCallback(
    async (pin: string) => {
      const unlocked = await unlockWithPin(pin);
      await applyUnlocked(unlocked);
    },
    [applyUnlocked],
  );

  const unlockWithBiometricAction = useCallback(async () => {
    const unlocked = await unlockWithBiometric('Unlock SHADOWLYNX WALLET');
    await applyUnlocked(unlocked);
  }, [applyUnlocked]);

  const addAccount = useCallback(async (): Promise<AccountInfo> => {
    if (!vaultData || !rootRef.current || !vaultData.mnemonic) {
      throw new Error('This wallet has no recovery phrase. Import a private key instead.');
    }
    const nextIndex =
      vaultData.accounts.reduce(
        (max, a) => Math.max(max, a.kind === 'hd' && a.index != null ? a.index : -1),
        -1,
      ) + 1;
    const id = hdAccountId(nextIndex);
    const label = defaultAccountLabel(nextIndex);
    const account: AccountInfo = {
      id,
      kind: 'hd',
      index: nextIndex,
      label,
      address: deriveAccountFromRoot(rootRef.current, nextIndex).address,
    };
    const record: VaultAccountRecord = { id, kind: 'hd', label, index: nextIndex };
    const next: VaultData = {
      ...vaultData,
      accounts: [...vaultData.accounts, record],
      activeAccountId: id,
    };
    await persistData(next);
    return account;
  }, [vaultData, persistData]);

  const importPrivateKey = useCallback(
    async (privateKey: string, label?: string): Promise<AccountInfo> => {
      if (!vaultData) {
        throw new Error('Wallet is locked');
      }
      const check = validatePrivateKey(privateKey);
      if (!check.valid || !check.normalized || !check.address) {
        throw new Error(check.error ?? 'Invalid private key');
      }
      const address = check.address;
      if (accounts.some(a => a.address.toLowerCase() === address.toLowerCase())) {
        throw new Error('This private key is already in your wallet');
      }
      const id = privateKeyAccountId(address);
      const importedCount = vaultData.accounts.filter(a => a.kind === 'privateKey').length;
      const clean = cleanAccountLabel(label, `Imported Account ${importedCount + 1}`);
      const record: VaultAccountRecord = {
        id,
        kind: 'privateKey',
        label: clean,
        privateKey: check.normalized,
      };
      const next: VaultData = {
        ...vaultData,
        accounts: [...vaultData.accounts, record],
        activeAccountId: id,
      };
      await persistData(next);
      return { id, kind: 'privateKey', index: null, label: clean, address };
    },
    [vaultData, persistData, accounts],
  );

  const renameAccount = useCallback(
    async (id: string, label: string) => {
      if (!vaultData) {
        throw new Error('Wallet is locked');
      }
      const clean = label.trim().slice(0, 32);
      if (!clean) {
        throw new Error('Account label cannot be empty');
      }
      if (!vaultData.accounts.some(a => a.id === id)) {
        throw new Error('Unknown account');
      }
      const next: VaultData = {
        ...vaultData,
        accounts: vaultData.accounts.map(a => (a.id === id ? { ...a, label: clean } : a)),
      };
      await persistData(next);
    },
    [vaultData, persistData],
  );

  const selectAccount = useCallback(
    async (id: string) => {
      if (!vaultData) {
        throw new Error('Wallet is locked');
      }
      if (!vaultData.accounts.some(a => a.id === id)) {
        throw new Error('Unknown account');
      }
      if (vaultData.activeAccountId === id) {
        return;
      }
      await persistData({ ...vaultData, activeAccountId: id });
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
      if (!data.mnemonic) {
        throw new Error('This wallet has no recovery phrase because it was imported from a private key.');
      }
      return data.mnemonic;
    },
    [authorize],
  );

  const authorizePrivateKey = useCallback(
    async (accountId: string, reason: string): Promise<string> => {
      const data = await authorize(reason);
      const record = data.accounts.find(a => a.id === accountId);
      if (!record) {
        throw new Error('Account not found');
      }
      if (record.kind === 'privateKey') {
        if (!record.privateKey) {
          throw new Error('Imported private key is missing from the vault');
        }
        return record.privateKey;
      }
      if (!data.mnemonic) {
        throw new Error('This wallet has no recovery phrase');
      }
      const root = rootRef.current ?? (await deriveRootAsync(data.mnemonic));
      return privateKeyFromRoot(root, record.index ?? 0);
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

  const value = useMemo<WalletContextValue>(
    () => ({
      phase,
      unlockMode: meta?.unlockMode ?? null,
      walletName: vaultData?.walletName ?? DEFAULT_WALLET_NAME,
      accounts,
      activeAccountId: vaultData?.activeAccountId ?? '',
      activeAccount,
      hasRecoveryPhrase: !!vaultData?.mnemonic,
      createWallet,
      importWallet,
      importPrivateKeyWallet,
      unlockWithPinAction,
      unlockWithBiometricAction,
      lock,
      addAccount,
      importPrivateKey,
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
      importPrivateKeyWallet,
      unlockWithPinAction,
      unlockWithBiometricAction,
      lock,
      addAccount,
      importPrivateKey,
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
