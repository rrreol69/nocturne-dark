/**
 * Nocturne — Curated Eye-Care Dark Palettes & Configuration Schema
 * Loaded in both browser content/popup/service-worker contexts and Node tests.
 */
(function initNocturnePalettes(root) {
  'use strict';

  const PALETTES = {
    obsidian: {
      id: 'obsidian',
      name: 'Obsidian',
      description: 'Clean charcoal, zero halation',
      bgDeep: '#0D0E11',
      bgBase: '#121316',
      bgSurface: '#181A1F',
      bgElevated: '#20232B',
      bgHover: '#282C36',
      textPrimary: '#E4E6EB',
      textSecondary: '#A0A6B4',
      textMuted: '#767D8D',
      borderSubtle: '#262A34',
      borderStrong: '#383E4D',
      accent: '#7AA7FF',
      selectionBg: 'rgba(122, 167, 255, 0.28)',
      selectionText: '#F4F7FC',
      scrollbarTrack: '#14161A',
      scrollbarThumb: '#323744',
      scrollbarThumbHover: '#454C5E',
      tintHue: 222,
      tintSat: 0.12
    },
    dusk: {
      id: 'dusk',
      name: 'Warm Dusk',
      description: 'Warm espresso, gentle for night reading',
      bgDeep: '#110F0D',
      bgBase: '#161412',
      bgSurface: '#1E1B18',
      bgElevated: '#26221E',
      bgHover: '#302B26',
      textPrimary: '#EAE2D6',
      textSecondary: '#ADA395',
      textMuted: '#82786B',
      borderSubtle: '#2E2822',
      borderStrong: '#433B33',
      accent: '#E2A86B',
      selectionBg: 'rgba(226, 168, 107, 0.28)',
      selectionText: '#FAF5EC',
      scrollbarTrack: '#181512',
      scrollbarThumb: '#3B342D',
      scrollbarThumbHover: '#52483F',
      tintHue: 30,
      tintSat: 0.14
    },
    slate: {
      id: 'slate',
      name: 'Midnight',
      description: 'Cool twilight blue-slate balance',
      bgDeep: '#0B0F17',
      bgBase: '#0F141E',
      bgSurface: '#161D2B',
      bgElevated: '#1E2738',
      bgHover: '#263247',
      textPrimary: '#E2E8F0',
      textSecondary: '#94A3B8',
      textMuted: '#6D7E96',
      borderSubtle: '#233044',
      borderStrong: '#344662',
      accent: '#7CC4FA',
      selectionBg: 'rgba(124, 196, 250, 0.28)',
      selectionText: '#F1F5F9',
      scrollbarTrack: '#111722',
      scrollbarThumb: '#2C3B54',
      scrollbarThumbHover: '#3F5374',
      tintHue: 218,
      tintSat: 0.30
    },
    oled: {
      id: 'oled',
      name: 'True OLED',
      description: 'Pitch black canvas with soft silver ink',
      bgDeep: '#000000',
      bgBase: '#000000',
      bgSurface: '#0D0D10',
      bgElevated: '#16161B',
      bgHover: '#1F1F26',
      textPrimary: '#DCDCE2',
      textSecondary: '#9494A0',
      textMuted: '#6E6E7A',
      borderSubtle: '#1E1E24',
      borderStrong: '#30303A',
      accent: '#8CB4FF',
      selectionBg: 'rgba(140, 180, 255, 0.28)',
      selectionText: '#F4F4F8',
      scrollbarTrack: '#050507',
      scrollbarThumb: '#272730',
      scrollbarThumbHover: '#3A3A47',
      tintHue: 240,
      tintSat: 0.06
    },
    sage: {
      id: 'sage',
      name: 'Forest',
      description: 'Deep botanical dark for long sessions',
      bgDeep: '#0B0F0D',
      bgBase: '#101513',
      bgSurface: '#171E1B',
      bgElevated: '#1F2824',
      bgHover: '#28332E',
      textPrimary: '#E0E8E3',
      textSecondary: '#93A69C',
      textMuted: '#6B7E74',
      borderSubtle: '#24302A',
      borderStrong: '#36473F',
      accent: '#7FD1A8',
      selectionBg: 'rgba(127, 209, 168, 0.26)',
      selectionText: '#F2F7F4',
      scrollbarTrack: '#121815',
      scrollbarThumb: '#2D3C34',
      scrollbarThumbHover: '#3E5248',
      tintHue: 152,
      tintSat: 0.14
    }
  };

  const PALETTE_ORDER = ['obsidian', 'dusk', 'slate', 'oled', 'sage'];

  const DEFAULT_SETTINGS = {
    enabled: true,
    palette: 'obsidian',
    engine: 'dynamic', // 'dynamic' | 'filter'
    autoMode: 'always', // 'always' | 'system' | 'schedule'
    scheduleStart: '18:00',
    scheduleEnd: '06:30',
    brightness: 100, // 75..115
    contrast: 100,   // 85..120
    warmth: 6,       // 0..40 (subtle blue-light softening)
    imageDimming: 90, // 65..100
    brightenImageOnHover: true,
    detectNativeDark: true,
    /**
     * Per-domain overrides:
     * {
     *   [hostname]: {
     *     mode: 'auto' | 'force' | 'off',
     *     engine?: 'dynamic' | 'filter',
     *     palette?: string
     *   }
     * }
     */
    siteRules: {}
  };

  function getPalette(id) {
    return PALETTES[id] || PALETTES.obsidian;
  }

  function mergeSettings(raw) {
    const merged = Object.assign({}, DEFAULT_SETTINGS, raw || {});
    merged.siteRules = Object.assign({}, (raw && raw.siteRules) || {});
    if (!PALETTES[merged.palette]) {
      merged.palette = DEFAULT_SETTINGS.palette;
    }
    merged.brightness = clampNum(merged.brightness, 75, 115, 100);
    merged.contrast = clampNum(merged.contrast, 85, 120, 100);
    merged.warmth = clampNum(merged.warmth, 0, 40, 6);
    merged.imageDimming = clampNum(merged.imageDimming, 65, 100, 90);
    if (merged.engine !== 'dynamic' && merged.engine !== 'filter') {
      merged.engine = 'dynamic';
    }
    if (!['always', 'system', 'schedule'].includes(merged.autoMode)) {
      merged.autoMode = 'always';
    }
    return merged;
  }

  function clampNum(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function parseMinutes(hhmm, fallbackMinutes) {
    if (typeof hhmm !== 'string') return fallbackMinutes;
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
    if (!m) return fallbackMinutes;
    const h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    if (h < 0 || h > 23 || min < 0 || min > 59) return fallbackMinutes;
    return h * 60 + min;
  }

  /**
   * Evaluates whether Nocturne should be globally active right now
   * based on `enabled`, `autoMode`, system color scheme, and local time.
   */
  function isGloballyActiveNow(settings, options) {
    const cfg = mergeSettings(settings);
    if (!cfg.enabled) return false;
    if (cfg.autoMode === 'always') return true;

    const opts = options || {};
    if (cfg.autoMode === 'system') {
      if (typeof opts.prefersDark === 'boolean') return opts.prefersDark;
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        return window.matchMedia('(prefers-color-scheme: dark)').matches;
      }
      return true;
    }

    if (cfg.autoMode === 'schedule') {
      const now = opts.now instanceof Date ? opts.now : new Date();
      const current = now.getHours() * 60 + now.getMinutes();
      const start = parseMinutes(cfg.scheduleStart, 18 * 60);
      const end = parseMinutes(cfg.scheduleEnd, 6 * 60 + 30);
      if (start === end) return true;
      if (start < end) {
        return current >= start && current < end;
      }
      // Overnight schedule (e.g., 18:00 -> 06:30)
      return current >= start || current < end;
    }

    return true;
  }

  function getSiteRule(settings, hostname) {
    if (!hostname || !settings || !settings.siteRules) {
      return { mode: 'auto' };
    }
    const clean = String(hostname).toLowerCase();
    const rule = settings.siteRules[clean];
    if (!rule) return { mode: 'auto' };
    return Object.assign({ mode: 'auto' }, rule);
  }

  const exported = {
    PALETTES,
    PALETTE_ORDER,
    DEFAULT_SETTINGS,
    getPalette,
    mergeSettings,
    isGloballyActiveNow,
    getSiteRule,
    parseMinutes
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  root.NocturnePalettes = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
