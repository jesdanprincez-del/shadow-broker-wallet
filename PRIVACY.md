# Privacy Policy

SHADOWLYNX WALLET is designed to work without an account, without a backend
owned by this project, and without analytics.

## What the app stores on your device

| Data | Where | Purpose |
| --- | --- | --- |
| Encrypted vault (recovery phrase if any, imported private keys, account labels, wallet name, active account) | App-private storage, AES-256-GCM | Restores your wallet when you unlock |
| Vault metadata (unlock mode, KDF salt, wrapped data key) | App-private storage | Unlock flow |
| Data encryption key or PEPPER | Android Keystore (via `react-native-keychain`) | Device-authenticated unlock / PIN hardening |
| Settings (network, currency, fiat estimates, on-chain pool prices toggle, theme, appearance, coin-logo loading and style, colour design, dashboard design, token preferences, global and per-token display precision including custom decimal counts, favourites, dismissed incoming-token keys, private custom logo URLs) | App-private storage | Remember your preferences |
| Public coin-logo URL cache (contract-address → logo URL map merged from public token lists; no wallet data) | App-private storage, refreshed every 24 h while automatic logos are on | Avoid refetching the token lists on every launch |
| Local activity journal (transactions sent from this app: hash, chain, token, amount, timestamp, status, recipient) | App-private storage, per network | Activity tab and pending status |
| Imported token list (chain, contract address, symbol, name, decimals) | App-private storage | Show custom tokens |
| Custom logo URLs (optional, per token) | App-private storage | Show a logo you chose for that token on this device only |

Android cloud backup and device-to-device transfer are disabled for this app
(`android:allowBackup="false"` plus extraction rules). App data is removed when
you uninstall the app or choose **Reset wallet**.

## What leaves your device

The app makes network requests only to:

1. **Public BNB Smart Chain RPC endpoints** (listed in `src/core/chains.ts`) —
   to read balances, token metadata, contract state (`eth_call`), discover DEX
   pools and multi-hop pricing routes on verified factories, quote swaps,
   scan recent `eth_getLogs` Transfer events addressed to your active
   address, estimate gas, check chain ID and broadcast signed transactions. As
   with any internet request, these providers see your IP address and the
   addresses and contract calls you query. They never receive your recovery
   phrase, private keys, PIN or the encrypted vault.
2. **DefiLlama** (`https://coins.llama.fi`) — on mainnet only, to fetch BNB and
   token prices for fiat estimates. Queries contain CoinGecko coin/token IDs, not
   your wallet address, except where a token price is looked up by contract
   address (the contract address is public token metadata, not your identity).
3. **open.er-api.com** — to fetch fiat exchange rates.
4. **Public coin-logo registries** (only while **Load real coin logos** is on) —
   token-list JSON from `tokens.pancakeswap.finance`, `raw.githubusercontent.com`
   (Trust Wallet and ApeSwap/SushiSwap lists), `tokens.coingecko.com`, and then
   matched logo images only from allowlisted hosts (`tokens.pancakeswap.finance`,
   `assets-cdn.trustwallet.com`, `assets.coingecko.com`,
   `raw.githubusercontent.com`, `bscscan.com`). Requests are matched by public
   token contract address and never include your wallet address, balances, keys
   or PIN. As with any internet request, those hosts see your IP address.
5. **A custom logo URL you enter** — only for the token you attached it to, and
   only when that token is displayed. Your device fetches the image directly
   from the `https://` host you chose; that host sees your IP address and the
   request path. Custom logo URLs are never sent to SHADOWLYNX, RPC providers or
   anyone else, and can be removed at any time from the token's detail screen.
6. **Third-party pool feeds (optional, mainnet only)** — when you explicitly tap
   **Load third-party pools** in the Explore tab, the app requests public pool
   data from `api.geckoterminal.com` and `api.dexscreener.com`. The DexScreener
   request includes the public contract addresses of tokens in your local token
   list (not your wallet address). These hosts see your IP address. Nothing is
   requested from them automatically.
7. **External dApp websites** — when you tap a dApp or pool link in Explore or
   an explorer link, the page opens in your device browser under that site's own
   privacy policy. SHADOWLYNX does not connect to the dApp or share wallet data
   with it; you control any wallet interaction on that site separately.
8. **Block explorer links** (`bscscan.com`, `testnet.bscscan.com`) — only when
   you tap a transaction or address to open it in your browser.

The **Sandbox Swap Lab** makes no network requests of any kind and sends no
data anywhere.

The app does **not** include analytics, crash reporting, advertising SDKs,
telemetry, or a project-operated server. There are no user accounts or sign-ups.

## Permissions

| Permission | Why |
| --- | --- |
| `INTERNET` | RPC, price data, optional coin logos, explorer links |
| `CAMERA` | Optional — only while scanning a QR code; requested at the moment of use |
| `USE_BIOMETRIC` | Optional — unlock the vault with biometrics or device credential |

## Your choices

- Switch to **testnet** or turn off fiat estimates in Settings if you prefer not
  to contact the price APIs.
- Turn off **Load real coin logos** in Settings → Display & Currency to stop
  automatic logo-list/image requests and show local monogram badges instead.
  Custom logo URLs you added still load from your chosen host until removed.
- Turn off **On-chain pool prices** to stop extra factory/pool RPC queries for
  price discovery when no market price exists.
- Skip **Load third-party pools** in Explore if you do not want requests to
  GeckoTerminal or DexScreener. Incoming transfer scanning runs over the RPC
  connection already used for balances; switching to testnet or resetting the
  wallet clears local review state and dismissed keys.
- Reset the wallet in Settings → Security to erase the vault, local activity and
  settings from the device. On-chain transactions are permanent and unaffected.

## Children

The app is not directed to children and does not knowingly collect personal
information from anyone.

## Changes

Any change to this policy will be published in this repository with the app
release. This policy applies to app version 1.7.0.
