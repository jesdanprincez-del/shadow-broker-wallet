import { HDNodeWallet } from 'ethers';
import {
  DEFAULT_DERIVATION_PREFIX,
  defaultAccountLabel,
  deriveAccount,
  deriveAccountFromRoot,
  deriveAddress,
  derivePrivateKey,
  deriveRoot,
  deriveRootAsync,
  derivationPath,
  generateMnemonic,
  hdAccountId,
  normalizeMnemonic,
  privateKeyAccountId,
  privateKeyFromRoot,
  privateKeyToAddress,
  validateMnemonic,
  validatePrivateKey,
} from '../wallet';

// Public BIP-39 test vector (from the BIP-39 specification). No real funds.
export const TEST_PHRASE =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

// Well-known public addresses for this test vector at m/44'/60'/0'/0/{index}.
const VECTOR = [
  {
    index: 0,
    address: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
    privateKey: '0x1ab42cc412b618bdea3a599e3c9bae199ebf030895b039e9db1e30dafb12b727',
  },
  {
    index: 1,
    address: '0x6Fac4D18c912343BF86fa7049364Dd4E424Ab9C0',
    privateKey: '0x9a983cb3d832fbde5ab49d692b7a8bf5b5d232479c99333d0fc8e1d21f1b55b6',
  },
  {
    index: 2,
    address: '0xb6716976A3ebe8D39aCEB04372f22Ff8e6802D7A',
    privateKey: '0x5b824bd1104617939cd07c117ddc4301eb5beeca0904f964158963d69ab9d831',
  },
];

describe('derivation paths', () => {
  it('builds BIP-44 paths for account indexes and rejects bad indexes', () => {
    expect(DEFAULT_DERIVATION_PREFIX).toBe("m/44'/60'/0'/0");
    expect(derivationPath(0)).toBe("m/44'/60'/0'/0/0");
    expect(derivationPath(7)).toBe("m/44'/60'/0'/0/7");
    expect(() => derivationPath(-1)).toThrow();
    expect(() => derivationPath(1.5)).toThrow();
  });

  it('labels accounts starting from 1', () => {
    expect(defaultAccountLabel(0)).toBe('Account 1');
    expect(defaultAccountLabel(4)).toBe('Account 5');
  });
});

describe('public BIP-39 / BIP-44 test vectors', () => {
  it.each(VECTOR)('derives address and private key for index $index', vector => {
    expect(deriveAddress(TEST_PHRASE, vector.index)).toBe(vector.address);
    expect(derivePrivateKey(TEST_PHRASE, vector.index)).toBe(vector.privateKey);
    expect(deriveAccount(TEST_PHRASE, vector.index).address).toBe(vector.address);
  });

  it('matches ethers HDNodeWallet.fromPhrase at the full path', () => {
    for (let index = 0; index < 4; index++) {
      const expected = HDNodeWallet.fromPhrase(TEST_PHRASE, undefined, `m/44'/60'/0'/0/${index}`);
      const actual = deriveAccount(TEST_PHRASE, index);
      expect(actual.address).toBe(expected.address);
      expect(actual.privateKey).toBe(expected.privateKey);
    }
  });

  it('derives the same accounts from a cached root as from the phrase', () => {
    const root = deriveRoot(TEST_PHRASE);
    for (const vector of VECTOR) {
      expect(deriveAccountFromRoot(root, vector.index).address).toBe(vector.address);
      expect(privateKeyFromRoot(root, vector.index)).toBe(vector.privateKey);
    }
  });

  it('async root derivation yields the same BIP-39/BIP-44 accounts', async () => {
    const root = await deriveRootAsync(`  ${TEST_PHRASE.toUpperCase().replace(/ /g, '   ')}  `);
    for (const vector of VECTOR) {
      expect(deriveAccountFromRoot(root, vector.index).address).toBe(vector.address);
      expect(privateKeyFromRoot(root, vector.index)).toBe(vector.privateKey);
    }
  });

  it('does not mutate or depend on account order', () => {
    const root = deriveRoot(TEST_PHRASE);
    const a = privateKeyFromRoot(root, 2);
    const b = privateKeyFromRoot(root, 0);
    expect(a).toBe(VECTOR[2].privateKey);
    expect(b).toBe(VECTOR[0].privateKey);
  });
});

describe('mnemonic validation and generation', () => {
  it('normalizes whitespace and casing', () => {
    expect(normalizeMnemonic(`  ${TEST_PHRASE.toUpperCase().replace(/ /g, '   ')}  `)).toBe(TEST_PHRASE);
  });

  it('accepts a valid 12-word phrase and returns the canonical form', () => {
    const res = validateMnemonic(`  ${TEST_PHRASE.replace(/ /g, '\n')}  `);
    expect(res).toMatchObject({ valid: true, normalized: TEST_PHRASE, wordCount: 12 });
  });

  it('rejects empty, wrong-length, unknown-word and bad-checksum phrases', () => {
    expect(validateMnemonic('')).toMatchObject({ valid: false, wordCount: 0 });
    expect(validateMnemonic('abandon abandon abandon')).toMatchObject({ valid: false, wordCount: 3 });
    expect(validateMnemonic(TEST_PHRASE.replace('about', 'abandon')).valid).toBe(false);
    expect(validateMnemonic(TEST_PHRASE.replace('about', 'zzzz')).valid).toBe(false);
    // 12 valid words but wrong checksum: replacing the last word with another valid word.
    expect(validateMnemonic(TEST_PHRASE.replace('about', 'abandon')).valid).toBe(false);
  });

  it('generates valid 12- and 24-word phrases with distinct randomness', () => {
    const set = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const twelve = generateMnemonic(12);
      expect(twelve.split(' ')).toHaveLength(12);
      expect(validateMnemonic(twelve).valid).toBe(true);
      set.add(twelve);
    }
    const twentyFour = generateMnemonic(24);
    expect(twentyFour.split(' ')).toHaveLength(24);
    expect(validateMnemonic(twentyFour).valid).toBe(true);
    expect(set.size).toBe(5);
  });
});

describe('raw private key import helpers', () => {
  const PK = VECTOR[0].privateKey;
  const PK_NO_PREFIX = PK.slice(2);
  const ADDRESS = VECTOR[0].address;

  it('accepts 64 hex characters with or without 0x and returns a canonical key and address', () => {
    expect(validatePrivateKey(PK)).toMatchObject({ valid: true, normalized: PK, address: ADDRESS });
    expect(validatePrivateKey(PK_NO_PREFIX)).toMatchObject({ valid: true, normalized: PK, address: ADDRESS });
    expect(validatePrivateKey(`  0x${PK_NO_PREFIX.toUpperCase()}  `)).toMatchObject({
      valid: true,
      normalized: PK,
      address: ADDRESS,
    });
    expect(privateKeyToAddress(PK)).toBe(ADDRESS);
  });

  it('rejects empty, malformed, out-of-range and wrong-length keys', () => {
    expect(validatePrivateKey('').valid).toBe(false);
    expect(validatePrivateKey('0x1234').valid).toBe(false);
    expect(validatePrivateKey('zz'.repeat(32)).valid).toBe(false);
    expect(validatePrivateKey('0x' + '00'.repeat(32)).valid).toBe(false);
    expect(validatePrivateKey('0x' + 'ff'.repeat(32)).valid).toBe(false);
    expect(validatePrivateKey(PK + '00').valid).toBe(false);
    expect(() => privateKeyToAddress('nope')).toThrow();
  });

  it('builds stable account ids', () => {
    expect(hdAccountId(0)).toBe('hd:0');
    expect(hdAccountId(7)).toBe('hd:7');
    expect(privateKeyAccountId(ADDRESS)).toBe(`pk:${ADDRESS.toLowerCase()}`);
  });
});
