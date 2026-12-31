/**
 * Nocturne — Popup Control Panel Logic
 * Keeps active tab preview instantaneous while persisting cleanly to chrome.storage.sync.
 */
(function initNocturnePopup() {
  'use strict';

  const Palettes = window.NocturnePalettes;
  const IS_EXTENSION_ENV =
    typeof chrome !== 'undefined' && !!(chrome.storage && chrome.tabs && chrome.runtime && chrome.runtime.id);

  let settings = Palettes.mergeSettings(Palettes.DEFAULT_SETTINGS);
  let activeTab = null;
  let activeHost = null;
  let tabStatus = null;
  let saveTimer = null;

  const els = {
    app: document.getElementById('app'),
    masterToggle: document.getElementById('master-toggle'),
    powerLabel: document.getElementById('power-label'),
    globalStateText: document.getElementById('global-state-text'),
    statusDot: document.getElementById('status-dot'),
    siteHost: document.getElementById('site-host'),
    siteStatusDesc: document.getElementById('site-status-desc'),
    siteModes: document.getElementById('site-modes'),
    paletteGrid: document.getElementById('palette-grid'),
    paletteDesc: document.getElementById('palette-desc'),
    resetTuningBtn: document.getElementById('reset-tuning-btn'),
    brightness: document.getElementById('slider-brightness'),
    contrast: document.getElementById('slider-contrast'),
    warmth: document.getElementById('slider-warmth'),
    imageDimming: document.getElementById('slider-imageDimming'),
    valBrightness: document.getElementById('val-brightness'),
    valContrast: document.getElementById('val-contrast'),
    valWarmth: document.getElementById('val-warmth'),
    valImageDimming: document.getElementById('val-imageDimming'),
    hoverBright: document.getElementById('toggle-hover-bright'),
    detectDark: document.getElementById('toggle-detect-dark'),
    scheduleRow: document.getElementById('schedule-row'),
    scheduleStart: document.getElementById('schedule-start'),
    scheduleEnd: document.getElementById('schedule-end')
  };

  function loadSettings() {
    if (!IS_EXTENSION_ENV) return Promise.resolve(settings);
    return new Promise((resolve) => {
      chrome.storage.sync.get(null, (data) => {
        if (chrome.runtime.lastError) {
          chrome.storage.local.get(null, (local) => resolve(Palettes.mergeSettings(local)));
          return;
        }
        resolve(Palettes.mergeSettings(data));
      });
    });
  }

  function persistSettings(immediate) {
    // Send instant live preview to current tab right away
    pushLivePreview();

    if (!IS_EXTENSION_ENV) return;
    if (saveTimer) clearTimeout(saveTimer);
    const commit = () => {
      saveTimer = null;
      chrome.storage.sync.set(settings, () => {
        if (chrome.runtime.lastError) {
          chrome.storage.local.set(settings);
        }
      });
    };

    if (immediate) {
      commit();
    } else {
      saveTimer = setTimeout(commit, 160);
    }
  }

  function pushLivePreview() {
    if (!IS_EXTENSION_ENV || !activeTab || typeof activeTab.id !== 'number' || !activeHost) return;
    chrome.tabs.sendMessage(activeTab.id, { type: 'PREVIEW_SETTINGS', settings }, (resp) => {
      if (chrome.runtime.lastError) return;
      if (resp) {
        tabStatus = resp;
        renderSiteBanner();
      }
    });
  }

  function parseHost(url) {
    if (!url) return null;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.hostname.toLowerCase();
      }
      if (parsed.protocol === 'file:') {
        return 'local-file';
      }
      return null;
    } catch (_err) {
      return null;
    }
  }

  function queryActiveTab() {
    if (!IS_EXTENSION_ENV) {
      activeHost = 'demo.preview';
      tabStatus = {
        hostname: 'demo.preview',
        status: settings.enabled ? 'active' : 'disabled',
        isNativeDark: false,
        avgLuminance: 0.96,
        siteMode: 'auto',
        supported: true
      };
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        activeTab = tabs && tabs[0] ? tabs[0] : null;
        activeHost = activeTab ? parseHost(activeTab.url) : null;
        if (!activeTab || !activeHost) {
          tabStatus = { supported: false, status: 'unsupported' };
          resolve();
          return;
        }
        chrome.tabs.sendMessage(activeTab.id, { type: 'GET_TAB_STATUS' }, (resp) => {
          if (chrome.runtime.lastError || !resp) {
            tabStatus = {
              hostname: activeHost,
              status: 'reloading',
              supported: true,
              siteMode: Palettes.getSiteRule(settings, activeHost).mode
            };
          } else {
            tabStatus = resp;
          }
          resolve();
        });
      });
    });
  }

  function updateSliderTrack(input) {
    const min = Number(input.min);
    const max = Number(input.max);
    const val = Number(input.value);
    const pct = ((val - min) / (max - min)) * 100;
    input.style.background = `linear-gradient(to right, var(--accent) 0%, var(--accent) ${pct}%, var(--elevated) ${pct}%, var(--elevated) 100%)`;
  }

  function buildPaletteSwatches() {
    els.paletteGrid.innerHTML = '';
    Palettes.PALETTE_ORDER.forEach((id) => {
      const p = Palettes.getPalette(id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch';
      btn.dataset.palette = id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(settings.palette === id));
      btn.title = `${p.name} — ${p.description}`;

      const preview = document.createElement('span');
      preview.className = 'swatch-preview';
      preview.style.backgroundColor = p.bgBase;

      const card = document.createElement('span');
      card.className = 'swatch-card';
      card.style.backgroundColor = p.bgSurface;

      const dot = document.createElement('span');
      dot.className = 'swatch-dot';
      dot.style.backgroundColor = p.accent;

      const line1 = document.createElement('span');
      line1.className = 'swatch-line';
      line1.style.backgroundColor = p.textPrimary;

      card.appendChild(dot);
      card.appendChild(line1);

      const line2 = document.createElement('span');
      line2.className = 'swatch-line-short';
      line2.style.backgroundColor = p.textSecondary;

      preview.appendChild(card);
      preview.appendChild(line2);

      const name = document.createElement('span');
      name.className = 'swatch-name';
      name.textContent = p.name.split(' ')[0] === 'Warm' ? 'Dusk' : (p.name.split(' ')[0] === 'True' ? 'OLED' : p.name);

      btn.appendChild(preview);
      btn.appendChild(name);

      btn.addEventListener('click', () => {
        settings.palette = id;
        renderAll();
        persistSettings(true);
      });

      els.paletteGrid.appendChild(btn);
    });
  }

  function renderSiteBanner() {
    if (!activeHost || (tabStatus && tabStatus.supported === false)) {
      els.siteHost.textContent = 'Browser internal page';
      els.siteStatusDesc.textContent = 'Extensions cannot restyle system tabs';
      els.statusDot.dataset.state = 'unsupported';
      els.siteModes.dataset.disabled = 'true';
      return;
    }

    els.siteHost.textContent = activeHost;
    els.siteModes.dataset.disabled = settings.enabled ? 'false' : 'true';

    const rule = Palettes.getSiteRule(settings, activeHost);
    document.querySelectorAll('[data-site-mode]').forEach((btn) => {
      btn.setAttribute('aria-checked', String(btn.dataset.siteMode === rule.mode));
    });

    const st = tabStatus ? tabStatus.status : 'active';
    const isNowActive = Palettes.isGloballyActiveNow(settings);

    if (!settings.enabled) {
      els.statusDot.dataset.state = 'disabled';
      els.siteStatusDesc.textContent = 'Nocturne is switched off';
    } else if (!isNowActive) {
      els.statusDot.dataset.state = 'disabled';
      els.siteStatusDesc.textContent =
        settings.autoMode === 'schedule'
          ? `Outside schedule (${settings.scheduleStart}–${settings.scheduleEnd})`
          : 'Waiting for system dark mode';
    } else if (rule.mode === 'off' || st === 'paused-site') {
      els.statusDot.dataset.state = 'paused-site';
      els.siteStatusDesc.textContent = 'Paused for this domain';
    } else if (st === 'skipped-dark' && rule.mode !== 'force') {
      els.statusDot.dataset.state = 'skipped-dark';
      els.siteStatusDesc.textContent = 'Already dark natively — left untouched';
    } else if (st === 'reloading') {
      els.statusDot.dataset.state = 'active';
      els.siteStatusDesc.textContent = 'Reload tab once to apply Nocturne';
    } else {
      els.statusDot.dataset.state = 'active';
      const p = Palettes.getPalette(settings.palette);
      els.siteStatusDesc.textContent =
        rule.mode === 'force'
          ? `Forced · ${p.name}`
          : `Active · ${p.name}`;
    }
  }

  function renderAll() {
    els.app.dataset.enabled = String(settings.enabled);
    els.masterToggle.setAttribute('aria-checked', String(settings.enabled));
    els.powerLabel.textContent = settings.enabled ? 'On' : 'Off';

    const activeNow = Palettes.isGloballyActiveNow(settings);
    if (!settings.enabled) {
      els.globalStateText.textContent = 'Paused globally';
    } else if (!activeNow && settings.autoMode === 'schedule') {
      els.globalStateText.textContent = `Scheduled ${settings.scheduleStart}–${settings.scheduleEnd}`;
    } else if (!activeNow && settings.autoMode === 'system') {
      els.globalStateText.textContent = 'Standby (light system)';
    } else {
      els.globalStateText.textContent = 'Adaptive eye comfort';
    }

    // Swatches
    const activePalette = Palettes.getPalette(settings.palette);
    els.paletteDesc.textContent = activePalette.description;
    els.paletteGrid.querySelectorAll('.swatch').forEach((btn) => {
      btn.setAttribute('aria-checked', String(btn.dataset.palette === settings.palette));
    });

    // Sliders
    els.brightness.value = String(settings.brightness);
    els.contrast.value = String(settings.contrast);
    els.warmth.value = String(settings.warmth);
    els.imageDimming.value = String(settings.imageDimming);

    els.valBrightness.textContent = `${settings.brightness}%`;
    els.valContrast.textContent = `${settings.contrast}%`;
    els.valWarmth.textContent = `${settings.warmth}%`;
    els.valImageDimming.textContent = `${settings.imageDimming}%`;

    updateSliderTrack(els.brightness);
    updateSliderTrack(els.contrast);
    updateSliderTrack(els.warmth);
    updateSliderTrack(els.imageDimming);

    // Checkboxes
    els.hoverBright.checked = !!settings.brightenImageOnHover;
    els.detectDark.checked = !!settings.detectNativeDark;

    // Engine & autoMode
    document.querySelectorAll('[data-engine]').forEach((btn) => {
      btn.setAttribute('aria-checked', String(btn.dataset.engine === settings.engine));
    });
    document.querySelectorAll('[data-automode]').forEach((btn) => {
      btn.setAttribute('aria-checked', String(btn.dataset.automode === settings.autoMode));
    });

    els.scheduleRow.hidden = settings.autoMode !== 'schedule';
    els.scheduleStart.value = settings.scheduleStart;
    els.scheduleEnd.value = settings.scheduleEnd;

    renderSiteBanner();
  }

  function bindEvents() {
    els.masterToggle.addEventListener('click', () => {
      settings.enabled = !settings.enabled;
      renderAll();
      persistSettings(true);
    });

    document.querySelectorAll('[data-site-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!activeHost) return;
        const mode = btn.dataset.siteMode;
        const prev = Palettes.getSiteRule(settings, activeHost);
        if (mode === 'auto') {
          delete settings.siteRules[activeHost];
        } else {
          settings.siteRules[activeHost] = Object.assign({}, prev, { mode });
        }
        renderAll();
        persistSettings(true);
      });
    });

    const bindSlider = (input, key, outEl) => {
      input.addEventListener('input', () => {
        const val = Number(input.value);
        settings[key] = val;
        outEl.textContent = `${val}%`;
        updateSliderTrack(input);
        persistSettings(false);
      });
    };

    bindSlider(els.brightness, 'brightness', els.valBrightness);
    bindSlider(els.contrast, 'contrast', els.valContrast);
    bindSlider(els.warmth, 'warmth', els.valWarmth);
    bindSlider(els.imageDimming, 'imageDimming', els.valImageDimming);

    els.resetTuningBtn.addEventListener('click', () => {
      settings.brightness = Palettes.DEFAULT_SETTINGS.brightness;
      settings.contrast = Palettes.DEFAULT_SETTINGS.contrast;
      settings.warmth = Palettes.DEFAULT_SETTINGS.warmth;
      settings.imageDimming = Palettes.DEFAULT_SETTINGS.imageDimming;
      renderAll();
      persistSettings(true);
    });

    els.hoverBright.addEventListener('change', () => {
      settings.brightenImageOnHover = els.hoverBright.checked;
      persistSettings(true);
    });

    els.detectDark.addEventListener('change', () => {
      settings.detectNativeDark = els.detectDark.checked;
      persistSettings(true);
    });

    document.querySelectorAll('[data-engine]').forEach((btn) => {
      btn.addEventListener('click', () => {
        settings.engine = btn.dataset.engine;
        renderAll();
        persistSettings(true);
      });
    });

    document.querySelectorAll('[data-automode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        settings.autoMode = btn.dataset.automode;
        renderAll();
        persistSettings(true);
      });
    });

    els.scheduleStart.addEventListener('change', () => {
      settings.scheduleStart = els.scheduleStart.value || '18:00';
      renderAll();
      persistSettings(true);
    });

    els.scheduleEnd.addEventListener('change', () => {
      settings.scheduleEnd = els.scheduleEnd.value || '06:30';
      renderAll();
      persistSettings(true);
    });
  }

  async function init() {
    settings = await loadSettings();
    buildPaletteSwatches();
    bindEvents();
    await queryActiveTab();
    renderAll();
  }

  init();
})();
