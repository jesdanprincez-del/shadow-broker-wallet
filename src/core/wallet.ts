import { HDNodeWallet, Mnemonic, randomBytes } from 'ethers';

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
