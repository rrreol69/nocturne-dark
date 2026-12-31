/**
 * Nocturne — Perceptual Color Math & Dynamic CSS Rewriting Engine
 *
 * Instead of naively swapping white -> black, this engine:
 *  1. Preserves visual elevation hierarchy (white canvas -> bgBase, off-white cards -> bgSurface,
 *     subtle gray panels -> bgElevated)
 *  2. Preserves semantic & brand hues (pastel callouts become rich dark tinted callouts;
 *     saturated buttons/badges keep their identity without glaring)
 *  3. Guarantees WCAG AA text legibility by lifting dark or colored ink against dark surfaces
 *     while leaving already-light text (e.g. white text on blue buttons/dark navbars) intact
 *  4. Rewrites CSS gradients (fixing white fade masks!), box-shadows, borders, SVG fills,
 *     and semantic CSS custom properties cleanly
 */
(function initNocturneColorEngine(root) {
  'use strict';

  const NAMED_COLORS = {
    aliceblue: '#f0f8ff', antiquewhite: '#faebd7', aqua: '#00ffff', aquamarine: '#7fffd4',
    azure: '#f0ffff', beige: '#f5f5dc', bisque: '#ffe4c4', black: '#000000',
    blanchedalmond: '#ffebcd', blue: '#0000ff', blueviolet: '#8a2be2', brown: '#a52a2a',
    burlywood: '#deb887', cadetblue: '#5f9ea0', chartreuse: '#7fff00', chocolate: '#d2691e',
    coral: '#ff7f50', cornflowerblue: '#6495ed', cornsilk: '#fff8dc', crimson: '#dc143c',
    cyan: '#00ffff', darkblue: '#00008b', darkcyan: '#008b8b', darkgoldenrod: '#b8860b',
    darkgray: '#a9a9a9', darkgreen: '#006400', darkgrey: '#a9a9a9', darkkhaki: '#bdb76b',
    darkmagenta: '#8b008b', darkolivegreen: '#556b2f', darkorange: '#ff8c00', darkorchid: '#9932cc',
    darkred: '#8b0000', darksalmon: '#e9967a', darkseagreen: '#8fbc8f', darkslateblue: '#483d8b',
    darkslategray: '#2f4f4f', darkslategrey: '#2f4f4f', darkturquoise: '#00ced1', darkviolet: '#9400d3',
    deeppink: '#ff1493', deepskyblue: '#00bfff', dimgray: '#696969', dimgrey: '#696969',
    dodgerblue: '#1e90ff', firebrick: '#b22222', floralwhite: '#fffaf0', forestgreen: '#228b22',
    fuchsia: '#ff00ff', gainsboro: '#dcdcdc', ghostwhite: '#f8f8ff', gold: '#ffd700',
    goldenrod: '#daa520', gray: '#808080', green: '#008000', greenyellow: '#adff2f',
    grey: '#808080', honeydew: '#f0fff0', hotpink: '#ff69b4', indianred: '#cd5c5c',
    indigo: '#4b0082', ivory: '#fffff0', khaki: '#f0e68c', lavender: '#e6e6fa',
    lavenderblush: '#fff0f5', lawngreen: '#7cfc00', lemonchiffon: '#fffacd', lightblue: '#add8e6',
    lightcoral: '#f08080', lightcyan: '#e0ffff', lightgoldenrodyellow: '#fafad2', lightgray: '#d3d3d3',
    lightgreen: '#90ee90', lightgrey: '#d3d3d3', lightpink: '#ffb6c1', lightsalmon: '#ffa07a',
    lightseagreen: '#20b2aa', lightskyblue: '#87cefa', lightslategray: '#778899', lightslategrey: '#778899',
    lightsteelblue: '#b0c4de', lightyellow: '#ffffe0', lime: '#00ff00', limegreen: '#32cd32',
    linen: '#faf0e6', magenta: '#ff00ff', maroon: '#800000', mediumaquamarine: '#66cdaa',
    mediumblue: '#0000cd', mediumorchid: '#ba55d3', mediumpurple: '#9370db', mediumseagreen: '#3cb371',
    mediumslateblue: '#7b68ee', mediumspringgreen: '#00fa9a', mediumturquoise: '#48d1cc', mediumvioletred: '#c71585',
    midnightblue: '#191970', mintcream: '#f5fffa', mistyrose: '#ffe4e1', moccasin: '#ffe4b5',
    navajowhite: '#ffdead', navy: '#000080', oldlace: '#fdf5e6', olive: '#808000',
    olivedrab: '#6b8e23', orange: '#ffa500', orangered: '#ff4500', orchid: '#da70d6',
    palegoldenrod: '#eee8aa', palegreen: '#98fb98', paleturquoise: '#afeeee', palevioletred: '#db7093',
    papayawhip: '#ffefd5', peachpuff: '#ffdab9', peru: '#cd853f', pink: '#ffc0cb',
    plum: '#dda0dd', powderblue: '#b0e0e6', purple: '#800080', rebeccapurple: '#663399',
    red: '#ff0000', rosybrown: '#bc8f8f', royalblue: '#4169e1', saddlebrown: '#8b4513',
    salmon: '#fa8072', sandybrown: '#f4a460', seagreen: '#2e8b57', seashell: '#fff5ee',
    sienna: '#a0522d', silver: '#c0c0c0', skyblue: '#87ceeb', slateblue: '#6a5acd',
    slategray: '#708090', slategrey: '#708090', snow: '#fffafa', springgreen: '#00ff7f',
    steelblue: '#4682b4', tan: '#d2b48c', teal: '#008080', thistle: '#d8bfd8',
    tomato: '#ff6347', turquoise: '#40e0d0', violet: '#ee82ee', wheat: '#f5deb3',
    white: '#ffffff', whitesmoke: '#f5f5f5', yellow: '#ffff00', yellowgreen: '#9acd32',
    // System keyword approximations (light mode defaults)
    canvas: '#ffffff', canvastext: '#111111', window: '#ffffff', windowtext: '#111111',
    buttonface: '#f0f0f0', buttontext: '#111111', field: '#ffffff', fieldtext: '#111111'
  };

  const COLOR_CACHE = new Map();
  const MAX_CACHE_SIZE = 4000;

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * clamp(t, 0, 1);
  }

  function lerpRgb(c1, c2, t, alpha) {
    const k = clamp(t, 0, 1);
    return {
      r: Math.round(c1.r + (c2.r - c1.r) * k),
      g: Math.round(c1.g + (c2.g - c1.g) * k),
      b: Math.round(c1.b + (c2.b - c1.b) * k),
      a: alpha !== undefined ? alpha : (c1.a + (c2.a - c1.a) * k)
    };
  }

  function parseAlpha(str) {
    if (str === undefined || str === null || str === '') return 1;
    const s = String(str).trim();
    if (s.endsWith('%')) {
      const n = parseFloat(s.slice(0, -1));
      return Number.isFinite(n) ? clamp(n / 100, 0, 1) : 1;
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? clamp(n, 0, 1) : 1;
  }

  function parseRgbChannel(str) {
    const s = String(str).trim();
    if (s.endsWith('%')) {
      const n = parseFloat(s.slice(0, -1));
      return Number.isFinite(n) ? clamp(Math.round((n / 100) * 255), 0, 255) : NaN;
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? clamp(Math.round(n), 0, 255) : NaN;
  }

  function parseHue(str) {
    const s = String(str).trim().toLowerCase();
    let val = parseFloat(s);
    if (!Number.isFinite(val)) return NaN;
    if (s.endsWith('rad')) val = (val * 180) / Math.PI;
    else if (s.endsWith('grad')) val = val * 0.9;
    else if (s.endsWith('turn')) val = val * 360;
    return ((val % 360) + 360) % 360;
  }

  function parsePercentOrFloat(str, maxForPercent) {
    const s = String(str).trim();
    if (s.endsWith('%')) {
      const n = parseFloat(s.slice(0, -1));
      return Number.isFinite(n) ? (n / 100) * (maxForPercent || 1) : NaN;
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : NaN;
  }

  /**
   * Converts Oklab (L in 0..1, a, b) -> sRGB (0..255).
   * Reference: Björn Ottosson's Oklab specification.
   */
  function oklabToRgb(L, a, b) {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;

    const linR = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const linG = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const linB = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;

    const toSrgb = (c) => {
      const clamped = clamp(c, 0, 1);
      const gamma = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
      return clamp(Math.round(gamma * 255), 0, 255);
    };
    return { r: toSrgb(linR), g: toSrgb(linG), b: toSrgb(linB) };
  }

  /**
   * Parses CSS hex, rgb/rgba, hsl/hsla (comma & modern space/slash syntax),
   * oklch(), oklab(), color(srgb ...), transparent, and all 148 CSS named colors.
   */
  function parseColor(input) {
    if (!input || typeof input !== 'string') return null;
    const raw = input.trim().toLowerCase();
    if (!raw || raw.includes('var(') || raw.includes('calc(') || raw.includes('env(')) {
      return null;
    }
    if (raw === 'transparent') {
      return { r: 0, g: 0, b: 0, a: 0 };
    }
    if (
      raw === 'inherit' ||
      raw === 'initial' ||
      raw === 'unset' ||
      raw === 'revert' ||
      raw === 'currentcolor' ||
      raw === 'none' ||
      raw === 'auto'
    ) {
      return null;
    }

    if (COLOR_CACHE.has(raw)) {
      const cached = COLOR_CACHE.get(raw);
      return cached ? { r: cached.r, g: cached.g, b: cached.b, a: cached.a } : null;
    }

    let result = null;
    const lookup = NAMED_COLORS[raw] || raw;

    if (lookup.startsWith('#')) {
      const hex = lookup.slice(1);
      if (hex.length === 3 || hex.length === 4) {
        const r = parseInt(hex[0] + hex[0], 16);
        const g = parseInt(hex[1] + hex[1], 16);
        const b = parseInt(hex[2] + hex[2], 16);
        const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
        if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b) && !Number.isNaN(a)) {
          result = { r, g, b, a };
        }
      } else if (hex.length === 6 || hex.length === 8) {
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
        if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b) && !Number.isNaN(a)) {
          result = { r, g, b, a };
        }
      }
    } else if (lookup.startsWith('rgb(') || lookup.startsWith('rgba(')) {
      const inner = lookup.slice(lookup.indexOf('(') + 1, lookup.lastIndexOf(')')).trim();
      let parts;
      let alphaStr;
      if (inner.includes(',')) {
        parts = inner.split(',').map((s) => s.trim());
        alphaStr = parts[3];
      } else {
        const slashIdx = inner.indexOf('/');
        const colorPart = slashIdx >= 0 ? inner.slice(0, slashIdx).trim() : inner;
        alphaStr = slashIdx >= 0 ? inner.slice(slashIdx + 1).trim() : undefined;
        parts = colorPart.split(/\s+/);
      }
      if (parts.length >= 3) {
        const r = parseRgbChannel(parts[0]);
        const g = parseRgbChannel(parts[1]);
        const b = parseRgbChannel(parts[2]);
        const a = parseAlpha(alphaStr);
        if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
          result = { r, g, b, a };
        }
      }
    } else if (lookup.startsWith('hsl(') || lookup.startsWith('hsla(')) {
      const inner = lookup.slice(lookup.indexOf('(') + 1, lookup.lastIndexOf(')')).trim();
      let parts;
      let alphaStr;
      if (inner.includes(',')) {
        parts = inner.split(',').map((s) => s.trim());
        alphaStr = parts[3];
      } else {
        const slashIdx = inner.indexOf('/');
        const colorPart = slashIdx >= 0 ? inner.slice(0, slashIdx).trim() : inner;
        alphaStr = slashIdx >= 0 ? inner.slice(slashIdx + 1).trim() : undefined;
        parts = colorPart.split(/\s+/);
      }
      if (parts.length >= 3) {
        const h = parseHue(parts[0]);
        const s = clamp(parseFloat(parts[1]) / 100, 0, 1);
        const l = clamp(parseFloat(parts[2]) / 100, 0, 1);
        const a = parseAlpha(alphaStr);
        if (!Number.isNaN(h) && !Number.isNaN(s) && !Number.isNaN(l)) {
          const rgb = hslToRgb(h, s, l);
          result = { r: rgb.r, g: rgb.g, b: rgb.b, a };
        }
      }
    } else if (lookup.startsWith('oklch(')) {
      const inner = lookup.slice(6, lookup.lastIndexOf(')')).trim();
      const slashIdx = inner.indexOf('/');
      const colorPart = slashIdx >= 0 ? inner.slice(0, slashIdx).trim() : inner;
      const alphaStr = slashIdx >= 0 ? inner.slice(slashIdx + 1).trim() : undefined;
      const parts = colorPart.split(/\s+/);
      if (parts.length >= 3) {
        const L = clamp(parsePercentOrFloat(parts[0], 1), 0, 1);
        const C = clamp(parsePercentOrFloat(parts[1], 0.4), 0, 0.5);
        const H = parts[2] === 'none' ? 0 : parseHue(parts[2]);
        const a = parseAlpha(alphaStr);
        if (!Number.isNaN(L) && !Number.isNaN(C) && !Number.isNaN(H)) {
          const rad = (H * Math.PI) / 180;
          const rgb = oklabToRgb(L, C * Math.cos(rad), C * Math.sin(rad));
          result = { r: rgb.r, g: rgb.g, b: rgb.b, a };
        }
      }
    } else if (lookup.startsWith('oklab(')) {
      const inner = lookup.slice(6, lookup.lastIndexOf(')')).trim();
      const slashIdx = inner.indexOf('/');
      const colorPart = slashIdx >= 0 ? inner.slice(0, slashIdx).trim() : inner;
      const alphaStr = slashIdx >= 0 ? inner.slice(slashIdx + 1).trim() : undefined;
      const parts = colorPart.split(/\s+/);
      if (parts.length >= 3) {
        const L = clamp(parsePercentOrFloat(parts[0], 1), 0, 1);
        const aComp = parsePercentOrFloat(parts[1], 0.4);
        const bComp = parsePercentOrFloat(parts[2], 0.4);
        const a = parseAlpha(alphaStr);
        if (!Number.isNaN(L) && !Number.isNaN(aComp) && !Number.isNaN(bComp)) {
          const rgb = oklabToRgb(L, aComp, bComp);
          result = { r: rgb.r, g: rgb.g, b: rgb.b, a };
        }
      }
    } else if (lookup.startsWith('color(')) {
      // Handles modern Chromium `color(srgb r g b / a)`
      const inner = lookup.slice(6, lookup.lastIndexOf(')')).trim();
      const slashIdx = inner.indexOf('/');
      const colorPart = slashIdx >= 0 ? inner.slice(0, slashIdx).trim() : inner;
      const alphaStr = slashIdx >= 0 ? inner.slice(slashIdx + 1).trim() : undefined;
      const parts = colorPart.split(/\s+/);
      if (parts.length >= 4 && (parts[0] === 'srgb' || parts[0] === 'display-p3')) {
        const r = clamp(Math.round(parsePercentOrFloat(parts[1], 1) * 255), 0, 255);
        const g = clamp(Math.round(parsePercentOrFloat(parts[2], 1) * 255), 0, 255);
        const b = clamp(Math.round(parsePercentOrFloat(parts[3], 1) * 255), 0, 255);
        const a = parseAlpha(alphaStr);
        if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
          result = { r, g, b, a };
        }
      }
    }

    if (COLOR_CACHE.size >= MAX_CACHE_SIZE) {
      COLOR_CACHE.clear();
    }
    COLOR_CACHE.set(raw, result);
    return result ? { r: result.r, g: result.g, b: result.b, a: result.a } : null;
  }

  function rgbToHsl(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;

    if (d !== 0) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case rn:
          h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
          break;
        case gn:
          h = ((bn - rn) / d + 2) * 60;
          break;
        default:
          h = ((rn - gn) / d + 4) * 60;
          break;
      }
    }
    return { h, s, l, chroma: d };
  }

  function hslToRgb(h, s, l) {
    const hn = (((h % 360) + 360) % 360) / 360;
    if (s === 0) {
      const v = Math.round(clamp(l, 0, 1) * 255);
      return { r: v, g: v, b: v };
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t) => {
      let x = t;
      if (x < 0) x += 1;
      if (x > 1) x -= 1;
      if (x < 1 / 6) return p + (q - p) * 6 * x;
      if (x < 1 / 2) return q;
      if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
      return p;
    };
    return {
      r: Math.round(clamp(hue2rgb(hn + 1 / 3), 0, 1) * 255),
      g: Math.round(clamp(hue2rgb(hn), 0, 1) * 255),
      b: Math.round(clamp(hue2rgb(hn - 1 / 3), 0, 1) * 255)
    };
  }

  /**
   * WCAG 2.1 perceptual relative luminance (0 = pitch black, 1 = pure white).
   */
  function relativeLuminance(r, g, b) {
    const toLinear = (c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  }

  function contrastRatio(c1, c2) {
    const l1 = relativeLuminance(c1.r, c1.g, c1.b);
    const l2 = relativeLuminance(c2.r, c2.g, c2.b);
    const lighter = Math.max(l1, l2);
    const darker = Math.min(l1, l2);
    return (lighter + 0.05) / (darker + 0.05);
  }

  function formatColor(rgba) {
    const r = clamp(Math.round(rgba.r), 0, 255);
    const g = clamp(Math.round(rgba.g), 0, 255);
    const b = clamp(Math.round(rgba.b), 0, 255);
    const a = rgba.a === undefined ? 1 : clamp(rgba.a, 0, 1);
    if (a >= 0.996) {
      return (
        '#' +
        r.toString(16).padStart(2, '0') +
        g.toString(16).padStart(2, '0') +
        b.toString(16).padStart(2, '0')
      );
    }
    const alphaStr = Number(a.toFixed(3)).toString();
    return `rgba(${r}, ${g}, ${b}, ${alphaStr})`;
  }

  /**
   * Applies optical tuning (brightness, contrast, blue-light warmth) in perceptual RGB space.
   */
  function applyOpticalAdjustments(rgba, adj) {
    if (!adj) return rgba;
    const brightness = (adj.brightness !== undefined ? adj.brightness : 100) / 100;
    const contrast = (adj.contrast !== undefined ? adj.contrast : 100) / 100;
    const warmth = clamp((adj.warmth !== undefined ? adj.warmth : 0) / 100, 0, 0.45);

    let r = rgba.r;
    let g = rgba.g;
    let b = rgba.b;

    // Gentle contrast around dark-mode perceptual midpoint (96)
    if (Math.abs(contrast - 1) > 0.005) {
      const mid = 96;
      r = (r - mid) * contrast + mid;
      g = (g - mid) * contrast + mid;
      b = (b - mid) * contrast + mid;
    }

    // Brightness scaling
    if (Math.abs(brightness - 1) > 0.005) {
      r *= brightness;
      g *= brightness;
      b *= brightness;
    }

    // Warmth (gentle blue-channel attenuation + subtle amber lift, never harsh yellow)
    if (warmth > 0.005) {
      r = r * (1 + warmth * 0.07);
      g = g * (1 - warmth * 0.04);
      b = b * (1 - warmth * 0.34);
    }

    return {
      r: clamp(Math.round(r), 0, 255),
      g: clamp(Math.round(g), 0, 255),
      b: clamp(Math.round(b), 0, 255),
      a: rgba.a
    };
  }

  function parsePaletteColors(palette) {
    if (palette._parsed) return palette._parsed;
    const parsed = {
      bgDeep: parseColor(palette.bgDeep),
      bgBase: parseColor(palette.bgBase),
      bgSurface: parseColor(palette.bgSurface),
      bgElevated: parseColor(palette.bgElevated),
      bgHover: parseColor(palette.bgHover),
      textPrimary: parseColor(palette.textPrimary),
      textSecondary: parseColor(palette.textSecondary),
      textMuted: parseColor(palette.textMuted),
      borderSubtle: parseColor(palette.borderSubtle),
      borderStrong: parseColor(palette.borderStrong),
      accent: parseColor(palette.accent)
    };
    palette._parsed = parsed;
    return parsed;
  }

  /**
   * Transforms a BACKGROUND color while preserving elevation hierarchy & brand color identity.
   */
  function transformBackgroundColor(rgba, palette, adj) {
    if (!rgba || rgba.a <= 0.005) return rgba;
    const p = parsePaletteColors(palette);
    const { h, s, l, chroma } = rgbToHsl(rgba.r, rgba.g, rgba.b);
    const lum = relativeLuminance(rgba.r, rgba.g, rgba.b);

    let out;

    // 1. Already dark surfaces (dark navbars, code blocks, dark heroes) -> preserve & harmonize
    if (lum < 0.14 || l < 0.22) {
      if (l < 0.05 && chroma < 0.08) {
        // Pure pitch-black stays aligned with palette deep tone
        out = { r: p.bgDeep.r, g: p.bgDeep.g, b: p.bgDeep.b, a: rgba.a };
      } else {
        out = { r: rgba.r, g: rgba.g, b: rgba.b, a: rgba.a };
      }
      return applyOpticalAdjustments(out, adj);
    }

    // 2. Saturated mid-tone brand buttons, badges, pills -> preserve hue & recognition!
    // Use chroma + perceptual luminance (lum) so cool neutral grays don't false-trigger,
    // and perceptually bright yellows/cyans/limes deepen enough for light text readability.
    if (chroma >= 0.16 && s >= 0.34 && l >= 0.22 && l <= 0.64) {
      if (lum > 0.34) {
        // Perceptually bright saturated surface (e.g. #facc15 yellow, #22d3ee cyan, #84cc16 lime):
        // deepen into a rich dark ochre/jewel tone so lifted light text gets >= 6:1 contrast.
        let targetL = 0.24;
        let targetS = clamp(s * 0.68, 0.32, 0.72);
        let rgb = hslToRgb(h, targetS, targetL);
        let guard = 0;
        while (relativeLuminance(rgb.r, rgb.g, rgb.b) > 0.12 && targetL > 0.10 && guard < 12) {
          targetL -= 0.02;
          rgb = hslToRgb(h, targetS, targetL);
          guard++;
        }
        out = { r: rgb.r, g: rgb.g, b: rgb.b, a: rgba.a };
      } else {
        // Perceptually medium/deep brand colors (blue, indigo, crimson, emerald, violet):
        // keep unmistakable brand identity with gentle glare softening.
        const targetL = l > 0.50 ? 0.50 - (l - 0.50) * 0.35 : l * 0.94;
        const targetS = s > 0.80 ? 0.72 + (s - 0.80) * 0.45 : s * 0.92;
        const rgb = hslToRgb(h, clamp(targetS, 0.25, 0.84), clamp(targetL, 0.22, 0.50));
        out = { r: rgb.r, g: rgb.g, b: rgb.b, a: rgba.a };
      }
      return applyOpticalAdjustments(out, adj);
    }

    // 3. Light pastel / tinted surfaces (info alerts #eff6ff, warning #fefce8, green #f0fdf4, rose #fff1f2)
    // Exclude low-chroma cool-slate neutrals like #f8fafc (chroma=0.016) or #e2e8f0 (chroma=0.055, s=0.32)
    const isPastelTint =
      l > 0.64 &&
      ((chroma >= 0.045 && s >= 0.48) || (chroma >= 0.12 && s >= 0.22));
    if (isPastelTint) {
      // Map pastel lightness [0.64..1.0] -> rich dark tint [0.22..0.13]
      const t = clamp((l - 0.64) / 0.36, 0, 1);
      const baseLum = rgbToHsl(p.bgBase.r, p.bgBase.g, p.bgBase.b).l;
      const targetL = clamp(lerp(0.23, Math.max(0.11, baseLum + 0.05), t), 0.09, 0.25);
      const targetS = clamp(s * 0.52, 0.22, 0.56);
      const rgb = hslToRgb(h, targetS, targetL);
      out = { r: rgb.r, g: rgb.g, b: rgb.b, a: rgba.a };
      return applyOpticalAdjustments(out, adj);
    }

    // 4. Neutral white & light gray surfaces -> elevation-aware ladder!
    if (l >= 0.64) {
      if (l >= 0.992) {
        // Pure white page canvas (#ffffff, #fefefe) -> bgBase
        out = { r: p.bgBase.r, g: p.bgBase.g, b: p.bgBase.b, a: rgba.a };
      } else if (l >= 0.93) {
        // Off-white cards / light sections (#f8fafc, #f5f5f5, #f3f4f6) -> clearly lifted bgSurface
        const t = clamp((0.992 - l) / (0.992 - 0.93), 0.78, 1);
        out = lerpRgb(p.bgBase, p.bgSurface, t, rgba.a);
      } else if (l >= 0.80) {
        // Structural gray headers, sidebars, inputs, chips (#e5e7eb, #e2e8f0) -> bgSurface..bgElevated
        const t = clamp((0.93 - l) / (0.93 - 0.80), 0.55, 1);
        out = lerpRgb(p.bgSurface, p.bgElevated, t, rgba.a);
      } else {
        // Darker light-grays (#cbd5e1, #bdbdbd) -> bgElevated..bgHover
        const t = clamp((0.80 - l) / (0.80 - 0.64), 0, 1);
        out = lerpRgb(p.bgElevated, p.bgHover, t, rgba.a);
      }
      return applyOpticalAdjustments(out, adj);
    }

    // 5. Mid-neutral grays (0.22 <= l < 0.64, low chroma)
    const midT = clamp((l - 0.22) / (0.64 - 0.22), 0, 1);
    out = lerpRgb(p.bgSurface, p.bgHover, midT, rgba.a);
    return applyOpticalAdjustments(out, adj);
  }

  /**
   * Transforms a TEXT / FOREGROUND color:
   * - Dark neutral/slate ink -> crisp, soft off-white ink preserving heading/body/muted hierarchy
   * - Colored links & status text -> hue-preserved, WCAG-AA contrast lifted
   * - Already light text (e.g., white text on dark hero or colored button) -> kept light!
   */
  function transformTextColor(rgba, palette, adj) {
    if (!rgba || rgba.a <= 0.005) return rgba;
    const p = parsePaletteColors(palette);
    const { h, s, l, chroma } = rgbToHsl(rgba.r, rgba.g, rgba.b);
    const lum = relativeLuminance(rgba.r, rgba.g, rgba.b);

    let out;

    // 1. Already light text -> keep light! Soften glaring pure #fff very gently.
    if (lum > 0.50 || l > 0.72) {
      if (l > 0.94 && chroma < 0.08) {
        out = lerpRgb(p.textPrimary, rgba, 0.25, rgba.a);
      } else {
        out = { r: rgba.r, g: rgba.g, b: rgba.b, a: rgba.a };
      }
      return applyOpticalAdjustments(out, adj);
    }

    // 2. Neutral & cool-slate dark/muted ink (e.g. #000, #111827, #4b5563, #6b7280, #888)
    // Uses chroma < 0.16 so Tailwind gray/slate tones aren't misclassified as chromatic blue!
    if (chroma < 0.16 || s < 0.18) {
      if (l <= 0.18) {
        // Primary headings & body (#000..#2e2e2e, #111827, #0f172a)
        out = { r: p.textPrimary.r, g: p.textPrimary.g, b: p.textPrimary.b, a: rgba.a };
      } else if (l <= 0.44) {
        // Secondary copy (#333..#707070, #4b5563, #475569)
        const t = (l - 0.18) / (0.44 - 0.18);
        out = lerpRgb(p.textPrimary, p.textSecondary, t, rgba.a);
      } else {
        // Muted metadata / captions (#777..#b5b5b5)
        const t = (l - 0.44) / (0.72 - 0.44);
        out = lerpRgb(p.textSecondary, p.textMuted, t, rgba.a);
      }
      return applyOpticalAdjustments(out, adj);
    }

    // 3. Colored text (links, syntax tokens, semantic red/green/amber/purple text)
    // Preserve hue, tame extreme neon saturation, and lift lightness until WCAG AA passes
    let targetS = clamp(s * 0.88, 0.30, 0.86);
    let targetL = clamp(0.58 + (0.45 - Math.min(l, 0.45)) * 0.35, 0.56, 0.82);

    const refBg = p.bgSurface;
    let rgb = hslToRgb(h, targetS, targetL);
    let safety = 0;
    while (contrastRatio(rgb, refBg) < 5.0 && targetL < 0.90 && safety < 14) {
      targetL += 0.03;
      targetS = Math.max(0.24, targetS - 0.015);
      rgb = hslToRgb(h, targetS, targetL);
      safety++;
    }

    out = { r: rgb.r, g: rgb.g, b: rgb.b, a: rgba.a };
    return applyOpticalAdjustments(out, adj);
  }

  /**
   * Transforms a BORDER / DIVIDER / OUTLINE color.
   * Avoids harsh glowing white borders AND invisible black borders.
   */
  function transformBorderColor(rgba, palette, adj) {
    if (!rgba || rgba.a <= 0.005) return rgba;
    const p = parsePaletteColors(palette);
    const { h, s, l, chroma } = rgbToHsl(rgba.r, rgba.g, rgba.b);

    let out;

    // Semantic / colored borders (focus rings, alert accent bars, colored button borders)
    // Require genuine chroma >= 0.12 so slate grays (#e2e8f0, #cbd5e1) stay neutral hairlines!
    if (chroma >= 0.12 && s >= 0.25) {
      const targetL = l > 0.72 ? clamp(0.32 + (1 - l) * 0.3, 0.28, 0.46) : clamp(Math.max(l, 0.44), 0.40, 0.62);
      const targetS = clamp(s * 0.82, 0.26, 0.78);
      const rgb = hslToRgb(h, targetS, targetL);
      out = { r: rgb.r, g: rgb.g, b: rgb.b, a: rgba.a };
      return applyOpticalAdjustments(out, adj);
    }

    // Neutral light borders (#f0f0f0..#c5c5c5) -> subtle dark dividers
    if (l >= 0.78) {
      const t = clamp((0.96 - l) / 0.18, 0, 1);
      out = lerpRgb(p.borderSubtle, p.borderStrong, t * 0.65, rgba.a);
    } else if (l >= 0.35) {
      // Mid-gray borders (#666..#bbb) -> stronger crisp dividers
      out = { r: p.borderStrong.r, g: p.borderStrong.g, b: p.borderStrong.b, a: rgba.a };
    } else {
      // Very dark wireframe borders (#000..#555 on white pages) -> lift slightly so they remain visible
      out = lerpRgb(p.borderStrong, p.textMuted, 0.35, rgba.a);
    }

    return applyOpticalAdjustments(out, adj);
  }

  /**
   * Transforms SVG fill / stroke colors.
   * Lifts dark monochrome strokes/fills so icons stay visible; softens harsh white fills.
   */
  function transformSvgColor(rgba, palette, adj) {
    if (!rgba || rgba.a <= 0.005) return rgba;
    const { s, l } = rgbToHsl(rgba.r, rgba.g, rgba.b);
    // Very dark neutral or dark icon strokes -> lift as text ink
    if (l < 0.38) {
      return transformTextColor(rgba, palette, adj);
    }
    // Pure white icon backdrop fills -> map to surface
    if (l > 0.94 && s < 0.12) {
      return transformBackgroundColor(rgba, palette, adj);
    }
    // Saturated multi-color illustration fills -> preserve cleanly
    return applyOpticalAdjustments(rgba, adj);
  }

  // Matches CSS colors inside complex values (gradients, borders, shorthands, shadows)
  const COLOR_TOKEN_REGEX =
    /(rgba?\(\s*[^)]+\)|hsla?\(\s*[^)]+\)|oklch\(\s*[^)]+\)|oklab\(\s*[^)]+\)|color\(\s*[^)]+\)|#[0-9a-fA-F]{3,8}\b|\b[a-zA-Z]{3,20}\b)/g;

  // Handles Tailwind v3 dynamic alpha expressions:
  // e.g. `rgb(255 255 255 / var(--tw-bg-opacity))` or `hsl(210 40% 98% / var(--tw-bg-opacity, 1))`
  const VAR_ALPHA_COLOR_REGEX =
    /(rgba?|hsla?|oklch|oklab)\(\s*([^()/]+?)\s*\/\s*(var\([^)]+\))\s*\)/gi;

  function transformVarAlphaColors(str, role, palette, adj) {
    let changed = false;
    const out = str.replace(VAR_ALPHA_COLOR_REGEX, (full, fn, channels, varExpr) => {
      const parsed = parseColor(`${fn}(${channels.trim()})`);
      if (!parsed || parsed.a <= 0.005) return full;
      const mapped = mapByRole(parsed, role, palette, adj);
      changed = true;
      return `rgb(${mapped.r} ${mapped.g} ${mapped.b} / ${varExpr})`;
    });
    return { changed, value: out };
  }

  function transformColorInValue(value, role, palette, adj) {
    if (!value || typeof value !== 'string') return { changed: false, value };

    // Fast path for Tailwind-style `rgb(r g b / var(--tw-*-opacity))`
    if (value.includes('var(') && value.includes('/')) {
      const varAlphaRes = transformVarAlphaColors(value, role, palette, adj);
      if (varAlphaRes.changed) {
        return varAlphaRes;
      }
    }

    // Fast path for single simple color token
    const trimmed = value.trim();
    const direct = parseColor(trimmed);
    if (direct) {
      if (direct.a <= 0.005) return { changed: false, value };
      const mapped = mapByRole(direct, role, palette, adj);
      const formatted = formatColor(mapped);
      return { changed: formatted.toLowerCase() !== trimmed.toLowerCase(), value: formatted };
    }

    // Do not touch url(...) segments! Split around url(...) first.
    const segments = splitPreservingUrls(value);
    let anyChanged = false;

    const rebuilt = segments
      .map((seg) => {
        if (seg.isUrl) return seg.text;
        return seg.text.replace(COLOR_TOKEN_REGEX, (match, _g1, offset, fullStr) => {
          // Don't touch words directly preceded or followed by '-' (like sans-serif, inline-block, border-box, var(--white-bg))
          const prevChar = offset > 0 ? fullStr[offset - 1] : '';
          const nextChar = offset + match.length < fullStr.length ? fullStr[offset + match.length] : '';
          if (
            prevChar === '-' ||
            nextChar === '-' ||
            nextChar === '(' ||
            prevChar === '.' ||
            prevChar === ':'
          ) {
            return match;
          }
          // Skip non-color words quickly
          const lower = match.toLowerCase();
          if (
            !lower.startsWith('#') &&
            !lower.startsWith('rgb') &&
            !lower.startsWith('hsl') &&
            !lower.startsWith('oklch') &&
            !lower.startsWith('oklab') &&
            !lower.startsWith('color(') &&
            !NAMED_COLORS[lower]
          ) {
            return match;
          }
          const parsed = parseColor(match);
          if (!parsed || parsed.a <= 0.005) return match;
          const mapped = mapByRole(parsed, role, palette, adj);
          const formatted = formatColor(mapped);
          if (formatted.toLowerCase() !== lower) {
            anyChanged = true;
          }
          return formatted;
        });
      })
      .join('');

    return { changed: anyChanged, value: rebuilt };
  }

  function mapByRole(rgba, role, palette, adj) {
    switch (role) {
      case 'bg':
        return transformBackgroundColor(rgba, palette, adj);
      case 'text':
        return transformTextColor(rgba, palette, adj);
      case 'border':
        return transformBorderColor(rgba, palette, adj);
      case 'svg':
        return transformSvgColor(rgba, palette, adj);
      case 'shadow':
        return transformShadowColor(rgba, palette, adj);
      default:
        return rgba;
    }
  }

  function transformShadowColor(rgba, palette, adj) {
    if (!rgba || rgba.a <= 0.005) return rgba;
    const { s, l } = rgbToHsl(rgba.r, rgba.g, rgba.b);
    // White inner highlights/hairline shadows (e.g. inset 0 0 0 1px #fff or rgba(255,255,255,0.8))
    if (l > 0.80 && s < 0.20) {
      return { r: 255, g: 255, b: 255, a: clamp(rgba.a * 0.09, 0.03, 0.12) };
    }
    // Dark ambient drop shadows -> deepen alpha slightly so cards still cast clean depth on dark
    if (l < 0.25 && s < 0.25) {
      return {
        r: Math.min(rgba.r, 12),
        g: Math.min(rgba.g, 14),
        b: Math.min(rgba.b, 18),
        a: clamp(rgba.a * 1.45, rgba.a, 0.72)
      };
    }
    // Colored focus rings in box-shadow (e.g. Tailwind ring `0 0 0 3px rgba(59,130,246,0.5)`)
    if (s >= 0.25) {
      return transformBorderColor(rgba, palette, adj);
    }
    return applyOpticalAdjustments(rgba, adj);
  }

  function splitPreservingUrls(str) {
    const out = [];
    const urlRe = /url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)/gi;
    let last = 0;
    let m;
    while ((m = urlRe.exec(str)) !== null) {
      if (m.index > last) {
        out.push({ isUrl: false, text: str.slice(last, m.index) });
      }
      out.push({ isUrl: true, text: m[0] });
      last = m.index + m[0].length;
    }
    if (last < str.length) {
      out.push({ isUrl: false, text: str.slice(last) });
    }
    return out;
  }

  /**
   * Determines how a CSS property should be color-transformed.
   * Returns 'bg' | 'text' | 'border' | 'svg' | 'shadow' | null.
   */
  function classifyCssProperty(propName) {
    const p = propName.toLowerCase().trim();
    if (p === 'background' || p === 'background-color' || p === 'background-image') {
      return 'bg';
    }
    if (
      p === 'color' ||
      p === 'caret-color' ||
      p === 'text-decoration-color' ||
      p === '-webkit-text-fill-color'
    ) {
      return 'text';
    }
    if (
      p === 'border' ||
      p === 'border-color' ||
      p === 'border-top' ||
      p === 'border-right' ||
      p === 'border-bottom' ||
      p === 'border-left' ||
      p === 'border-top-color' ||
      p === 'border-right-color' ||
      p === 'border-bottom-color' ||
      p === 'border-left-color' ||
      p === 'border-block' ||
      p === 'border-block-color' ||
      p === 'border-block-start' ||
      p === 'border-block-start-color' ||
      p === 'border-block-end' ||
      p === 'border-block-end-color' ||
      p === 'border-inline' ||
      p === 'border-inline-color' ||
      p === 'border-inline-start' ||
      p === 'border-inline-start-color' ||
      p === 'border-inline-end' ||
      p === 'border-inline-end-color' ||
      p === 'outline' ||
      p === 'outline-color' ||
      p === 'column-rule' ||
      p === 'column-rule-color'
    ) {
      return 'border';
    }
    if (p === 'box-shadow' || p === 'text-shadow') {
      return 'shadow';
    }
    if (p === 'fill' || p === 'stroke' || p === 'stop-color') {
      return 'svg';
    }

    // Semantic CSS Custom Properties (e.g. --bg-surface, --color-text, --border-subtle)
    // Intentionally skips generic color primitives like --white / --blue-500 which might be
    // reused as button foregrounds on colored surfaces.
    if (p.startsWith('--')) {
      if (/(?:^|[-_])(bg|background|surface|canvas|card|panel|popover|modal|sheet|header|sidebar|navbar|input-bg|page-bg|body-bg|well|paper)(?:$|[-_])/.test(p)) {
        return 'bg';
      }
      if (/(?:^|[-_])(text|fg|foreground|ink|heading|title-color|body-color|font-color|link|placeholder|caption|label-color|muted-foreground)(?:$|[-_])/.test(p)) {
        return 'text';
      }
      if (/(?:^|[-_])(border|divider|separator|hairline|outline|ring|rule|stroke)(?:$|[-_])/.test(p)) {
        return 'border';
      }
      if (/(?:^|[-_])(shadow)(?:$|[-_])/.test(p)) {
        return 'shadow';
      }
    }

    return null;
  }

  /**
   * Handles space- or comma-separated RGB triplets stored in semantic CSS variables
   * (very common in Tailwind / Next.js themes, e.g. `--bg-primary: 255 255 255;`).
   */
  function tryTransformRgbTripletVar(value, role, palette, adj) {
    const trimmed = value.trim();
    const m = /^(\d{1,3})\s*(?:,\s*|\s+)(\d{1,3})\s*(?:,\s*|\s+)(\d{1,3})$/.exec(trimmed);
    if (!m) return null;
    const r = parseInt(m[1], 10);
    const g = parseInt(m[2], 10);
    const b = parseInt(m[3], 10);
    if (r > 255 || g > 255 || b > 255) return null;
    const mapped = mapByRole({ r, g, b, a: 1 }, role, palette, adj);
    const usesComma = trimmed.includes(',');
    const sep = usesComma ? ', ' : ' ';
    const out = `${mapped.r}${sep}${mapped.g}${sep}${mapped.b}`;
    return { changed: out !== trimmed, value: out };
  }

  /**
   * Transforms a single CSS declaration (property + value, stripping/preserving !important).
   */
  function transformDeclaration(prop, rawValue, palette, adj) {
    const role = classifyCssProperty(prop);
    if (!role) return null;

    let value = rawValue.trim();
    let important = false;
    if (/!important\s*$/i.test(value)) {
      important = true;
      value = value.replace(/!important\s*$/i, '').trim();
    }

    // For background-image, only transform gradients (not plain url() or none)
    if (prop.toLowerCase() === 'background-image' && !/gradient\(/i.test(value)) {
      return null;
    }

    // Support RGB-triplet custom properties
    if (prop.startsWith('--')) {
      const triplet = tryTransformRgbTripletVar(value, role, palette, adj);
      if (triplet) {
        if (!triplet.changed) return null;
        return `${prop}: ${triplet.value}${important ? ' !important' : ''};`;
      }
    }

    const res = transformColorInValue(value, role, palette, adj);
    if (!res.changed) return null;
    return `${prop}: ${res.value}${important ? ' !important' : ''};`;
  }

  /**
   * Parses and rewrites a CSS stylesheet string into a minimal dark-override stylesheet.
   * Preserves @media, @supports, @layer, @container, pseudo-classes (:hover, :focus),
   * and pseudo-elements (::before, ::after) while skipping @keyframes, @font-face, etc.
   */
  function rewriteCssText(cssText, palette, adj) {
    if (!cssText || typeof cssText !== 'string') return '';
    const cleaned = stripCssComments(cssText);
    return processBlock(cleaned, palette, adj);
  }

  function stripCssComments(str) {
    let out = '';
    let i = 0;
    const n = str.length;
    let quote = null;
    while (i < n) {
      const ch = str[i];
      if (quote) {
        out += ch;
        if (ch === '\\' && i + 1 < n) {
          out += str[i + 1];
          i += 2;
          continue;
        }
        if (ch === quote) quote = null;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        out += ch;
        i++;
        continue;
      }
      if (ch === '/' && str[i + 1] === '*') {
        i += 2;
        while (i < n && !(str[i] === '*' && str[i + 1] === '/')) {
          i++;
        }
        i += 2;
        continue;
      }
      out += ch;
      i++;
    }
    return out;
  }

  function findMatchingBrace(str, openIdx) {
    let depth = 0;
    let quote = null;
    for (let i = openIdx; i < str.length; i++) {
      const ch = str[i];
      if (quote) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  function processBlock(css, palette, adj) {
    const output = [];
    let i = 0;
    const n = css.length;

    while (i < n) {
      // Skip whitespace
      while (i < n && /\s/.test(css[i])) i++;
      if (i >= n) break;

      // Read prelude up to '{' or ';'
      let start = i;
      let quote = null;
      let parenDepth = 0;
      let delim = '';

      while (i < n) {
        const ch = css[i];
        if (quote) {
          if (ch === '\\') {
            i += 2;
            continue;
          }
          if (ch === quote) quote = null;
          i++;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          i++;
          continue;
        }
        if (ch === '(') parenDepth++;
        else if (ch === ')' && parenDepth > 0) parenDepth--;
        else if (parenDepth === 0 && (ch === '{' || ch === ';')) {
          delim = ch;
          break;
        }
        i++;
      }

      if (!delim) break;
      const prelude = css.slice(start, i).trim();

      if (delim === ';') {
        // At-rule statement like @import, @charset, @namespace -> skip
        i++;
        continue;
      }

      // delim === '{'
      const closeIdx = findMatchingBrace(css, i);
      if (closeIdx === -1) break;
      const body = css.slice(i + 1, closeIdx);
      i = closeIdx + 1;

      if (!prelude) continue;

      if (prelude.startsWith('@')) {
        const lowerPrelude = prelude.toLowerCase();
        // Skip print styles, animations, font-face, counter-style, property definitions
        if (
          lowerPrelude.startsWith('@font-face') ||
          lowerPrelude.startsWith('@keyframes') ||
          lowerPrelude.startsWith('@-webkit-keyframes') ||
          lowerPrelude.startsWith('@page') ||
          lowerPrelude.startsWith('@counter-style') ||
          lowerPrelude.startsWith('@property') ||
          /^@media\s+print\b/.test(lowerPrelude)
        ) {
          continue;
        }
        // Conditional / grouping rules (@media, @supports, @layer, @container, @document, @scope)
        if (
          lowerPrelude.startsWith('@media') ||
          lowerPrelude.startsWith('@supports') ||
          lowerPrelude.startsWith('@layer') ||
          lowerPrelude.startsWith('@container') ||
          lowerPrelude.startsWith('@scope')
        ) {
          // Skip rules explicitly written for dark mode already!
          if (/prefers-color-scheme\s*:\s*dark/i.test(lowerPrelude)) {
            continue;
          }
          const inner = processBlock(body, palette, adj);
          if (inner) {
            output.push(`${prelude} {\n${inner}\n}`);
          }
        }
        continue;
      }

      // Regular selector rule (may contain nested rules or declarations)
      const rewrittenDecls = rewriteDeclarationsBlock(body, palette, adj);
      if (rewrittenDecls) {
        output.push(`${prelude} { ${rewrittenDecls} }`);
      }
    }

    return output.join('\n');
  }

  function rewriteDeclarationsBlock(body, palette, adj) {
    const decls = splitDeclarations(body);
    const out = [];
    for (let k = 0; k < decls.length; k++) {
      const decl = decls[k].trim();
      if (!decl) continue;
      // If it's a nested CSS rule (contains '{'), ignore in flat decl pass to avoid malformed output
      if (decl.includes('{')) continue;
      const colonIdx = decl.indexOf(':');
      if (colonIdx <= 0) continue;
      const prop = decl.slice(0, colonIdx).trim();
      const val = decl.slice(colonIdx + 1).trim();
      if (!prop || !val) continue;
      const transformed = transformDeclaration(prop, val, palette, adj);
      if (transformed) {
        out.push(transformed);
      }
    }
    return out.join(' ');
  }

  function splitDeclarations(body) {
    const parts = [];
    let start = 0;
    let quote = null;
    let paren = 0;
    let brace = 0;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (quote) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '(') paren++;
      else if (ch === ')' && paren > 0) paren--;
      else if (ch === '{') brace++;
      else if (ch === '}' && brace > 0) brace--;
      else if (ch === ';' && paren === 0 && brace === 0) {
        parts.push(body.slice(start, i));
        start = i + 1;
      }
    }
    if (start < body.length) {
      parts.push(body.slice(start));
    }
    return parts;
  }

  /**
   * Generates the foundation base stylesheet for a palette + optical settings.
   */
  function buildBaseStylesheet(palette, settings) {
    const adj = {
      brightness: settings.brightness,
      contrast: settings.contrast,
      warmth: settings.warmth
    };

    const bgDeep = formatColor(applyOpticalAdjustments(parseColor(palette.bgDeep), adj));
    const bgBase = formatColor(applyOpticalAdjustments(parseColor(palette.bgBase), adj));
    const bgSurface = formatColor(applyOpticalAdjustments(parseColor(palette.bgSurface), adj));
    const bgElevated = formatColor(applyOpticalAdjustments(parseColor(palette.bgElevated), adj));
    const textPrimary = formatColor(applyOpticalAdjustments(parseColor(palette.textPrimary), adj));
    const textSecondary = formatColor(applyOpticalAdjustments(parseColor(palette.textSecondary), adj));
    const borderSubtle = formatColor(applyOpticalAdjustments(parseColor(palette.borderSubtle), adj));
    const borderStrong = formatColor(applyOpticalAdjustments(parseColor(palette.borderStrong), adj));
    const accent = formatColor(applyOpticalAdjustments(parseColor(palette.accent), adj));

    const imgDim = clamp((settings.imageDimming !== undefined ? settings.imageDimming : 90) / 100, 0.55, 1);
    const warmthRatio = clamp((settings.warmth !== undefined ? settings.warmth : 0) / 100, 0, 0.4);
    const imgSepia = Number((warmthRatio * 0.25).toFixed(3));
    const imgFilter =
      imgDim < 0.995 || imgSepia > 0.005
        ? `brightness(${imgDim.toFixed(2)})${imgSepia > 0.005 ? ` sepia(${imgSepia})` : ''}`
        : 'none';

    const hoverRestoreCss = settings.brightenImageOnHover
      ? `
img:hover,
picture:hover > img,
video:hover {
  filter: none;
}`
      : '';

    return `/* Nocturne Dynamic Base Layer */
:root {
  color-scheme: dark !important;
  --nocturne-bg-deep: ${bgDeep};
  --nocturne-bg-base: ${bgBase};
  --nocturne-bg-surface: ${bgSurface};
  --nocturne-bg-elevated: ${bgElevated};
  --nocturne-text-primary: ${textPrimary};
  --nocturne-text-secondary: ${textSecondary};
  --nocturne-border-subtle: ${borderSubtle};
  --nocturne-border-strong: ${borderStrong};
  --nocturne-accent: ${accent};
}

html {
  background-color: ${bgBase} !important;
  color: ${textPrimary};
}

:where(body) {
  background-color: ${bgBase};
  color: ${textPrimary};
}

:where(a:link) {
  color: ${accent};
}

:where(hr) {
  border-color: ${borderSubtle};
}

:where(input, textarea, select) {
  background-color: ${bgSurface};
  color: ${textPrimary};
  border-color: ${borderStrong};
}

:where(input::placeholder, textarea::placeholder) {
  color: ${textSecondary};
}

:where(pre, code, kbd, samp) {
  border-color: ${borderSubtle};
}

::selection {
  background-color: ${palette.selectionBg} !important;
  color: ${palette.selectionText} !important;
}

/* Soft dark scrollbars */
:root {
  scrollbar-color: ${palette.scrollbarThumb} ${palette.scrollbarTrack};
}
::-webkit-scrollbar {
  background-color: ${palette.scrollbarTrack};
}
::-webkit-scrollbar-thumb {
  background-color: ${palette.scrollbarThumb};
  border-radius: 999px;
}
::-webkit-scrollbar-thumb:hover {
  background-color: ${palette.scrollbarThumbHover};
}
::-webkit-scrollbar-corner {
  background-color: ${palette.scrollbarTrack};
}

/* Media protection & gentle retinal dimming */
img,
picture > img,
video {
  filter: ${imgFilter};
  transition: filter 180ms ease-out;
}
${hoverRestoreCss}

/* Computed fallback hooks for stubborn bright surfaces & dark icons */
[data-nocturne-bg="base"] {
  background-color: ${bgBase} !important;
}
[data-nocturne-bg="surface"] {
  background-color: ${bgSurface} !important;
}
[data-nocturne-bg="elevated"] {
  background-color: ${bgElevated} !important;
}
[data-nocturne-text="primary"] {
  color: ${textPrimary} !important;
}
[data-nocturne-text="secondary"] {
  color: ${textSecondary} !important;
}
[data-nocturne-border="subtle"] {
  border-color: ${borderSubtle} !important;
}
[data-nocturne-svg="lift"] {
  fill: ${textPrimary} !important;
}
[data-nocturne-svg-stroke="lift"] {
  stroke: ${textPrimary} !important;
}
`;
  }

  /**
   * Generates the Soft Perceptual Filter fallback stylesheet (for canvas-heavy or legacy apps).
   */
  function buildFilterStylesheet(palette, settings) {
    const brightness = clamp((settings.brightness !== undefined ? settings.brightness : 100) / 100, 0.75, 1.15);
    const contrast = clamp((settings.contrast !== undefined ? settings.contrast : 100) / 100, 0.85, 1.2);
    const warmth = clamp((settings.warmth !== undefined ? settings.warmth : 6) / 100, 0, 0.4);
    const imgDim = clamp((settings.imageDimming !== undefined ? settings.imageDimming : 90) / 100, 0.65, 1);

    // Subtle invert (0.92 instead of harsh 1.0) avoids pure #000000 + #ffffff halation!
    const invertAmt = palette.id === 'oled' ? 1.0 : 0.92;
    const sepiaAmt = Number((warmth * 0.65 + (palette.id === 'dusk' ? 0.14 : 0.02)).toFixed(3));
    const rootFilter = `invert(${invertAmt}) hue-rotate(180deg) brightness(${brightness.toFixed(2)}) contrast(${contrast.toFixed(2)}) sepia(${sepiaAmt})`;

    const mediaCounterFilter = `invert(1) hue-rotate(180deg) brightness(${imgDim.toFixed(2)})`;

    return `/* Nocturne Soft Filter Fallback Layer */
:root {
  color-scheme: dark !important;
  background-color: ${palette.bgBase} !important;
  filter: ${rootFilter} !important;
}

img,
picture,
video,
canvas,
iframe,
embed,
object,
[style*="background-image: url"],
[style*="background-image:url"] {
  filter: ${mediaCounterFilter} !important;
}

/* Prevent double counter-inversion on nested media inside picture/iframe */
picture img,
video img {
  filter: none !important;
}
`;
  }

  const exported = {
    NAMED_COLORS,
    parseColor,
    rgbToHsl,
    hslToRgb,
    relativeLuminance,
    contrastRatio,
    formatColor,
    applyOpticalAdjustments,
    transformBackgroundColor,
    transformTextColor,
    transformBorderColor,
    transformSvgColor,
    transformShadowColor,
    transformColorInValue,
    classifyCssProperty,
    transformDeclaration,
    rewriteCssText,
    buildBaseStylesheet,
    buildFilterStylesheet
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  root.NocturneColorEngine = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
