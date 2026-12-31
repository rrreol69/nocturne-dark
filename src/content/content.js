/**
 * Nocturne — Content Script Orchestrator
 * Coordinates stylesheet rewriting, cross-origin CSS fetching via service worker,
 * inline style & computed-style fallback patching, SVG icon lifting, Shadow DOM
 * traversal, SPA mutation tracking, and live settings updates.
 */
(function initNocturneContent(root) {
  'use strict';

  const Palettes = root.NocturnePalettes;
  const Engine = root.NocturneColorEngine;
  const Shield = root.NocturneEarlyShield;
  const Detector = root.NocturnePageDetector;

  if (!Palettes || !Engine || !Detector) return;

  const IS_EXTENSION_ENV =
    typeof chrome !== 'undefined' && !!(chrome.storage && chrome.runtime && chrome.runtime.id);

  const BASE_STYLE_ID = 'nocturne-base-style';
  const FILTER_STYLE_ID = 'nocturne-filter-style';
  const SHEET_CLASS = 'nocturne-rewritten-sheet';
  const HOSTNAME = (window.location && window.location.hostname
    ? window.location.hostname
    : 'local-preview'
  ).toLowerCase();

  const state = {
    settings: Palettes.mergeSettings(Palettes.DEFAULT_SETTINGS),
    status: 'initializing', // 'active' | 'skipped-dark' | 'paused-site' | 'disabled'
    detection: { isNativeDark: false, avgLuminance: 1, reason: 'pending' },
    appliedKey: '',
    isApplying: false,
    isMutating: false,
    observer: null,
    rootThemeObserver: null,
    rescanTimer: null,
    recheckTimer: null,
    sheetMap: new Map(), // sourceNode -> { styleEl, cssCacheKey, rawCss }
    fetchedCssCache: new Map(), // href -> cssText
    originalInlineStyles: new WeakMap(), // el -> { styleAttr, hadStyle, bgcolor, text }
    touchedInlineElements: new Set(),
    touchedAttrElements: new Set(),
    shadowRoots: new Set(),
    prefersDarkMedia: null
  };

  /* --------------------------------------------------------------------------
   * Settings & Storage Helpers
   * ------------------------------------------------------------------------ */

  function loadSettings() {
    if (!IS_EXTENSION_ENV) {
      return Promise.resolve(Palettes.mergeSettings(state.settings));
    }
    return new Promise((resolve) => {
      try {
        chrome.storage.sync.get(null, (syncData) => {
          if (chrome.runtime.lastError) {
            chrome.storage.local.get(null, (localData) => {
              resolve(Palettes.mergeSettings(localData));
            });
            return;
          }
          resolve(Palettes.mergeSettings(syncData));
        });
      } catch (_err) {
        resolve(Palettes.mergeSettings(Palettes.DEFAULT_SETTINGS));
      }
    });
  }

  function fetchCrossOriginCss(url) {
    if (!url || !/^https?:\/\//i.test(url)) return Promise.resolve('');
    if (state.fetchedCssCache.has(url)) {
      return Promise.resolve(state.fetchedCssCache.get(url));
    }
    if (!IS_EXTENSION_ENV) {
      return fetch(url)
        .then((r) => (r.ok ? r.text() : ''))
        .then((text) => {
          state.fetchedCssCache.set(url, text);
          return text;
        })
        .catch(() => '');
    }
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: 'FETCH_CSS', url }, (response) => {
          if (chrome.runtime.lastError || !response || !response.ok) {
            state.fetchedCssCache.set(url, '');
            resolve('');
            return;
          }
          const text = response.css || '';
          state.fetchedCssCache.set(url, text);
          resolve(text);
        });
      } catch (_err) {
        resolve('');
      }
    });
  }

  function notifyStatusToBackground() {
    if (!IS_EXTENSION_ENV || window.top !== window) return;
    try {
      chrome.runtime.sendMessage({
        type: 'TAB_STATUS_UPDATE',
        payload: getPublicStatus()
      });
    } catch (_err) {
      // Background worker might be cycling — safe to ignore
    }
  }

  function getEffectiveConfig() {
    const cfg = state.settings;
    const siteRule = Palettes.getSiteRule(cfg, HOSTNAME);
    const paletteId = siteRule.palette || cfg.palette;
    const engine = siteRule.engine || cfg.engine;
    const palette = Palettes.getPalette(paletteId);
    return {
      cfg,
      siteRule,
      palette,
      engine,
      adj: {
        brightness: cfg.brightness,
        contrast: cfg.contrast,
        warmth: cfg.warmth
      }
    };
  }

  function getPublicStatus() {
    const { siteRule, palette, engine } = getEffectiveConfig();
    return {
      hostname: HOSTNAME,
      status: state.status,
      isNativeDark: state.detection.isNativeDark,
      avgLuminance: state.detection.avgLuminance,
      detectionReason: state.detection.reason,
      siteMode: siteRule.mode,
      engine: engine,
      palette: palette.id,
      supported: true
    };
  }

  /* --------------------------------------------------------------------------
   * Clean Teardown (restores page 100% faithfully)
   * ------------------------------------------------------------------------ */

  function teardown(options) {
    const keepShield = !!(options && options.keepShield);
    state.isMutating = true;
    try {
      stopDomObserver();
      if (!keepShield && Shield) {
        Shield.removeShield();
      }

      // Remove base & filter stylesheets
      removeById(document, BASE_STYLE_ID);
      removeById(document, FILTER_STYLE_ID);

      // Remove all rewritten sheets
      state.sheetMap.forEach((entry) => {
        if (entry.styleEl && entry.styleEl.parentNode) {
          entry.styleEl.parentNode.removeChild(entry.styleEl);
        }
      });
      state.sheetMap.clear();

      // Clean any stray Nocturne styles in main doc & shadow roots
      document.querySelectorAll(`style.${SHEET_CLASS}, style[data-nocturne="shadow-base"]`).forEach((el) => {
        if (el.parentNode) el.parentNode.removeChild(el);
      });
      state.shadowRoots.forEach((sr) => {
        try {
          sr.querySelectorAll(`style[data-nocturne]`).forEach((el) => el.remove());
        } catch (_err) {}
      });
      state.shadowRoots.clear();

      // Restore original inline styles & legacy attributes
      state.touchedInlineElements.forEach((el) => {
        const saved = state.originalInlineStyles.get(el);
        if (!saved) return;
        if (saved.hadStyle) {
          el.setAttribute('style', saved.styleAttr);
        } else {
          el.removeAttribute('style');
        }
        if (saved.bgcolor !== null) el.setAttribute('bgcolor', saved.bgcolor);
        if (saved.text !== null) el.setAttribute('text', saved.text);
        el.removeAttribute('data-nocturne-inline');
      });
      state.touchedInlineElements.clear();

      // Remove computed fallback markers
      state.touchedAttrElements.forEach((el) => {
        el.removeAttribute('data-nocturne-bg');
        el.removeAttribute('data-nocturne-text');
        el.removeAttribute('data-nocturne-border');
        el.removeAttribute('data-nocturne-svg');
        el.removeAttribute('data-nocturne-svg-stroke');
      });
      state.touchedAttrElements.clear();

      state.appliedKey = '';
    } finally {
      state.isMutating = false;
    }
  }

  function removeById(rootNode, id) {
    const el = rootNode.getElementById ? rootNode.getElementById(id) : rootNode.querySelector(`#${id}`);
    if (el && el.parentNode) {
      el.parentNode.removeChild(el);
    }
  }

  /* --------------------------------------------------------------------------
   * Native Dark Detection (Zero-Flicker Synchronous Measurement)
   * ------------------------------------------------------------------------ */

  function measureNativeDarkness() {
    // Pause our own styles synchronously within one JS frame (never paints mid-frame)
    const pausedSheets = [];
    const disableEl = (el) => {
      if (el && el.sheet && !el.sheet.disabled) {
        el.sheet.disabled = true;
        pausedSheets.push(el.sheet);
      }
    };

    const shieldEl = Shield ? document.getElementById(Shield.SHIELD_ID) : null;
    disableEl(shieldEl);
    disableEl(document.getElementById(BASE_STYLE_ID));
    disableEl(document.getElementById(FILTER_STYLE_ID));
    state.sheetMap.forEach((entry) => disableEl(entry.styleEl));

    let result;
    try {
      result = Detector.detect(document);
    } finally {
      for (let i = 0; i < pausedSheets.length; i++) {
        pausedSheets[i].disabled = false;
      }
    }
    state.detection = result;
    return result;
  }

  /* --------------------------------------------------------------------------
   * Stylesheet Extraction & Rewriting
   * ------------------------------------------------------------------------ */

  function extractCssFromAccessibleSheet(cssSheet, depth) {
    if (!cssSheet || depth > 4) return null;
    try {
      const rules = cssSheet.cssRules;
      if (!rules) return null;
      const chunks = [];
      for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        if (rule.type === 3 && rule.styleSheet) {
          // CSSImportRule
          const imported = extractCssFromAccessibleSheet(rule.styleSheet, depth + 1);
          if (imported) chunks.push(imported);
        } else {
          chunks.push(rule.cssText);
        }
      }
      return chunks.join('\n');
    } catch (_securityErr) {
      return null; // Cross-origin stylesheet -> will fetch via background worker
    }
  }

  function insertRewrittenStyleAfter(sourceNode, styleEl) {
    if (sourceNode.parentNode) {
      sourceNode.parentNode.insertBefore(styleEl, sourceNode.nextSibling);
    } else {
      (document.head || document.documentElement).appendChild(styleEl);
    }
  }

  function processStyleNode(node, palette, adj, configKey) {
    if (!node || node.hasAttribute('data-nocturne')) return;
    if (node.tagName === 'LINK') {
      const rel = (node.getAttribute('rel') || '').toLowerCase();
      if (!rel.split(/\s+/).includes('stylesheet')) return;
      if (node.disabled) return;
      const media = (node.getAttribute('media') || '').toLowerCase();
      if (media === 'print') return;
    }

    const existing = state.sheetMap.get(node);
    const applyRewritten = (rawCss) => {
      if (state.status !== 'active') return;
      const { engine } = getEffectiveConfig();
      if (engine !== 'dynamic') return;
      if (!rawCss || !rawCss.trim()) return;

      const cacheKey = `${configKey}::${rawCss.length}::${fastHash(rawCss)}`;
      if (existing && existing.cssCacheKey === cacheKey && existing.styleEl && existing.styleEl.isConnected) {
        return;
      }

      const rewritten = Engine.rewriteCssText(rawCss, palette, adj);
      if (!rewritten) {
        if (existing && existing.styleEl) existing.styleEl.textContent = '';
        return;
      }

      state.isMutating = true;
      try {
        let styleEl = existing && existing.styleEl;
        if (!styleEl || !styleEl.isConnected) {
          styleEl = document.createElement('style');
          styleEl.className = SHEET_CLASS;
          styleEl.setAttribute('data-nocturne', 'sheet');
          insertRewrittenStyleAfter(node, styleEl);
        }
        styleEl.textContent = rewritten;
        state.sheetMap.set(node, { styleEl, cssCacheKey: cacheKey, rawCss });
      } finally {
        state.isMutating = false;
      }
    };

    if (node.tagName === 'STYLE') {
      const accessible = node.sheet ? extractCssFromAccessibleSheet(node.sheet, 0) : null;
      const raw = accessible || node.textContent || '';
      applyRewritten(raw);
      return;
    }

    if (node.tagName === 'LINK') {
      const accessible = node.sheet ? extractCssFromAccessibleSheet(node.sheet, 0) : null;
      if (accessible !== null) {
        applyRewritten(accessible);
      } else if (node.href) {
        fetchCrossOriginCss(node.href).then((fetched) => {
          if (fetched) applyRewritten(fetched);
        });
      }
    }
  }

  function processAllStylesheets(rootNode, palette, adj, configKey) {
    const styleNodes = rootNode.querySelectorAll('style:not([data-nocturne]), link[rel~="stylesheet"]');
    for (let i = 0; i < styleNodes.length; i++) {
      processStyleNode(styleNodes[i], palette, adj, configKey);
    }
  }

  function fastHash(str) {
    let h = 2166136261;
    const step = str.length > 8000 ? Math.floor(str.length / 2000) : 1;
    for (let i = 0; i < str.length; i += step) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  /* --------------------------------------------------------------------------
   * Inline Style, Legacy Attributes, Computed Fallback & Shadow DOM Pass
   * ------------------------------------------------------------------------ */

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'LINK', 'META', 'TITLE', 'NOSCRIPT', 'HEAD', 'BR', 'WBR', 'TEMPLATE'
  ]);

  const MEDIA_TAGS = new Set(['IMG', 'VIDEO', 'AUDIO', 'PICTURE', 'CANVAS', 'IFRAME', 'EMBED', 'OBJECT']);

  function saveOriginalInline(el) {
    if (!state.originalInlineStyles.has(el)) {
      state.originalInlineStyles.set(el, {
        hadStyle: el.hasAttribute('style'),
        styleAttr: el.getAttribute('style') || '',
        bgcolor: el.getAttribute('bgcolor'),
        text: el.getAttribute('text')
      });
    }
    state.touchedInlineElements.add(el);
  }

  function processInlineStyles(el, palette, adj) {
    const hasInline = el.hasAttribute('style');
    const bgcolor = el.getAttribute('bgcolor');
    const textAttr = el.getAttribute('text');

    if (!hasInline && !bgcolor && !textAttr) return;

    // Always transform from the ORIGINAL inline style so live palette/slider changes
    // never double-transform an already-darkened color!
    let originalStyle = '';
    if (state.originalInlineStyles.has(el)) {
      originalStyle = state.originalInlineStyles.get(el).styleAttr;
    } else {
      originalStyle = el.getAttribute('style') || '';
    }

    let nextBg = null;
    let nextText = null;
    let rewrittenStyle = null;
    let changed = false;

    if (bgcolor) {
      const parsed = Engine.parseColor(bgcolor);
      if (parsed && parsed.a > 0.01) {
        const mapped = Engine.transformBackgroundColor(parsed, palette, adj);
        nextBg = Engine.formatColor(mapped);
        changed = true;
      }
    }

    if (textAttr) {
      const parsed = Engine.parseColor(textAttr);
      if (parsed && parsed.a > 0.01) {
        const mapped = Engine.transformTextColor(parsed, palette, adj);
        nextText = Engine.formatColor(mapped);
        changed = true;
      }
    }

    if (originalStyle && /(?:color|background|border|shadow|fill|stroke|outline)/i.test(originalStyle)) {
      const decls = originalStyle.split(';');
      const rebuilt = [];
      for (let i = 0; i < decls.length; i++) {
        const rawDecl = decls[i].trim();
        if (!rawDecl) continue;
        const idx = rawDecl.indexOf(':');
        if (idx <= 0) {
          rebuilt.push(rawDecl);
          continue;
        }
        const prop = rawDecl.slice(0, idx).trim();
        const val = rawDecl.slice(idx + 1).trim();
        const transformed = Engine.transformDeclaration(prop, val, palette, adj);
        if (transformed) {
          rebuilt.push(transformed.replace(/;$/, ''));
          changed = true;
        } else {
          rebuilt.push(rawDecl);
        }
      }
      rewrittenStyle = rebuilt.join('; ');
    }

    if (!changed) return;

    saveOriginalInline(el);
    if (rewrittenStyle !== null) {
      el.setAttribute('style', rewrittenStyle);
    }
    if (nextBg) {
      el.style.setProperty('background-color', nextBg, 'important');
    }
    if (nextText) {
      el.style.setProperty('color', nextText, 'important');
    }
    el.setAttribute('data-nocturne-inline', '1');
  }

  function processComputedSafetyFallback(el) {
    if (MEDIA_TAGS.has(el.tagName)) return;
    let cs;
    try {
      cs = window.getComputedStyle(el);
    } catch (_err) {
      return;
    }

    // 1. Check inline SVGs with very dark monochrome fills/strokes so icons don't disappear!
    if (el.tagName === 'svg' || el.namespaceURI === 'http://www.w3.org/2000/svg') {
      const fill = Engine.parseColor(cs.fill);
      if (fill && fill.a >= 0.45) {
        const lum = Engine.relativeLuminance(fill.r, fill.g, fill.b);
        const { chroma } = Engine.rgbToHsl(fill.r, fill.g, fill.b);
        if (lum < 0.09 && chroma < 0.14) {
          el.setAttribute('data-nocturne-svg', 'lift');
          state.touchedAttrElements.add(el);
        }
      }
      const stroke = Engine.parseColor(cs.stroke);
      if (stroke && stroke.a >= 0.45) {
        const lum = Engine.relativeLuminance(stroke.r, stroke.g, stroke.b);
        const { chroma } = Engine.rgbToHsl(stroke.r, stroke.g, stroke.b);
        if (lum < 0.09 && chroma < 0.14) {
          el.setAttribute('data-nocturne-svg-stroke', 'lift');
          state.touchedAttrElements.add(el);
        }
      }
      return;
    }

    // 2. Catch stubborn bright neutral backgrounds (e.g., adoptedStyleSheets, CSS variables)
    const bg = Engine.parseColor(cs.backgroundColor);
    if (bg && bg.a >= 0.65) {
      const lum = Engine.relativeLuminance(bg.r, bg.g, bg.b);
      const { chroma, l } = Engine.rgbToHsl(bg.r, bg.g, bg.b);
      if (lum > 0.62 && chroma < 0.08) {
        const tier = l >= 0.97 ? 'base' : (l >= 0.90 ? 'surface' : 'elevated');
        el.setAttribute('data-nocturne-bg', tier);
        state.touchedAttrElements.add(el);
      }
    }

    // 3. Catch stubborn very dark text on darkened backgrounds
    const fg = Engine.parseColor(cs.color);
    if (fg && fg.a >= 0.5) {
      const fgLum = Engine.relativeLuminance(fg.r, fg.g, fg.b);
      const { chroma } = Engine.rgbToHsl(fg.r, fg.g, fg.b);
      if (fgLum < 0.12 && chroma < 0.16) {
        // Only patch if the element does not sit on an intentionally bright background
        const stillBrightBg =
          bg && bg.a >= 0.65 && Engine.relativeLuminance(bg.r, bg.g, bg.b) > 0.45 && !el.hasAttribute('data-nocturne-bg');
        if (!stillBrightBg) {
          el.setAttribute('data-nocturne-text', 'primary');
          state.touchedAttrElements.add(el);
        }
      }
    }
  }

  function processShadowRoot(sr, palette, adj, configKey, baseCss) {
    if (!sr) return;
    state.shadowRoots.add(sr);
    let baseEl = sr.querySelector('style[data-nocturne="shadow-base"]');
    if (!baseEl) {
      baseEl = document.createElement('style');
      baseEl.setAttribute('data-nocturne', 'shadow-base');
      sr.appendChild(baseEl);
    }
    baseEl.textContent = baseCss;
    processAllStylesheets(sr, palette, adj, configKey);
    scanDomSubtree(sr, palette, adj, configKey, baseCss, 250);
  }

  function scanDomSubtree(rootNode, palette, adj, configKey, baseCss, maxNodes) {
    if (!rootNode) return;
    const limit = maxNodes || 2500;
    let count = 0;

    state.isMutating = true;
    try {
      const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_ELEMENT);
      let node = rootNode.nodeType === 1 ? rootNode : walker.nextNode();
      while (node && count < limit) {
        if (!SKIP_TAGS.has(node.tagName)) {
          processInlineStyles(node, palette, adj);
          processComputedSafetyFallback(node);
          if (node.shadowRoot) {
            processShadowRoot(node.shadowRoot, palette, adj, configKey, baseCss);
          }
          count++;
        }
        node = walker.nextNode();
      }
    } finally {
      state.isMutating = false;
    }
  }

  /* --------------------------------------------------------------------------
   * Main Apply / Update Cycle
   * ------------------------------------------------------------------------ */

  function applyCurrentMode(forceRedetect) {
    if (state.isApplying) return;
    state.isApplying = true;

    try {
      const { cfg, siteRule, palette, engine, adj } = getEffectiveConfig();
      const globalActive = Palettes.isGloballyActiveNow(cfg);

      if (!globalActive) {
        state.status = 'disabled';
        teardown();
        if (Shield) Shield.writeHint('disabled', palette.bgBase);
        notifyStatusToBackground();
        return;
      }

      if (siteRule.mode === 'off') {
        state.status = 'paused-site';
        teardown();
        if (Shield) Shield.writeHint('paused-site', palette.bgBase);
        notifyStatusToBackground();
        return;
      }

      // Run native dark detection when mode is 'auto' and detection is enabled
      if (siteRule.mode === 'auto' && cfg.detectNativeDark) {
        if (forceRedetect || state.detection.reason === 'pending') {
          measureNativeDarkness();
        }
        if (state.detection.isNativeDark) {
          state.status = 'skipped-dark';
          teardown();
          if (Shield) Shield.writeHint('skipped-dark', palette.bgBase);
          notifyStatusToBackground();
          return;
        }
      }

      // Active!
      state.status = 'active';
      const configKey = [
        engine,
        palette.id,
        cfg.brightness,
        cfg.contrast,
        cfg.warmth,
        cfg.imageDimming,
        cfg.brightenImageOnHover ? '1' : '0'
      ].join('|');

      if (Shield) {
        Shield.writeHint('active', palette.bgBase);
      }

      if (engine === 'filter') {
        applyFilterEngine(palette, cfg, configKey);
      } else {
        applyDynamicEngine(palette, cfg, adj, configKey);
      }

      // Safe to drop early shield now that full dark styles are mounted
      if (Shield) Shield.removeShield();

      state.appliedKey = configKey;
      notifyStatusToBackground();
    } finally {
      state.isApplying = false;
    }
  }

  function applyFilterEngine(palette, cfg, configKey) {
    // Clean dynamic artifacts if switching from dynamic -> filter
    if (state.appliedKey && !state.appliedKey.startsWith('filter|')) {
      teardown({ keepShield: true });
    }
    state.isMutating = true;
    try {
      let styleEl = document.getElementById(FILTER_STYLE_ID);
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = FILTER_STYLE_ID;
        styleEl.setAttribute('data-nocturne', 'filter');
        (document.head || document.documentElement).appendChild(styleEl);
      }
      styleEl.textContent = Engine.buildFilterStylesheet(palette, cfg);
    } finally {
      state.isMutating = false;
    }
  }

  function applyDynamicEngine(palette, cfg, adj, configKey) {
    // Clean filter style if switching from filter -> dynamic
    removeById(document, FILTER_STYLE_ID);

    const baseCss = Engine.buildBaseStylesheet(palette, cfg);

    state.isMutating = true;
    try {
      let baseEl = document.getElementById(BASE_STYLE_ID);
      if (!baseEl) {
        baseEl = document.createElement('style');
        baseEl.id = BASE_STYLE_ID;
        baseEl.setAttribute('data-nocturne', 'base');
        const target = document.head || document.documentElement;
        if (target.firstChild) {
          target.insertBefore(baseEl, target.firstChild);
        } else {
          target.appendChild(baseEl);
        }
      }
      baseEl.textContent = baseCss;
    } finally {
      state.isMutating = false;
    }

    // Rewrite all page stylesheets
    processAllStylesheets(document, palette, adj, configKey);

    // Clear previous fallback markers before fresh scan when theme changed
    if (state.appliedKey && state.appliedKey !== configKey) {
      state.touchedAttrElements.forEach((el) => {
        el.removeAttribute('data-nocturne-bg');
        el.removeAttribute('data-nocturne-text');
        el.removeAttribute('data-nocturne-svg');
        el.removeAttribute('data-nocturne-svg-stroke');
      });
      state.touchedAttrElements.clear();
    }

    if (document.body) {
      scanDomSubtree(document.body, palette, adj, configKey, baseCss, 3000);
    }

    startDomObserver(baseCss);
  }

  /* --------------------------------------------------------------------------
   * SPA & Dynamic DOM Mutation Observers
   * ------------------------------------------------------------------------ */

  function startDomObserver(baseCss) {
    if (state.observer) return;
    if (typeof MutationObserver === 'undefined' || !document.documentElement) return;

    const pendingNodes = new Set();
    let pendingStylesheetScan = false;

    const flush = () => {
      state.rescanTimer = null;
      if (state.status !== 'active') return;
      const { cfg, palette, engine, adj } = getEffectiveConfig();
      if (engine !== 'dynamic') return;
      const configKey = state.appliedKey;
      const currentBaseCss = Engine.buildBaseStylesheet(palette, cfg);

      if (pendingStylesheetScan) {
        pendingStylesheetScan = false;
        processAllStylesheets(document, palette, adj, configKey);
      }

      if (pendingNodes.size > 0) {
        const batch = Array.from(pendingNodes);
        pendingNodes.clear();
        for (let i = 0; i < batch.length; i++) {
          const n = batch[i];
          if (n && n.isConnected) {
            scanDomSubtree(n, palette, adj, configKey, currentBaseCss, 350);
          }
        }
      }
    };

    state.observer = new MutationObserver((mutations) => {
      if (state.isMutating || state.status !== 'active') return;

      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type === 'childList') {
          for (let j = 0; j < m.addedNodes.length; j++) {
            const added = m.addedNodes[j];
            if (added.nodeType !== 1) continue;
            if (added.hasAttribute && added.hasAttribute('data-nocturne')) continue;
            if (added.tagName === 'STYLE' || added.tagName === 'LINK') {
              pendingStylesheetScan = true;
            } else {
              pendingNodes.add(added);
            }
          }
        } else if (m.type === 'attributes' && m.attributeName === 'style') {
          if (m.target && m.target.nodeType === 1 && !m.target.hasAttribute('data-nocturne')) {
            pendingNodes.add(m.target);
          }
        } else if (m.type === 'characterData' && m.target.parentNode && m.target.parentNode.tagName === 'STYLE') {
          if (!m.target.parentNode.hasAttribute('data-nocturne')) {
            pendingStylesheetScan = true;
          }
        }
      }

      if ((pendingStylesheetScan || pendingNodes.size > 0) && !state.rescanTimer) {
        state.rescanTimer = setTimeout(flush, 90);
      }
    });

    state.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style'],
      characterData: true
    });
  }

  function stopDomObserver() {
    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }
    if (state.rescanTimer) {
      clearTimeout(state.rescanTimer);
      state.rescanTimer = null;
    }
  }

  /**
   * Watches html/body theme class & data-theme changes so if a user clicks a
   * website's own built-in dark mode switch, Nocturne notices and steps aside!
   */
  function startRootThemeObserver() {
    if (state.rootThemeObserver || typeof MutationObserver === 'undefined') return;
    const scheduleRecheck = () => {
      if (state.isMutating) return;
      const { cfg, siteRule } = getEffectiveConfig();
      if (siteRule.mode !== 'auto' || !cfg.detectNativeDark) return;
      if (state.recheckTimer) clearTimeout(state.recheckTimer);
      state.recheckTimer = setTimeout(() => {
        state.recheckTimer = null;
        applyCurrentMode(true);
      }, 220);
    };

    state.rootThemeObserver = new MutationObserver(scheduleRecheck);
    const opts = {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'data-color-mode', 'data-bs-theme', 'data-mode', 'theme']
    };
    if (document.documentElement) state.rootThemeObserver.observe(document.documentElement, opts);
    if (document.body) state.rootThemeObserver.observe(document.body, opts);
  }

  /* --------------------------------------------------------------------------
   * Extension Messaging & Lifecycle Bootstrap
   * ------------------------------------------------------------------------ */

  function setupListeners() {
    // Watch OS prefers-color-scheme changes when autoMode === 'system'
    if (typeof window.matchMedia === 'function') {
      state.prefersDarkMedia = window.matchMedia('(prefers-color-scheme: dark)');
      const onSchemeChange = () => {
        if (state.settings.autoMode === 'system') {
          applyCurrentMode(false);
        }
      };
      if (state.prefersDarkMedia.addEventListener) {
        state.prefersDarkMedia.addEventListener('change', onSchemeChange);
      }
    }

    if (!IS_EXTENSION_ENV) return;

    // Live react to storage updates across tabs
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync' && areaName !== 'local') return;
      loadSettings().then((nextSettings) => {
        const prevDetect = state.settings.detectNativeDark;
        state.settings = nextSettings;
        applyCurrentMode(prevDetect !== nextSettings.detectNativeDark);
      });
    });

    // Direct messages from popup or service worker
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || !msg.type) return;

      if (msg.type === 'GET_TAB_STATUS') {
        sendResponse(getPublicStatus());
        return false;
      }

      if (msg.type === 'PREVIEW_SETTINGS' && msg.settings) {
        state.settings = Palettes.mergeSettings(msg.settings);
        applyCurrentMode(false);
        sendResponse(getPublicStatus());
        return false;
      }

      if (msg.type === 'SCHEDULE_TICK') {
        if (state.settings.autoMode === 'schedule') {
          applyCurrentMode(false);
        }
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === 'REDETECT_PAGE') {
        applyCurrentMode(true);
        sendResponse(getPublicStatus());
        return false;
      }
    });
  }

  function bootstrap() {
    setupListeners();

    loadSettings().then((settings) => {
      state.settings = settings;
      const runWhenReady = () => {
        applyCurrentMode(true);
        startRootThemeObserver();
        // Catch late-loaded stylesheets after window.load
        window.addEventListener(
          'load',
          () => {
            if (state.status === 'active') {
              const { palette, engine, adj } = getEffectiveConfig();
              if (engine === 'dynamic') {
                processAllStylesheets(document, palette, adj, state.appliedKey);
              }
            } else if (state.status === 'skipped-dark') {
              // Re-verify once async SPA CSS finishes loading
              applyCurrentMode(true);
            }
          },
          { once: true }
        );
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', runWhenReady, { once: true });
      } else {
        runWhenReady();
      }
    });
  }

  // Expose controller for live demo/test-bench inspection
  root.NocturneController = {
    getStatus: getPublicStatus,
    applySettings(newSettings) {
      state.settings = Palettes.mergeSettings(newSettings);
      applyCurrentMode(false);
      return getPublicStatus();
    },
    redetect() {
      applyCurrentMode(true);
      return getPublicStatus();
    },
    teardown
  };

  // Auto-start in extension environment (in standalone demo page, demo script drives it or auto-starts)
  if (IS_EXTENSION_ENV || !root.__NOCTURNE_MANUAL_INIT__) {
    bootstrap();
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
