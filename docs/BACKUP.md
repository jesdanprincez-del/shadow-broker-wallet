# Backup and Recovery

## What to back up

SHADOWLYNX WALLET is self-custody software with two kinds of accounts:

- **HD accounts** (created or restored from a recovery phrase) are backed up by
  your **12- or 24-word BIP-39 recovery phrase** (sometimes called the seed
  phrase). It controls every HD account derived from it on every chain.
- **Imported private-key accounts** are controlled by their own **raw private
  key**. They are **not** derived from and **not** backed up by any recovery
  phrase. Each imported key is stored only inside the encrypted vault on the
  device where you imported it.

A wallet created via **Import private key** has no recovery phrase at all. In
every case, back up every secret that controls funds offline yourself.

> Anyone who has your recovery phrase or a private key can move funds. Anyone
> who asks for them — "support", a website, a wallet "migration" tool — is trying
> to steal from you. No legitimate app update or unlock requires either.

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

### Backing up an imported private key

1. Open **Settings → Reveal private key** (or Accounts → select the imported
   account → Settings) and authenticate again.
2. Write the 64-hex-character key down by hand or store it on an offline metal
   or paper backup, exactly as shown. Never screenshot it or send it through
   chat, email or cloud notes.
3. Verify the backup by restoring it later on testnet and comparing the address.
4. Treat every private key independently: loss of one key loses only that
   account, but anyone holding it can spend that account's funds.

### What is NOT backed up

The following live only on the device and cannot be recovered from the phrase:

- account labels and the wallet display name,
- favourite/hidden tokens, imported custom tokens, and per-token display
  precision,
- currency, appearance and other settings,
- the local activity journal (transaction history sent from this app),
- **imported private-key accounts** (back up each private key separately).

You can re-import custom tokens by contract address and re-add labels after
recovery. On-chain balances, tokens and transactions come back from the
blockchain as soon as the phrase is restored.

The app PIN and biometric unlock cannot be recovered. If you forget the PIN or
lose the device's screen lock / enrolled biometrics, reset the app (or reinstall
it) and restore from the phrase.

## Restoring

### From a recovery phrase (HD accounts)

1. Install SHADOWLYNX WALLET on the new/reset device.
2. Choose **Import recovery phrase**.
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
6. To restore an imported private-key account, use **Accounts → Import private
   key** (or choose **Import private key** during onboarding for a
   private-key-only wallet) and enter the key. Check that the previewed address
   matches the original account before using it.

### From a private key only

1. Install SHADOWLYNX WALLET on the new/reset device.
2. Choose **Import private key**, paste the 64-hex-character key and confirm the
   derived address matches.
3. Choose an app PIN or device authentication. There is no recovery phrase for
   this wallet; back up the key offline.

## If your device is lost or stolen

- If someone else may know your recovery phrase or any private key, immediately
  move the affected funds from a clean device with freshly generated keys.
  Moving funds is the only way to revoke access — a recovery phrase or private
  key cannot be "changed".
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
- [ ] Each imported private key backed up offline exactly, or moved to a fresh
      wallet whose phrase you do back up.
- [ ] Keystore, its passwords, recovery phrase and private-key backups are
      stored separately.
