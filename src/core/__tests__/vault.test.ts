import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import { decodeBase64, encodeBase64 } from 'ethers';
import {
  KDF_ITERATIONS,
  PIN_LENGTH,
  VaultError,
  changePin,
  createVaultStorage,
  decryptString,
  enableBiometricMode,
  enablePinMode,
  encryptString,
  isPinValid,
  readVaultMeta,
  resetVaultStorage,
  unlockWithBiometric,
  unlockWithPin,
  validateVaultData,
  verifyPin,
  type EncryptedValue,
  type LegacyVaultDataV1,
  type VaultData,
} from '../vault';
import { STORAGE_KEYS, readJson, removeKey, writeJson } from '../storage';

// Async PBKDF2 deliberately yields between work windows; allow real 150k-iteration
// derivations to finish on slow CI CPUs instead of failing the 5 s default.
jest.setTimeout(30000);

const storage = AsyncStorage as any;
const keychain = Keychain as any;

// Public BIP-39 test vector, not a real wallet.
const TEST_PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const DATA: VaultData = {
  version: 2,
  mnemonic: TEST_PHRASE,
  accounts: [{ id: 'hd:0', kind: 'hd', index: 0, label: 'Account 1' }],
  activeAccountId: 'hd:0',
  walletName: 'SHADOWLYNX WALLET',
  createdAt: '2026-01-01T00:00:00.000Z',
  wordCount: 12,
};

// Same public test vector's account 0 private key / address.
const TEST_PRIVATE_KEY = '0x1ab42cc412b618bdea3a599e3c9bae199ebf030895b039e9db1e30dafb12b727';
const TEST_ADDRESS = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';

const LEGACY_V1: LegacyVaultDataV1 = {
  version: 1,
  mnemonic: TEST_PHRASE,
  accounts: [
    { index: 0, label: 'Account 1' },
    { index: 2, label: 'Trading' },
  ],
  activeIndex: 2,
  walletName: 'Shadow Broker Wallet',
  createdAt: '2026-01-01T00:00:00.000Z',
  wordCount: 12,
};

const PK_ONLY: VaultData = {
  version: 2,
  mnemonic: null,
  accounts: [
    { id: `pk:${TEST_ADDRESS.toLowerCase()}`, kind: 'privateKey', label: 'Imported Account 1', privateKey: TEST_PRIVATE_KEY },
  ],
  activeAccountId: `pk:${TEST_ADDRESS.toLowerCase()}`,
  walletName: 'SHADOWLYNX WALLET',
  createdAt: '2026-01-01T00:00:00.000Z',
  wordCount: 0,
};

const MIXED: VaultData = {
  version: 2,
  mnemonic: TEST_PHRASE,
  accounts: [
    { id: 'hd:0', kind: 'hd', index: 0, label: 'Account 1' },
    { id: `pk:${TEST_ADDRESS.toLowerCase()}`, kind: 'privateKey', label: 'Imported Account 1', privateKey: TEST_PRIVATE_KEY },
  ],
  activeAccountId: `pk:${TEST_ADDRESS.toLowerCase()}`,
  walletName: 'SHADOWLYNX WALLET',
  createdAt: '2026-01-01T00:00:00.000Z',
  wordCount: 12,
};

const AAD_A = Uint8Array.from({ length: 20 }, (_, i) => i);
const AAD_B = Uint8Array.from({ length: 20 }, (_, i) => i + 1);
const KEY_A = Uint8Array.from({ length: 32 }, (_, i) => i);
const KEY_B = Uint8Array.from({ length: 32 }, (_, i) => i + 1);

async function expectVaultError(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(VaultError);
  await expect(promise).rejects.toMatchObject({ code });
}

function tamper(blob: EncryptedValue): EncryptedValue {
  const bytes = decodeBase64(blob.data);
  bytes[bytes.length - 1] ^= 0xff;
  return { ...blob, data: encodeBase64(bytes) };
}

beforeEach(() => {
  storage.__reset();
  keychain.__reset();
});

describe('encryptString / decryptString (AES-256-GCM)', () => {
  it('round-trips UTF-8 plaintext and uses a fresh IV each time', () => {
    const a = encryptString('hello 🔐 wallet', KEY_A, AAD_A);
    const b = encryptString('hello 🔐 wallet', KEY_A, AAD_A);
    expect(a.iv).not.toBe(b.iv);
    expect(a.data).not.toBe(b.data);
    expect(a.data).not.toContain('hello');
    expect(decryptString(a, KEY_A, AAD_A)).toBe('hello 🔐 wallet');
    expect(decryptString(b, KEY_A, AAD_A)).toBe('hello 🔐 wallet');
  });

  it('rejects the wrong key, tampered ciphertext, tampered IV and wrong AAD', () => {
    const blob = encryptString('secret phrase here', KEY_A, AAD_A);
    expect(() => decryptString(blob, KEY_B, AAD_A)).toThrow();
    expect(() => decryptString(blob, KEY_A, AAD_B)).toThrow();
    expect(() => decryptString(tamper(blob), KEY_A, AAD_A)).toThrow();
    const iv = decodeBase64(blob.iv);
    iv[0] ^= 0x01;
    expect(() => decryptString({ ...blob, iv: encodeBase64(iv) }, KEY_A, AAD_A)).toThrow();
    expect(() => decryptString({ iv: 'AAAA', data: 'AAAA' }, KEY_A, AAD_A)).toThrow(/Malformed ciphertext/);
  });
});

describe('PIN vault (PIN + Keystore pepper)', () => {
  it('validates PIN format', () => {
    expect(PIN_LENGTH).toBe(6);
    expect(isPinValid('123456')).toBe(true);
    expect(isPinValid('12345')).toBe(false);
    expect(isPinValid('1234567')).toBe(false);
    expect(isPinValid('12ab56')).toBe(false);
    expect(isPinValid('')).toBe(false);
  });

  it('rejects weak PINs before writing anything', async () => {
    await expectVaultError(createVaultStorage(DATA, { unlockMode: 'pin', pin: '1234' }), 'WEAK_PIN');
    expect(await readVaultMeta()).toBeNull();
    expect(storage.__dump()).toEqual({});
  });

  it('creates an encrypted vault: no mnemonic in AsyncStorage and no plaintext key stored', async () => {
    const created = await createVaultStorage(DATA, { unlockMode: 'pin', pin: '123456' });
    expect(created.data).toEqual(DATA);
    expect(created.dek).toHaveLength(32);
    expect(created.meta.unlockMode).toBe('pin');
    expect(created.meta.kdf?.iterations).toBe(KDF_ITERATIONS);
    expect(created.meta.wrappedDek).toBeTruthy();

    const dump = storage.__dump();
    const raw = JSON.stringify(dump);
    expect(raw).not.toContain('abandon');
    expect(raw).not.toContain(TEST_PHRASE);
    expect(raw).not.toContain(encodeBase64(created.dek));
    expect(JSON.parse(dump[STORAGE_KEYS.VAULT]).data).not.toContain('abandon');

    // Only the random pepper lives in the Keystore; the DEK itself is wrapped by the PIN.
    const services = Array.from(keychain.__entries().keys());
    expect(services).toEqual(['com.shadowbroker.wallet.pepper']);
    expect((Array.from(keychain.__entries().values()) as any[])[0].options.accessControl).toBeUndefined();
  });

  it('unlocks with the correct PIN and rejects wrong or malformed PINs', async () => {
    const created = await createVaultStorage(DATA, { unlockMode: 'pin', pin: '123456' });
    const unlocked = await unlockWithPin('123456');
    expect(unlocked.data).toEqual(DATA);
    expect(Array.from(unlocked.dek)).toEqual(Array.from(created.dek));
    await expectVaultError(unlockWithPin('654321'), 'WRONG_PIN');
    await expectVaultError(unlockWithPin('12345'), 'WRONG_PIN');
    await expectVaultError(unlockWithPin(''), 'WRONG_PIN');
    await expect(verifyPin('123456')).resolves.toBe(true);
    await expect(verifyPin('000000')).resolves.toBe(false);
  });

  it('cannot unlock PIN mode through the biometric path', async () => {
    await createVaultStorage(DATA, { unlockMode: 'pin', pin: '123456' });
    await expectVaultError(unlockWithBiometric(), 'INVALID_MODE');
  });

  it('detects a tampered encrypted vault as corrupt', async () => {
    await createVaultStorage(DATA, { unlockMode: 'pin', pin: '123456' });
    const blob = JSON.parse(storage.__dump()[STORAGE_KEYS.VAULT]);
    await AsyncStorage.setItem(STORAGE_KEYS.VAULT, JSON.stringify(tamper(blob)));
    await expectVaultError(unlockWithPin('123456'), 'CORRUPT');
  });

  it('changes the PIN without re-encrypting or changing data/DEK', async () => {
    const created = await createVaultStorage(DATA, { unlockMode: 'pin', pin: '123456' });
    const vaultBefore = storage.__dump()[STORAGE_KEYS.VAULT];
    const changed = await changePin('123456', '654321');
    expect(changed.data).toEqual(DATA);
    expect(Array.from(changed.dek)).toEqual(Array.from(created.dek));
    expect(storage.__dump()[STORAGE_KEYS.VAULT]).toBe(vaultBefore);
    await expectVaultError(unlockWithPin('123456'), 'WRONG_PIN');
    const unlocked = await unlockWithPin('654321');
    expect(unlocked.data).toEqual(DATA);
  });

  it('rejects PIN change with wrong old PIN or weak new PIN', async () => {
    await createVaultStorage(DATA, { unlockMode: 'pin', pin: '123456' });
    await expectVaultError(changePin('000000', '654321'), 'WRONG_PIN');
    await expectVaultError(changePin('123456', '12'), 'WEAK_PIN');
    // Original PIN still works after both failures.
    await expect(verifyPin('123456')).resolves.toBe(true);
  });
});

describe('biometric vault (Android Keystore-protected DEK)', () => {
  it('seals the DEK in the Keystore with biometric/device-credential access control', async () => {
    const created = await createVaultStorage(DATA, { unlockMode: 'biometric' });
    const entries = keychain.__entries();
    expect(Array.from(entries.keys())).toEqual(['com.shadowbroker.wallet.dek']);
    const entry: any = entries.get('com.shadowbroker.wallet.dek');
    expect(entry.password).toBe(encodeBase64(created.dek));
    expect(entry.options.accessControl).toBe('BiometryAnyOrDevicePasscode');
    expect(entry.options.accessible).toBe('AccessibleWhenUnlockedThisDeviceOnly');
    expect(JSON.stringify(storage.__dump())).not.toContain('abandon');
  });

  it('unlocks through the Keystore and rejects the PIN path', async () => {
    const created = await createVaultStorage(DATA, { unlockMode: 'biometric' });
    const unlocked = await unlockWithBiometric();
    expect(unlocked.data).toEqual(DATA);
    expect(Array.from(unlocked.dek)).toEqual(Array.from(created.dek));
    await expectVaultError(unlockWithPin('123456'), 'INVALID_MODE');
  });

  it('reports a missing Keystore entry instead of returning corrupt data', async () => {
    await createVaultStorage(DATA, { unlockMode: 'biometric' });
    await Keychain.resetGenericPassword({ service: 'com.shadowbroker.wallet.dek' });
    await expectVaultError(unlockWithBiometric(), 'KEYSTORE_MISSING');
  });

  it('fails creation cleanly when the Keystore is entirely unavailable and leaves no vault behind', async () => {
    keychain.__failAllSets(true);
    await expect(createVaultStorage(DATA, { unlockMode: 'biometric' })).rejects.toMatchObject({ code: 'BIOMETRIC_UNAVAILABLE' });
    expect(await readVaultMeta()).toBeNull();
    expect(storage.__dump()).toEqual({});
  });

  it('switches between device authentication and app PIN while keeping the same vault', async () => {
    const created = await createVaultStorage(DATA, { unlockMode: 'biometric' });
    const dek = created.dek;

    await enablePinMode(dek, '246810');
    let meta = await readVaultMeta();
    expect(meta?.unlockMode).toBe('pin');
    expect(meta?.wrappedDek).toBeTruthy();
    expect(keychain.__entries().has('com.shadowbroker.wallet.dek')).toBe(false);
    expect((await unlockWithPin('246810')).data).toEqual(DATA);

    await enableBiometricMode(dek);
    meta = await readVaultMeta();
    expect(meta?.unlockMode).toBe('biometric');
    expect(meta?.wrappedDek).toBeUndefined();
    expect(keychain.__entries().has('com.shadowbroker.wallet.dek')).toBe(true);
    expect((await unlockWithBiometric()).data).toEqual(DATA);
    await expectVaultError(unlockWithPin('246810'), 'INVALID_MODE');
  });

  it('reset removes vault, metadata and Keystore entries', async () => {
    await createVaultStorage(DATA, { unlockMode: 'biometric' });
    await resetVaultStorage();
    expect(await readVaultMeta()).toBeNull();
    expect(await AsyncStorage.getItem(STORAGE_KEYS.VAULT)).toBeNull();
    expect(keychain.__entries().size).toBe(0);
  });
});

describe('vault schema v2: migration and private-key accounts', () => {
  it('migrates a v1.0.0 payload into v2 ids, keeping accounts and custom names', () => {
    const migrated = validateVaultData(LEGACY_V1);
    expect(migrated).toEqual({
      version: 2,
      mnemonic: TEST_PHRASE,
      accounts: [
        { id: 'hd:0', kind: 'hd', index: 0, label: 'Account 1' },
        { id: 'hd:2', kind: 'hd', index: 2, label: 'Trading' },
      ],
      activeAccountId: 'hd:2',
      // v1.0.0's default name is updated to the new brand.
      walletName: 'SHADOWLYNX WALLET',
      createdAt: '2026-01-01T00:00:00.000Z',
      wordCount: 12,
    });

    const custom = validateVaultData({ ...LEGACY_V1, activeIndex: 0, walletName: 'My Savings' });
    expect(custom.walletName).toBe('My Savings');
    expect(custom.activeAccountId).toBe('hd:0');
  });

  it('unlocks an encrypted v1.0.0 vault and returns migrated v2 data', async () => {
    // Simulates a vault written by v1.0.0 using the same storage encryption/AAD.
    await createVaultStorage(LEGACY_V1 as unknown as VaultData, { unlockMode: 'pin', pin: '123456' });
    const unlocked = await unlockWithPin('123456');
    expect(unlocked.data.version).toBe(2);
    expect(unlocked.data.mnemonic).toBe(TEST_PHRASE);
    expect(unlocked.data.accounts.map(a => a.id)).toEqual(['hd:0', 'hd:2']);
    expect(unlocked.data.activeAccountId).toBe('hd:2');
    expect(unlocked.data.walletName).toBe('SHADOWLYNX WALLET');
  });

  it('stores and unlocks a private-key-only vault without leaking the key to AsyncStorage', async () => {
    const created = await createVaultStorage(PK_ONLY, { unlockMode: 'pin', pin: '123456' });
    expect(created.data).toEqual(PK_ONLY);
    const dump = JSON.stringify(storage.__dump());
    expect(dump).not.toContain('1ab42cc412b618bd');
    expect(dump).not.toContain('abandon');

    const unlocked = await unlockWithPin('123456');
    expect(unlocked.data).toEqual(PK_ONLY);
    expect(unlocked.data.mnemonic).toBeNull();
    expect(unlocked.data.wordCount).toBe(0);
    expect(unlocked.data.accounts[0]).toMatchObject({
      kind: 'privateKey',
      label: 'Imported Account 1',
      privateKey: TEST_PRIVATE_KEY,
    });
  });

  it('stores mixed HD and imported private-key accounts and keeps the active id', async () => {
    await createVaultStorage(MIXED, { unlockMode: 'biometric' });
    const unlocked = await unlockWithBiometric();
    expect(unlocked.data).toEqual(MIXED);
    expect(unlocked.data.activeAccountId).toBe(`pk:${TEST_ADDRESS.toLowerCase()}`);
    expect(JSON.stringify(storage.__dump())).not.toContain('1ab42cc412b618bd');
  });

  it('rejects a derived account in a wallet with no recovery phrase', () => {
    expect(() =>
      validateVaultData({
        ...PK_ONLY,
        accounts: [{ id: 'hd:0', kind: 'hd', index: 0, label: 'Account 1' }],
        activeAccountId: 'hd:0',
      }),
    ).toThrow(expect.objectContaining({ code: 'CORRUPT' }));
  });

  it('rejects invalid, mismatched or duplicate imported private keys', () => {
    expect(() =>
      validateVaultData({
        ...PK_ONLY,
        accounts: [{ id: `pk:${TEST_ADDRESS.toLowerCase()}`, kind: 'privateKey', label: 'X', privateKey: '0x1234' }],
      }),
    ).toThrow(expect.objectContaining({ code: 'CORRUPT' }));

    expect(() =>
      validateVaultData({
        ...PK_ONLY,
        accounts: [{ id: 'pk:0x0000000000000000000000000000000000000000', kind: 'privateKey', label: 'X', privateKey: TEST_PRIVATE_KEY }],
      }),
    ).toThrow(expect.objectContaining({ code: 'CORRUPT' }));

    expect(() =>
      validateVaultData({
        ...PK_ONLY,
        accounts: [
          PK_ONLY.accounts[0],
          { ...PK_ONLY.accounts[0], label: 'Duplicate' },
        ],
      }),
    ).toThrow(expect.objectContaining({ code: 'CORRUPT' }));
  });

  it('rejects an active account id that is not in the wallet', () => {
    expect(() => validateVaultData({ ...PK_ONLY, activeAccountId: 'pk:missing' })).toThrow(
      expect.objectContaining({ code: 'CORRUPT' }),
    );
  });
});

describe('JSON storage helpers', () => {
  it('round-trips JSON values and removes keys', async () => {
    await writeJson('test.key', { a: 1, b: ['x'] });
    await expect(readJson('test.key', null)).resolves.toEqual({ a: 1, b: ['x'] });
    await removeKey('test.key');
    await expect(readJson('test.key', { fallback: true })).resolves.toEqual({ fallback: true });
  });

  it('falls back when stored JSON is corrupted', async () => {
    await AsyncStorage.setItem('test.bad', '{not json');
    await expect(readJson('test.bad', 'fallback')).resolves.toBe('fallback');
  });
});
