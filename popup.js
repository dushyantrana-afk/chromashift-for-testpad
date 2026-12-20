/**
 * ChromaShift - popup.js
 * Renders the popup UI, keeps it in sync with chrome.storage.local, and
 * pushes instant live-preview updates to the active tab's content script
 * via chrome.tabs.sendMessage (no page reload).
 */
(() => {
  'use strict';

  const STORAGE_KEY = 'chromashift';

  const BUILTIN_PRESETS = [
    { id: 'smartDark', label: 'Smart Dark', bg: '#121214', surface: '#1e1e21', text: '#e9e9ec', accent: '#8ab4f8', builtinMode: 'dark' },
    { id: 'forcedLight', label: 'Clean Light', bg: '#fafafa', surface: '#ffffff', text: '#18181b', accent: '#1a73e8', builtinMode: 'light' },
    { id: 'catppuccinMocha', label: 'Catppuccin', bg: '#1e1e2e', surface: '#313244', text: '#cdd6f4', accent: '#cba6f7' },
    { id: 'dracula', label: 'Dracula', bg: '#282a36', surface: '#44475a', text: '#f8f8f2', accent: '#bd93f9' },
    { id: 'nord', label: 'Nord', bg: '#2e3440', surface: '#3b4252', text: '#eceff4', accent: '#88c0d0' },
    { id: 'solarizedWarm', label: 'Solarized', bg: '#fdf6e3', surface: '#eee8d5', text: '#586e75', accent: '#b58900' },
    { id: 'cyberpunkMidnight', label: 'Cyberpunk', bg: '#0d0221', surface: '#1a0b2e', text: '#f6f6f6', accent: '#ff2a6d' },
    { id: 'custom', label: 'Custom' }
  ];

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

  const state = {
    settings: null,
    host: null,
    tabId: null,
    restricted: false
  };

  const els = {};

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    cacheEls();
    wireStaticEvents();

    chrome.storage.local.get([STORAGE_KEY], (data) => {
      state.settings = deepMerge(DEFAULT_SETTINGS, data[STORAGE_KEY] || {});
      getActiveTab((tab) => {
        state.tabId = tab ? tab.id : null;
        const url = tab ? (tab.url || '') : '';
        state.host = getSiteKey(url);
        state.restricted = isRestrictedUrl(url) || !state.host;
        renderSwatches();
        render();
      });
    });
  }

  function cacheEls() {
    [
      'globalToggle', 'domainPill', 'statusPill', 'restrictedNotice', 'controlsWrap',
      'modeTabs', 'presetSection', 'swatchGrid', 'studioToggle', 'studioPanel',
      'colorBg', 'colorSurface', 'colorText', 'colorAccent',
      'brightnessSlider', 'contrastSlider', 'warmthSlider',
      'brightnessVal', 'contrastVal', 'warmthVal',
      'resetBtn', 'saveBtn', 'pinToggle', 'pinDomain'
    ].forEach((id) => { els[id] = document.getElementById(id); });
  }

  function isRestrictedUrl(url) {
    if (!url) return true;
    if (RESTRICTED_PREFIXES.some((p) => url.startsWith(p))) return true;
    try {
      const parsed = new URL(url);
      return parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'file:';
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

  function getActiveTab(cb) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      cb(tabs && tabs[0]);
    });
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

  function getAllPresets() {
    const userList = Array.isArray(state.settings && state.settings.userPresets)
      ? state.settings.userPresets
      : [];
    return BUILTIN_PRESETS.concat(userList);
  }

  function findPreset(id) {
    return getAllPresets().find((p) => p.id === id) || null;
  }

  // -----------------------------------------------------------------
  // Derived site/effective settings
  // -----------------------------------------------------------------

  function getSite() {
    return (state.host && state.settings.sites && state.settings.sites[state.host]) || null;
  }

  function isPinned() {
    const site = getSite();
    return !!(site && site.pinned);
  }

  function getActiveMode() {
    const site = getSite();
    if (site && site.pinned) return site.mode || state.settings.defaultMode;
    return state.settings.defaultMode;
  }

  function getActivePresetId() {
    const site = getSite();
    if (site && site.pinned) return site.presetId || state.settings.defaultPresetId;
    return state.settings.defaultPresetId;
  }

  function getActiveCustom() {
    const site = getSite();
    if (site && site.pinned && site.custom) return site.custom;
    return state.settings.custom;
  }

  function getDisplayedBaseColors() {
    const mode = getActiveMode();
    const presetId = getActivePresetId();
    const custom = getActiveCustom();
    if (mode === 'dark') {
      return findPreset('smartDark') || custom;
    }
    if (mode === 'light') {
      return findPreset('forcedLight') || custom;
    }
    if (mode === 'custom' && presetId && presetId !== 'custom') {
      const p = findPreset(presetId);
      if (p && p.bg) return p;
    }
    return custom;
  }

  // -----------------------------------------------------------------
  // Rendering
  // -----------------------------------------------------------------

  function render() {
    const activeMode = getActiveMode();
    els.globalToggle.checked = state.settings.globalEnabled;
    els.domainPill.textContent = state.host || 'this page';
    els.pinDomain.textContent = state.host || 'this site';
    els.pinToggle.checked = isPinned();

    const effectiveOff = !state.settings.globalEnabled || activeMode === 'off';
    els.statusPill.textContent = state.restricted ? 'Unavailable' : (effectiveOff ? 'Off' : 'Active');
    els.statusPill.classList.toggle('cs-off', state.restricted || effectiveOff);

    els.restrictedNotice.classList.toggle('hidden', !state.restricted);

    const disableControls = state.restricted || !state.settings.globalEnabled;
    els.controlsWrap.classList.toggle('cs-disabled', disableControls);

    document.querySelectorAll('.cs-tab').forEach((btn) => {
      const isSelected = btn.dataset.mode === activeMode;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-selected', String(isSelected));
      btn.disabled = disableControls;
    });

    els.pinToggle.disabled = disableControls || !state.host;

    els.presetSection.classList.toggle('hidden', activeMode === 'off');
    renderSwatchSelection();

    const displayedColors = getDisplayedBaseColors();
    const custom = getActiveCustom();
    els.colorBg.value = displayedColors.bg || custom.bg;
    els.colorSurface.value = displayedColors.surface || custom.surface;
    els.colorText.value = displayedColors.text || custom.text;
    els.colorAccent.value = displayedColors.accent || custom.accent;

    els.brightnessSlider.value = custom.brightness;
    els.contrastSlider.value = custom.contrast;
    els.warmthSlider.value = custom.warmth;
    els.brightnessVal.textContent = custom.brightness + '%';
    els.contrastVal.textContent = custom.contrast + '%';
    els.warmthVal.textContent = custom.warmth;
  }

  function renderSwatches() {
    els.swatchGrid.innerHTML = '';
    const presets = getAllPresets().filter((p) => p.id !== 'custom');

    presets.forEach((p) => {
      const item = document.createElement('div');
      item.className = 'cs-swatch-item';
      item.dataset.presetId = p.id;
      item.title = p.label;

      const sw = document.createElement('div');
      sw.className = 'cs-swatch';
      sw.style.background = `linear-gradient(135deg, ${p.bg} 45%, ${p.surface} 45%, ${p.surface} 80%, ${p.accent} 80%)`;

      const label = document.createElement('div');
      label.className = 'cs-swatch-label';
      label.textContent = p.label;

      item.appendChild(sw);
      item.appendChild(label);

      if (p.isUserPreset) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'cs-swatch-delete';
        delBtn.title = 'Delete saved preset';
        delBtn.textContent = '×';
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          deleteUserPreset(p.id);
        });
        item.appendChild(delBtn);
      }

      item.addEventListener('click', () => selectPreset(p.id));
      els.swatchGrid.appendChild(item);
    });
  }

  function renderSwatchSelection() {
    const mode = getActiveMode();
    let activePreset = null;
    if (mode === 'dark') activePreset = 'smartDark';
    else if (mode === 'light') activePreset = 'forcedLight';
    else if (mode === 'custom') activePreset = getActivePresetId();

    document.querySelectorAll('.cs-swatch-item').forEach((item) => {
      item.classList.toggle('active', item.dataset.presetId === activePreset);
    });
  }

  // -----------------------------------------------------------------
  // Mutations -> persist + live preview
  // -----------------------------------------------------------------

  function updateActive(mutator) {
    const pinned = isPinned();
    if (pinned && state.host) {
      state.settings.sites = state.settings.sites || {};
      const site = (state.settings.sites[state.host] = state.settings.sites[state.host] || { pinned: true });
      site.mode = site.mode || state.settings.defaultMode;
      site.presetId = site.presetId || state.settings.defaultPresetId;
      site.custom = site.custom || structuredClone(state.settings.custom);
      mutator(site, true);
    } else {
      const proxy = {
        mode: state.settings.defaultMode,
        presetId: state.settings.defaultPresetId,
        custom: state.settings.custom
      };
      mutator(proxy, false);
      state.settings.defaultMode = proxy.mode;
      state.settings.defaultPresetId = proxy.presetId;
      state.settings.custom = proxy.custom;
    }
    persistAndPreview();
  }

  function selectMode(mode) {
    updateActive((target) => {
      target.mode = mode;
      if (mode === 'custom') {
        if (!target.presetId || target.presetId === 'smartDark' || target.presetId === 'forcedLight') {
          target.presetId = 'catppuccinMocha';
        }
      }
    });
    render();
  }

  function selectPreset(presetId) {
    const preset = findPreset(presetId);
    if (!preset) return;
    updateActive((target) => {
      target.presetId = presetId;
      if (preset.builtinMode) {
        target.mode = preset.builtinMode;
      } else {
        target.mode = 'custom';
      }
      if (preset.isUserPreset) {
        target.custom = {
          bg: preset.bg,
          surface: preset.surface,
          text: preset.text,
          accent: preset.accent,
          brightness: preset.brightness !== undefined ? preset.brightness : 100,
          contrast: preset.contrast !== undefined ? preset.contrast : 100,
          warmth: preset.warmth !== undefined ? preset.warmth : 0
        };
      }
    });
    render();
  }

  function updateColorToken(key, value) {
    const currentColors = getDisplayedBaseColors();
    updateActive((target) => {
      target.custom = target.custom || structuredClone(state.settings.custom);
      if (target.mode !== 'custom' || (target.presetId && target.presetId !== 'custom')) {
        target.custom.bg = currentColors.bg || target.custom.bg;
        target.custom.surface = currentColors.surface || target.custom.surface;
        target.custom.text = currentColors.text || target.custom.text;
        target.custom.accent = currentColors.accent || target.custom.accent;
      }
      target.custom[key] = value;
      target.presetId = 'custom';
      target.mode = 'custom';
    });
    render();
  }

  function updateAdjustmentField(key, value) {
    updateActive((target) => {
      target.custom = target.custom || structuredClone(state.settings.custom);
      target.custom[key] = value;
      if (target.mode === 'off') {
        target.mode = 'dark';
      }
    });
    render();
  }

  function saveUserPreset() {
    const colors = getDisplayedBaseColors();
    const custom = getActiveCustom();
    state.settings.userPresets = Array.isArray(state.settings.userPresets)
      ? state.settings.userPresets
      : [];

    const idx = state.settings.userPresets.length + 1;
    const id = 'user_' + Date.now();
    const newPreset = {
      id,
      label: 'Custom ' + idx,
      bg: colors.bg || custom.bg,
      surface: colors.surface || custom.surface,
      text: colors.text || custom.text,
      accent: colors.accent || custom.accent,
      brightness: custom.brightness,
      contrast: custom.contrast,
      warmth: custom.warmth,
      isUserPreset: true
    };
    state.settings.userPresets.push(newPreset);

    updateActive((target) => {
      target.mode = 'custom';
      target.presetId = id;
    });

    renderSwatches();
    render();

    els.saveBtn.textContent = 'Saved ✓';
    setTimeout(() => { els.saveBtn.textContent = 'Save Preset'; }, 1200);
  }

  function deleteUserPreset(presetId) {
    state.settings.userPresets = (state.settings.userPresets || []).filter((p) => p.id !== presetId);
    if (state.settings.defaultPresetId === presetId) {
      state.settings.defaultPresetId = 'custom';
    }
    Object.keys(state.settings.sites || {}).forEach((h) => {
      if (state.settings.sites[h] && state.settings.sites[h].presetId === presetId) {
        state.settings.sites[h].presetId = 'custom';
      }
    });
    persistImmediate();
    pushPreview();
    renderSwatches();
    render();
  }

  let persistTimer = null;

  function persistImmediate() {
    if (!state.settings) return;
    clearTimeout(persistTimer);
    persistTimer = null;
    chrome.storage.local.set({ [STORAGE_KEY]: state.settings });
  }

  function persistAndPreview() {
    pushPreview();
    clearTimeout(persistTimer);
    persistTimer = setTimeout(persistImmediate, 80);
  }

  window.addEventListener('pagehide', () => {
    if (persistTimer) persistImmediate();
  });

  function injectAndSendPreview() {
    if (!state.tabId || state.restricted) return;
    if (!chrome.scripting || !chrome.scripting.executeScript) return;
    chrome.scripting.executeScript(
      { target: { tabId: state.tabId }, files: ['content.js'] },
      () => {
        if (chrome.runtime.lastError) return;
        chrome.tabs.sendMessage(
          state.tabId,
          { target: 'chromashift-content', type: 'PREVIEW_SETTINGS', settings: state.settings },
          () => { void chrome.runtime.lastError; }
        );
      }
    );
  }

  function pushPreview() {
    if (!state.tabId || state.restricted) return;
    chrome.tabs.sendMessage(
      state.tabId,
      {
        target: 'chromashift-content',
        type: 'PREVIEW_SETTINGS',
        settings: state.settings
      },
      (res) => {
        if (chrome.runtime.lastError || !res) {
          injectAndSendPreview();
        }
      }
    );
  }

  // -----------------------------------------------------------------
  // Events
  // -----------------------------------------------------------------

  function wireStaticEvents() {
    els.globalToggle.addEventListener('change', () => {
      state.settings.globalEnabled = els.globalToggle.checked;
      persistImmediate();
      pushPreview();
      render();
    });

    document.querySelectorAll('.cs-tab').forEach((btn) => {
      btn.addEventListener('click', () => selectMode(btn.dataset.mode));
    });

    els.studioToggle.addEventListener('click', () => {
      const expanded = els.studioToggle.getAttribute('aria-expanded') === 'true';
      els.studioToggle.setAttribute('aria-expanded', String(!expanded));
      els.studioPanel.classList.toggle('hidden', expanded);
    });

    els.colorBg.addEventListener('input', () => updateColorToken('bg', els.colorBg.value));
    els.colorSurface.addEventListener('input', () => updateColorToken('surface', els.colorSurface.value));
    els.colorText.addEventListener('input', () => updateColorToken('text', els.colorText.value));
    els.colorAccent.addEventListener('input', () => updateColorToken('accent', els.colorAccent.value));

    els.brightnessSlider.addEventListener('input', () => {
      updateAdjustmentField('brightness', Number(els.brightnessSlider.value));
    });
    els.contrastSlider.addEventListener('input', () => {
      updateAdjustmentField('contrast', Number(els.contrastSlider.value));
    });
    els.warmthSlider.addEventListener('input', () => {
      updateAdjustmentField('warmth', Number(els.warmthSlider.value));
    });

    els.resetBtn.addEventListener('click', () => {
      updateActive((target) => {
        target.custom = structuredClone(DEFAULT_SETTINGS.custom);
      });
      render();
    });

    els.saveBtn.addEventListener('click', () => {
      saveUserPreset();
      persistImmediate();
    });

    els.pinToggle.addEventListener('change', () => {
      if (!state.host) {
        els.pinToggle.checked = false;
        return;
      }
      state.settings.sites = state.settings.sites || {};
      if (els.pinToggle.checked) {
        state.settings.sites[state.host] = {
          pinned: true,
          mode: state.settings.defaultMode,
          presetId: state.settings.defaultPresetId,
          custom: structuredClone(state.settings.custom)
        };
      } else {
        delete state.settings.sites[state.host];
      }
      persistImmediate();
      pushPreview();
      render();
    });
  }
})();
