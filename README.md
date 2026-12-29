# SHADOWLYNX WALLET

A self-custody Android wallet for **BNB Smart Chain** (mainnet chain 56 and testnet chain 97), built with React Native + TypeScript.
Keys are generated or imported on the device, encrypted at rest, and every transaction is signed locally. The app talks only to public, keyless endpoints (RPC, price feeds and optional coin-logo registries) and has no backend, no accounts and no telemetry.

> **Status: v1.7.0 — not independently audited.**
> This wallet has been built and tested with automated unit tests and a local release build, but it has **not** undergone an independent security audit, nor has every flow been exercised on a physical Android device (see [Device testing checklist](#device-testing-checklist)).
> **Start on testnet (chain 97) with small amounts.** Never use it as the only copy of a meaningful recovery phrase or private key. Imported private-key accounts are not backed up by a recovery phrase.
>
> **Upgrading from v1.0.0–v1.6.0:** install over the existing app. The Android package (`com.shadowbroker.wallet`), vault storage keys, encryption AAD and Keystore service names are intentionally unchanged so existing vaults decrypt and migrate automatically to the v2 account schema. Upgrades keep accounts, labels, theme choices, custom tokens and settings; new settings default to on.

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
- [On-chain price fallback and incoming detection](#on-chain-price-fallback-and-incoming-detection)
- [Explore directory and Sandbox Swap Lab](#explore-directory-and-sandbox-swap-lab)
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
| Security | Vault encrypted with AES-256-GCM; random 256-bit data key sealed by the Android Keystore (biometric / device credential) **or** wrapped with a 6-digit PIN (PBKDF2-SHA256, 150 000 iterations, plus a random 256-bit pepper stored in the Keystore). The same PBKDF2 parameters and vault format are preserved; key derivation yields to the UI thread so the lock screen shows progress instead of freezing. HD private keys are derived on demand; imported private keys live only inside the encrypted vault (schema v2) and are decrypted on demand to sign or reveal. v1.0.0 vaults migrate automatically on read. Auto-lock after 2 minutes in the background, `FLAG_SECURE` (no screenshots / recents preview), Android backup disabled. |
| Networks | BNB Smart Chain mainnet (56) and testnet (97). RPC client with eight mainnet public endpoints, multi-endpoint failover, per-endpoint `eth_chainId` verification, chunked JSON-RPC batching with rotation when a provider rate-limits a whole batch, all-endpoint reads for time-sensitive allowance/receipt polling and the chain ID re-checked immediately before every signature. |
| Dashboard | Wallet name, account selector, address copy, receive QR, native BNB + BEP-20 balances, portfolio value, optional fiat estimates, pull-to-refresh, offline / loading / error states, incoming-asset review banner, on-chain price notices and pool-price badges. Chosen display precision applies to token balances (fixed chosen decimals, grouped thousands, auto-fit for large values). |
| Tokens | Curated mainnet BEP-20 list plus any token imported by contract address (metadata read on-chain: symbol, name, decimals). Search, hide/show, favourites, per-token display precision with presets or any custom decimal count from 0 to the token's native decimals. |
| Coin logos | Real coin logos are merged by **exact contract address** from five public token registries (PancakeSwap, Trust Wallet, CoinGecko, ApeSwap, SushiSwap) with per-source timeout/retry, strict https URL validation, an automatic-logo host allowlist and stale-cache fallback. Symbols are never used to match logos. A local monogram badge is shown when a logo is missing, fails to load or is disabled. The **Load real coin logos** switch in Settings turns all automatic remote logo loading off. Each token can also have a **private custom logo URL** (https only) stored only on this device in token details — never uploaded; it takes priority over automatic logos and loads directly from the host you choose. |
| Send | Address validation with EIP-55 checksum, QR scan (plain address, EIP-681 `ethereum:` URI, `address=` query), amount entry with exact integer base-unit parsing, gas estimate, explicit confirmation sheet, pending/success/failure tracking. |
| Receive | Address QR, copy, share, EIP-681 URI. |
| Swap | **Multi-DEX direct, 2-hop and 3-hop fallback routes** on mainnet: PancakeSwap V2 (0.25 %), BiSwap V2 (0.10 %), ApeSwap V2 (0.20 %), SushiSwap BSC V2 (0.30 %), PancakeSwap V1 (0.25 %), BabySwap (0.25 %), BabyDogeSwap (0.25 %) and Uniswap V2 BSC (0.30 %); testnet uses PancakeSwap V2 testnet. Direct pairs and 2-hop routes through WBNB (plus USDT, USDC, BUSD, FDUSD, CAKE, BTCB and ETH on mainnet) are quoted on each verified V2 router, and the highest output wins. If no direct or 2-hop route exists, a 3-hop fallback through two distinct hubs on the same verified DEX is discovered and quoted. Every router's `factory()` and `WETH()` are verified on-chain before it can quote or be approved. A source (and exact route path) can be selected manually and is locked through approval, refresh and execution. Execution adds **fee-on-transfer compatibility** (an explicit toggle plus automatic fallback to `*SupportingFeeOnTransferTokens` when the standard simulation reverts), a **reviewed-minimum guard** that refuses to sign if the live output falls below the minimum you reviewed, **all-endpoint allowance and receipt polling** after approval on lagging RPCs, an upfront native-fee reserve covering both approval and swap, fresh balance checks, a **final post-authentication re-quote and simulation** so the signed calldata just passed preflight, exact-amount ERC-20 approval (never unlimited), and clear revert diagnostics. Any non-zero pool reserves are considered; per-hop and combined price impact, slippage tolerance (0.1 % / 0.5 % / 1 % / 3 % presets or custom), minimum received and gas + fee preview still apply. Shows "Swap unavailable" with the reason instead of simulating success. |
| Activity | Local, on-device activity journal of transactions sent from this app. Status (`pending` / `confirmed` / `failed`) is fetched from real receipts. Entries open in the explorer. |
| On-chain price fallback | When no DefiLlama market price exists for a token, the wallet searches a pool-reserve graph across all verified DEX factories: direct pools against WBNB, USDT, USDC, FDUSD and BUSD anchors, plus multi-hop routes through bridge tokens (CAKE, BTCB, ETH) and other priced tokens. The deepest valid route is used — **with no minimum-liquidity cutoff**, so even a 1-wei pool yields a price and arbitrarily tiny prices keep significant digits (scientific notation below `1e-8`) instead of rounding to zero. Each derived price is labelled `ON-CHAIN POOL PRICE`, shows its DEX, pool, route, terminal anchor and reserves on token details, and pools under $1,000 are marked `LOW LIQUIDITY` and excluded from the portfolio total. Controlled by **On-chain pool prices** in Settings. |
| Incoming asset detection | Native BNB increases are detected between balance polls; recent BEP-20 `Transfer` logs to the active address are scanned in automatically-shrinking block chunks. Unknown tokens are identified on-chain (metadata + live balance) and surfaced in a review banner with a scam warning — **never auto-imported**. The user can Add or Dismiss each one (dismissals persist locally). Contracts whose metadata cannot be decoded are shown as unverified. |
| Explore | New tab with (1) a curated directory of external BSC dApps/lending/yield/bridge sites opened in the system browser (no WalletConnect, no injected provider, no auto-signing), (2) verified in-app swap sources, (3) on-chain pool discovery across every verified DEX factory for tracked tokens with no liquidity cutoff, and (4) optional, user-triggered GeckoTerminal and DexScreener pool feeds on mainnet, clearly labelled as third-party. |
| Sandbox Swap Lab | Reachable from Explore → Swap sources. A clearly labelled **local simulator** letting you enter any token labels/decimals and a custom output amount with optional demo USD prices. It mimics the swap receipt UI but makes **no RPC calls, no signatures, no balance changes and no market-value claims** — every receipt is marked `SIMULATED` with `liquidityChecked: false` and `realMarketData: false`. |
| Appearance / dark mode | **Dark mode is the default.** Switch it on/off with the Dark mode toggle in Settings, choose System / Light / Dark, or use the one-tap sun/moon button in the dashboard header. The full palette (surfaces, inputs, sheets, status bar) follows the selected theme and the choice persists on device. |
| Logo styles & dashboard colours | Display settings include **five coin logo styles** (Circle, Rounded, Squircle, Ring, Glass), **six colour designs** (Shadow Gold, Lynx Ocean, Royal Violet, Emerald, Sunset Ember, Graphite Mono) that recolour accents, surfaces and the dashboard hero across the whole app, and **four dashboard hero designs** (Classic, Aurora, Grid, Minimal). Every choice is stored locally and survives restarts. |
| Settings | Network switch, currency, fiat estimates, on-chain pool prices toggle, per-token and global display precision with presets or custom decimal counts (global default 0–255, clamped to each token's native decimals; per-token 0–native; chosen decimals apply on the dashboard and token screens), dark mode and appearance, coin-logo loading and style, colour design, dashboard design, biometric/PIN unlock mode, PIN change, wallet reset, account management, private-key import, and reveal recovery phrase / private key behind explicit confirmation and re-authentication. Private-key-only wallets hide the recovery-phrase action. |
| Design | **SHADOWLYNX WALLET** branding with the original shield + stylised S mark, gold accent, adaptive Android icon, splash screen, dark and light themes, Inter + Space Grotesk typography. Internal identifiers (`com.shadowbroker.wallet`, `com.shadowbroker.wallet.dek`, `com.shadowbroker.wallet.pepper`, `sbw.*` storage keys and v1 AAD strings) are kept for upgrade compatibility with v1.0.0. |

Fiat estimates first use [DefiLlama](https://coins.llama.fi) (`coingecko:binancecoin` for BNB) and [open.er-api.com](https://open.er-api.com) FX rates. They are shown for **mainnet only**; on testnet no fiat value is shown. If a token has no market price and **On-chain pool prices** is enabled, the wallet derives a USD price by graph search over reserves on the verified DEX factories: direct pools against WBNB/USDT/USDC/FDUSD/BUSD, or multi-hop routes through CAKE/BTCB/ETH and other priced tokens, choosing the deepest valid route. There is **no minimum liquidity requirement**, and tiny positive prices are formatted with meaningful digits and scientific notation rather than collapsing to `$0`. Such prices are clearly labelled as on-chain pool prices and are manipulable, especially when shallow: pools below $1,000 total liquidity are flagged `LOW LIQUIDITY`, displayed with a warning, and **excluded from the portfolio total**. If neither source yields a price the UI shows `—` — values are never fabricated.

Coin logos are resolved by exact contract address, merged from five public registries — [PancakeSwap](https://tokens.pancakeswap.finance/pancakeswap-extended.json), [Trust Wallet](https://github.com/trustwallet/assets), [CoinGecko](https://tokens.coingecko.com/binance-smart-chain/all.json), [ApeSwap](https://github.com/ApeSwapFinance/apeswap-token-lists) and [SushiSwap](https://github.com/sushiswap/list) — with per-source timeout/retry, strict https validation, an allowlist of automatic logo hosts, and a cached public URL map (24 h) with stale fallback. Images load only when **Load real coin logos** is on. BEP-20 has no standard on-chain logo function; the exact contract address is what prevents a copycat token with the same symbol from inheriting a real token's artwork. Custom logo URLs are stored only in this device's settings and are fetched directly from the URL you enter when that token is displayed. Turning automatic logos off leaves custom URLs working and otherwise shows monogram badges.

## What is intentionally not included

- **Token creation / deployment.** Creating BEP-20 tokens from the wallet is out of scope for v1.7.0. No token-deployment UI or fee/quota estimate for deployment is shipped. (If it is added later it will live outside normal wallet flows and show real deployment parameters and costs.)
- **Aggregators, split or cross-DEX routes, more than 3 hops.** Swaps use one verified V2-style router per swap with a direct pair, a 2-hop route through WBNB/USDT/USDC/BUSD/FDUSD/CAKE/BTCB/ETH, or — only when no direct or 2-hop route exists — a 3-hop fallback through two distinct hubs on that same DEX's verified factory. All hops must exist on that same verified factory, and routes are never split across venues or DEXes. Ordinary swaps are exact-input; no third-party aggregator or arbitrary custom-output swap is supported.
- **Full incoming transaction history.** There is no keyless BSC explorer API that lists an address's full history, so the activity feed lists transactions sent from this wallet only. Incoming detection scans a rolling recent window (~1,200 blocks on first scan, then incremental blocks) for BEP-20 `Transfer` logs to the active address and native balance increases between polls; older transfers are not listed.
- **iOS.** Android only. The `ios/` folder has been removed.
- **WalletConnect / injected dApp browser / hardware wallets.** The Explore tab lists external dApp links that open in the system browser; the app never connects to them or signs for them.
- **ENS-style names.**
- **Removing an imported private-key account from the vault.** Imported accounts can be renamed but not deleted individually in v1.7.0; resetting the wallet removes everything.
- **Real swaps at arbitrary custom output ignoring liquidity.** The Sandbox Swap Lab is explicitly a local simulation; no on-chain transaction can promise or fabricate an arbitrary output or market value.
- **Uploading logos or using the app as an image host.** Custom logo URLs must be public `https://` image links; local files, `http://`, `data:` and `javascript:` URLs are rejected.
- **Price alerts, push notifications, widgets.**
- **Automatic third-party pool feed calls.** GeckoTerminal and DexScreener are contacted only when the user taps Load third-party pools in Explore.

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
git tag -a v1.7.0 -m "SHADOWLYNX WALLET v1.7.0"
git push origin main
git push origin v1.7.0
```

See [`docs/RELEASE.md`](docs/RELEASE.md) for the full step-by-step runbook.

## Release APK URL

The signed `v1.7.0` APK is published on GitHub Releases:

```
https://github.com/jesdanprincez-del/shadow-broker-wallet/releases/download/v1.7.0/SHADOWLYNX-WALLET.apk
```

Checksum file (published next to the APK):

```
https://github.com/jesdanprincez-del/shadow-broker-wallet/releases/download/v1.7.0/SHADOWLYNX-WALLET.apk.sha256
```

Release page: <https://github.com/jesdanprincez-del/shadow-broker-wallet/releases/tag/v1.7.0>

Signing certificate SHA-256: `7bcec73669c8eef236ca7d4d7e18e5fe10c874059db31d4bcb659e790641beeb` (same release key as v1.0.0–v1.6.0, so v1.7.0 installs as an in-place update). After downloading, verify the checksum with `sha256sum -c SHADOWLYNX-WALLET.apk.sha256` before installing.

Previous releases remain available on the [releases page](https://github.com/jesdanprincez-del/shadow-broker-wallet/releases) (v1.0.0 as `SHADOW-BROKER-WALLET.apk`, v1.1.0–v1.7.0 as `SHADOWLYNX-WALLET.apk`).

---

## Security model

Full details, threat model and limitations are in [`docs/SECURITY_MODEL.md`](docs/SECURITY_MODEL.md). Short version:

- **Keys never leave the device.** The recovery phrase is generated on-device and stored only inside an AES-256-GCM encrypted vault in app-private storage. Imported private keys are stored only inside the same encrypted vault (vault schema v2); HD private keys are derived in memory when signing.
- **Account kinds.** HD accounts (`hd:<index>`) derive from the BIP-39 phrase. Imported accounts (`pk:<lowercase address>`) use a raw secp256k1 key; their address is derived and validated on import, duplicates are rejected, and they are included in send, swap, reveal and sign flows. A private-key-only wallet has no mnemonic (`mnemonic: null`) and hides phrase reveal.
- **Data encryption key (DEK).** Random 256-bit key, generated per vault.
  - *Device authentication mode (default when available):* the DEK is stored in the Android Keystore via `react-native-keychain` with `ACCESS_CONTROL.BIOMETRY_ANY_OR_DEVICE_PASSCODE` and `ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY`, preferring `SECURE_HARDWARE`. Every unlock prompts for biometrics or the device PIN/pattern.
  - *App PIN mode:* the DEK is wrapped with an AES-256-GCM key derived from the 6-digit PIN using PBKDF2-SHA256 (150 000 iterations) and a random 256-bit pepper stored in the Keystore. The wrapped DEK is kept in AsyncStorage; only the pepper is hardware-protected.
- **Auto-lock.** The vault re-locks after 2 minutes in the background; keys are dropped from memory on lock.
- **Network requests for logos (opt-out).** When Load real coin logos is on, the app fetches five public token lists (PancakeSwap, Trust Wallet, CoinGecko, ApeSwap, SushiSwap; cached 24 h in app settings storage — public logo URLs only), then images only from allowlisted hosts. These hosts see your IP address, like any RPC or price request. Turning the switch off stops automatic fetches; a custom logo URL loads only for that token from the host you chose. Logo URLs are never sent to RPC nodes, price feeds or any project server. Incoming scanning sends `eth_getLogs` queries for Transfer events to the active address to RPC providers (which already see the address); Explore's third-party pool feeds contact GeckoTerminal/DexScreener only after an explicit tap.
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

Swaps execute through verified V2-compatible DEX routers for the selected chain. Each router is verified on-chain (`factory()` and `WETH()` must match the configured factory and WBNB) before it can quote, be approved or be used to swap.

| DEX | Chain | Router | Factory | Fee |
| --- | --- | --- | --- | --- |
| PancakeSwap V2 | 56 / 97 | `0x10ED43C718714eb63d5aA57B78B54704E256024E` (mainnet) · `0xD99D1c33F9fC3444f8101754aBC46c52416550D1` (testnet) | `0xca143ce32fe78f1f7019d7d551a6402fc5350c73` (mainnet) · `0x6725f303b657a9451d8ba641348b6761a6cc7a17` (testnet) | 0.25 % |
| BiSwap V2 | 56 | `0x3a6d8cA21D1CF76F653A67577FA0D27453350dD8` | `0x858E3312ed3A876947EA49d572A7C42DE08af7EE` | 0.10 % |
| ApeSwap V2 | 56 | `0xC0788A3aD43d79aa53B09c2EaCc313A787d1d607` | `0x0841BD0B734E4F5853f0dD8d7Ea041c241fb0Da6` | 0.20 % |
| SushiSwap BSC | 56 | `0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506` | `0xc35DADB65012eC5796536bD9864eD8773aBc74C4` | 0.30 % |
| PancakeSwap V1 | 56 | `0x05fF2B0DB69458A0750badebc4f9e13aDd608C7F` | `0xBCfCcbde45cE874adCB698cC183deBcF17952812` | 0.25 % |
| BabySwap | 56 | `0x325E343f1dE602396E256B67eFd1F61C3A6B38Bd` | `0x86407bEa2078ea5f5EB5A52B2caA963bC1F889Da` | 0.25 % |
| BabyDogeSwap | 56 | `0xC9a0F685F39d05D835c369036251ee3aEaaF3c47` | `0x4693B62E5fc9c0a45F89D62e6300a03C85f43137` | 0.25 % |
| Uniswap V2 (BSC) | 56 | `0x4752ba5DBc23f44D87826276BF6Fd6b1C372aD24` | `0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6` | 0.30 % |

Mainnet WBNB is `0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c`; testnet WBNB is `0xae13d989dac2f0debff460ac112a837c89baa7cd`. The additional mainnet routers/factories were verified live against `factory()` and `WETH()`; runtime verification still runs before any quote or approval.

Quotes come from each hop's `getReserves()` and the router's `getAmountsOut()` for the full path. For every verified DEX the app evaluates the direct pair and 2-hop paths through WBNB (plus USDT, USDC, BUSD, FDUSD, CAKE, BTCB and ETH on mainnet). If no direct or 2-hop route produces a quote, it falls back to 3-hop paths through two distinct hubs on that same verified factory (`in → hub A → hub B → out`). Every successful quote is compared across sources and routes (highest output first). A source or an exact route can be selected manually; the selected `dexId`, router and route path are locked during execution refresh, so the approval spender and swap router can never drift apart, and a failed route cannot silently fall back to another path. Evidence of a multi-hop route includes the displayed route symbols, hop count and per-hop impacts. Any non-zero reserves can be quoted, but price impact guards remain: each hop's `amountIn / (reserveIn + amountIn)` is combined as `1 − Π(1 − hopImpact)`, showing a warning at ≥ 3 % and disabling Review at ≥ 10 %. Slippage is selectable (0.1 % / 0.5 % / 1 % / 3 % presets, default 0.5 %, or custom 0.01 %–50 %), and `minOut` is rounded down.

Quote reads use every configured public RPC endpoint as failover targets. Large quote batches are split into chunks so providers do not reject them for size, and if a provider rate-limits every call in a chunk the batch rotates to the next endpoint. After an approval or swap is broadcast, allowance and receipt polling query all configured endpoints in parallel so a single lagging node cannot stall the swap.

Execution is hardened against common swap failures without weakening the guards:

- **Reviewed-minimum guard.** After re-quoting the locked route, if the fresh output is below the minimum output shown in the Review sheet, signing is refused. If it is above that floor but the fresh `minOut` is lower, the on-chain `minOut` is tightened to the reviewed floor so the user can never receive less than they reviewed.
- **All-endpoint allowance and receipt polling.** ERC-20 swaps approve exactly `amountIn` to the verified router of the locked DEX — never unlimited — then wait for the approval receipt and poll `allowance()` for up to 30 s across every configured RPC endpoint (public nodes can lag a block or stay stale) before re-quoting and signing the swap. Receipt waiting also accepts a receipt reported by any endpoint.
- **Pre-approval fee reserve.** Before sending an approval, the wallet checks that the native balance covers both the approval fee and a conservative reserve for the swap fee, so it does not spend an approval fee when the swap itself cannot be afforded.
- **Post-authentication preflight.** After you authenticate for the swap, the locked route is re-quoted, the reviewed-minimum guard is re-applied, the exact calldata is simulated again and native/token balances and gas price are re-read immediately before signing. If anything moved below your reviewed minimum or the simulation fails, nothing is signed; the calldata that is signed is the calldata that just passed that final simulation.
- **Fresh balance checks.** Immediately before signing, native BNB and input-token balances are re-read and compared against the amount plus the estimated network fee, so stale balances cannot produce a doomed transaction.
- **Fee-on-transfer compatibility.** For tokens that take a transfer tax, standard V2 swaps revert because `getAmountsOut()` cannot see the tax. The Swap screen has a **Fee-on-transfer token** toggle that forces the router's balance-checking `*SupportingFeeOnTransferTokens` method; even when the toggle is off, gas estimation tries the standard method first and automatically falls back to the compatible method if the standard simulation reverts. The exact calldata that passed gas simulation is the calldata that gets signed, and the router still enforces `minOut` on the recipient balance — the user must pick slippage that covers the tax.
- **Clear revert diagnostics.** Common router reverts (`INSUFFICIENT_OUTPUT_AMOUNT`, `EXPIRED`, `INSUFFICIENT_LIQUIDITY`, `TRANSFER_FROM_FAILED`, `TRANSFER_FAILED`, `K`/transfer-tax failures) are mapped to actionable messages instead of raw hex.

No swap is ever simulated as successful: if no verified pool route exists, has no liquidity, or the RPC fails, the UI says the swap is unavailable. The Sandbox Swap Lab is separate, labelled `SIMULATED`, and never builds or sends transactions.

## On-chain price fallback and incoming detection

- **Prices from contract pools:** for tokens missing from DefiLlama, the wallet runs an iterative pool-reserve graph search on every verified factory. It queries `getPair`/`token0`/`token1`/`getReserves` against anchors (WBNB, USDT, USDC, FDUSD, BUSD) and bridge hubs (CAKE, BTCB, ETH) as well as tokens that already have a market price, then relaxes prices through intermediate tokens in successive rounds until no further routes are found. Each token gets the deepest valid candidate (largest known-side reserve in USD) across direct and multi-hop routes, with no minimum-liquidity cutoff — even a 1-wei pool yields a displayed price, and very small positive prices keep significant digits (scientific notation below `1e-8`) instead of showing `$0`. Stablecoins are anchored at $1 when no market rate exists; WBNB can be bootstrapped from a stable pool. Every on-chain price shows `ON-CHAIN POOL PRICE`, its DEX, final-hop pool, pricing route, terminal anchor and reserves on the token screen, and `LOW LIQUIDITY` when total pool liquidity is below $1,000. Low-liquidity prices are excluded from the portfolio total because anyone can create a tiny pool at an arbitrary ratio. Turn the feature off in Settings → Display & currency.
- **Incoming assets:** native BNB increases between polls surface a dismissible receipt card. BEP-20 arrivals are found by scanning recent `Transfer` logs with the active address as recipient topic in 400-block chunks (shrinking on RPC range errors), then reading each unknown token's metadata and live balance. Results appear under **Incoming activity** with an unsolicited-token/scam warning and Add/Dismiss actions. Nothing is auto-imported; dismissed contract keys persist in local settings. Detection is best-effort and may miss transfers outside the scanned window or if the RPC rejects `eth_getLogs`.

## Explore directory and Sandbox Swap Lab

- **Explore tab:** external dApp directory (PancakeSwap, BiSwap, ApeSwap, SushiSwap, THENA, DODO, Wombat, Venus, Alpaca, Beefy, Belt and more), verified in-app swap-source cards, on-chain pool discovery across all verified factories for tracked tokens (no liquidity cutoff, sorted by known USD liquidity), and an optional **Load third-party pools** action that contacts GeckoTerminal and DexScreener from the device. DApp and pool links open in the system browser; the app never injects a provider or signs on behalf of a dApp.
- **Sandbox Swap Lab (Explore → Swap sources):** a local simulator with no RPC, wallet, signing or balance access. You define input/output token symbols, decimals and optional demo USD prices, and type the exact custom output amount. `buildSandboxSwap` computes a receipt purely from those typed numbers, marks it `simulated: true`, `liquidityChecked: false`, `realMarketData: false`, and the UI labels every value as simulated. It exists to satisfy the custom-output interface request without pretending that an illiquid or fabricated token has real market value.

## Token display precision

Each token has a display precision between 0 and its native decimals (default: native). Token details offers −/+ steppers, presets and a **custom decimals** field for any whole number from 0 up to the token's on-chain decimals; Settings offers a global default with presets or a custom value from 0 to 255 that is clamped to each token's own decimals. The selected precision is applied consistently on the **dashboard** (hero native balance, token rows), token details, import/manage lists and send/swap asset balances. An explicit choice shows **exactly** that many decimal places — padded with zeros where needed (e.g. 2 decimals shows `1,234.50`) — so large quantities and amounts are displayed at the chosen precision; "Native" shows each token's full on-chain decimals with trailing zeros trimmed. Large balances are grouped with thousands separators and auto-fit their row instead of being clipped. Precision only affects **formatting** — balances, transaction amounts and `minOut` always use exact integer base units (`bigint`). Amounts are truncated, never rounded up, and a positive amount smaller than the smallest displayed unit is shown as `<0.01` rather than `0`. "Restore native" resets a token to its on-chain decimals. Token prices and per-token fiat values also keep significant digits for tiny values (switching to scientific notation below `1e-8` or for sub-cent fiat values) so small holdings and long-tail tokens stay visible without inventing precision.

---

## Project layout

```
App.tsx                     root providers, navigation shell
index.js                    polyfill imports (CSPRNG, text encoding) before app
src/core/                   chain-agnostic logic: chains, rpc, evm, swap, dexes, prices,
                            poolPrices, pools, externalPools, incoming, sandbox, dapps,
                            wallet, vault, storage, tokens, logos, precision, validation
src/core/__tests__/         Jest unit tests
src/state/                  React contexts (settings, wallet, activity, chain data, …)
src/screens/                15 screens (onboarding, lock, dashboard, send, swap, explore, sandbox, …)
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

- BIP-39/BIP-44 wallet generation, validation and derivation against public test vectors (including `HDNodeWallet.fromPhrase` cross-checks and equivalence of the yielding async root derivation),
- raw private-key validation, normalisation, address derivation and account ids,
- coin-logo URL validation (including host allowlist and private/reserved host rejection), multi-source registry merging, retry/partial-failure behaviour, Trust Wallet URL construction and candidate priority/fallback (custom → token list → Trust Wallet),
- multi-DEX quoting across all eight verified mainnet sources, router verification, direct/2-hop/3-hop-fallback route discovery and comparison (including expanded CAKE/BTCB/ETH hubs), locked route/DEX approvals/swaps, fee-on-transfer router encoding and simulation fallback, reviewed-minimum enforcement, all-endpoint allowance polling and revert-reason mapping, on-chain reserve pricing (tiny and sub-`1e-8` prices, multi-hop graph routes, low-liquidity flags, stable/WBNB/BUSD anchors, priced-token bridges), pool discovery, external pool parsers, incoming Transfer-log parsing/scanning/identification, dApp URL validation, and the sandbox simulator,
- vault schema v2: v1.0.0 → v2 migration, private-key-only and mixed vaults, duplicate/invalid key rejection, encrypted storage without plaintext key leaks, dark-mode defaults / appearance normalisation, sanitisation of malformed persisted settings while retaining valid entries, display-precision resolution, and palette / logo-style / dashboard-design settings,
- address validation (EIP-55 checksums), QR payload extraction, explorer URLs and chain IDs,
- exact base-unit parsing and display precision formatting (including fixed chosen decimals for large dashboard balances), custom decimal parsing, dust handling, tiny-value/scientific price and fiat formatting, slippage `minOut`, price impact and fiat formatting,
- RPC failover, chain mismatch rejection, retryable vs deterministic errors, batch rotation on fully rate-limited chunks, batch chunking, all-endpoint reads and JSON-RPC batches (mocked `fetch`),
- V2 direct, 2-hop and 3-hop-fallback swap quotes, multi-DEX router verification, route locking, approval logic, swap transaction encoding, fee-on-transfer methods, gas-estimation fallback, reviewed-minimum guard, all-endpoint allowance and receipt polling and per-hop/combined price-impact thresholds (mocked RPC),
- vault AES-256-GCM round-trips, tamper detection, PIN mode, biometric/Keystore mode, mode switching and reset (in-memory AsyncStorage/Keychain doubles, public test phrase only). 190 tests across 16 suites; the v1.7.0 responsiveness/display work (yielding async PIN KDF and mnemonic seed derivation, dashboard fixed-decimal precision and large-value layout, settings structure sanitisation) and the earlier v1.6.0 swap-reliability, v1.5.0 swap-execution, multi-DEX/multi-hop, pricing-graph, tiny-value and custom-decimal changes are unit-tested with mocked RPC/fetch and have not been runtime-tested on a device.

No test touches the network, a real device keystore, or a real wallet.

## Device testing checklist

These flows rely on native modules or hardware and **must be verified on a physical Android device** before relying on the wallet (they are not covered by unit tests):

- [ ] Install debug APK, complete onboarding with a fresh 12-word phrase, verify the recovery-phrase reveal requires re-authentication.
- [ ] Import an existing testnet wallet; confirm derived address matches another wallet for the same phrase.
- [ ] Onboarding → **Import private key** with a throwaway testnet key: address preview matches, private-key-only wallet hides Reveal recovery phrase, and the account can send/swap and reveal its key after re-authentication.
- [ ] Import a second private key into an existing wallet (Accounts → Import private key and the dashboard account sheet); verify the IMPORTED badge, duplicate-key rejection, custom label rename, and that the recovery phrase does not restore the imported account.
- [ ] Import an invalid/short private key and confirm it is rejected before any vault write; confirm the private key is never shown in logs or plaintext storage.
- [ ] Upgrade-install v1.7.0 over a v1.6.0 install: accounts, labels, balances, dark-mode setting, precision overrides and custom tokens remain; a v1.0.0 → v1.7.0 upgrade should also still unlock and migrate to v2.
- [ ] Biometric unlock prompt appears and unlocks; cancelling it fails cleanly. Repeat with device PIN fallback.
- [ ] App PIN mode: create, lock/unlock, wrong PIN rejected, change PIN, switch to biometric mode and back. Confirm the lock screen immediately shows the "Unlocking your vault…" spinner and remains responsive while the 150k-iteration KDF runs, and the dashboard opens without a multi-second frozen frame.
- [ ] Auto-lock after 2 minutes in background; screenshots are blocked (`FLAG_SECURE`).
- [ ] Camera permission prompt and QR scanning (receive QR from this app, plain address, EIP-681 URI).
- [ ] Testnet: request tBNB from the faucet, send tBNB and a BEP-20 token (including a token approval + swap on the testnet PancakeSwap deployment), watch pending → confirmed/failed via receipt.
- [ ] Import a custom token by contract address; hide/show; favourite; set display precision with presets and with the custom decimals field (e.g. 12), confirm an out-of-range/non-numeric entry is rejected, check the preview, and restore native. In Settings, set a custom global default (e.g. 2, 8, 12 and 255), confirm it clamps to each token's own decimals, return to the dashboard and confirm each token balance shows exactly the chosen decimal places (padded with zeros) with large values fully visible and not clipped; confirm precision overrides survive a restart.
- [ ] Offline / airplane mode: balance and send show error states, no fake data; swap says unavailable.
- [ ] Switch mainnet ↔ testnet: ribbon/badge, explorer links, fiat hidden on testnet.
- [ ] Dark mode is selected by default on a fresh install; the dashboard sun/moon button toggles dark/light; Settings → Dark mode and Appearance (System/Light/Dark) stay in sync and persist across restarts; check sheets, inputs and status bar in both themes; long labels, small screens.
- [ ] Coin logos: on mainnet, real logos appear for curated tokens and an imported token when available across the merged sources; verify fallback monogram when offline or when Load real coin logos is off; verify a copycat contract with the same symbol does NOT get the original logo; test partial source failure (e.g. airplane-mode mid-load).
- [ ] Multi-DEX swap on mainnet: compare quotes across all eight verified sources (PancakeSwap V2/V1, BiSwap, ApeSwap, SushiSwap, BabySwap, BabyDogeSwap, Uniswap V2 BSC), select a source, approve an ERC-20 exactly to that router, confirm the executed router matches, and verify extreme price impact (≥10 %) still blocks Review.
- [ ] 2-hop swap on mainnet: choose a token pair with no direct pool on one DEX but a TKA → WBNB/USDT/USDC/BUSD/FDUSD/CAKE/BTCB/ETH → TKB route; confirm the route symbols, per-hop impact and pool count appear, the output beats/compares correctly with direct quotes, the exact route is locked through approval and confirmation, and a missing-hop locked route fails instead of silently switching paths.
- [ ] 3-hop fallback swap on mainnet: find a pair with no direct or 2-hop pool on one verified DEX but a TKA → hub A → hub B → TKB route on that same factory; confirm the 3-hop quote appears only when no shorter route exists, shows three hops and per-hop impacts, locks the 4-address path through approval and confirmation, and never switches to another DEX or path.
- [ ] Fee-on-transfer token: swap a token with a known transfer tax (use testnet only if such a token is available); confirm the standard estimate either auto-falls back to the fee-on-transfer-compatible method or the toggle forces it, that the review/result screens show the fee-on-transfer method, that slippage covers the tax, and that a tax larger than slippage reverts with a readable message rather than reporting success.
- [ ] Swap execution guards: leave the Review sheet open while the pool moves; confirm execution refuses to sign if fresh output falls below the reviewed minimum, and otherwise tightens the on-chain minimum to the reviewed floor. After an ERC-20 approval on a lagging RPC, confirm the all-endpoint allowance poll lets the swap continue without a spurious failure. Leave the authentication prompt open while the pool moves and confirm the post-authentication preflight refuses to sign if the reviewed minimum is no longer met.
- [ ] RPC resilience: confirm quotes still load when one public mainnet RPC returns HTTP 429/rate limiting, large multi-DEX quote batches are chunked, and receipt/allowance polling still finds a fresh result when one endpoint stays stale.
- [ ] On-chain prices: find or deploy a tracked token without a market price, confirm a tiny pool still yields a labelled price, confirm a token with only an intermediate-token pool gets a 2-hop route (route and hop count shown on token details), confirm very small prices display with significant digits/scientific notation instead of `$0`, confirm < $1,000 pools show LOW LIQUIDITY and are excluded from the total, and toggle On-chain pool prices off.
- [ ] Incoming detection: send an unknown BEP-20 token and tBNB/BNB to the active address; confirm the review banner appears with warning, Add/Dismiss work and persist, nothing is auto-imported, and dismissed keys do not reappear.
- [ ] Explore: open external dApp links in the browser, load on-chain pools, load third-party pools on mainnet, verify links are https and errors degrade gracefully.
- [ ] Sandbox Swap Lab: simulate arbitrary token labels/decimals and custom output; confirm receipts are marked SIMULATED, no RPC/signing occurs, no balances change, and no real-market claims are shown.
- [ ] Before release: verify the multi-source logo cache and the new on-chain pool pricing/incoming scan are not battery- or network-abusive on a real device.
- [ ] Private logo URL: enter an https image URL in Token details → Coin logo, confirm the preview changes, persists after restart, is stored only locally, rejects http:// / javascript: / data: URLs, and can be removed.
- [ ] Logo styles (Circle, Rounded, Squircle, Ring, Glass) visibly change token icons across dashboard, send, swap, receive and details, with no clipping at 24–58 px sizes.
- [ ] Colour designs (Shadow Gold, Lynx Ocean, Royal Violet, Emerald, Sunset Ember, Graphite Mono) recolour both dark and light themes and the dashboard hero; contrast stays readable in sheets, inputs, pills and quick actions.
- [ ] Dashboard designs (Classic, Aurora, Grid, Minimal) render distinctly on the hero card and persist across restarts.
- [ ] Release APK installs and updates over a previous release-signed build.
- [ ] Copy/share/explorer deep links open the right app/browser.

## Known limitations

- Not audited. Treat as beta software; see the warning at the top.
- Swap coverage uses a single verified V2-style router per swap: direct pairs, 2-hop routes through WBNB/USDT/USDC/BUSD/FDUSD/CAKE/BTCB/ETH, or a 3-hop fallback through two hubs only when no direct or 2-hop route exists. Third-party aggregators, routes longer than 3 hops, split orders and cross-DEX multi-hop routes are not implemented. Fee-on-transfer mode depends on the selected router exposing the standard balance-checking `*SupportingFeeOnTransferTokens` methods; if a router lacks them or the tax exceeds the selected slippage, the simulation or transaction fails with an error. Every additional DEX router increases contract exposure, so prefer the default PancakeSwap V2 source unless another route clearly wins.
- On-chain pool prices are derived from a graph search over verified pools, including multi-hop routes through intermediate tokens, and are manipulable — especially in shallow pools or when an intermediate token has only a tiny pool. They are best-effort display data, flagged when the final-hop pool is under $1,000 and excluded from the total. Anyone can create a pool at an arbitrary ratio, so a displayed on-chain price does not make a token valuable.
- Incoming detection is best-effort and windowed; it cannot prove an asset is safe, and unsolicited tokens may be scams. Never approve or trade unknown tokens.
- The Sandbox Swap Lab is a simulation only: custom output amounts and demo prices have no on-chain or market meaning.
- Activity history only contains sends made from this device; cleared app data or a new install loses it.
- Prices come from third-party public APIs (DefiLlama, open.er-api.com) or on-chain DEX pool reserves, and can be stale, missing or manipulated. Third-party pool feeds (GeckoTerminal, DexScreener) are optional, user-triggered and never used for transaction math.
- Public RPC endpoints can rate-limit or change; the client rotates endpoints, chunks batches and polls all endpoints for allowances/receipts, but availability is not guaranteed and even the final preflight cannot eliminate last-moment pool movement or a failed broadcast.
- A 6-digit app PIN without the device's hardware keystore (e.g. rooted device, extracted data) is only as strong as PBKDF2 + the Keystore pepper. The 150 000-iteration KDF intentionally runs in JavaScript with UI yields, so unlock still takes the PBKDF2 compute time on slower devices even though the UI stays responsive with a progress spinner.
- On rooted/compromised devices, or devices without a secure lock screen, security guarantees are reduced or the app may refuse device-auth mode.
- Token creation, swap aggregators, routes longer than 3 hops, split/cross-DEX routing, full incoming history, removing individual imported accounts, and iOS are not implemented (see above).
- Imported private keys are only as safe as your device and your offline backup; the app does not print or back up private keys for you.
- Coin logos are remote images from third-party public registries/hosts (and custom URLs you choose). A logo is cosmetic only and never proves a token is legitimate; always verify the contract address.
- BEP-20 has no standard on-chain logo method, so automatic logos come from public token lists matched by contract address rather than read from the token contract itself.
- Loading coin logos sends requests to multiple public registries and logo hosts, which can see your IP address; turn Load real coin logos off if you prefer monogram badges. Loading third-party pools explicitly contacts GeckoTerminal and DexScreener from your device.

## Licences and attribution

- App code: unpublished / all rights reserved (change `license` in `package.json` and add a licence before distributing).
- Inter and Space Grotesk fonts are bundled under the SIL Open Font License 1.1 — see [`docs/licenses/`](docs/licenses/).
- Runtime dependencies keep their own licences (`ethers`, `@noble/hashes`, `@noble/ciphers`, `react-native-*`, etc.).
- "SHADOWLYNX WALLET" is a display name only; BNB, BNB Smart Chain and PancakeSwap are trademarks of their respective owners. This project is not affiliated with or endorsed by them.
- The Android application ID and internal storage/Keystore identifiers keep the historical `shadowbroker` name so v1.0.0 installs can update in place without losing their encrypted vault.
