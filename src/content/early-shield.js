/**
 * Nocturne — Early Anti-Flash Shield (runs at document_start)
 * Prevents the bright white flash on initial page navigation before async storage
 * and full stylesheet analysis complete, while stepping aside immediately on
 * pages previously detected as natively dark or excluded.
 */
(function initNocturneEarlyShield(root) {
  'use strict';

  const SHIELD_ID = 'nocturne-early-shield';
  const HINT_KEY = '__nocturne_origin_hint_v1__';

  function readHint() {
    try {
      const raw = sessionStorage.getItem(HINT_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_err) {
      return null;
    }
  }

  function writeHint(status, bgBase) {
    try {
      sessionStorage.setItem(
        HINT_KEY,
        JSON.stringify({
          status: status,
          bgBase: bgBase || '#121316',
          ts: Date.now()
        })
      );
    } catch (_err) {
      // Sandboxed iframe or disabled storage — safely ignore
    }
  }

  function removeShield() {
    const existing = document.getElementById(SHIELD_ID);
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
  }

  function injectShield(bgColor) {
    if (!document.documentElement) return;
    if (document.getElementById(SHIELD_ID)) return;
    const style = document.createElement('style');
    style.id = SHIELD_ID;
    style.setAttribute('data-nocturne', 'shield');
    style.textContent = `
html {
  background-color: ${bgColor} !important;
  color-scheme: dark !important;
}
body {
  background-color: ${bgColor} !important;
}
`;
    (document.head || document.documentElement).appendChild(style);
  }

  // Only shield HTML documents (skip XML feeds, raw SVG documents, etc.)
  const isHtmlDoc =
    document.contentType === 'text/html' ||
    document.contentType === 'application/xhtml+xml' ||
    !document.contentType;

  if (isHtmlDoc && typeof window !== 'undefined' && window.top === window) {
    const hint = readHint();
    const shouldSkipEarly =
      hint && (hint.status === 'skipped-dark' || hint.status === 'paused-site' || hint.status === 'disabled');
    if (!shouldSkipEarly) {
      const bg = (hint && hint.bgBase) || '#121316';
      injectShield(bg);
    }
  }

  root.NocturneEarlyShield = {
    SHIELD_ID,
    readHint,
    writeHint,
    injectShield,
    removeShield
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
