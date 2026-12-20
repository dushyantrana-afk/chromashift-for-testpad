/**
 * ChromaShift - background.js (MV3 service worker)
 * - Seeds default settings on install / merges missing keys on update.
 * - Keeps the action icon/badge honest on restricted pages and active tabs.
 * - No persistent state is kept in memory; everything lives in chrome.storage.local.
 */

const STORAGE_KEY = 'chromashift';

const DEFAULT_SETTINGS = {
  version: 1,
  globalEnabled: true,
  defaultMode: 'off',
  defaultPresetId: 'smartDark',
  custom: {
    bg: '#18181b',
    surface: '#27272a',
    text: '#e4e4e7',
    accent: '#8b5cf6',
    brightness: 100,
    contrast: 100,
    warmth: 0
  },
  userPresets: [],
  sites: {}
};

const RESTRICTED_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'brave://',
  'arc://',
  'about:',
  'devtools://',
  'view-source:',
  'https://chrome.google.com/webstore',
  'https://chromewebstore.google.com',
  'https://microsoftedge.microsoft.com/addons'
];

function isRestrictedUrl(url) {
  if (!url) return true;
  if (RESTRICTED_PREFIXES.some((p) => url.startsWith(p))) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'file:') {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function getSiteKey(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') return 'local-file';
    return parsed.hostname || '';
  } catch {
    return '';
  }
}

function deepMerge(base, override) {
  const out = structuredClone(base);
  (function merge(target, src) {
    Object.keys(src || {}).forEach((k) => {
      if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k])) {
        target[k] = target[k] || {};
        merge(target[k], src[k]);
      } else if (src[k] !== undefined) {
        target[k] = src[k];
      }
    });
  })(out, override);
  return out;
}

function updateBadgeForTab(tabId, url) {
  if (!tabId) return;
  if (!url || isRestrictedUrl(url)) {
    chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
    chrome.action.setTitle({ tabId, title: 'ChromaShift (Unavailable on this page)' }).catch(() => {});
    return;
  }

  chrome.storage.local.get([STORAGE_KEY], (data) => {
    const settings = deepMerge(DEFAULT_SETTINGS, data[STORAGE_KEY] || {});
    const host = getSiteKey(url);
    const site = host && settings.sites ? settings.sites[host] : null;
    const mode = !settings.globalEnabled
      ? 'off'
      : (site && site.pinned ? (site.mode || settings.defaultMode) : settings.defaultMode);

    if (mode === 'off') {
      chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
      chrome.action.setTitle({ tabId, title: 'ChromaShift — Off' }).catch(() => {});
    } else {
      const badgeLabel = mode === 'dark' ? 'DRK' : mode === 'light' ? 'LGT' : 'CST';
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#8b5cf6' }).catch(() => {});
      chrome.action.setBadgeText({ tabId, text: badgeLabel }).catch(() => {});
      chrome.action.setTitle({ tabId, title: `ChromaShift — Active (${mode})` }).catch(() => {});
    }
  });
}

function refreshActiveTabBadge() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (tab && tab.id) updateBadgeForTab(tab.id, tab.url || '');
  });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get([STORAGE_KEY], (data) => {
    const merged = deepMerge(DEFAULT_SETTINGS, data[STORAGE_KEY] || {});
    chrome.storage.local.set({ [STORAGE_KEY]: merged }, refreshActiveTabBadge);
  });
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError || !tab) return;
    updateBadgeForTab(tab.id, tab.url || '');
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' || changeInfo.url) {
    updateBadgeForTab(tabId, (tab && tab.url) || changeInfo.url || '');
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEY]) {
    refreshActiveTabBadge();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'IS_RESTRICTED_URL') {
    sendResponse({ restricted: isRestrictedUrl(msg.url || '') });
    return false;
  }
  return false;
});
