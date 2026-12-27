# Backup and Recovery

## The one backup that matters: your recovery phrase

Shadow Broker Wallet is self-custody software. Your 12- or 24-word BIP-39
recovery phrase (sometimes called the seed phrase) controls every account in the
wallet and every chain it can derive keys for. It is generated on your device
with secure randomness and is stored only inside the encrypted vault on that
device.

> Anyone who has your recovery phrase can move your funds. Anyone who asks for
> it — "support", a website, a wallet "migration" tool — is trying to steal from
> you. No legitimate app update or unlock requires the phrase.

### Creating a backup

1. Open the wallet and go to **Settings → Security → Reveal recovery phrase**
   (or **Reveal secret** after onboarding). You will be asked to authenticate
   again (biometrics / device credential or app PIN).
2. Write the words down **in order, by hand**, on paper or a metal backup plate.
   Do not screenshot them — the app blocks screenshots, and photos sync to
   clouds.
3. Double-check every word and its position, then verify by restoring onto a
   second device (on testnet) or by importing the phrase into another
   well-known wallet and comparing the first address.
4. Store two copies in separate, physically secure locations (e.g. a home safe
   and a bank deposit box). Consider fireproof/waterproof storage.
5. Never type the phrase into a computer, website, chat, email, notes app,
   password manager or password field other than the official wallet restore
   screen.

### What is NOT backed up

The following live only on the device and cannot be recovered from the phrase:

- account labels and the wallet display name,
- favourite/hidden tokens, imported custom tokens, and per-token display
  precision,
- currency, appearance and other settings,
- the local activity journal (transaction history sent from this app).

You can re-import custom tokens by contract address and re-add labels after
recovery. On-chain balances, tokens and transactions come back from the
blockchain as soon as the phrase is restored.

The app PIN and biometric unlock cannot be recovered. If you forget the PIN or
lose the device's screen lock / enrolled biometrics, reset the app (or reinstall
it) and restore from the phrase.

## Restoring

1. Install Shadow Broker Wallet on the new/reset device.
2. Choose **Import wallet**.
3. Enter the words in the exact order. 12, 15, 18, 21 and 24 words are accepted;
   extra spaces and line breaks are tolerated. The checksum is verified before
   the wallet is created.
4. Choose **testnet** first if you want to verify the address, then switch to
   **mainnet**. The first account is derived at `m/44'/60'/0'/0/0`, matching
   standard BIP-44 EVM wallets.
5. If you had several accounts, tap the account selector → **Manage accounts**
   → **Add account** until the previous accounts reappear (account indexes are
   derived in order: `.../0`, `.../1`, `.../2`, …). Extra empty accounts can be
   added; they do not affect existing ones.

## If your device is lost or stolen

- If someone else may know your recovery phrase, immediately move funds from a
  clean device with a freshly generated phrase. Moving funds is the only way to
  revoke access — a recovery phrase cannot be "changed".
- If the phrase is safe, simply restore on a new device. The old vault remains
  encrypted on the old device and is protected by the Keystore / your PIN.
- On the old device, if recovered, choose **Reset wallet** in Settings →
  Security to erase local data.

## If you forget your PIN

- Try biometric unlock if you set it up via device authentication (the device
  credential fallback).
- Otherwise the vault cannot be decrypted. Reset the app data or reinstall and
  restore from your recovery phrase. There is no recovery service and no
  backdoor.

## Recovery phrase safety checklist

- [ ] Written down offline, in order, legible.
- [ ] Two copies in separate secure locations.
- [ ] Never photographed, emailed, messaged, or stored in a cloud note.
- [ ] Never entered into any website or non-wallet app.
- [ ] Verified by test-restoring to a second device or another wallet.
- [ ] Keystore, its passwords and the recovery phrase are stored separately.
