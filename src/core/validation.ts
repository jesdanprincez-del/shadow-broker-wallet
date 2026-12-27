import { getAddress } from 'ethers';

export interface AddressValidation {
  valid: boolean;
  /** EIP-55 checksummed address when valid. */
  normalized?: string;
  error?: string;
}

/**
 * Validate an EVM address. All-lowercase / all-uppercase addresses are accepted;
 * mixed-case addresses must carry a valid EIP-55 checksum.
 */
export function validateAddress(input: string | null | undefined): AddressValidation {
  const value = (input ?? '').trim();
  if (!value) {
    return { valid: false, error: 'Enter a recipient address' };
  }
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) {
    return { valid: false, error: 'Address must be 42 characters starting with 0x' };
  }
  try {
    return { valid: true, normalized: getAddress(value) };
  } catch {
    return { valid: false, error: 'Invalid address checksum' };
  }
}

export function isValidAddress(input: string | null | undefined): boolean {
  return validateAddress(input).valid;
}

export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

/**
 * Extract an address from scanned QR content.
 * Supports plain addresses and EIP-681 style `ethereum:0x...@56?...` payloads.
 */
export function extractAddressFromQr(payload: string | null | undefined): string | null {
  const raw = (payload ?? '').trim();
  if (!raw) {
    return null;
  }
  const plain = raw.match(/^0x[0-9a-fA-F]{40}$/);
  if (plain) {
    const res = validateAddress(plain[0]);
    return res.valid ? res.normalized! : null;
  }
  const uri = raw.match(/^ethereum:(?:pay-)?(0x[0-9a-fA-F]{40})(?:@\d+)?(?:\?.*)?$/i);
  if (uri) {
    const res = validateAddress(uri[1]);
    return res.valid ? res.normalized! : null;
  }
  // Some wallets encode the address in an `address=` query parameter.
  const param = raw.match(/[?&]address=(0x[0-9a-fA-F]{40})/);
  if (param) {
    const res = validateAddress(param[1]);
    return res.valid ? res.normalized! : null;
  }
  return null;
}

export function shortAddress(address: string, chars = 4): string {
  if (!address || address.length <= chars * 2 + 2) {
    return address || '';
  }
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`;
}

export function shortHash(hash: string, chars = 6): string {
  if (!hash || hash.length <= chars * 2 + 2) {
    return hash || '';
  }
  return `${hash.slice(0, chars + 2)}…${hash.slice(-chars)}`;
}
