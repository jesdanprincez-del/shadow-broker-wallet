#!/usr/bin/env node
/**
 * Generates the original SHADOW BROKER brand assets:
 *   assets/brand/*.svg + *.png
 *   android/app/src/main/res/mipmap-xxxhdpi/ic_launcher*.png
 *   android/app/src/main/res/drawable-nodpi/splash_logo.png
 *
 * Run with: node scripts/generate-assets.mjs
 */
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const brandDir = join(root, 'assets', 'brand');
const resDir = join(root, 'android', 'app', 'src', 'main', 'res');

const GOLD = ['#FBE3A3', '#E8B44A', '#B47B1E'];
const SHIELD_D = 'M256 40 L426 94 C436 97 442 105 442 116 V284 C442 378 366 444 262 478 C258 479 254 479 250 478 C146 444 70 378 70 284 V116 C70 105 76 97 86 94 Z';
const SHIELD_INNER_D = 'M256 76 L400 121 C405 123 408 127 408 133 V282 C408 360 344 416 256 446 C168 416 104 360 104 282 V133 C104 127 107 123 112 121 Z';
const S_PATH = 'M352 168 C334 130 296 108 252 108 C188 108 140 146 140 198 C140 244 178 266 238 280 L272 288 C314 298 348 312 348 354 C348 398 306 428 250 428 C198 428 158 408 130 374';

function defs(prefix) {
  return `
  <defs>
    <linearGradient id="${prefix}shield" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1E2E44"/>
      <stop offset="0.55" stop-color="#0D141F"/>
      <stop offset="1" stop-color="#05080D"/>
    </linearGradient>
    <linearGradient id="${prefix}gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${GOLD[0]}"/>
      <stop offset="0.5" stop-color="${GOLD[1]}"/>
      <stop offset="1" stop-color="${GOLD[2]}"/>
    </linearGradient>
    <linearGradient id="${prefix}steel" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF"/>
      <stop offset="0.55" stop-color="#E9EFF7"/>
      <stop offset="1" stop-color="#A9B8CC"/>
    </linearGradient>
    <clipPath id="${prefix}clip"><path d="${SHIELD_D}"/></clipPath>
  </defs>`;
}

/** The original mark: obsidian shield, gold rim, steel S with a gold shadow. */
function mark(prefix, opts = {}) {
  const mono = !!opts.mono;
  return `
  ${defs(prefix)}
  <g>
    <path d="${SHIELD_D}" fill="${mono ? '#FFFFFF' : `url(#${prefix}shield)`}" ${mono ? '' : `stroke="url(#${prefix}gold)" stroke-width="10" stroke-linejoin="round"`}/>
    ${
      mono
        ? ''
        : `<path d="${SHIELD_INNER_D}" fill="none" stroke="#E8B44A" stroke-opacity="0.28" stroke-width="3"/>
    <path d="M330 404 L392 342" stroke="url(#${prefix}gold)" stroke-width="8" stroke-linecap="round" opacity="0.9" clip-path="url(#${prefix}clip)"/>`
    }
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
      ${
        mono
          ? ''
          : `<path d="${S_PATH}" stroke="url(#${prefix}gold)" stroke-width="56" opacity="0.55" transform="translate(6 8)"/>`
      }
      <path d="${S_PATH}" stroke="${mono ? '#0B111B' : `url(#${prefix}steel)`}" stroke-width="52" ${mono ? 'clip-path="url(#' + prefix + 'clip)"' : ''}/>
    </g>
  </g>`;
}

function markSvg(size = 512, opts = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${mark('m', opts)}</svg>`;
}

/** Adaptive icon foreground: mark inside the 66% safe zone of a 108dp canvas. */
function foregroundSvg(mono = false) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <g transform="translate(256 256) scale(0.64) translate(-256 -256)">${mark('f', { mono })}</g>
  </svg>`;
}

/** Legacy launcher icon: rounded-square backdrop plus the mark. */
function legacyIconSvg(round = false) {
  const shape = round
    ? `<circle cx="256" cy="256" r="256" fill="url(#bg)"/>`
    : `<rect x="0" y="0" width="512" height="512" rx="116" fill="url(#bg)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs>
      <radialGradient id="bg" cx="0.3" cy="0.2" r="1">
        <stop offset="0" stop-color="#22344D"/>
        <stop offset="0.55" stop-color="#0E1622"/>
        <stop offset="1" stop-color="#060A10"/>
      </radialGradient>
    </defs>
    ${shape}
    <g transform="translate(256 256) scale(0.72) translate(-256 -256)">${mark('i')}</g>
  </svg>`;
}

function lockupSvg(withTagline = true) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">
    ${defs('l')}
    <g transform="translate(320 250) scale(0.72) translate(-256 -256)">${mark('l2')}</g>
    <text x="320" y="520" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="42" letter-spacing="10" fill="#F3F6FA">SHADOW BROKER</text>
    ${withTagline ? `<text x="320" y="562" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="600" font-size="19" letter-spacing="12" fill="#E8B44A">SELF-CUSTODY WALLET</text>` : ''}
  </svg>`;
}

function featureSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500">
    ${defs('g')}
    <rect width="1024" height="500" fill="#070A0F"/>
    <circle cx="150" cy="90" r="260" fill="#E8B44A" opacity="0.07"/>
    <circle cx="930" cy="440" r="240" fill="#4CC9F0" opacity="0.05"/>
    <g transform="translate(150 250) scale(0.56) translate(-256 -256)">${mark('g2')}</g>
    <text x="640" y="222" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="700" font-size="54" letter-spacing="4" fill="#F3F6FA">SHADOW BROKER</text>
    <text x="640" y="276" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-weight="600" font-size="26" letter-spacing="12" fill="#E8B44A">WALLET</text>
    <text x="640" y="334" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" fill="#8C9BB0">Self-custody · BNB Smart Chain · BEP-20</text>
  </svg>`;
}

function render(svg, width) {
  const resvg = new Resvg(svg, { fitTo: width ? { mode: 'width', value: width } : { mode: 'original' } });
  return resvg.render().asPng();
}

function writePng(path, svg, width) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, render(svg, width));
}

// ── Brand sources ────────────────────────────────────────────────────────────
mkdirSync(brandDir, { recursive: true });
const sources = {
  'logo-mark.svg': markSvg(),
  'logo-lockup.svg': lockupSvg(),
  'logo-lockup-compact.svg': lockupSvg(false),
  'feature-graphic.svg': featureSvg(),
};
for (const [name, svg] of Object.entries(sources)) {
  writeFileSync(join(brandDir, name), svg);
}
writePng(join(brandDir, 'logo-mark-512.png'), markSvg(), 512);
writePng(join(brandDir, 'logo-mark-1024.png'), markSvg(), 1024);
writePng(join(brandDir, 'play-icon-512.png'), legacyIconSvg(false), 512);
writePng(join(brandDir, 'feature-graphic.png'), featureSvg(), 1024);
writePng(join(brandDir, 'app-icon-preview.png'), legacyIconSvg(false), 512);

// ── Android launcher icons ───────────────────────────────────────────────────
const legacy = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const adaptive = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };

const squareSvg = legacyIconSvg(false);
const roundSvg = legacyIconSvg(true);
const fgSvg = foregroundSvg(false);
const monoFgSvg = foregroundSvg(true);

for (const [density, px] of Object.entries(legacy)) {
  const dir = join(resDir, `mipmap-${density}`);
  writePng(join(dir, 'ic_launcher.png'), squareSvg, px);
  writePng(join(dir, 'ic_launcher_round.png'), roundSvg, px);
}
for (const [density, px] of Object.entries(adaptive)) {
  const dir = join(resDir, `mipmap-${density}`);
  writePng(join(dir, 'ic_launcher_foreground.png'), fgSvg, px);
  writePng(join(dir, 'ic_launcher_monochrome.png'), monoFgSvg, px);
}

writePng(join(resDir, 'drawable-nodpi', 'splash_logo.png'), lockupSvg(false), 640);
writePng(join(resDir, 'drawable-nodpi', 'splash_mark.png'), markSvg(), 512);

// Keep the source SVGs alongside the generated PNGs in assets/fonts? No — fonts only.
console.log('Brand assets generated.');
