# Security Policy

## Reporting a vulnerability

Please **do not** open a public issue for security vulnerabilities.
Report findings privately to the repository owner (for example through GitHub's
"Report a vulnerability" private security advisory feature once the repository is
published). Include:

- a description of the issue and its impact,
- steps to reproduce (use testnet only, never real funds),
- the app version / commit and device / Android version.

Do not test against wallets or devices you do not own. Never send real funds as
part of a report.

## Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x | Yes — security fixes will be released as new tags |

## Current assurance status

Version 1.0.0 has **not** been independently audited. It has unit tests for the
cryptographic and transaction-building logic and has been built locally, but no
third-party review of the code, native configuration or build pipeline has taken
place. See [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md) for the threat model
and the known limitations.

## Handling of secrets

- Never commit a recovery phrase, private key, keystore, keystore password, or
  `keystore.properties` / `gradle.properties` containing credentials.
- `.gitignore` excludes `*.keystore`, `*.jks`, `keystore.properties`, `*.env`,
  `release/` and signing-related files. The only keystore in the repository is
  the public Android debug keystore used for debug builds.
- Signing credentials for release builds are supplied only through environment
  variables or GitHub Actions secrets (see [docs/RELEASE.md](docs/RELEASE.md)).
- Tests use only public BIP-39 test vectors and in-memory storage/Keychain
  doubles; they never read real device secrets.

## Scope

In scope: the wallet application code in `src/`, the Android project in
`android/`, the asset generator `scripts/generate-assets.mjs`, and the GitHub
Actions workflow.

Out of scope: vulnerabilities in third-party dependencies (report upstream),
public RPC providers, price APIs, the PancakeSwap protocol, and Android or the
device's secure hardware.
