import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Palettes = require('../src/shared/palettes.js');
const Engine = require('../src/shared/color-engine.js');

const obsidian = Palettes.getPalette('obsidian');
const dusk = Palettes.getPalette('dusk');

test('manifest.json is valid Manifest V3 and all referenced files exist', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.background?.service_worker);
  assert.ok(fs.existsSync(path.join(root, manifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(root, manifest.action.default_popup)));

  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(root, iconPath)), `Missing icon: ${iconPath}`);
  }
  for (const scriptPath of manifest.content_scripts[0].js) {
    assert.ok(fs.existsSync(path.join(root, scriptPath)), `Missing content script: ${scriptPath}`);
  }
});

test('color parser handles hex, rgb/rgba, modern space syntax, hsl, oklch, oklab, color(srgb), named colors', () => {
  assert.deepEqual(Engine.parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(Engine.parseColor('#121316'), { r: 18, g: 19, b: 22, a: 1 });
  assert.deepEqual(Engine.parseColor('rgba(16, 32, 48, 0.5)'), { r: 16, g: 32, b: 48, a: 0.5 });
  assert.deepEqual(Engine.parseColor('rgb(255 128 0 / 50%)'), { r: 255, g: 128, b: 0, a: 0.5 });
  assert.deepEqual(Engine.parseColor('whitesmoke'), { r: 245, g: 245, b: 245, a: 1 });
  assert.deepEqual(Engine.parseColor('transparent'), { r: 0, g: 0, b: 0, a: 0 });

  const hslBlue = Engine.parseColor('hsl(220deg 80% 50% / 0.8)');
  assert.ok(hslBlue && hslBlue.b > hslBlue.r && Math.abs(hslBlue.a - 0.8) < 0.001);

  // Tailwind v4 oklch light neutral surface
  const okLight = Engine.parseColor('oklch(0.968 0.007 247.896)');
  assert.ok(okLight && okLight.r > 235 && okLight.g > 235 && okLight.b > 240);

  // Oklab dark ink
  const okDark = Engine.parseColor('oklab(0.2 0 0)');
  assert.ok(okDark && okDark.r < 40 && okDark.g < 40 && okDark.b < 40);

  // Chromium computed color(srgb ...)
  const srgbWhite = Engine.parseColor('color(srgb 1 1 1 / 0.9)');
  assert.deepEqual(srgbWhite, { r: 255, g: 255, b: 255, a: 0.9 });
});

test('background elevation hierarchy is preserved (white < off-white card < gray panel)', () => {
  const base = Engine.transformBackgroundColor(Engine.parseColor('#ffffff'), obsidian);
  const card = Engine.transformBackgroundColor(Engine.parseColor('#f8fafc'), obsidian);
  const panel = Engine.transformBackgroundColor(Engine.parseColor('#e5e7eb'), obsidian);

  const lBase = Engine.relativeLuminance(base.r, base.g, base.b);
  const lCard = Engine.relativeLuminance(card.r, card.g, card.b);
  const lPanel = Engine.relativeLuminance(panel.r, panel.g, panel.b);

  assert.ok(lBase < 0.02, `Expected dark base, got L=${lBase}`);
  assert.ok(lCard > lBase, `Expected card (${lCard}) slightly brighter than base (${lBase})`);
  assert.ok(lPanel > lCard, `Expected panel (${lPanel}) brighter than card (${lCard})`);
  assert.ok(lPanel < 0.08, `Expected panel still comfortably dark, got L=${lPanel}`);
});

test('already-dark backgrounds stay dark and are never inverted to white', () => {
  const darkNav = Engine.transformBackgroundColor(Engine.parseColor('#0f172a'), obsidian);
  const lum = Engine.relativeLuminance(darkNav.r, darkNav.g, darkNav.b);
  assert.ok(lum < 0.05, `Dark navbar should remain dark, got L=${lum}`);
});

test('brand buttons keep identity while perceptually bright yellow deepens for light text legibility', () => {
  // Blue primary button keeps vibrant blue hue
  const blue = Engine.transformBackgroundColor(Engine.parseColor('#2563eb'), obsidian);
  assert.ok(blue.b > blue.r + 60, `Blue button should remain distinctly blue: ${Engine.formatColor(blue)}`);

  // Bright yellow (#facc15) button carries dark text -> lifted light text -> yellow must deepen for >= 4.5:1 contrast!
  const yellowBg = Engine.transformBackgroundColor(Engine.parseColor('#facc15'), obsidian);
  const liftedText = Engine.transformTextColor(Engine.parseColor('#111827'), obsidian);
  const cr = Engine.contrastRatio(liftedText, yellowBg);
  assert.ok(
    cr >= 4.5,
    `Expected contrast >= 4.5:1 on adapted yellow CTA, got ${cr.toFixed(2)} (bg=${Engine.formatColor(yellowBg)}, text=${Engine.formatColor(liftedText)})`
  );
  // Still warm golden/amber hue (red + green > blue)
  assert.ok(yellowBg.r > yellowBg.b && yellowBg.g > yellowBg.b);
});

test('pastel callouts preserve their hue as dark tinted surfaces with WCAG AA text contrast', () => {
  const cases = [
    { name: 'info blue', bg: '#eff6ff', text: '#1e40af', dominant: 'b' },
    { name: 'success green', bg: '#f0fdf4', text: '#166534', dominant: 'g' },
    { name: 'danger rose', bg: '#fff1f2', text: '#9f1239', dominant: 'r' }
  ];

  for (const tc of cases) {
    const bgOut = Engine.transformBackgroundColor(Engine.parseColor(tc.bg), obsidian);
    const textOut = Engine.transformTextColor(Engine.parseColor(tc.text), obsidian);
    const bgLum = Engine.relativeLuminance(bgOut.r, bgOut.g, bgOut.b);
    const cr = Engine.contrastRatio(textOut, bgOut);

    assert.ok(bgLum < 0.08, `${tc.name} bg should be dark, got L=${bgLum}`);
    assert.ok(cr >= 4.5, `${tc.name} text contrast must pass WCAG AA (>=4.5), got ${cr.toFixed(2)}`);

    const maxChannel = Math.max(bgOut.r, bgOut.g, bgOut.b);
    assert.equal(bgOut[tc.dominant], maxChannel, `${tc.name} should preserve its hue tint (${Engine.formatColor(bgOut)})`);
  }
});

test('text hierarchy preserved and already-light text stays light', () => {
  const h1 = Engine.transformTextColor(Engine.parseColor('#111827'), obsidian);
  const body = Engine.transformTextColor(Engine.parseColor('#4b5563'), obsidian);
  const muted = Engine.transformTextColor(Engine.parseColor('#888888'), obsidian);
  const whiteOnBlue = Engine.transformTextColor(Engine.parseColor('#ffffff'), obsidian);

  const lH1 = Engine.relativeLuminance(h1.r, h1.g, h1.b);
  const lBody = Engine.relativeLuminance(body.r, body.g, body.b);
  const lMuted = Engine.relativeLuminance(muted.r, muted.g, muted.b);
  const lWhite = Engine.relativeLuminance(whiteOnBlue.r, whiteOnBlue.g, whiteOnBlue.b);

  assert.ok(lH1 > lBody && lBody > lMuted, 'Heading > body > muted luminance hierarchy should hold');
  assert.ok(lWhite > 0.7, 'White text on colored/dark surfaces must remain light');
  assert.ok(Engine.contrastRatio(h1, Engine.parseColor(obsidian.bgBase)) >= 12, 'Primary text should have high comfortable contrast');
});

test('CSS rewriter transforms gradients, Tailwind v3 var-alpha, oklch, semantic vars, and skips prefers-color-scheme: dark', () => {
  const inputCss = `
    :root {
      --bg-page: #ffffff;
      --text-primary: #111827;
      --border-default: #e2e8f0;
      --brand-white: #ffffff;
    }
    .hero {
      padding: 24px;
      background: linear-gradient(to bottom, rgba(255, 255, 255, 0), #ffffff 85%);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08), inset 0 1px 0 #ffffff;
    }
    .tw-card {
      background-color: rgb(255 255 255 / var(--tw-bg-opacity));
      color: rgb(17 24 39 / var(--tw-text-opacity));
    }
    .tw4-box {
      background-color: oklch(0.968 0.007 247.896);
    }
    .bg-photo {
      background-image: url("https://example.com/white-snow.jpg");
    }
    @media (prefers-color-scheme: dark) {
      body { background-color: #09090b; }
    }
    @media (min-width: 768px) {
      .card { background-color: #f8fafc; }
    }
  `;

  const out = Engine.rewriteCssText(inputCss, obsidian, { brightness: 100, contrast: 100, warmth: 0 });

  assert.match(out, /--bg-page:\s*#121316;/, 'Semantic --bg-page should rewrite');
  assert.match(out, /--text-primary:\s*#e4e6eb;/, 'Semantic --text-primary should rewrite');
  assert.doesNotMatch(out, /--brand-white/, 'Generic color primitive --brand-white should NOT be blindly mutated');
  assert.doesNotMatch(out, /padding:/, 'Non-color layout properties should be omitted');
  assert.match(out, /linear-gradient\(to bottom, rgba\(255, 255, 255, 0\), #121316 85%\)/, 'White fade gradient should adapt');
  assert.match(out, /rgb\(18 19 22 \/ var\(--tw-bg-opacity\)\)/, 'Tailwind v3 var-alpha background should rewrite');
  assert.match(out, /rgb\(228 230 235 \/ var\(--tw-text-opacity\)\)/, 'Tailwind v3 var-alpha text should rewrite');
  assert.match(out, /\.tw4-box\s*\{\s*background-color:\s*#[0-9a-f]{6};/, 'Tailwind v4 oklch should rewrite');
  assert.doesNotMatch(out, /white-snow\.jpg/, 'Plain url() background images must never be touched');
  assert.doesNotMatch(out, /prefers-color-scheme:\s*dark/, 'Native dark media blocks must be skipped');
  assert.match(out, /@media \(min-width: 768px\)/, 'Responsive media blocks must be preserved');
});

test('schedule automation handles overnight and daytime windows accurately', () => {
  const overnight = Palettes.mergeSettings({
    enabled: true,
    autoMode: 'schedule',
    scheduleStart: '18:00',
    scheduleEnd: '06:30'
  });

  assert.equal(Palettes.isGloballyActiveNow(overnight, { now: new Date(2026, 0, 1, 21, 0) }), true);
  assert.equal(Palettes.isGloballyActiveNow(overnight, { now: new Date(2026, 0, 1, 2, 15) }), true);
  assert.equal(Palettes.isGloballyActiveNow(overnight, { now: new Date(2026, 0, 1, 13, 0) }), false);

  const disabled = Palettes.mergeSettings({ enabled: false, autoMode: 'always' });
  assert.equal(Palettes.isGloballyActiveNow(disabled), false);

  const duskBg = Engine.transformBackgroundColor(Engine.parseColor('#ffffff'), dusk);
  assert.ok(duskBg.r >= duskBg.b, 'Warm Dusk base should stay warmer than cool blue');
});
