# Privacy Policy

SHADOWLYNX WALLET is designed to work without an account, without a backend
owned by this project, and without analytics.

## What the app stores on your device

| Data | Where | Purpose |
| --- | --- | --- |
| Encrypted vault (recovery phrase if any, imported private keys, account labels, wallet name, active account) | App-private storage, AES-256-GCM | Restores your wallet when you unlock |
| Vault metadata (unlock mode, KDF salt, wrapped data key) | App-private storage | Unlock flow |
| Data encryption key or PEPPER | Android Keystore (via `react-native-keychain`) | Device-authenticated unlock / PIN hardening |
| Settings (network, currency, theme, token preferences, display precision, favourites) | App-private storage | Remember your preferences |
| Local activity journal (transactions sent from this app: hash, chain, token, amount, timestamp, status, recipient) | App-private storage, per network | Activity tab and pending status |
| Imported token list (chain, contract address, symbol, name, decimals) | App-private storage | Show custom tokens |

Android cloud backup and device-to-device transfer are disabled for this app
(`android:allowBackup="false"` plus extraction rules). App data is removed when
you uninstall the app or choose **Reset wallet**.

## What leaves your device

The app makes network requests only to:

1. **Public BNB Smart Chain RPC endpoints** (listed in `src/core/chains.ts`) —
   to read balances, token metadata, contract state (`eth_call`), estimate gas,
   check chain ID and broadcast signed transactions. As with any internet
   request, these providers see your IP address and the addresses and contract
   calls you query. They never receive your recovery phrase, private keys, PIN
   or the encrypted vault.
2. **DefiLlama** (`https://coins.llama.fi`) — on mainnet only, to fetch BNB and
   token prices for fiat estimates. Queries contain CoinGecko coin/token IDs, not
   your wallet address, except where a token price is looked up by contract
   address (the contract address is public token metadata, not your identity).
3. **open.er-api.com** — to fetch fiat exchange rates.
4. **Block explorer links** (`bscscan.com`, `testnet.bscscan.com`) — only when
   you tap a transaction or address to open it in your browser.

The app does **not** include analytics, crash reporting, advertising SDKs,
telemetry, or a project-operated server. There are no user accounts or sign-ups.

## Permissions

| Permission | Why |
| --- | --- |
| `INTERNET` | RPC, price data, explorer links |
| `CAMERA` | Optional — only while scanning a QR code; requested at the moment of use |
| `USE_BIOMETRIC` | Optional — unlock the vault with biometrics or device credential |

## Your choices

- Switch to **testnet** or turn off fiat estimates in Settings if you prefer not
  to contact the price APIs.
- Reset the wallet in Settings → Security to erase the vault, local activity and
  settings from the device. On-chain transactions are permanent and unaffected.

## Children

The app is not directed to children and does not knowingly collect personal
information from anyone.

## Changes

Any change to this policy will be published in this repository with the app
release. This policy applies to app version 1.1.0.
