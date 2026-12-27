import {
  extractAddressFromQr,
  isValidAddress,
  sameAddress,
  shortAddress,
  shortHash,
  validateAddress,
} from '../validation';

const CHECKSUMMED = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
const LOWER = CHECKSUMMED.toLowerCase();
const UPPER = '0x' + CHECKSUMMED.slice(2).toUpperCase();

describe('validateAddress', () => {
  it('accepts a valid EIP-55 checksummed address and returns it normalised', () => {
    const res = validateAddress(CHECKSUMMED);
    expect(res.valid).toBe(true);
    expect(res.normalized).toBe(CHECKSUMMED);
  });

  it('accepts all-lowercase and all-uppercase addresses and normalises to checksum', () => {
    expect(validateAddress(LOWER)).toEqual({ valid: true, normalized: CHECKSUMMED });
    expect(validateAddress(UPPER)).toEqual({ valid: true, normalized: CHECKSUMMED });
  });

  it('rejects a mixed-case address with an invalid checksum', () => {
    // Flip the case of one letter in the valid checksummed address.
    const broken = '0x9858EfFD232B4033E47d90003D41EC34EcAEda94';
    expect(broken).not.toBe(CHECKSUMMED);
    expect(broken).not.toBe(broken.toLowerCase());
    expect(broken).not.toBe(broken.toUpperCase());
    const res = validateAddress(broken);
    expect(res.valid).toBe(false);
    expect(res.error).toMatch(/checksum/i);
  });

  it('rejects missing, short, non-hex and non-0x inputs', () => {
    for (const input of ['', '   ', null, undefined, '0x1234', '9858EfFD232B4033E47d90003D41EC34EcaEda94', '0x' + 'g'.repeat(40)]) {
      const res = validateAddress(input as any);
      expect(res.valid).toBe(false);
      expect(res.error).toBeTruthy();
    }
  });

  it('accepts the zero address as syntactically valid (screens must still block sending to it)', () => {
    const zero = '0x0000000000000000000000000000000000000000';
    expect(validateAddress(zero).valid).toBe(true);
    expect(validateAddress(zero).normalized).toBe(zero);
  });

  it('isValidAddress mirrors validateAddress', () => {
    expect(isValidAddress(CHECKSUMMED)).toBe(true);
    expect(isValidAddress('nope')).toBe(false);
  });
});

describe('extractAddressFromQr', () => {
  it('extracts plain addresses', () => {
    expect(extractAddressFromQr(CHECKSUMMED)).toBe(CHECKSUMMED);
    expect(extractAddressFromQr(`  ${LOWER}  `)).toBe(CHECKSUMMED);
  });

  it('extracts EIP-681 ethereum: URIs with optional chain id, value and query', () => {
    expect(extractAddressFromQr(`ethereum:${LOWER}@56`)).toBe(CHECKSUMMED);
    expect(extractAddressFromQr(`ethereum:pay-${LOWER}@56?value=1000`)).toBe(CHECKSUMMED);
    expect(extractAddressFromQr(`ethereum:${CHECKSUMMED}?value=1`)).toBe(CHECKSUMMED);
  });

  it('extracts address= query parameters from wallet connect style payloads', () => {
    expect(extractAddressFromQr(`somewallet://receive?address=${LOWER}&chain=56`)).toBe(CHECKSUMMED);
  });

  it('returns null for non-address payloads and checksum failures', () => {
    expect(extractAddressFromQr('')).toBeNull();
    expect(extractAddressFromQr(null)).toBeNull();
    expect(extractAddressFromQr('hello world')).toBeNull();
    expect(extractAddressFromQr('0x1234')).toBeNull();
    expect(extractAddressFromQr(`https://example.com/?address=notanaddress`)).toBeNull();
    expect(extractAddressFromQr(`ethereum:${LOWER}@56 extra`)).toBeNull();
    expect(extractAddressFromQr(`ethereum:${LOWER}@abc`)).toBeNull();
    expect(extractAddressFromQr('ethereum:0x1234@56')).toBeNull();
  });
});

describe('address helpers', () => {
  it('sameAddress compares case-insensitively', () => {
    expect(sameAddress(CHECKSUMMED, LOWER)).toBe(true);
    expect(sameAddress(CHECKSUMMED, UPPER)).toBe(true);
    expect(sameAddress(CHECKSUMMED, null)).toBe(false);
    expect(sameAddress(CHECKSUMMED, '0x0000000000000000000000000000000000000000')).toBe(false);
  });

  it('shortAddress and shortHash abbreviate long values and leave short ones intact', () => {
    expect(shortAddress(CHECKSUMMED, 4)).toBe('0x9858…da94');
    expect(shortAddress('0x1234', 4)).toBe('0x1234');
    const hash = '0x' + 'ab'.repeat(32);
    expect(shortHash(hash, 6)).toBe('0xababab…ababab');
    expect(shortHash('0xdead', 6)).toBe('0xdead');
  });
});
