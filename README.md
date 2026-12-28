# SHADOWLYNX WALLET

A self-custody Android wallet for **BNB Smart Chain** (mainnet chain 56 and testnet chain 97), built with React Native + TypeScript.
Keys are generated or imported on the device, encrypted at rest, and every transaction is signed locally. The app talks only to public, keyless endpoints (RPC, price feeds and optional coin-logo registries) and has no backend, no accounts and no telemetry.

> **Status: v1.2.0 — not independently audited.**
> This wallet has been built and tested with automated unit tests and a local release build, but it has **not** undergone an independent security audit, nor has every flow been exercised on a physical Android device (see [Device testing checklist](#device-testing-checklist)).
> **Start on testnet (chain 97) with small amounts.** Never use it as the only copy of a meaningful recovery phrase or private key. Imported private-key accounts are not backed up by a recovery phrase.
>
> **Upgrading from v1.0.0:** install over the existing app. The Android package (`com.shadowbroker.wallet`), vault storage keys, encryption AAD and Keystore service names are intentionally unchanged so existing vaults decrypt and migrate automatically to the v2 account schema. Upgrades from v1.1.0 keep accounts, labels, theme choices and settings.

---

## Table of contents

- [Features](#features)
- [What is intentionally not included](#what-is-intentionally-not-included)
- [Quick start (development)](#quick-start-development)
- [Building the APK locally](#building-the-apk-locally)
- [Release signing](#release-signing)
- [Publishing a release (GitHub Actions)](#publishing-a-release-github-actions)
- [Release APK URL](#release-apk-url)
- [Security model](#security-model)
- [Backup and recovery](#backup-and-recovery)
- [Swap verification](#swap-verification)
- [Token display precision](#token-display-precision)
- [Project layout](#project-layout)
- [Tests](#tests)
- [Device testing checklist](#device-testing-checklist)
- [Known limitations](#known-limitations)
- [Licences and attribution](#licences-and-attribution)

---

## Features

| Area | What is implemented |
| --- | --- |
| Wallet creation / import | Create a new 12- or 24-word BIP-39 recovery phrase with secure randomness, import an existing 12/15/18/21/24-word phrase, or **import a raw private key** (64 hex characters, optional `0x`) as a private-key-only wallet with an optional local label. Mnemonic checksums and private-key format are validated before anything is stored, and the derived address is previewed before saving. |
| Multiple accounts | BIP-44 accounts at `m/44'/60'/0'/0/{index}` plus **imported private-key accounts** in the same encrypted vault, each with an editable local label. Labels are stored only on this device and never change the address. Imported keys are not covered by the recovery phrase and can be added from the account sheet or Accounts screen; duplicates are rejected. |
| Security | Vault encrypted with AES-256-GCM; random 256-bit data key sealed by the Android Keystore (biometric / device credential) **or** wrapped with a 6-digit PIN (PBKDF2-SHA256, 150 000 iterations, plus a random 256-bit pepper stored in the Keystore). HD private keys are derived on demand; imported private keys live only inside the encrypted vault (schema v2) and are decrypted on demand to sign or reveal. v1.0.0 vaults migrate automatically on read. Auto-lock after 2 minutes in the background, `FLAG_SECURE` (no screenshots / recents preview), Android backup disabled. |
| Networks | BNB Smart Chain mainnet (56) and testnet (97). RPC client with multi-endpoint failover, per-endpoint `eth_chainId` verification, JSON-RPC batching and the chain ID re-checked immediately before every signature. |
| Dashboard | Wallet name, account selector, address copy, receive QR, native BNB + BEP-20 balances, portfolio value, optional fiat estimates, pull-to-refresh, offline / loading / error states. |
| Tokens | Curated mainnet BEP-20 list plus any token imported by contract address (metadata read on-chain: symbol, name, decimals). Search, hide/show, favourites, per-token display precision. |
| Coin logos | Real coin logos load by **contract address** from public token registries (PancakeSwap token list and Trust Wallet assets), with automatic fallback to a local monogram badge when a logo is missing, fails to load or is disabled. The **Load real coin logos** switch in Settings turns all automatic remote logo loading off. Each token can also have a **private custom logo URL** (https only) stored only on this device in token details — never uploaded; it takes priority over automatic logos and loads directly from the host you choose. |
| Send | Address validation with EIP-55 checksum, QR scan (plain address, EIP-681 `ethereum:` URI, `address=` query), amount entry with exact integer base-unit parsing, gas estimate, explicit confirmation sheet, pending/success/failure tracking. |
| Receive | Address QR, copy, share, EIP-681 URI. |
| Swap | PancakeSwap V2 **direct pairs only** via the on-chain router. Router/factory/WBNB verified on-chain (`factory()` / `WETH()`) before use. Quote from live reserves, 0.25 % protocol fee, price impact, slippage tolerance, minimum received, exact-amount ERC-20 approval when needed (never unlimited), gas + fee preview. Shows "Swap unavailable" with the reason instead of simulating success. |
| Activity | Local, on-device activity journal of transactions sent from this app. Status (`pending` / `confirmed` / `failed`) is fetched from real receipts. Entries open in the explorer. |
| Appearance / dark mode | **Dark mode is the default.** Switch it on/off with the Dark mode toggle in Settings, choose System / Light / Dark, or use the one-tap sun/moon button in the dashboard header. The full palette (surfaces, inputs, sheets, status bar) follows the selected theme and the choice persists on device. |
| Logo styles & dashboard colours | Display settings include **five coin logo styles** (Circle, Rounded, Squircle, Ring, Glass), **six colour designs** (Shadow Gold, Lynx Ocean, Royal Violet, Emerald, Sunset Ember, Graphite Mono) that recolour accents, surfaces and the dashboard hero across the whole app, and **four dashboard hero designs** (Classic, Aurora, Grid, Minimal). Every choice is stored locally and survives restarts. |
| Settings | Network switch, currency, per-token display precision (with "restore native"), dark mode and appearance, coin-logo loading and style, colour design, dashboard design, biometric/PIN unlock mode, PIN change, wallet reset, account management, private-key import, and reveal recovery phrase / private key behind explicit confirmation and re-authentication. Private-key-only wallets hide the recovery-phrase action. |
| Design | **SHADOWLYNX WALLET** branding with the original shield + stylised S mark, gold accent, adaptive Android icon, splash screen, dark and light themes, Inter + Space Grotesk typography. Internal identifiers (`com.shadowbroker.wallet`, `com.shadowbroker.wallet.dek`, `com.shadowbroker.wallet.pepper`, `sbw.*` storage keys and v1 AAD strings) are kept for upgrade compatibility with v1.0.0. |

Fiat estimates use [DefiLlama](https://coins.llama.fi) (`coingecko:binancecoin` for BNB) and [open.er-api.com](https://open.er-api.com) FX rates. They are shown for **mainnet only**; on testnet no fiat value is shown. If a price cannot be fetched the UI shows `—` — values are never fabricated.

Coin logos are resolved by exact contract address from the [PancakeSwap token list](https://tokens.pancakeswap.finance/pancakeswap-extended.json) and [Trust Wallet assets](https://github.com/trustwallet/assets) (cached public URL map, 24 h), then loaded from the matched image host only when **Load real coin logos** is on. BEP-20 has no standard on-chain logo function; the exact contract address is what prevents a copycat token with the same symbol from inheriting a real token's artwork. Custom logo URLs are stored only in this device's settings and are fetched directly from the URL you enter when that token is displayed. Turning automatic logos off leaves custom URLs working and otherwise shows monogram badges.

## What is intentionally not included

- **Token creation / deployment.** Creating BEP-20 tokens from the wallet is out of scope for v1.2.0. No token-deployment UI or fee/quota estimate for deployment is shipped. (If it is added later it will live outside normal wallet flows and show real deployment parameters and costs.)
- **Multi-hop swaps / aggregators.** Only direct PancakeSwap V2 pairs are routed. Swaps that would need two pairs (e.g. token → WBNB → token) are reported as unavailable.
- **Incoming transaction history.** There is no keyless BSC explorer API that lists an address's full history, so the activity feed lists transactions sent from this wallet only. Received funds update the balance and can be viewed in the explorer.
- **iOS.** Android only. The `ios/` folder has been removed.
- **WalletConnect / dApp browser / hardware wallets.**
- **ENS-style names.**
- **Removing an imported private-key account from the vault.** Imported accounts can be renamed but not deleted individually in v1.2.0; resetting the wallet removes everything.
- **Uploading logos or using the app as an image host.** Custom logo URLs must be public `https://` image links; local files, `http://`, `data:` and `javascript:` URLs are rejected.
- **Price alerts, push notifications, widgets.**

---

## Quick start (development)

Prerequisites:

- Node.js 22.11.0+ (CI uses Node 22)
- JDK 21 (Gradle runs on JDK 21 and compiles with a JDK 17 toolchain)
- Android SDK with platform `android-37.0`, build-tools `37.0.0`, NDK `28.2.13676358`, and `ANDROID_HOME` set
- A physical Android device or emulator (API 24+)

```bash
npm ci
npm start                # Metro bundler (in a separate terminal)
npm run android          # debug build + install on a connected device/emulator
```

Useful scripts:

| Script | Purpose |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint over the project |
| `npm test` | Jest unit tests (no device needed) |
| `npm run build:assets` | Regenerate brand / launcher / splash PNGs from `scripts/generate-assets.mjs` |
| `npm run apk:debug` | `./gradlew :app:assembleDebug` |
| `npm run apk:release` | `./gradlew :app:assembleRelease` (requires signing configuration, see below) |

If Gradle needs a JDK 17 toolchain, either install one where Gradle can find it, or point Gradle at it in `~/.gradle/gradle.properties`:

```properties
org.gradle.java.installations.paths=/path/to/jdk-17
org.gradle.java.installations.auto-download=false
```

---

## Building the APK locally

### Debug APK

```bash
npm ci
cd android && ./gradlew :app:assembleDebug
# output: android/app/build/outputs/apk/debug/app-debug.apk
```

### Release APK

A release build **refuses to run** without signing credentials, so a release APK can never silently fall back to the debug key. For a local, non-distributable smoke test you may pass `-Psbw.allowDebugSigning=true`; never publish an APK built that way.

```bash
export SBW_RELEASE_STORE_FILE=/absolute/path/outside/repo/shadow-broker-wallet-release.jks
export SBW_RELEASE_STORE_PASSWORD='…'
export SBW_RELEASE_KEY_ALIAS='shadow-broker'
export SBW_RELEASE_KEY_PASSWORD='…'

cd android && ./gradlew :app:assembleRelease
# output: android/app/build/outputs/apk/release/app-release.apk
```

(You can also put the four values in `~/.gradle/gradle.properties` as `SBW_RELEASE_*` properties — keep that file private and never inside the repository.)

## Release signing

The release keystore is **never** committed to this repository. `.gitignore` excludes `*.keystore`, `*.jks`, `keystore.properties`, and the release output folder.

Generate a keystore **outside the project directory** (e.g. `~/keystores/`), with at least a 4096-bit RSA key and 10 000-day validity:

```bash
mkdir -p ~/keystores && chmod 700 ~/keystores
keytool -genkeypair -v \
  -keystore ~/keystores/shadow-broker-wallet-release.jks \
  -alias shadow-broker \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -storetype PKCS12 \
  -dname "CN=SHADOWLYNX WALLET, OU=Release, O=SHADOWLYNX, L=, ST=, C="
chmod 600 ~/keystores/shadow-broker-wallet-release.jks
```

Back up the keystore and its passwords somewhere safe and offline. If you lose them you can no longer ship updates that existing installs will accept (Android rejects an update signed with a different key). If they leak, an attacker can sign a malicious "update".

Verify any release APK with:

```bash
apksigner verify --verbose --print-certs android/app/build/outputs/apk/release/app-release.apk
```

## Publishing a release (GitHub Actions)

The workflow [`.github/workflows/android-release.yml`](.github/workflows/android-release.yml) runs on `v*` tags (or manually via *workflow_dispatch*) and:

1. fails early if any signing secret is missing,
2. runs typecheck, lint and unit tests,
3. builds `:app:assembleRelease` with the secrets injected as environment variables,
4. decodes the keystore to `$RUNNER_TEMP` only and deletes it in an `always()` step,
5. renames the APK to **`SHADOWLYNX-WALLET.apk`**, writes `SHADOWLYNX-WALLET.apk.sha256`, verifies the signature with `apksigner`,
6. creates/updates the GitHub Release for the tag and uploads the APK + checksum.

Add these **repository secrets** (Settings → Secrets and variables → Actions). Optionally add `ANDROID_CERT_SHA256` (the certificate SHA-256 digest printed by `apksigner verify --print-certs`); when set, the workflow refuses to publish an APK signed by a different certificate.

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 ~/keystores/shadow-broker-wallet-release.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | `shadow-broker` (or your alias) |
| `ANDROID_KEY_PASSWORD` | key password |
| `ANDROID_CERT_SHA256` *(optional)* | expected APK signing certificate SHA-256 |

Publish a release:

```bash
git tag -a v1.2.0 -m "SHADOWLYNX WALLET v1.2.0"
git push origin main
git push origin v1.2.0
```

See [`docs/RELEASE.md`](docs/RELEASE.md) for the full step-by-step runbook.

## Release APK URL

The signed `v1.2.0` APK is published on GitHub Releases:

```
https://github.com/jesdanprincez-del/shadow-broker-wallet/releases/download/v1.2.0/SHADOWLYNX-WALLET.apk
```

Checksum file (published next to the APK):

```
https://github.com/jesdanprincez-del/shadow-broker-wallet/releases/download/v1.2.0/SHADOWLYNX-WALLET.apk.sha256
```

Release page: <https://github.com/jesdanprincez-del/shadow-broker-wallet/releases/tag/v1.2.0>

Signing certificate SHA-256: `7bcec73669c8eef236ca7d4d7e18e5fe10c874059db31d4bcb659e790641beeb` (same release key as v1.0.0/v1.1.0, so v1.2.0 installs as an in-place update). After downloading, verify the checksum with `sha256sum -c SHADOWLYNX-WALLET.apk.sha256` before installing.

Previous releases remain available on the [releases page](https://github.com/jesdanprincez-del/shadow-broker-wallet/releases) (v1.0.0 as `SHADOW-BROKER-WALLET.apk`, v1.1.0 as `SHADOWLYNX-WALLET.apk`).

---

## Security model

Full details, threat model and limitations are in [`docs/SECURITY_MODEL.md`](docs/SECURITY_MODEL.md). Short version:

- **Keys never leave the device.** The recovery phrase is generated on-device and stored only inside an AES-256-GCM encrypted vault in app-private storage. Imported private keys are stored only inside the same encrypted vault (vault schema v2); HD private keys are derived in memory when signing.
- **Account kinds.** HD accounts (`hd:<index>`) derive from the BIP-39 phrase. Imported accounts (`pk:<lowercase address>`) use a raw secp256k1 key; their address is derived and validated on import, duplicates are rejected, and they are included in send, swap, reveal and sign flows. A private-key-only wallet has no mnemonic (`mnemonic: null`) and hides phrase reveal.
- **Data encryption key (DEK).** Random 256-bit key, generated per vault.
  - *Device authentication mode (default when available):* the DEK is stored in the Android Keystore via `react-native-keychain` with `ACCESS_CONTROL.BIOMETRY_ANY_OR_DEVICE_PASSCODE` and `ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY`, preferring `SECURE_HARDWARE`. Every unlock prompts for biometrics or the device PIN/pattern.
  - *App PIN mode:* the DEK is wrapped with an AES-256-GCM key derived from the 6-digit PIN using PBKDF2-SHA256 (150 000 iterations) and a random 256-bit pepper stored in the Keystore. The wrapped DEK is kept in AsyncStorage; only the pepper is hardware-protected.
- **Auto-lock.** The vault re-locks after 2 minutes in the background; keys are dropped from memory on lock.
- **Network requests for logos (opt-out).** When Load real coin logos is on, the app fetches the public PancakeSwap token list (cached 24 h in app settings storage — public logo URLs only), then images from the token list/Trust Wallet asset host. These hosts see your IP address, like any RPC or price request. Turning the switch off stops automatic fetches; a custom logo URL loads only for that token from the host you chose. Logo URLs are never sent to RPC nodes, price feeds or any project server.
- **v1.0.0 compatibility.** Vault AAD (`shadow-broker-wallet:vault:v1`, `shadow-broker-wallet:dek-wrap:v1`), AsyncStorage keys (`sbw.vault.v1`, `sbw.vault.meta.v1`, `sbw.settings.v1`, …) and Keystore services (`com.shadowbroker.wallet.dek`, `com.shadowbroker.wallet.pepper`) are unchanged. On read, a v1 payload is upgraded in memory to v2 (`id`, `kind`, `activeAccountId`, optional `mnemonic: null`); the old default wallet name becomes `SHADOWLYNX WALLET`, custom names are preserved.
- **Transaction safety.** Amounts are exact `bigint` base units end-to-end. Legacy (type-0) BSC transactions are signed locally with the chain ID; the RPC's `eth_chainId` is re-checked right before signing. The send and swap flows show a confirmation sheet with recipient, amount and maximum fee before signing.
- **No secrets in logs, tests or repository.** Logging statements never include the mnemonic, private keys, PINs or DEK material. Unit tests use only public BIP-39 test vectors and mocked storage/Keychain.
- **Clipboard and screenshots.** `FLAG_SECURE` blocks screenshots and the recents preview. Sensitive values (recovery phrase) are only shown on explicit request after re-authentication.
- **Backup disabled.** `allowBackup=false` and extraction rules exclude app data from Android cloud/USB backup.

## Backup and recovery

Your **12- or 24-word recovery phrase backs up every HD account** derived from it. Anyone with those words can spend funds in those accounts on any chain. SHADOWLYNX WALLET does not store or transmit a copy anywhere.

- Write the phrase down on paper (ideally two copies in separate secure places), never in screenshots, chat apps, email, notes or password managers you would not trust with money.
- To recover an HD wallet, install the app on a new device → **Import recovery phrase** → enter the words in order. Accounts are re-derived at `m/44'/60'/0'/0/{index}` from account 0 upward; use *Add new account* until your previous accounts reappear.
- **Imported private-key accounts are NOT covered by the recovery phrase.** Each imported key is encrypted inside the vault on this device only; back up every imported private key offline yourself. To restore one, choose **Import private key** with that key (or add it to an existing wallet via Accounts → Import private key). Losing the device without the key means losing that account permanently.
- Labels, favourites, display precision and local activity are **not** recoverable — they live only on the old device.
- Forgetting your app PIN **or** losing access to the device's biometrics/credential makes the vault undecryptable; the only recovery is the recovery phrase and any offline private-key backups. There is no password reset.

More in [`docs/BACKUP.md`](docs/BACKUP.md).

## Swap verification

Swaps execute on the PancakeSwap V2 router for the selected chain:

| | Mainnet (56) | Testnet (97) |
| --- | --- | --- |
| Router | `0x10ED43C718714eb63d5aA57B78B54704E256024E` | `0xD99D1c33F9fC3444f8101754aBC46c52416550D1` |
| Factory | `0xca143ce32fe78f1f7019d7d551a6402fc5350c73` | `0x6725f303b657a9451d8ba641348b6761a6cc7a17` |
| WBNB | `0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c` | `0xae13d989dac2f0debff460ac112a837c89baa7cd` |

Before requesting a quote, the app calls `factory()` and `WETH()` on the router and compares them with the expected addresses; a mismatch makes swaps unavailable. Quotes come from the pair's `getReserves()` and the router's `getAmountsOut()` for the direct path. Price impact is `amountIn / (reserveIn + amountIn)`; a warning is shown at ≥ 3 % and the Review button is disabled at ≥ 10 %. Slippage is selectable (default 0.5 %), and `minOut` is rounded down. ERC-20 swaps approve exactly `amountIn` (never unlimited). No swap is ever simulated as successful: if the pair does not exist, has no liquidity, or the RPC fails, the UI says the swap is unavailable.

## Token display precision

Each token has a display precision between 0 and its native decimals (default: native). Precision only affects **formatting** — balances, transaction amounts and `minOut` always use exact integer base units (`bigint`). Amounts are truncated, never rounded up, and a positive amount smaller than the smallest displayed unit is shown as `<0.01` rather than `0`. "Restore native" resets a token to its on-chain decimals.

---

## Project layout

```
App.tsx                     root providers, navigation shell
index.js                    polyfill imports (CSPRNG, text encoding) before app
src/core/                   chain-agnostic logic: chains, rpc, evm, swap, prices,
                            wallet, vault, storage, tokens, logos, precision, validation
src/core/__tests__/         Jest unit tests
src/state/                  React contexts (settings, wallet, activity, chain data, …)
src/screens/                13 screens (onboarding, lock, dashboard, send, swap, …)
src/components/             UI primitives, icons, QR scanner, logo
src/theme/                  dark/light palettes and typography
android/                    native Android project (package com.shadowbroker.wallet)
assets/                     brand assets, launcher icons, splash
scripts/generate-assets.mjs regenerates PNGs from SVG sources
scripts/patch-deps.mjs      postinstall: aligns react-native-camera-kit compileSdk with the app
.github/workflows/          Android release workflow
docs/                       security, backup, release docs and font licences
```

## Tests

```bash
npm test -- --runInBand
```

The suite covers:

- BIP-39/BIP-44 wallet generation, validation and derivation against public test vectors (including `HDNodeWallet.fromPhrase` cross-checks),
- raw private-key validation, normalisation, address derivation and account ids,
- coin-logo URL validation, contract-address registry parsing, Trust Wallet URL construction and candidate priority/fallback (custom → token list → Trust Wallet),
- vault schema v2: v1.0.0 → v2 migration, private-key-only and mixed vaults, duplicate/invalid key rejection, encrypted storage without plaintext key leaks, dark-mode defaults / appearance normalisation, and palette / logo-style / dashboard-design settings,
- address validation (EIP-55 checksums), QR payload extraction, explorer URLs and chain IDs,
- exact base-unit parsing and display precision formatting, dust handling, slippage `minOut`, price impact and fiat formatting,
- RPC failover, chain mismatch rejection, retryable vs deterministic errors and JSON-RPC batches (mocked `fetch`),
- PancakeSwap V2 quote, router verification, approval logic, swap transaction encoding and price-impact thresholds (mocked RPC),
- vault AES-256-GCM round-trips, tamper detection, PIN mode, biometric/Keystore mode, mode switching and reset (in-memory AsyncStorage/Keychain doubles, public test phrase only).

No test touches the network, a real device keystore, or a real wallet.

## Device testing checklist

These flows rely on native modules or hardware and **must be verified on a physical Android device** before relying on the wallet (they are not covered by unit tests):

- [ ] Install debug APK, complete onboarding with a fresh 12-word phrase, verify the recovery-phrase reveal requires re-authentication.
- [ ] Import an existing testnet wallet; confirm derived address matches another wallet for the same phrase.
- [ ] Onboarding → **Import private key** with a throwaway testnet key: address preview matches, private-key-only wallet hides Reveal recovery phrase, and the account can send/swap and reveal its key after re-authentication.
- [ ] Import a second private key into an existing wallet (Accounts → Import private key and the dashboard account sheet); verify the IMPORTED badge, duplicate-key rejection, custom label rename, and that the recovery phrase does not restore the imported account.
- [ ] Import an invalid/short private key and confirm it is rejected before any vault write; confirm the private key is never shown in logs or plaintext storage.
- [ ] Upgrade-install v1.2.0 over a v1.1.0 install: accounts, labels, balances, dark-mode setting and custom tokens remain; v1.0.0 → v1.2.0 upgrade should also still unlock and migrate to v2.
- [ ] Biometric unlock prompt appears and unlocks; cancelling it fails cleanly. Repeat with device PIN fallback.
- [ ] App PIN mode: create, lock/unlock, wrong PIN rejected, change PIN, switch to biometric mode and back.
- [ ] Auto-lock after 2 minutes in background; screenshots are blocked (`FLAG_SECURE`).
- [ ] Camera permission prompt and QR scanning (receive QR from this app, plain address, EIP-681 URI).
- [ ] Testnet: request tBNB from the faucet, send tBNB and a BEP-20 token (including a token approval + swap on the testnet PancakeSwap deployment), watch pending → confirmed/failed via receipt.
- [ ] Import a custom token by contract address; hide/show; favourite; set display precision and restore native.
- [ ] Offline / airplane mode: balance and send show error states, no fake data; swap says unavailable.
- [ ] Switch mainnet ↔ testnet: ribbon/badge, explorer links, fiat hidden on testnet.
- [ ] Dark mode is selected by default on a fresh install; the dashboard sun/moon button toggles dark/light; Settings → Dark mode and Appearance (System/Light/Dark) stay in sync and persist across restarts; check sheets, inputs and status bar in both themes; long labels, small screens.
- [ ] Coin logos: on mainnet, real logos appear for curated tokens and an imported token when available; verify fallback monogram when offline or when Load real coin logos is off; verify a copycat contract with the same symbol does NOT get the original logo.
- [ ] Private logo URL: enter an https image URL in Token details → Coin logo, confirm the preview changes, persists after restart, is stored only locally, rejects http:// / javascript: / data: URLs, and can be removed.
- [ ] Logo styles (Circle, Rounded, Squircle, Ring, Glass) visibly change token icons across dashboard, send, swap, receive and details, with no clipping at 24–58 px sizes.
- [ ] Colour designs (Shadow Gold, Lynx Ocean, Royal Violet, Emerald, Sunset Ember, Graphite Mono) recolour both dark and light themes and the dashboard hero; contrast stays readable in sheets, inputs, pills and quick actions.
- [ ] Dashboard designs (Classic, Aurora, Grid, Minimal) render distinctly on the hero card and persist across restarts.
- [ ] Release APK installs and updates over a previous release-signed build.
- [ ] Copy/share/explorer deep links open the right app/browser.

## Known limitations

- Not audited. Treat as beta software; see the warning at the top.
- Swap coverage is limited to direct PancakeSwap V2 pairs.
- Activity history only contains sends made from this device; cleared app data or a new install loses it.
- Prices come from a third-party public API (DefiLlama, open.er-api.com) and can be stale or missing.
- Public RPC endpoints can rate-limit or change; the client rotates and reports failures, but availability is not guaranteed.
- A 6-digit app PIN without the device's hardware keystore (e.g. rooted device, extracted data) is only as strong as PBKDF2 + the Keystore pepper.
- On rooted/compromised devices, or devices without a secure lock screen, security guarantees are reduced or the app may refuse device-auth mode.
- Token creation, multi-hop swaps, incoming history, removing individual imported accounts, and iOS are not implemented (see above).
- Imported private keys are only as safe as your device and your offline backup; the app does not print or back up private keys for you.
- Coin logos are remote images from third-party public registries/hosts (and custom URLs you choose). A logo is cosmetic only and never proves a token is legitimate; always verify the contract address.
- BEP-20 has no standard on-chain logo method, so automatic logos come from public token lists matched by contract address rather than read from the token contract itself.
- Loading coin logos sends requests to public logo hosts, which can see your IP address; turn Load real coin logos off if you prefer monogram badges.

## Licences and attribution

- App code: unpublished / all rights reserved (change `license` in `package.json` and add a licence before distributing).
- Inter and Space Grotesk fonts are bundled under the SIL Open Font License 1.1 — see [`docs/licenses/`](docs/licenses/).
- Runtime dependencies keep their own licences (`ethers`, `@noble/hashes`, `@noble/ciphers`, `react-native-*`, etc.).
- "SHADOWLYNX WALLET" is a display name only; BNB, BNB Smart Chain and PancakeSwap are trademarks of their respective owners. This project is not affiliated with or endorsed by them.
- The Android application ID and internal storage/Keystore identifiers keep the historical `shadowbroker` name so v1.0.0 installs can update in place without losing their encrypted vault.
