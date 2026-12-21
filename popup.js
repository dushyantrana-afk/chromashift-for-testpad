/**
 * ChromaShift - popup.js
 * Renders the popup UI, keeps it in sync with chrome.storage.local, and
 * pushes instant live-preview updates to the active tab's content script
 * via chrome.tabs.sendMessage (no page reload).
 *
 * UI Motion Systems:
 *   1. Toggle Squash      - squash-and-stretch detent on global switch
 *   2. Tap Pill Glide     - shared spring sliding pill on mode tabs
 *   3. Origin-Aware Menu  - trigger-anchored dropdown + studio reveal
 *   4. Spotlight Border   - rAF-batched proximity spotlight on cards & shell
 *   5. Theme Mode Wipe Ink- circular clip-path View Transition from click origin
 */
(() => {
  'use strict';

  const STORAGE_KEY = 'chromashift';

  const BUILTIN_PRESETS = [
    { id: 'smartDark', label: 'Smart Dark', bg: '#121214', surface: '#1e1e21', text: '#e9e9ec', accent: '#8ab4f8', builtinMode: 'dark' },
    { id: 'forcedLight', label: 'Clean Light', bg: '#fafafa', surface: '#ffffff', text: '#18181b', accent: '#2563eb', builtinMode: 'light' },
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
      accent: '#8ab4f8',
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

  const CUSTOM_VAR_KEYS = [
    '--cs-bg', '--cs-surface', '--cs-surface-elevated', '--cs-surface-sunk',
    '--cs-border', '--cs-border-strong', '--cs-text', '--cs-text-secondary', '--cs-text-muted',
    '--cs-accent', '--cs-accent-fg', '--cs-accent-dot', '--cs-accent-soft',
    '--cs-pill-bg', '--cs-pill-fg', '--cs-pill-shadow',
    '--cs-spot-border', '--cs-spot-bg', '--cs-grid-dot', '--cs-bg-spot',
    '--cs-switch-track', '--cs-switch-thumb-on', '--cs-menu-bg', '--cs-menu-shadow'
  ];

  const state = {
    settings: null,
    host: null,
    tabId: null,
    restricted: false,
    lastThemeSig: '',
    activeTransition: null,
    toastTimer: null,
    tapTimer: null
  };

  const els = {};
  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    cacheEls();
    wireStaticEvents();
    initSpotlightTracking();

    chrome.storage.local.get([STORAGE_KEY], (data) => {
      state.settings = deepMerge(DEFAULT_SETTINGS, data[STORAGE_KEY] || {});
      getActiveTab((tab) => {
        state.tabId = tab ? tab.id : null;
        const url = tab ? (tab.url || '') : '';
        state.host = getSiteKey(url);
        state.restricted = isRestrictedUrl(url) || !state.host;
        renderSwatches();
        applyPopupTheme();
        render();
        // Snap gliding pill without initial slide from 0
        requestAnimationFrame(() => positionTabPill(true));
      });
    });

    window.addEventListener('resize', () => positionTabPill(true));
  }

  function cacheEls() {
    [
      'csApp', 'globalToggle', 'moreMenuBtn', 'moreMenu',
      'menuCopyPalette', 'menuResetSliders', 'menuReloadTab', 'menuClearSite',
      'domainPill', 'statusPill', 'statusDot', 'restrictedNotice', 'controlsWrap',
      'modeTabs', 'tabPill', 'presetSection', 'activePresetLabel', 'swatchGrid',
      'studioToggle', 'studioCollapse', 'studioPanel',
      'colorBg', 'colorSurface', 'colorText', 'colorAccent',
      'hexBg', 'hexSurface', 'hexText', 'hexAccent',
      'brightnessSlider', 'contrastSlider', 'warmthSlider',
      'brightnessVal', 'contrastVal', 'warmthVal',
      'resetBtn', 'saveBtn', 'pinToggle', 'pinDomain', 'csToast'
    ].forEach((id) => { els[id] = document.getElementById(id); });
  }

  // -----------------------------------------------------------------
  // Color helpers for adaptive popup theme polarity
  // -----------------------------------------------------------------

  function hexToRgb(hex) {
    if (!hex || typeof hex !== 'string') return { r: 24, g: 24, b: 27 };
    const clean = hex.replace('#', '').trim();
    const full = clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const num = parseInt(full, 16);
    if (Number.isNaN(num)) return { r: 24, g: 24, b: 27 };
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function rgbToHex(r, g, b) {
    const c = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
    return `#${c(r)}${c(g)}${c(b)}`;
  }

  function mixHex(a, b, t) {
    const ca = hexToRgb(a);
    const cb = hexToRgb(b);
    return rgbToHex(
      ca.r + (cb.r - ca.r) * t,
      ca.g + (cb.g - ca.g) * t,
      ca.b + (cb.b - ca.b) * t
    );
  }

  function relativeLuminance(hex) {
    const { r, g, b } = hexToRgb(hex);
    const lin = [r, g, b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }

  function rgba(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function getPopupThemeSignature() {
    if (!state.settings) return 'dark';
    const mode = getActiveMode();
    const effectiveOff = !state.settings.globalEnabled || mode === 'off';
    if (effectiveOff) return 'off';
    if (mode === 'light') return 'light';
    if (mode === 'dark') return 'dark';
    const p = getDisplayedBaseColors();
    return `custom:${p.bg}|${p.surface}|${p.text}|${p.accent}`;
  }

  function clearCustomThemeVars() {
    const root = document.documentElement;
    CUSTOM_VAR_KEYS.forEach((k) => root.style.removeProperty(k));
  }

  function applyPopupTheme() {
    const root = document.documentElement;
    const mode = getActiveMode();
    const effectiveOff = !state.settings.globalEnabled || mode === 'off';
    const sig = getPopupThemeSignature();
    state.lastThemeSig = sig;

    if (effectiveOff) {
      clearCustomThemeVars();
      root.dataset.theme = 'off';
      return;
    }

    if (mode === 'light' || mode === 'dark') {
      clearCustomThemeVars();
      root.dataset.theme = mode;
      return;
    }

    // Custom / preset: adopt polarity + tasteful restrained accent tint
    const colors = getDisplayedBaseColors();
    const bgHex = colors.bg || '#18181b';
    const surfaceHex = colors.surface || mixHex(bgHex, '#ffffff', 0.06);
    const accentHex = colors.accent || '#8ab4f8';
    const isLight = relativeLuminance(bgHex) > 0.45;
    const accentIsLight = relativeLuminance(accentHex) > 0.45;

    root.dataset.theme = isLight ? 'light' : 'dark';
    root.style.setProperty('--cs-bg', isLight ? mixHex(bgHex, '#f5f4f0', 0.18) : mixHex(bgHex, '#0b0c0e', 0.28));
    root.style.setProperty('--cs-surface', isLight ? mixHex(surfaceHex, '#ffffff', 0.4) : mixHex(bgHex, surfaceHex, 0.42));
    root.style.setProperty('--cs-surface-elevated', isLight ? mixHex(surfaceHex, '#ffffff', 0.65) : mixHex(bgHex, surfaceHex, 0.72));
    root.style.setProperty('--cs-surface-sunk', isLight ? mixHex(bgHex, '#111318', 0.06) : mixHex(bgHex, '#000000', 0.24));
    root.style.setProperty('--cs-border', isLight ? 'rgba(17,19,24,0.10)' : 'rgba(255,255,255,0.08)');
    root.style.setProperty('--cs-border-strong', isLight ? 'rgba(17,19,24,0.18)' : 'rgba(255,255,255,0.15)');
    root.style.setProperty('--cs-text', isLight ? '#15171a' : (colors.text || '#f0f1f4'));
    root.style.setProperty('--cs-text-secondary', isLight ? 'rgba(21,23,26,0.68)' : rgba(colors.text || '#f0f1f4', 0.68));
    root.style.setProperty('--cs-text-muted', isLight ? 'rgba(21,23,26,0.48)' : rgba(colors.text || '#f0f1f4', 0.46));

    root.style.setProperty('--cs-accent', accentHex);
    root.style.setProperty('--cs-accent-fg', accentIsLight ? '#111214' : '#ffffff');
    root.style.setProperty('--cs-accent-dot', accentHex);
    root.style.setProperty('--cs-accent-soft', rgba(accentHex, isLight ? 0.14 : 0.18));

    root.style.setProperty('--cs-pill-bg', accentHex);
    root.style.setProperty('--cs-pill-fg', accentIsLight ? '#111214' : '#ffffff');
    root.style.setProperty('--cs-pill-shadow', `0 1px 4px ${rgba(accentHex, 0.28)}`);

    root.style.setProperty('--cs-spot-border', rgba(accentHex, isLight ? 0.52 : 0.58));
    root.style.setProperty('--cs-spot-bg', rgba(accentHex, isLight ? 0.06 : 0.08));
    root.style.setProperty('--cs-bg-spot', rgba(accentHex, isLight ? 0.09 : 0.11));
    root.style.setProperty('--cs-grid-dot', isLight ? 'rgba(17,19,24,0.08)' : rgba(colors.text || '#ffffff', 0.085));
    root.style.setProperty('--cs-switch-track', isLight ? 'rgba(17,19,24,0.14)' : 'rgba(255,255,255,0.13)');
    root.style.setProperty('--cs-switch-thumb-on', accentIsLight ? '#111214' : '#ffffff');
    root.style.setProperty('--cs-menu-bg', rgba(isLight ? '#ffffff' : mixHex(bgHex, surfaceHex, 0.45), 0.97));
  }

  // -----------------------------------------------------------------
  // 5. Theme Mode Wipe Ink (View Transitions API + CSS fallback)
  // -----------------------------------------------------------------

  function getClickOrigin(evt, fallbackEl) {
    if (evt && typeof evt.clientX === 'number' && typeof evt.clientY === 'number' && (evt.clientX || evt.clientY)) {
      return { x: evt.clientX, y: evt.clientY };
    }
    if (fallbackEl && fallbackEl.getBoundingClientRect) {
      const r = fallbackEl.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { x: window.innerWidth / 2, y: 24 };
  }

  function runInkWipe(mutateAndRender, evt, fallbackEl) {
    const prevSig = state.lastThemeSig;
    const { x, y } = getClickOrigin(evt, fallbackEl);
    const maxRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    if (prefersReducedMotion()) {
      mutateAndRender();
      applyPopupTheme();
      positionTabPill(true);
      return;
    }

    // Cancel any overlapping view transition cleanly on rapid clicks
    if (state.activeTransition && typeof state.activeTransition.skipTransition === 'function') {
      try { state.activeTransition.skipTransition(); } catch { /* ignore */ }
      state.activeTransition = null;
    }

    if (typeof document.startViewTransition === 'function') {
      const transition = document.startViewTransition(() => {
        mutateAndRender();
        applyPopupTheme();
        positionTabPill(true);
      });
      state.activeTransition = transition;

      transition.ready.then(() => {
        if (state.lastThemeSig === prevSig) return;
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${maxRadius}px at ${x}px ${y}px)`
            ]
          },
          {
            duration: 460,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)'
          }
        );
      }).catch(() => { /* ignore aborted VT */ });

      transition.finished.finally(() => {
        if (state.activeTransition === transition) state.activeTransition = null;
      });
    } else {
      // Lightweight circular ink pulse fallback for non-VT environments
      mutateAndRender();
      applyPopupTheme();
      positionTabPill(false);
      if (state.lastThemeSig !== prevSig) {
        const ink = document.createElement('div');
        ink.className = 'cs-ink-fallback';
        ink.style.background = getComputedStyle(document.documentElement).getPropertyValue('--cs-bg');
        document.body.appendChild(ink);
        const anim = ink.animate(
          [
            { clipPath: `circle(0px at ${x}px ${y}px)`, opacity: 0.45 },
            { clipPath: `circle(${maxRadius}px at ${x}px ${y}px)`, opacity: 0 }
          ],
          { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
        anim.onfinish = () => ink.remove();
      }
    }
  }

  // -----------------------------------------------------------------
  // 4. Spotlight Border tracking (single rAF loop)
  // -----------------------------------------------------------------

  function initSpotlightTracking() {
    let rafId = null;
    let lastX = -999;
    let lastY = -999;
    let inside = false;

    const update = () => {
      rafId = null;
      if (!els.csApp) return;

      const appRect = els.csApp.getBoundingClientRect();
      els.csApp.style.setProperty('--app-mx', `${lastX - appRect.left}px`);
      els.csApp.style.setProperty('--app-my', `${lastY - appRect.top}px`);
      els.csApp.style.setProperty('--app-spot-opacity', inside ? '1' : '0');

      const cards = document.querySelectorAll('[data-spot]');
      for (let i = 0; i < cards.length; i++) {
        const card = cards[i];
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${lastX - r.left}px`);
        card.style.setProperty('--my', `${lastY - r.top}px`);

        // Soft proximity illumination so border gleams before pointer even enters
        const dx = Math.max(r.left - lastX, 0, lastX - r.right);
        const dy = Math.max(r.top - lastY, 0, lastY - r.bottom);
        const dist = Math.hypot(dx, dy);
        const prox = inside ? Math.max(0, 1 - dist / 140) : 0;
        card.style.setProperty('--spot-opacity', prox.toFixed(3));
      }
    };

    document.addEventListener('pointermove', (e) => {
      lastX = e.clientX;
      lastY = e.clientY;
      inside = true;
      if (rafId === null) rafId = requestAnimationFrame(update);
    }, { passive: true });

    document.addEventListener('pointerleave', () => {
      inside = false;
      if (rafId === null) rafId = requestAnimationFrame(update);
    });
  }

  // -----------------------------------------------------------------
  // 2. Tap Pill Glide helper
  // -----------------------------------------------------------------

  function positionTabPill(immediate) {
    if (!els.tabPill || !els.modeTabs) return;
    const activeTab = els.modeTabs.querySelector('.cs-tab.active');
    if (!activeTab) return;

    if (immediate) {
      els.tabPill.classList.add('no-transition');
    } else {
      els.tabPill.classList.remove('no-transition');
    }

    const left = activeTab.offsetLeft;
    const width = activeTab.offsetWidth;
    els.tabPill.style.width = `${width}px`;
    els.tabPill.style.transform = `translate3d(${left}px, 0, 0)`;

    if (immediate) {
      // Force layout then re-enable transitions for subsequent glides
      void els.tabPill.offsetWidth;
      els.tabPill.classList.remove('no-transition');
    }
  }

  function pulseTabPill() {
    if (!els.tabPill || prefersReducedMotion()) return;
    els.tabPill.classList.add('is-tapping');
    clearTimeout(state.tapTimer);
    state.tapTimer = setTimeout(() => els.tabPill.classList.remove('is-tapping'), 130);
  }

  // -----------------------------------------------------------------
  // 1. Toggle Squash helper
  // -----------------------------------------------------------------

  function triggerToggleSquash(checked) {
    const thumb = document.querySelector('.cs-switch-thumb');
    if (!thumb || prefersReducedMotion()) return;
    thumb.classList.remove('cs-squash-on', 'cs-squash-off');
    void thumb.offsetWidth;
    const cls = checked ? 'cs-squash-on' : 'cs-squash-off';
    thumb.classList.add(cls);
    thumb.addEventListener('animationend', () => thumb.classList.remove(cls), { once: true });
  }

  // -----------------------------------------------------------------
  // 3. Origin-Aware Menu helpers
  // -----------------------------------------------------------------

  function isMoreMenuOpen() {
    return els.moreMenu.classList.contains('is-open');
  }

  function openMoreMenu(evt) {
    const btnRect = els.moreMenuBtn.getBoundingClientRect();
    const menuRect = els.moreMenu.getBoundingClientRect();
    const triggerCenterX = (evt && evt.clientX) ? evt.clientX : btnRect.left + btnRect.width / 2;
    const originX = Math.max(12, Math.min(menuRect.width - 12, triggerCenterX - menuRect.left));
    els.moreMenu.style.setProperty('--menu-origin-x', `${originX}px`);
    els.moreMenu.style.setProperty('--menu-origin-y', '-7px');

    els.moreMenu.classList.add('is-open');
    els.moreMenu.setAttribute('aria-hidden', 'false');
    els.moreMenuBtn.setAttribute('aria-expanded', 'true');

    // Sync contextual menu states
    const hasSiteOverride = !!(state.host && state.settings && state.settings.sites && state.settings.sites[state.host]);
    els.menuClearSite.disabled = !hasSiteOverride;
    els.menuReloadTab.disabled = !state.tabId || state.restricted;
  }

  function closeMoreMenu() {
    if (!isMoreMenuOpen()) return;
    els.moreMenu.classList.remove('is-open');
    els.moreMenu.setAttribute('aria-hidden', 'true');
    els.moreMenuBtn.setAttribute('aria-expanded', 'false');
  }

  function showToast(msg) {
    if (!els.csToast) return;
    els.csToast.textContent = msg;
    els.csToast.classList.add('is-visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      els.csToast.classList.remove('is-visible');
    }, 1500);
  }

  // -----------------------------------------------------------------
  // Standard utilities
  // -----------------------------------------------------------------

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
  // Derived site / effective settings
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
    els.statusPill.textContent = state.restricted ? 'Blocked' : (effectiveOff ? 'Off' : 'Active');
    els.statusPill.classList.toggle('cs-off', state.restricted || effectiveOff);
    els.statusDot.classList.toggle('cs-off', state.restricted || effectiveOff);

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
    const bg = displayedColors.bg || custom.bg;
    const surface = displayedColors.surface || custom.surface;
    const text = displayedColors.text || custom.text;
    const accent = displayedColors.accent || custom.accent;

    els.colorBg.value = bg;
    els.colorSurface.value = surface;
    els.colorText.value = text;
    els.colorAccent.value = accent;

    if (els.hexBg) els.hexBg.textContent = bg;
    if (els.hexSurface) els.hexSurface.textContent = surface;
    if (els.hexText) els.hexText.textContent = text;
    if (els.hexAccent) els.hexAccent.textContent = accent;

    els.brightnessSlider.value = custom.brightness;
    els.contrastSlider.value = custom.contrast;
    els.warmthSlider.value = custom.warmth;
    els.brightnessVal.textContent = custom.brightness + '%';
    els.contrastVal.textContent = custom.contrast + '%';
    els.warmthVal.textContent = custom.warmth;

    positionTabPill(false);
  }

  function renderSwatches() {
    els.swatchGrid.innerHTML = '';
    const presets = getAllPresets().filter((p) => p.id !== 'custom');

    presets.forEach((p) => {
      const item = document.createElement('div');
      item.className = 'cs-swatch-item';
      item.dataset.presetId = p.id;
      item.title = p.label;
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');

      const sw = document.createElement('div');
      sw.className = 'cs-swatch';
      sw.style.background = `linear-gradient(135deg, ${p.bg} 0%, ${p.bg} 46%, ${p.surface} 46%, ${p.surface} 78%, ${p.accent} 78%)`;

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
        delBtn.setAttribute('aria-label', `Delete ${p.label}`);
        delBtn.textContent = '×';
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          deleteUserPreset(p.id);
          showToast('Preset deleted');
        });
        item.appendChild(delBtn);
      }

      item.addEventListener('click', (e) => selectPreset(p.id, e, item));
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectPreset(p.id, e, item);
        }
      });
      els.swatchGrid.appendChild(item);
    });
  }

  function renderSwatchSelection() {
    const mode = getActiveMode();
    let activePreset = null;
    if (mode === 'dark') activePreset = 'smartDark';
    else if (mode === 'light') activePreset = 'forcedLight';
    else if (mode === 'custom') activePreset = getActivePresetId();

    const presetObj = activePreset ? findPreset(activePreset) : null;
    if (els.activePresetLabel) {
      els.activePresetLabel.textContent = presetObj ? presetObj.label : 'Custom';
    }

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

  function selectMode(mode, evt, sourceEl) {
    pulseTabPill();
    runInkWipe(() => {
      updateActive((target) => {
        target.mode = mode;
        if (mode === 'custom') {
          if (!target.presetId || target.presetId === 'smartDark' || target.presetId === 'forcedLight') {
            target.presetId = 'catppuccinMocha';
          }
        }
      });
      render();
    }, evt, sourceEl);
  }

  function selectPreset(presetId, evt, sourceEl) {
    const preset = findPreset(presetId);
    if (!preset) return;
    runInkWipe(() => {
      updateActive((target) => {
        target.presetId = presetId;
        target.mode = preset.builtinMode ? preset.builtinMode : 'custom';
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
    }, evt, sourceEl);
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
    applyPopupTheme();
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
    applyPopupTheme();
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
    applyPopupTheme();
    render();

    els.saveBtn.textContent = 'Saved';
    showToast('Saved Custom ' + idx);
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
    applyPopupTheme();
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
  // Event wiring
  // -----------------------------------------------------------------

  function wireStaticEvents() {
    // 1. Toggle Squash + ink wipe on global on/off
    els.globalToggle.addEventListener('change', (e) => {
      const nextChecked = els.globalToggle.checked;
      runInkWipe(() => {
        state.settings.globalEnabled = nextChecked;
        persistImmediate();
        pushPreview();
        render();
        triggerToggleSquash(nextChecked);
      }, e, els.globalToggle.closest('.cs-switch'));
    });

    // 2. Tap Pill Glide + Wipe Ink on mode tabs
    document.querySelectorAll('.cs-tab').forEach((btn) => {
      btn.addEventListener('click', (e) => selectMode(btn.dataset.mode, e, btn));
    });

    // 3a. Origin-Aware floating menu
    els.moreMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isMoreMenuOpen()) closeMoreMenu();
      else openMoreMenu(e);
    });

    document.addEventListener('pointerdown', (e) => {
      if (!isMoreMenuOpen()) return;
      if (els.moreMenu.contains(e.target) || els.moreMenuBtn.contains(e.target)) return;
      closeMoreMenu();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isMoreMenuOpen()) {
        closeMoreMenu();
        els.moreMenuBtn.focus();
      }
    });

    els.menuCopyPalette.addEventListener('click', () => {
      closeMoreMenu();
      const colors = getDisplayedBaseColors();
      const custom = getActiveCustom();
      const payload = JSON.stringify({
        mode: getActiveMode(),
        presetId: getActivePresetId(),
        bg: colors.bg || custom.bg,
        surface: colors.surface || custom.surface,
        text: colors.text || custom.text,
        accent: colors.accent || custom.accent,
        brightness: custom.brightness,
        contrast: custom.contrast,
        warmth: custom.warmth
      }, null, 2);

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(payload)
          .then(() => showToast('Palette JSON copied'))
          .catch(() => showToast('Copy unavailable'));
      } else {
        showToast('Copy unavailable');
      }
    });

    els.menuResetSliders.addEventListener('click', () => {
      closeMoreMenu();
      updateActive((target) => {
        target.custom = target.custom || structuredClone(state.settings.custom);
        target.custom.brightness = 100;
        target.custom.contrast = 100;
        target.custom.warmth = 0;
      });
      render();
      showToast('Sliders reset');
    });

    els.menuReloadTab.addEventListener('click', () => {
      closeMoreMenu();
      if (state.tabId && !state.restricted) {
        chrome.tabs.reload(state.tabId);
        showToast('Tab reloaded');
      }
    });

    els.menuClearSite.addEventListener('click', (e) => {
      closeMoreMenu();
      if (!state.host || !state.settings.sites || !state.settings.sites[state.host]) return;
      runInkWipe(() => {
        delete state.settings.sites[state.host];
        persistImmediate();
        pushPreview();
        render();
      }, e, els.moreMenuBtn);
      showToast('Site override cleared');
    });

    // 3b. Origin-Aware Palette Studio collapsible
    els.studioToggle.addEventListener('click', (e) => {
      const expanded = els.studioToggle.getAttribute('aria-expanded') === 'true';
      const rect = els.studioToggle.getBoundingClientRect();
      const clickX = (e && e.clientX) ? e.clientX - rect.left : rect.width - 20;
      els.studioPanel.style.setProperty('--studio-origin-x', `${Math.max(12, Math.min(rect.width - 12, clickX))}px`);

      els.studioToggle.setAttribute('aria-expanded', String(!expanded));
      els.studioCollapse.classList.toggle('is-open', !expanded);
      els.studioCollapse.setAttribute('aria-hidden', String(expanded));
    });

    // Studio color tokens & sliders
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
      applyPopupTheme();
      render();
      showToast('Palette reset');
    });

    els.saveBtn.addEventListener('click', () => {
      saveUserPreset();
      persistImmediate();
    });

    // Footer pin checkbox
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
        showToast('Pinned to ' + state.host);
      } else {
        delete state.settings.sites[state.host];
        showToast('Unpinned site');
      }
      persistImmediate();
      pushPreview();
      applyPopupTheme();
      render();
    });
  }
})();
