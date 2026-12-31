/**
 * Nocturne — Smart Native Dark-Mode Page Detector
 * Inspects meta color-scheme, root/body backgrounds, and a viewport sample grid
 * to determine whether a website is already natively dark so Nocturne leaves
 * well-crafted dark themes completely untouched.
 */
(function initNocturnePageDetector(root) {
  'use strict';

  const Engine = root.NocturneColorEngine;

  function getComputedRgba(el, prop) {
    if (!el || el.nodeType !== 1) return null;
    try {
      const cs = window.getComputedStyle(el);
      return Engine.parseColor(cs.getPropertyValue(prop));
    } catch (_err) {
      return null;
    }
  }

  function hasStrictDarkColorSchemeMeta(doc) {
    const meta = doc.querySelector('meta[name="color-scheme"]');
    if (!meta) return false;
    const content = (meta.getAttribute('content') || '').trim().toLowerCase();
    // "dark" or "only dark" means the page is dark-only.
    // "light dark" means it supports both and may currently be light!
    return content === 'dark' || content === 'only dark';
  }

  function getRootEffectiveColorScheme(doc) {
    try {
      const cs = window.getComputedStyle(doc.documentElement);
      return (cs.colorScheme || '').trim().toLowerCase();
    } catch (_err) {
      return '';
    }
  }

  /**
   * Walks upward from `el` to find the first visible opaque/semi-opaque background color.
   * Returns null if transparent all the way to the viewport canvas.
   */
  function findEffectiveBackground(el) {
    let cur = el;
    let steps = 0;
    while (cur && cur.nodeType === 1 && steps < 18) {
      const tag = cur.tagName;
      // Skip media elements so dark photos/videos don't fool background detection
      if (tag === 'IMG' || tag === 'VIDEO' || tag === 'CANVAS' || tag === 'SVG' || tag === 'PICTURE') {
        cur = cur.parentElement;
        steps++;
        continue;
      }
      const bg = getComputedRgba(cur, 'background-color');
      if (bg && bg.a >= 0.45) {
        return bg;
      }
      cur = cur.parentElement;
      steps++;
    }
    return null;
  }

  function isLikelyHeaderOrNav(el) {
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 5) {
      const tag = cur.tagName;
      if (tag === 'HEADER' || tag === 'NAV') return true;
      const role = cur.getAttribute && cur.getAttribute('role');
      if (role === 'banner' || role === 'navigation') return true;
      cur = cur.parentElement;
      depth++;
    }
    return false;
  }

  /**
   * Runs synchronous native-dark analysis on the document.
   * Assumes Nocturne stylesheets are NOT currently applied (caller pauses them synchronously).
   */
  function detect(doc) {
    const targetDoc = doc || document;
    const html = targetDoc.documentElement;
    const body = targetDoc.body;

    if (!html || !body) {
      return { isNativeDark: false, avgLuminance: 1, reason: 'incomplete-dom' };
    }

    const colorScheme = getRootEffectiveColorScheme(targetDoc);
    const metaDarkOnly = hasStrictDarkColorSchemeMeta(targetDoc);

    // 1. Collect luminance samples across root, body, primary containers, and a viewport grid
    const bgLuminances = [];
    const htmlBg = getComputedRgba(html, 'background-color');
    const bodyBg = getComputedRgba(body, 'background-color');

    if (bodyBg && bodyBg.a >= 0.45) {
      bgLuminances.push(Engine.relativeLuminance(bodyBg.r, bodyBg.g, bodyBg.b));
    } else if (htmlBg && htmlBg.a >= 0.45) {
      bgLuminances.push(Engine.relativeLuminance(htmlBg.r, htmlBg.g, htmlBg.b));
    }

    // Main semantic content wrappers (handles SPAs where body is transparent and #root/#app is dark)
    const containerSelectors = ['main', '[role="main"]', '#app', '#root', '#__next', 'article'];
    for (let i = 0; i < containerSelectors.length; i++) {
      const node = targetDoc.querySelector(containerSelectors[i]);
      if (!node) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width < 200 || rect.height < 120) continue;
      const bg = getComputedRgba(node, 'background-color');
      if (bg && bg.a >= 0.45) {
        bgLuminances.push(Engine.relativeLuminance(bg.r, bg.g, bg.b));
      }
    }

    // 3x3 viewport sampling (biased below top navbars: y = 26%, 54%, 80%)
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const xs = [0.18, 0.5, 0.82];
    const ys = [0.26, 0.54, 0.8];

    if (typeof targetDoc.elementFromPoint === 'function' && vw > 100 && vh > 100) {
      for (let yi = 0; yi < ys.length; yi++) {
        for (let xi = 0; xi < xs.length; xi++) {
          const hit = targetDoc.elementFromPoint(Math.round(vw * xs[xi]), Math.round(vh * ys[yi]));
          if (!hit || isLikelyHeaderOrNav(hit)) continue;
          const effBg = findEffectiveBackground(hit);
          if (effBg) {
            bgLuminances.push(Engine.relativeLuminance(effBg.r, effBg.g, effBg.b));
          } else {
            // Transparent all the way to browser canvas:
            // dark ONLY if root explicitly declares dark-only color-scheme
            const browserCanvasLum =
              colorScheme === 'dark' || colorScheme === 'only dark' || metaDarkOnly ? 0.02 : 1.0;
            bgLuminances.push(browserCanvasLum);
          }
        }
      }
    }

    // If no opaque samples found at all, rely on browser default canvas
    if (bgLuminances.length === 0) {
      if (colorScheme === 'dark' || colorScheme === 'only dark' || metaDarkOnly) {
        return { isNativeDark: true, avgLuminance: 0.02, reason: 'color-scheme-dark' };
      }
      return { isNativeDark: false, avgLuminance: 1.0, reason: 'default-white-canvas' };
    }

    // Use median luminance so a single dark widget or hero banner doesn't skew a white page
    bgLuminances.sort((a, b) => a - b);
    const mid = Math.floor(bgLuminances.length / 2);
    const medianLum =
      bgLuminances.length % 2 === 1
        ? bgLuminances[mid]
        : (bgLuminances[mid - 1] + bgLuminances[mid]) / 2;

    // Also inspect primary text luminance as confirmation
    const bodyText = getComputedRgba(body, 'color') || getComputedRgba(html, 'color');
    const textLum = bodyText ? Engine.relativeLuminance(bodyText.r, bodyText.g, bodyText.b) : 0.05;

    // Dark page: median background luminance < 0.22 AND either text is light or strict dark scheme
    if (medianLum < 0.22) {
      if (textLum > medianLum + 0.12 || metaDarkOnly || colorScheme === 'dark') {
        return {
          isNativeDark: true,
          avgLuminance: Number(medianLum.toFixed(3)),
          reason: 'dark-canvas-detected'
        };
      }
      // Very dark canvas even if text color wasn't set on body directly (e.g. set on child spans)
      if (medianLum < 0.12) {
        return {
          isNativeDark: true,
          avgLuminance: Number(medianLum.toFixed(3)),
          reason: 'deep-dark-surface'
        };
      }
    }

    return {
      isNativeDark: false,
      avgLuminance: Number(medianLum.toFixed(3)),
      reason: 'light-canvas-detected'
    };
  }

  const exported = { detect };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  root.NocturnePageDetector = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
