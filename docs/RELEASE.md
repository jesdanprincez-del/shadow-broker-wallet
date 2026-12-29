# Release Runbook

This document covers cutting a signed release of SHADOWLYNX WALLET, both
locally and through GitHub Actions. The existing v1.0.0 release keystore
(`shadow-broker-wallet-release.jks`) and Android application ID
(`com.shadowbroker.wallet`) are intentionally kept so v1.1.0+ installs as an
in-place update.

## 0. One-time prerequisites

### Android SDK

- JDK 21 (runs Gradle)
- JDK 17 (compile toolchain; configure with `org.gradle.java.installations.paths`
  in `~/.gradle/gradle.properties` if Gradle cannot find one)
- Android SDK: `platforms;android-37.0`, `build-tools;37.0.0`,
  `ndk;28.2.13676358`, `platform-tools`

### Signing keystore (create once, store outside the repository)

```bash
mkdir -p ~/keystores && chmod 700 ~/keystores
keytool -genkeypair -v \
  -keystore ~/keystores/shadow-broker-wallet-release.jks \
  -alias shadow-broker \
  -keyalg RSA -keysize 4096 -validity 10000 \
  -storetype PKCS12 \
  -dname "CN=SHADOWLYNX WALLET, OU=Release, O=SHADOWLYNX, L=, ST=, C="
chmod 600 ~/keystores/shadow-broker-wallet-release.jks
sha256sum ~/keystores/shadow-broker-wallet-release.jks
```

Back up the `.jks` file and the store/key passwords in separate offline places.
Losing them means you cannot ship updates accepted by existing installs.
Never commit them; `.gitignore` excludes `*.jks`, `*.keystore` (except the
public debug keystore), `keystore.properties` and `release/`.

Print the certificate fingerprints (useful for verifying future releases):

```bash
keytool -list -v -keystore ~/keystores/shadow-broker-wallet-release.jks -alias shadow-broker
```

### GitHub repository secrets

In the repository: **Settings → Secrets and variables → Actions → New repository secret**

| Secret | How to produce it |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 ~/keystores/shadow-broker-wallet-release.jks` (one line) |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | `shadow-broker` |
| `ANDROID_KEY_PASSWORD` | key password |
| `ANDROID_CERT_SHA256` *(optional, recommended)* | the APK signing certificate SHA-256 from `apksigner verify --print-certs`, e.g. `7bcec73669c8eef236ca7d4d7e18e5fe10c874059db31d4bcb659e790641beeb` (colons/dashes/case are normalised) |

Paste secrets directly into the GitHub UI or pipe via stdin; avoid leaving
them in shell history or files inside the repo.

## 1. Version bump

Edit:

- `android/app/build.gradle` → `versionCode` (increment by 1) and `versionName`
  (e.g. `"1.5.0"`).
- `src/core/config.ts` → `APP_VERSION` (displayed in Settings → About).
- `package.json` → `version`.
- `README.md` / `docs/SECURITY_MODEL.md` version mentions if needed.

Commit:

```bash
git add -A
git commit -m "Release v1.5.0"
```

## 2. Local verification

```bash
npm ci
npm run typecheck
npm run lint
npm test -- --runInBand
```

## 3. Build a signed release APK locally (optional but recommended)

```bash
export SBW_RELEASE_STORE_FILE="$HOME/keystores/shadow-broker-wallet-release.jks"
export SBW_RELEASE_STORE_PASSWORD='…'
export SBW_RELEASE_KEY_ALIAS='shadow-broker'
export SBW_RELEASE_KEY_PASSWORD='…'

cd android
./gradlew clean :app:assembleRelease --console=plain
cd ..

APK=android/app/build/outputs/apk/release/app-release.apk
cp "$APK" /path/outside/repo/SHADOWLYNX-WALLET.apk
sha256sum /path/outside/repo/SHADOWLYNX-WALLET.apk > /path/outside/repo/SHADOWLYNX-WALLET.apk.sha256
```

If the signing variables are missing, Gradle **fails** the release build on
purpose. `-Psbw.allowDebugSigning=true` exists only for private smoke tests and
produces a non-distributable APK signed with the debug key.

Verify the APK:

```bash
"$ANDROID_HOME/build-tools/37.0.0/apksigner" verify --verbose --print-certs \
  /path/outside/repo/SHADOWLYNX-WALLET.apk
"$ANDROID_HOME/build-tools/37.0.0/aapt2" dump badging \
  /path/outside/repo/SHADOWLYNX-WALLET.apk | head -5
```

Check: `package: name='com.shadowbroker.wallet'`, `versionCode`, `versionName`,
and that the signer is your release certificate (not
`CN=Android Debug`).

## 4. Publish with GitHub Actions

One-time: create the GitHub repository and push `main`.

```bash
git remote add origin git@github.com:OWNER/REPO.git   # or https://github.com/OWNER/REPO.git
git branch -M main
git push -u origin main
```

Then either:

**A. Tag push (recommended)**

```bash
git tag -a v1.5.0 -m "SHADOWLYNX WALLET v1.5.0"
git push origin v1.5.0
```

**B. Manual run**

GitHub → Actions → **Android Release APK** → *Run workflow* → branch `main`,
tag `v1.5.0`. The tag must already exist on the selected commit (use
`--verify-tag` is applied to `gh release create`; for manual dispatch ensure the
tag was pushed first).

The workflow `.github/workflows/android-release.yml`:

1. Fails early if any of the four signing secrets is missing, or the tag is not
   `v<semver>`.
2. Runs `npm ci`, typecheck, lint and Jest.
3. Sets up JDK 17 (the Java toolchain the React Native Gradle plugin compiles
   with) and JDK 21 (Gradle runtime, with Gradle cache), points Gradle at the
   JDK 17 toolchain in `~/.gradle/gradle.properties`, installs the Android SDK,
   platform `android-37.0`, build-tools 37.0.0 and NDK 28.2.13676358.
4. Decodes `ANDROID_KEYSTORE_BASE64` to `$RUNNER_TEMP/release.keystore`
   (outside the checkout), builds `:app:assembleRelease` with
   `SBW_RELEASE_*` env vars.
5. Copies the APK to `SHADOWLYNX-WALLET.apk`, writes
   `SHADOWLYNX-WALLET.apk.sha256`, checks the signature and compares the
   certificate SHA-256 with `ANDROID_CERT_SHA256` when that secret is set
   (case-insensitive; colons/dashes and plain hex are both accepted).
6. Deletes the temporary keystore in an `if: always()` step.
7. Creates or updates the GitHub Release for the tag with both assets and
   auto-generated notes (APK size, certificate fingerprint, install warning),
   and uploads workflow artifacts for 14 days.

## 5. Verify the published release

```bash
TAG=v1.5.0
curl -L -o SHADOWLYNX-WALLET.apk \
  "https://github.com/OWNER/REPO/releases/download/$TAG/SHADOWLYNX-WALLET.apk"
curl -L -o SHADOWLYNX-WALLET.apk.sha256 \
  "https://github.com/OWNER/REPO/releases/download/$TAG/SHADOWLYNX-WALLET.apk.sha256"
sha256sum -c SHADOWLYNX-WALLET.apk.sha256
```

Confirm the certificate fingerprint matches previous releases and the release
notes.

## 6. Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| `Release signing is not configured` | `SBW_RELEASE_*` env variables not exported in the shell running Gradle |
| Gradle tries to download a JDK and hangs | `~/.gradle/gradle.properties`: set `org.gradle.java.installations.paths=/path/to/jdk-17` and `org.gradle.java.installations.auto-download=false` |
| Workflow: `Missing required secret` | Add all four signing secrets (and check for typos/newlines) |
| Workflow: `APK was signed with an unexpected certificate` | Keystore changed, or `ANDROID_CERT_SHA256` is wrong |
| `gh release create ... tag does not exist` | Push the tag before dispatching the workflow |
| npm audit advisories | Review `npm audit`; do not run `npm audit fix --force` blindly before a release |
