/**
 * Nocturne — Background Service Worker (Manifest V3)
 * - Fetches cross-origin stylesheets cleanly (bypassing page CORS restrictions) with LRU cache
 * - Handles keyboard shortcuts (Alt+Shift+D for site toggle, Alt+Shift+N for global toggle)
 * - Maintains toolbar badge status per tab
 * - Runs a lightweight 1-minute alarm when schedule mode is active
 */
importScripts('../shared/palettes.js');

const Palettes = self.NocturnePalettes;

const CSS_CACHE = new Map();
const MAX_CSS_CACHE = 220;
const MAX_CSS_BYTES = 520 * 1024;
const SCHEDULE_ALARM_NAME = 'nocturne-schedule-check';

function getSettings() {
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

function saveSettings(next) {
  return new Promise((resolve) => {
    chrome.storage.sync.set(next, () => {
      if (chrome.runtime.lastError) {
        chrome.storage.local.set(next, () => resolve(next));
        return;
      }
      resolve(next);
    });
  });
}

async function fetchCssSafe(url) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
    return { ok: false, error: 'unsupported-protocol' };
  }
  if (CSS_CACHE.has(url)) {
    const cached = CSS_CACHE.get(url);
    // Refresh LRU order
    CSS_CACHE.delete(url);
    CSS_CACHE.set(url, cached);
    return { ok: true, css: cached };
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      cache: 'force-cache',
      signal: controller.signal
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return { ok: false, error: `http-${res.status}` };
    }
    const text = await res.text();
    const trimmed = text.length > MAX_CSS_BYTES ? text.slice(0, MAX_CSS_BYTES) : text;

    if (CSS_CACHE.size >= MAX_CSS_CACHE) {
      const oldestKey = CSS_CACHE.keys().next().value;
      CSS_CACHE.delete(oldestKey);
    }
    CSS_CACHE.set(url, trimmed);
    return { ok: true, css: trimmed };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

function updateBadgeForTab(tabId, statusPayload) {
  if (typeof tabId !== 'number' || !chrome.action) return;
  const status = statusPayload && statusPayload.status;

  if (status === 'active') {
    chrome.action.setBadgeText({ tabId, text: '' });
    chrome.action.setTitle({
      tabId,
      title: `Nocturne · Active (${statusPayload.palette || 'obsidian'})`
    });
  } else if (status === 'skipped-dark') {
    chrome.action.setBadgeText({ tabId, text: 'DK' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#2B313E' });
    chrome.action.setBadgeTextColor && chrome.action.setBadgeTextColor({ tabId, color: '#A5B1C2' });
    chrome.action.setTitle({
      tabId,
      title: 'Nocturne · Native dark site detected (skipped)'
    });
  } else if (status === 'paused-site' || status === 'disabled') {
    chrome.action.setBadgeText({ tabId, text: 'OFF' });
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#2A2320' });
    chrome.action.setBadgeTextColor && chrome.action.setBadgeTextColor({ tabId, color: '#C89B6E' });
    chrome.action.setTitle({
      tabId,
      title: status === 'paused-site' ? 'Nocturne · Paused on this site' : 'Nocturne · Off'
    });
  }
}

async function syncScheduleAlarm() {
  const settings = await getSettings();
  if (settings.enabled && settings.autoMode === 'schedule') {
    chrome.alarms.create(SCHEDULE_ALARM_NAME, { periodInMinutes: 1 });
  } else {
    chrome.alarms.clear(SCHEDULE_ALARM_NAME);
  }
}

function getHostnameFromUrl(url) {
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) return null;
    return (parsed.hostname || 'local-file').toLowerCase();
  } catch (_err) {
    return null;
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const current = await getSettings();
  await saveSettings(current);
  await syncScheduleAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  syncScheduleAlarm();
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.autoMode || changes.enabled || changes.scheduleStart || changes.scheduleEnd) {
    syncScheduleAlarm();
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== SCHEDULE_ALARM_NAME) return;
  chrome.tabs.query({}, (tabs) => {
    for (let i = 0; i < tabs.length; i++) {
      const tab = tabs[i];
      if (!tab.id || !getHostnameFromUrl(tab.url)) continue;
      chrome.tabs.sendMessage(tab.id, { type: 'SCHEDULE_TICK' }, () => {
        void chrome.runtime.lastError;
      });
    }
  });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'FETCH_CSS') {
    fetchCssSafe(msg.url).then(sendResponse);
    return true; // Async response
  }

  if (msg.type === 'TAB_STATUS_UPDATE' && sender.tab && typeof sender.tab.id === 'number') {
    updateBadgeForTab(sender.tab.id, msg.payload);
    sendResponse({ ok: true });
    return false;
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const settings = await getSettings();

  if (command === 'toggle-global') {
    settings.enabled = !settings.enabled;
    await saveSettings(settings);
    return;
  }

  if (command === 'toggle-site') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url) return;
    const host = getHostnameFromUrl(tab.url);
    if (!host) return;

    const currentRule = Palettes.getSiteRule(settings, host);
    // Toggle cleanly between 'off' and active ('auto' or 'force' if it was skipped)
    let nextMode = 'off';
    if (currentRule.mode === 'off') {
      nextMode = 'auto';
    } else {
      // Check current tab status; if auto-skipped as dark, allow shortcut to force-on!
      const tabStatus = await new Promise((resolve) => {
        chrome.tabs.sendMessage(tab.id, { type: 'GET_TAB_STATUS' }, (resp) => {
          void chrome.runtime.lastError;
          resolve(resp || null);
        });
      });
      if (tabStatus && tabStatus.status === 'skipped-dark') {
        nextMode = 'force';
      } else {
        nextMode = 'off';
      }
    }

    settings.siteRules[host] = Object.assign({}, currentRule, { mode: nextMode });
    await saveSettings(settings);
  }
});
