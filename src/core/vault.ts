import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { decodeBase64, encodeBase64, randomBytes, toUtf8Bytes, toUtf8String } from 'ethers';
import * as Keychain from 'react-native-keychain';
import { STORAGE_KEYS, readJson, removeKey, writeJson } from './storage';

export type UnlockMode = 'biometric' | 'pin';

export const PIN_LENGTH = 6;
/** PBKDF2-SHA256 iterations for PIN wrapping. The PIN is additionally bound to a
 * random 256-bit pepper stored in Android Keystore, so offline guessing requires
 * compromising the device keystore first. */
export const KDF_ITERATIONS = 150_000;

const DEK_SERVICE = 'com.shadowbroker.wallet.dek';
const PEPPER_SERVICE = 'com.shadowbroker.wallet.pepper';

const VAULT_AAD = toUtf8Bytes('shadow-broker-wallet:vault:v1');
const WRAP_AAD = toUtf8Bytes('shadow-broker-wallet:dek-wrap:v1');

export type VaultErrorCode =
  | 'NOT_INITIALIZED'
  | 'CORRUPT'
  | 'WRONG_PIN'
  | 'WEAK_PIN'
  | 'INVALID_MODE'
  | 'CANCELLED'
  | 'BIOMETRIC_UNAVAILABLE'
  | 'KEYSTORE_UNAVAILABLE'
  | 'KEYSTORE_MISSING';

export class VaultError extends Error {
  code: VaultErrorCode;

  constructor(code: VaultErrorCode, message: string) {
    super(message);
    this.name = 'VaultError';
    this.code = code;
  }
}

export interface VaultAccountRecord {
  index: number;
  label: string;
}

/** The sensitive payload. Only ever stored encrypted. */
export interface VaultData {
  version: 1;
  mnemonic: string;
  accounts: VaultAccountRecord[];
  activeIndex: number;
  walletName: string;
  createdAt: string;
  wordCount: number;
}

export interface EncryptedValue {
  iv: string;
  data: string;
}

export interface VaultMeta {
  version: 1;
  unlockMode: UnlockMode;
  createdAt: string;
  kdf?: { salt: string; iterations: number };
  wrappedDek?: EncryptedValue;
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

export function isPinValid(pin: string): boolean {
  return /^\d{6}$/.test(pin ?? '');
}

export function encryptString(plaintext: string, key: Uint8Array, aad: Uint8Array): EncryptedValue {
  const iv = randomBytes(12);
  const cipher = gcm(key, iv, aad);
  const ciphertext = cipher.encrypt(toUtf8Bytes(plaintext));
  return { iv: encodeBase64(iv), data: encodeBase64(ciphertext) };
}

export function decryptString(payload: EncryptedValue, key: Uint8Array, aad: Uint8Array): string {
  const iv = decodeBase64(payload.iv);
  const ciphertext = decodeBase64(payload.data);
  if (iv.length !== 12 || ciphertext.length < 16) {
    throw new Error('Malformed ciphertext');
  }
  const plain = gcm(key, iv, aad).decrypt(ciphertext);
  return toUtf8String(plain);
}

function deriveKek(
  pin: string,
  pepper: Uint8Array,
  salt: Uint8Array,
  iterations: number,
): Uint8Array {
  return pbkdf2(sha256, toUtf8Bytes(pin), concatBytes(pepper, salt), {
    c: iterations,
    dkLen: 32,
  });
}

function isUserCancellation(error: unknown): boolean {
  const msg = String((error as any)?.message || error || '').toLowerCase();
  const code = String((error as any)?.code || '').toLowerCase();
  return /cancel|user_canceled|user canceled|negative button|authentication canceled/.test(
    `${msg} ${code}`,
  );
}

async function keychainSet(service: string, value: string, protect: boolean): Promise<void> {
  const levels = [Keychain.SECURITY_LEVEL.SECURE_HARDWARE, Keychain.SECURITY_LEVEL.ANY];
  let lastError: unknown;
  for (const level of levels) {
    try {
      const options: Parameters<typeof Keychain.setGenericPassword>[2] = {
        service,
        accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        securityLevel: level,
      };
      if (protect) {
        options.accessControl = Keychain.ACCESS_CONTROL.BIOMETRY_ANY_OR_DEVICE_PASSCODE;
        options.authenticationPrompt = {
          title: 'Authenticate to secure your wallet',
          cancel: 'Cancel',
        };
      }
      const result = await Keychain.setGenericPassword('sbw', value, options);
      if (result) {
        return;
      }
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error('Keystore rejected the secret');
}

async function keychainGet(service: string, protect: boolean, promptTitle: string): Promise<string> {
  try {
    const options: Parameters<typeof Keychain.getGenericPassword>[0] = { service };
    if (protect) {
      options.authenticationPrompt = { title: promptTitle, cancel: 'Cancel' };
    }
    const credentials = await Keychain.getGenericPassword(options);
    if (!credentials || !credentials.password) {
      throw new VaultError(
        'KEYSTORE_MISSING',
        'The Android Keystore entry for this wallet is missing. Restore from your recovery phrase.',
      );
    }
    return credentials.password;
  } catch (e) {
    if (e instanceof VaultError) {
      throw e;
    }
    if (isUserCancellation(e)) {
      throw new VaultError('CANCELLED', 'Authentication was cancelled');
    }
    throw new VaultError(
      'KEYSTORE_UNAVAILABLE',
      'Android Keystore could not unlock your wallet. If you changed your screen lock or biometrics, reset the wallet and restore from your recovery phrase.',
    );
  }
}

export function validateVaultData(raw: unknown): VaultData {
  const data = raw as VaultData;
  if (
    !data ||
    data.version !== 1 ||
    typeof data.mnemonic !== 'string' ||
    data.mnemonic.split(' ').length < 12 ||
    !Array.isArray(data.accounts) ||
    data.accounts.length === 0 ||
    typeof data.walletName !== 'string' ||
    typeof data.createdAt !== 'string'
  ) {
    throw new VaultError('CORRUPT', 'Wallet data is unreadable or corrupted');
  }
  const indexes = new Set<number>();
  for (const account of data.accounts) {
    if (
      !account ||
      !Number.isInteger(account.index) ||
      account.index < 0 ||
      typeof account.label !== 'string' ||
      indexes.has(account.index)
    ) {
      throw new VaultError('CORRUPT', 'Wallet account list is corrupted');
    }
    indexes.add(account.index);
  }
  if (!indexes.has(data.activeIndex)) {
    throw new VaultError('CORRUPT', 'Active account is missing from the wallet');
  }
  return data;
}

export async function readVaultMeta(): Promise<VaultMeta | null> {
  const meta = await readJson<VaultMeta | null>(STORAGE_KEYS.VAULT_META, null);
  if (!meta) {
    return null;
  }
  if (meta.version !== 1 || (meta.unlockMode !== 'pin' && meta.unlockMode !== 'biometric')) {
    throw new VaultError('CORRUPT', 'Wallet metadata is corrupted');
  }
  return meta;
}

async function decryptVaultData(dek: Uint8Array): Promise<VaultData> {
  const blob = await readJson<EncryptedValue | null>(STORAGE_KEYS.VAULT, null);
  if (!blob) {
    throw new VaultError('CORRUPT', 'Encrypted wallet data is missing');
  }
  try {
    const plain = decryptString(blob, dek, VAULT_AAD);
    return validateVaultData(JSON.parse(plain));
  } catch (e) {
    if (e instanceof VaultError) {
      throw e;
    }
    throw new VaultError(
      'CORRUPT',
      'Wallet data could not be decrypted with this key',
    );
  }
}

async function writeEncryptedVault(data: VaultData, dek: Uint8Array): Promise<void> {
  const blob = encryptString(JSON.stringify(data), dek, VAULT_AAD);
  await writeJson(STORAGE_KEYS.VAULT, blob);
}

async function wrapDekWithPin(
  dek: Uint8Array,
  pin: string,
): Promise<{ kdf: { salt: string; iterations: number }; wrappedDek: EncryptedValue }> {
  const pepper = randomBytes(32);
  const salt = randomBytes(16);
  const kek = deriveKek(pin, pepper, salt, KDF_ITERATIONS);
  const wrappedDek = encryptString(encodeBase64(dek), kek, WRAP_AAD);
  // The pepper lives in Android Keystore-encrypted storage. Without it, the PIN
  // hash in AsyncStorage cannot be attacked offline.
  await keychainSet(PEPPER_SERVICE, encodeBase64(pepper), false);
  return { kdf: { salt: encodeBase64(salt), iterations: KDF_ITERATIONS }, wrappedDek };
}

export interface UnlockedVault {
  data: VaultData;
  dek: Uint8Array;
  meta: VaultMeta;
}

/**
 * Encrypt and persist a new vault. In biometric mode the data-encryption key is
 * sealed in Android Keystore and reading it later requires biometric or device
 * credential authentication. In PIN mode the DEK is wrapped with a PBKDF2 key
 * derived from the PIN plus a Keystore-protected pepper.
 */
export async function createVaultStorage(
  data: VaultData,
  opts: { unlockMode: UnlockMode; pin?: string },
): Promise<UnlockedVault> {
  const dek = randomBytes(32);
  const meta: VaultMeta = {
    version: 1,
    unlockMode: opts.unlockMode,
    createdAt: data.createdAt,
  };

  if (opts.unlockMode === 'pin') {
    const pin = opts.pin ?? '';
    if (!isPinValid(pin)) {
      throw new VaultError('WEAK_PIN', `Your PIN must be exactly ${PIN_LENGTH} digits`);
    }
    try {
      const wrapped = await wrapDekWithPin(dek, pin);
      meta.kdf = wrapped.kdf;
      meta.wrappedDek = wrapped.wrappedDek;
    } catch {
      throw new VaultError(
        'KEYSTORE_UNAVAILABLE',
        'Android Keystore is unavailable, so a secure wallet cannot be created on this device.',
      );
    }
  } else {
    try {
      await keychainSet(DEK_SERVICE, encodeBase64(dek), true);
    } catch {
      await Keychain.resetGenericPassword({ service: DEK_SERVICE }).catch(() => false);
      throw new VaultError(
        'BIOMETRIC_UNAVAILABLE',
        'Device authentication is not available. Set a secure screen lock (biometric or PIN) on your device, or choose an App PIN instead.',
      );
    }
  }

  await writeEncryptedVault(data, dek);
  await writeJson(STORAGE_KEYS.VAULT_META, meta);
  return { data, dek, meta };
}

export async function unlockWithPin(pin: string): Promise<UnlockedVault> {
  const meta = await readVaultMeta();
  if (!meta) {
    throw new VaultError('NOT_INITIALIZED', 'No wallet exists on this device');
  }
  if (meta.unlockMode !== 'pin' || !meta.kdf || !meta.wrappedDek) {
    throw new VaultError('INVALID_MODE', 'This wallet uses device authentication, not a PIN');
  }
  const pepperB64 = await keychainGet(PEPPER_SERVICE, false, '');
  if (!isPinValid(pin)) {
    throw new VaultError('WRONG_PIN', 'Incorrect PIN');
  }
  let dek: Uint8Array;
  try {
    const pepper = decodeBase64(pepperB64);
    const salt = decodeBase64(meta.kdf.salt);
    const kek = deriveKek(pin, pepper, salt, meta.kdf.iterations);
    const encodedDek = decryptString(meta.wrappedDek, kek, WRAP_AAD);
    dek = decodeBase64(encodedDek);
  } catch {
    throw new VaultError('WRONG_PIN', 'Incorrect PIN');
  }
  const data = await decryptVaultData(dek);
  return { data, dek, meta };
}

export async function unlockWithBiometric(
  promptTitle = 'Unlock Shadow Broker Wallet',
): Promise<UnlockedVault> {
  const meta = await readVaultMeta();
  if (!meta) {
    throw new VaultError('NOT_INITIALIZED', 'No wallet exists on this device');
  }
  if (meta.unlockMode !== 'biometric') {
    throw new VaultError('INVALID_MODE', 'This wallet uses an app PIN, not device authentication');
  }
  const encodedDek = await keychainGet(DEK_SERVICE, true, promptTitle);
  let dek: Uint8Array;
  try {
    dek = decodeBase64(encodedDek);
  } catch {
    throw new VaultError('CORRUPT', 'Keystore entry is corrupted');
  }
  const data = await decryptVaultData(dek);
  return { data, dek, meta };
}

/**
 * Re-authenticate and return the decrypted vault for a sensitive operation
 * (signing, revealing the recovery phrase). Always triggers a fresh auth prompt.
 */
export async function reauthenticate(
  mode: UnlockMode,
  promptTitle: string,
): Promise<UnlockedVault> {
  return mode === 'biometric' ? unlockWithBiometric(promptTitle) : Promise.reject(
    new VaultError('INVALID_MODE', 'PIN re-authentication is handled by the PIN prompt'),
  );
}

/** Verify a PIN without returning secret material. */
export async function verifyPin(pin: string): Promise<boolean> {
  try {
    await unlockWithPin(pin);
    return true;
  } catch (e) {
    if (e instanceof VaultError && e.code === 'WRONG_PIN') {
      return false;
    }
    throw e;
  }
}

export async function updateVaultData(dek: Uint8Array, data: VaultData): Promise<void> {
  await writeEncryptedVault(data, dek);
}

export async function changePin(
  oldPin: string,
  newPin: string,
): Promise<{ data: VaultData; dek: Uint8Array }> {
  if (!isPinValid(newPin)) {
    throw new VaultError('WEAK_PIN', `Your PIN must be exactly ${PIN_LENGTH} digits`);
  }
  const { data, dek, meta } = await unlockWithPin(oldPin);
  const wrapped = await wrapDekWithPin(dek, newPin);
  meta.kdf = wrapped.kdf;
  meta.wrappedDek = wrapped.wrappedDek;
  await writeJson(STORAGE_KEYS.VAULT_META, meta);
  return { data, dek };
}

/** Switch an unlocked vault from PIN mode to Keystore-protected device auth. */
export async function enableBiometricMode(dek: Uint8Array): Promise<void> {
  const meta = await readVaultMeta();
  if (!meta) {
    throw new VaultError('NOT_INITIALIZED', 'No wallet exists on this device');
  }
  try {
    await keychainSet(DEK_SERVICE, encodeBase64(dek), true);
  } catch {
    throw new VaultError(
      'BIOMETRIC_UNAVAILABLE',
      'Device authentication is not available on this device. Set a screen lock and try again.',
    );
  }
  const next: VaultMeta = { version: 1, unlockMode: 'biometric', createdAt: meta.createdAt };
  await writeJson(STORAGE_KEYS.VAULT_META, next);
  await Keychain.resetGenericPassword({ service: PEPPER_SERVICE }).catch(() => false);
}

/** Switch an unlocked vault from device auth to app PIN. */
export async function enablePinMode(dek: Uint8Array, pin: string): Promise<void> {
  if (!isPinValid(pin)) {
    throw new VaultError('WEAK_PIN', `Your PIN must be exactly ${PIN_LENGTH} digits`);
  }
  const meta = await readVaultMeta();
  if (!meta) {
    throw new VaultError('NOT_INITIALIZED', 'No wallet exists on this device');
  }
  const wrapped = await wrapDekWithPin(dek, pin);
  const next: VaultMeta = {
    version: 1,
    unlockMode: 'pin',
    createdAt: meta.createdAt,
    kdf: wrapped.kdf,
    wrappedDek: wrapped.wrappedDek,
  };
  await writeJson(STORAGE_KEYS.VAULT_META, next);
  await Keychain.resetGenericPassword({ service: DEK_SERVICE }).catch(() => false);
}

export async function resetVaultStorage(): Promise<void> {
  await Promise.all([
    Keychain.resetGenericPassword({ service: DEK_SERVICE }).catch(() => false),
    Keychain.resetGenericPassword({ service: PEPPER_SERVICE }).catch(() => false),
  ]);
  await removeKey(STORAGE_KEYS.VAULT);
  await removeKey(STORAGE_KEYS.VAULT_META);
}
