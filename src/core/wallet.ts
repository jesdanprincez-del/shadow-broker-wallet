import { HDNodeWallet, Mnemonic, Wallet, randomBytes, toUtf8Bytes } from 'ethers';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha512 } from '@noble/hashes/sha2.js';

export const DEFAULT_DERIVATION_PREFIX = "m/44'/60'/0'/0";

export function derivationPath(index: number): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new Error('Account index must be a non-negative integer');
  }
  return `${DEFAULT_DERIVATION_PREFIX}/${index}`;
}

/**
 * Generate a fresh BIP-39 recovery phrase using OS-backed secure randomness
 * (ethers.randomBytes → crypto.getRandomValues, polyfilled by
 * react-native-get-random-values on Android).
 */
export function generateMnemonic(words: 12 | 24 = 12): string {
  const entropyBytes = words === 24 ? 32 : 16;
  const entropy = randomBytes(entropyBytes);
  return Mnemonic.fromEntropy(entropy, '').phrase;
}

export function normalizeMnemonic(input: string): string {
  return (input ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean).join(' ');
}

export interface MnemonicValidation {
  valid: boolean;
  normalized?: string;
  wordCount: number;
  error?: string;
}

export function validateMnemonic(input: string): MnemonicValidation {
  const normalized = normalizeMnemonic(input);
  const wordCount = normalized ? normalized.split(' ').length : 0;
  if (!normalized) {
    return { valid: false, wordCount, error: 'Enter your recovery phrase' };
  }
  if (![12, 15, 18, 21, 24].includes(wordCount)) {
    return {
      valid: false,
      wordCount,
      error: `Recovery phrases have 12 or 24 words (you entered ${wordCount})`,
    };
  }
  try {
    const mnemonic = Mnemonic.fromPhrase(normalized);
    const canonical = mnemonic.phrase;
    return { valid: true, normalized: canonical, wordCount };
  } catch {
    return {
      valid: false,
      wordCount,
      error: 'Invalid recovery phrase — check the spelling and word order',
    };
  }
}

/**
 * Derive the BIP-32 root once per mnemonic (PBKDF2 is only run once), then
 * derive accounts cheaply at m/44'/60'/0'/0/{index}.
 */
export function deriveRoot(phrase: string): HDNodeWallet {
  const normalized = normalizeMnemonic(phrase);
  return HDNodeWallet.fromSeed(Mnemonic.fromPhrase(normalized).computeSeed());
}

/**
 * Same BIP-39 seed / BIP-32 root as `deriveRoot`, but yields to the JS event
 * loop between PBKDF2 windows so unlocking does not freeze the UI.
 */
export async function deriveRootAsync(phrase: string): Promise<HDNodeWallet> {
  const normalized = normalizeMnemonic(phrase);
  const mnemonic = Mnemonic.fromPhrase(normalized);
  const seed = await pbkdf2Async(
    sha512,
    toUtf8Bytes(mnemonic.phrase.normalize('NFKD')),
    toUtf8Bytes('mnemonic'.normalize('NFKD')),
    { c: 2048, dkLen: 64, asyncTick: 16 },
  );
  return HDNodeWallet.fromSeed(seed);
}

export function deriveAccountFromRoot(root: HDNodeWallet, index = 0): HDNodeWallet {
  return root.derivePath(derivationPath(index));
}

export function deriveAccount(phrase: string, index = 0): HDNodeWallet {
  return deriveAccountFromRoot(deriveRoot(phrase), index);
}

export function deriveAddress(phrase: string, index = 0): string {
  return deriveAccount(phrase, index).address;
}

/** Private keys are derived on demand and never persisted or logged. */
export function derivePrivateKey(phrase: string, index = 0): string {
  return deriveAccount(phrase, index).privateKey;
}

/** Derive the private key from an already-computed root node. */
export function privateKeyFromRoot(root: HDNodeWallet, index = 0): string {
  return deriveAccountFromRoot(root, index).privateKey;
}

export function defaultAccountLabel(index: number): string {
  return `Account ${index + 1}`;
}

export function hdAccountId(index: number): string {
  return `hd:${index}`;
}

export function privateKeyAccountId(address: string): string {
  return `pk:${address.toLowerCase()}`;
}

export interface PrivateKeyValidation {
  valid: boolean;
  /** 0x-prefixed, lowercase 32-byte hex key. Never log or persist unencrypted. */
  normalized?: string;
  /** Checksummed address derived from the key. */
  address?: string;
  error?: string;
}

/**
 * Validate a raw secp256k1 private key (with or without a leading 0x) and
 * derive its address. The key is never logged. Callers must store the returned
 * key only inside the encrypted vault.
 */
export function validatePrivateKey(input: string): PrivateKeyValidation {
  const raw = (input ?? '').trim();
  if (!raw) {
    return { valid: false, error: 'Enter a private key' };
  }
  const hex = raw.replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    return {
      valid: false,
      error: 'A private key is 64 hexadecimal characters (32 bytes), with or without a leading 0x',
    };
  }
  try {
    const wallet = new Wallet(`0x${hex.toLowerCase()}`);
    return { valid: true, normalized: wallet.privateKey, address: wallet.address };
  } catch {
    return { valid: false, error: 'That is not a valid secp256k1 private key' };
  }
}

/** Derive the checksummed address for a validated private key. */
export function privateKeyToAddress(privateKey: string): string {
  const check = validatePrivateKey(privateKey);
  if (!check.valid || !check.address) {
    throw new Error(check.error ?? 'Invalid private key');
  }
  return check.address;
}
