#!/usr/bin/env node
/**
 * postinstall dependency patch (idempotent).
 *
 * react-native-camera-kit 18.0.1 pins `compileSdkVersion = 34` in its Android
 * library build file. The app and its AndroidX dependencies (activity 1.10.x,
 * fbjni 0.8.x) require compiling against API 35/36+, so the release build fails
 * in `checkReleaseAarMetadata` unless the library is compiled against a newer
 * SDK. Rather than committing node_modules, we align the library with the root
 * project's compileSdk at install time. Remove this script once the upstream
 * library ships a compileSdk >= 36 (the patch then becomes a no-op).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = resolve(root, 'node_modules/react-native-camera-kit/android/build.gradle');

if (!existsSync(file)) {
  console.log('[patch-deps] react-native-camera-kit not installed; nothing to patch.');
  process.exit(0);
}

const source = readFileSync(file, 'utf8');
const pattern = /compileSdkVersion\s*=\s*34\b/;
const replacement = 'compileSdkVersion = rootProject.ext.compileSdkVersion';

if (pattern.test(source)) {
  writeFileSync(file, source.replace(pattern, replacement));
  console.log('[patch-deps] react-native-camera-kit: compileSdkVersion 34 -> rootProject.ext.compileSdkVersion');
} else if (/compileSdkVersion\s*=\s*(rootProject|3[5-9]|[4-9]\d)\b/.test(source)) {
  console.log('[patch-deps] react-native-camera-kit: compileSdk already modern; nothing to do.');
} else {
  console.warn('[patch-deps] WARNING: unexpected react-native-camera-kit build.gradle; compileSdk patch not applied.');
}
