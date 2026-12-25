#!/usr/bin/env node
// GlassomUI Native (Android Kotlin/Java & Apple SwiftUI) Static Conformance Checker
// Usage: node skills/glassomui/scripts/check-native.mjs <src-dir> [--platform android|apple|auto]
import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import {basename, extname, join, relative, resolve} from 'node:path';

const args = process.argv.slice(2);
const targetArg = args.find(a => !a.startsWith('--'));
const platIdx = args.indexOf('--platform');
const requestedPlatform = platIdx >= 0 ? (args[platIdx + 1] || 'auto') : 'auto';

if (!targetArg) {
  console.error('Usage: node check-native.mjs <src-dir> [--platform android|apple|auto]');
  process.exit(2);
}

const rootDir = resolve(targetArg);
if (!existsSync(rootDir)) {
  console.error(`Path not found: ${rootDir}`);
  process.exit(2);
}

const IGNORE_DIRS = new Set(['build', '.gradle', '.idea', 'DerivedData', 'node_modules', '.git', 'test', 'androidTest']);
const SKILL_RUNTIME_FILES = new Set([
  'GlassOptics.java',
  'GlassomTokens.java',
  'GlassomScene.java',
  'GlassomComposeKit.kt',
  'GlassomUI.swift',
  'GlassomTokens.swift',
  'GlassomSwiftUIKit.swift',
]);

function walk(dir, out = []) {
  const st = statSync(dir);
  if (st.isFile()) {
    out.push(dir);
    return out;
  }
  for (const entry of readdirSync(dir, {withFileTypes: true})) {
    if (entry.isDirectory()) {
      if (!IGNORE_DIRS.has(entry.name)) walk(join(dir, entry.name), out);
    } else if (entry.isFile()) {
      const ext = extname(entry.name).toLowerCase();
      if (ext === '.kt' || ext === '.java' || ext === '.swift') out.push(join(dir, entry.name));
    }
  }
  return out;
}

const allFiles = walk(rootDir);
const androidFiles = allFiles.filter(f => /\.(kt|java)$/i.test(f));
const appleFiles = allFiles.filter(f => /\.swift$/i.test(f));

const platform = requestedPlatform !== 'auto'
  ? requestedPlatform
  : (androidFiles.length >= appleFiles.length && androidFiles.length > 0 ? 'android' : appleFiles.length > 0 ? 'apple' : 'unknown');

if (platform === 'unknown') {
  console.error(`No Android (.kt/.java) or Apple (.swift) source files found under ${rootDir}`);
  process.exit(2);
}

const targetFiles = platform === 'android' ? androidFiles : appleFiles;
const appFiles = targetFiles.filter(f => !SKILL_RUNTIME_FILES.has(basename(f)));
const violations = [];
const warnings = [];

let hasEngineRef = false;
let hasTokensRef = false;

function rel(f) {
  return relative(rootDir, f) || basename(f);
}

for (const file of targetFiles) {
  const src = readFileSync(file, 'utf8');
  if (platform === 'android') {
    if (/\b(GlassOptics|GlassomBackdrop|glassomPane|GlassomCard|GlassomScene)\b/.test(src)) hasEngineRef = true;
    if (/\b(GlassomTokens|LocalGlassomPalette|GlassomPalette)\b/.test(src)) hasTokensRef = true;
  } else {
    if (/(\.glassomUI\s*\(|GlassomPresetBackdrop|GlassomButton|GlassomChoicePill)/.test(src)) hasEngineRef = true;
    if (/\b(GlassomTokens|glassomPalette|glassomTheme)\b/.test(src)) hasTokensRef = true;
  }
}

if (!hasEngineRef) {
  violations.push(platform === 'android'
    ? 'Missing GlassomUI optical engine — integrate GlassomBackdrop + GlassomComposeKit (or GlassOptics + GlassomScene) via `export.py android`.'
    : 'Missing GlassomUI Metal optical modifier — integrate `.glassomUI(...)` + `GlassomSwiftUIKit.swift` via `export.py apple`.');
}
if (!hasTokensRef) {
  violations.push(platform === 'android'
    ? 'Missing GlassomTokens / LocalGlassomPalette — do not hand-code colors, radii, or touch sizes.'
    : 'Missing GlassomTokens / glassomPalette — do not hand-code colors, radii, or touch sizes.');
}

// Inspect app source files for fake glassmorphism & locked design-system violations
const hardcodedHexes = new Set();

for (const file of appFiles) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  const fileLabel = rel(file);
  const fullText = lines.join('\n');

  if (platform === 'android') {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
      const ctx = lines.slice(Math.max(0, i - 3), Math.min(lines.length, i + 4)).join(' ');

      // 1. Forbidden arbitrary linear/horizontal gradients on buttons, chips, or cards
      if (/\bBrush\.(linearGradient|horizontalGradient|verticalGradient)\s*\(/.test(line) &&
          !/(wallpaper|backdrop|backgroundScene|canvasBg)/i.test(ctx)) {
        violations.push(`${fileLabel}:${i + 1} Forbidden Brush gradient on UI surface/button — GlassomUI CTA buttons use solid GlassomTokens/palette.progress (use GlassomButton or GlassomChoicePill).`);
      }

      // 2. Forbidden opaque white/near-white dialog or card fills that block liquid glass refraction
      if (/Color\s*\.\s*White\s*\.\s*copy\s*\(\s*alpha\s*=\s*(0?\.(8[5-9]|9\d*)|1(\.0*)?)f?\s*\)/.test(line) &&
          !/(activeBg|activeFg|thumb|knob|indicator|contentColor|color\s*=)/i.test(line)) {
        violations.push(`${fileLabel}:${i + 1} Forbidden opaque white fill (${trimmed}) covers glass refraction — use GlassomCard or GlassomSheet (Role.DOCK).`);
      }
      if (/\.background\s*\(\s*Color\s*\.\s*White\s*[,)]/.test(line) &&
          !/(GlassomQuickTile|activeBg)/i.test(ctx)) {
        violations.push(`${fileLabel}:${i + 1} Forbidden solid Color.White surface background — use GlassomCard / GlassomSheet instead.`);
      }

      // 3. Forbidden fake frosted white border rings
      if (/(BorderStroke|\.border)\s*\([^)]*Color\s*\.\s*White/i.test(line)) {
        violations.push(`${fileLabel}:${i + 1} Forbidden white border ring (${trimmed}) — GlassOptics AGSL computes optical TIR rim highlights automatically.`);
      }

      // 4. Opaque system Dialog / ModalBottomSheet instead of translucent GlassomSheet
      if (/\b(AlertDialog|ModalBottomSheet|Dialog)\s*\(/.test(line) && !/GlassomSheet/.test(fullText)) {
        violations.push(`${fileLabel}:${i + 1} Opaque system ${line.match(/\b(AlertDialog|ModalBottomSheet|Dialog)\b/)[1]} blocks live GlassomBackdrop refraction — use GlassomSheet inside GlassomBackdrop.`);
      }

      // 5. Sub-44dp interactive touch targets (26..42dp chips/buttons/rows)
      const hMatch = line.match(/\.(height|size|heightIn|defaultMinSize)\s*\([^)]*(?:minHeight\s*=\s*)?(2[6-9]|3\d|4[0-2])(?:\.\d+)?\.dp/);
      if (hMatch && !/(Icon\s*\(|Image\s*\(|Spacer\s*\(|Box\s*\(\s*Modifier\.size\((2[0-4])\b|indicator|badge|thumb|knob)/i.test(ctx)) {
        if (/(clickable|Button|Chip|Tab|Filter|Choice|Pill|Segment|Row|Box|Surface|TextButton)/i.test(ctx)) {
          violations.push(`${fileLabel}:${i + 1} Interactive touch target (${hMatch[2]}dp) is below GlassomUI locked minimum 44dp (GlassomTokens.SpacingDp.TOUCH_MIN) — use GlassomButton / GlassomChoicePill / GlassomIconButton.`);
        }
      }

      // 6. Discourage raw Material Switch/Slider when official Prism crystal GlassomSwitch/GlassomSlider exist
      if (/\b(Switch|Slider)\s*\(/.test(line) && !/\bGlassom(Switch|Slider)\b/.test(line)) {
        warnings.push(`${fileLabel}:${i + 1} Raw Material ${line.match(/\b(Switch|Slider)\b/)[1]} found — prefer Prism crystal GlassomSwitch / GlassomSlider for v3.5 optical unity.`);
      }

      // 7. Track unmanaged hardcoded hex colors outside GlassomBrandSlots
      if (!/GlassomBrandSlots/.test(ctx)) {
        for (const m of line.matchAll(/Color\s*\(\s*0x[0-9A-Fa-f]{8}\s*\)/g)) {
          hardcodedHexes.add(m[0]);
        }
      }
    }
  } else {
    // Apple SwiftUI checks
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      if (trimmed.startsWith('//')) continue;
      const ctx = lines.slice(Math.max(0, i - 3), Math.min(lines.length, i + 4)).join(' ');

      if (/\bLinearGradient\s*\(/.test(line) && /(Button|Chip|Pill|Card|Sheet)/i.test(ctx) && !/Backdrop/i.test(ctx)) {
        violations.push(`${fileLabel}:${i + 1} Forbidden LinearGradient on button/card — use solid GlassomTokens palette.progress (GlassomButton / GlassomChoicePill).`);
      }
      if (/\.background\s*\(\s*(Color\.white|\.white)(\.opacity\s*\(\s*(0?\.(8[5-9]|9\d*)|1(\.0*)?)\s*\))?/.test(line)) {
        violations.push(`${fileLabel}:${i + 1} Forbidden opaque white background covering glass — use .glassomUI(...) with GlassomTokens.`);
      }
      if (/\.stroke\s*\(\s*(Color\.white|\.white)/.test(line)) {
        violations.push(`${fileLabel}:${i + 1} Forbidden fake white stroke ring — GlassomUI.metal renders optical TIR rim highlights automatically.`);
      }
      const fMatch = line.match(/\.frame\s*\([^)]*(?:minHeight|height)\s*:\s*(2[6-9]|3\d|4[0-2])(?:\.\d+)?\b/);
      if (fMatch && /(Button|onTapGesture|Chip|Pill|Tab)/i.test(ctx)) {
        violations.push(`${fileLabel}:${i + 1} Interactive touch target (${fMatch[1]}pt) is below GlassomUI minimum 44pt (GlassomTokens.Spacing.touchMin).`);
      }
    }
  }
}

if (hardcodedHexes.size > 4) {
  warnings.push(`Found ${hardcodedHexes.size} hardcoded Color(0x...) literals outside GlassomBrandSlots; prefer LocalGlassomPalette / GlassomTokens for cross-app visual unity.`);
}

if (violations.length) {
  console.error(`FAIL (${violations.length} GlassomUI ${platform} conformance violation(s)) under ${rootDir}:`);
  for (const v of violations) console.error('  -', v);
  for (const w of warnings) console.warn('  [warn]', w);
  process.exit(1);
}

console.log(`OK. GlassomUI v4.0.0 native (${platform}) conformance passed across ${targetFiles.length} file(s) (${appFiles.length} app file(s) audited).`);
for (const w of warnings) console.warn('  [warn]', w);
