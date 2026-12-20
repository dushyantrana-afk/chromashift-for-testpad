/**
 * ChromaShift - content.js
 * Injected at document_start on every top-level frame.
 * Responsible for:
 *   1. Zero-FOUC theme bootstrap (reads cached settings, paints before first frame).
 *   2. The "Smart Rendering Engine": semantic luminance mapping, WCAG 4.5:1
 *      contrast-safe recoloring, and non-destructive media/SVG handling.
 *   3. SPA support via a rAF-batched MutationObserver (childList + class attributes).
 *   4. Instant live preview messages from the popup (no reload required).
 */
(() => {
  'use strict';

  if (window.__chromaShiftInjected) return;
  window.__chromaShiftInjected = true;

  // ---------------------------------------------------------------------
  // 1. Constants / preset definitions (kept in sync with popup.js)
  // ---------------------------------------------------------------------

  const STORAGE_KEY = 'chromashift';
  const STYLE_ID = 'chromashift-engine-style';
  const GATE_ID = 'chromashift-gate';
  const ROLE_ATTR = 'data-cs-role';
  const SKIP_ATTR = 'data-cs-skip';
  const DIM_ATTR = 'data-cs-dim';
  const PROCESSED_ATTR = 'data-cs-processed';
  const ORIG_COLOR_ATTR = 'data-cs-orig-color';
  const ICON_FILL_ATTR = 'data-cs-orig-fill';
  const ICON_STROKE_ATTR = 'data-cs-orig-stroke';

  const SVG_SHAPE_TAGS = new Set([
    'PATH', 'CIRCLE', 'RECT', 'POLYGON', 'POLYLINE', 'LINE', 'ELLIPSE', 'USE'
  ]);
  const SKIPPABLE_TAGS = new Set([
    'SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'HEAD', 'TITLE',
    'IMG', 'VIDEO', 'CANVAS', 'PICTURE', 'IFRAME', 'OBJECT', 'EMBED'
  ]);
  const MEDIA_WRAPPER_TAGS = new Set(['IMG', 'PICTURE', 'CANVAS', 'VIDEO']);
  const FORM_SURFACE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON']);
  const NON_SURFACE_INPUT_TYPES = new Set(['checkbox', 'radio', 'range', 'color', 'file', 'hidden', 'image']);

  const OPACITY_FLOOR = 0.65;

  const PRESETS = {
    catppuccinMocha: { label: 'Catppuccin Mocha', bg: '#1e1e2e', surface: '#313244', text: '#cdd6f4', accent: '#cba6f7' },
    dracula: { label: 'Dracula', bg: '#282a36', surface: '#44475a', text: '#f8f8f2', accent: '#bd93f9' },
    nord: { label: 'Nord', bg: '#2e3440', surface: '#3b4252', text: '#eceff4', accent: '#88c0d0' },
    solarizedWarm: { label: 'Solarized Sepia', bg: '#fdf6e3', surface: '#eee8d5', text: '#586e75', accent: '#b58900' },
    cyberpunkMidnight: { label: 'Cyberpunk Midnight', bg: '#0d0221', surface: '#1a0b2e', text: '#f6f6f6', accent: '#ff2a6d' }
  };

  const SMART_DARK = { bg: '#121214', surface: '#1e1e21', text: '#e9e9ec', accent: '#8ab4f8' };
  const FORCED_LIGHT = { bg: '#fafafa', surface: '#ffffff', text: '#18181b', accent: '#1a73e8' };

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

  // ---------------------------------------------------------------------
  // 2. Zero-FOUC gate - runs synchronously at document_start
  // ---------------------------------------------------------------------

  const href = location.href || '';
  const isRestricted = RESTRICTED_PREFIXES.some((p) => href.startsWith(p));

  if (!isRestricted && document.documentElement) {
    try {
      const gate = document.createElement('style');
      gate.id = GATE_ID;
      gate.textContent = 'html{visibility:hidden !important;}';
      document.documentElement.appendChild(gate);
      setTimeout(revealPage, 140);
    } catch { /* ignore */ }
  }

  function revealPage() {
    const g = document.getElementById(GATE_ID);
    if (g) g.remove();
  }

  // ---------------------------------------------------------------------
  // 3. Color math: CSS Color 3/4 parser, sRGB <-> HSL, relative luminance, WCAG
  // ---------------------------------------------------------------------

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function parseAlpha(str) {
    if (str === undefined || str === null || str === '') return 1;
    const s = String(str).trim();
    if (s.endsWith('%')) return clamp(parseFloat(s) / 100, 0, 1);
    const n = parseFloat(s);
    return Number.isNaN(n) ? 1 : clamp(n, 0, 1);
  }

  function parseRgbChan(str) {
    const s = String(str).trim();
    if (s.endsWith('%')) return clamp((parseFloat(s) / 100) * 255, 0, 255);
    return clamp(parseFloat(s), 0, 255);
  }

  // Supports #rgb, #rgba, #rrggbb, #rrggbbaa, legacy comma rgb()/rgba(),
  // modern CSS Color 4 space-separated rgb(r g b / a), hsl()/hsla(), and 'transparent'.
  function parseColor(str) {
    if (!str) return null;
    const s = str.trim().toLowerCase();
    if (s === 'transparent' || s === 'none') return { r: 0, g: 0, b: 0, a: 0 };

    let m = s.match(/^#([0-9a-f]{3,4})$/i);
    if (m) {
      const h = m[1];
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
        a: h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1
      };
    }

    m = s.match(/^#([0-9a-f]{6}|[0-9a-f]{8})$/i);
    if (m) {
      const hex = m[1];
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1
      };
    }

    m = s.match(/^rgba?\(\s*([\d.%]+)\s*,\s*([\d.%]+)\s*,\s*([\d.%]+)\s*(?:,\s*([\d.%]+)\s*)?\)$/i);
    if (m) {
      return {
        r: parseRgbChan(m[1]),
        g: parseRgbChan(m[2]),
        b: parseRgbChan(m[3]),
        a: parseAlpha(m[4])
      };
    }

    m = s.match(/^rgba?\(\s*([\d.%]+)\s+([\d.%]+)\s+([\d.%]+)\s*(?:\/\s*([\d.%]+)\s*)?\)$/i);
    if (m) {
      return {
        r: parseRgbChan(m[1]),
        g: parseRgbChan(m[2]),
        b: parseRgbChan(m[3]),
        a: parseAlpha(m[4])
      };
    }

    m = s.match(/^hsla?\(\s*([-\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%\s*(?:[,/]\s*([\d.%]+)\s*)?\)$/i);
    if (m) {
      const rgb = hslToRgb(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
      return { r: rgb.r, g: rgb.g, b: rgb.b, a: parseAlpha(m[4]) };
    }

    return null;
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        default: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return { h: h * 360, s: s * 100, l: l * 100 };
  }

  function hslToRgb(h, s, l) {
    h = (((h % 360) + 360) % 360) / 360;
    s = clamp(s, 0, 100) / 100;
    l = clamp(l, 0, 100) / 100;
    if (s === 0) {
      const v = Math.round(l * 255);
      return { r: v, g: v, b: v };
    }
    function hue2rgb(p, q, t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return {
      r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
      g: Math.round(hue2rgb(p, q, h) * 255),
      b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
    };
  }

  // WCAG 2.1 sRGB linearized relative luminance (exact cutoff 0.04045)
  function relativeLuminance(r, g, b) {
    function chan(c) {
      c /= 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
  }

  function contrastRatio(rgb1, rgb2) {
    const l1 = relativeLuminance(rgb1.r, rgb1.g, rgb1.b) + 0.05;
    const l2 = relativeLuminance(rgb2.r, rgb2.g, rgb2.b) + 0.05;
    return l1 > l2 ? l1 / l2 : l2 / l1;
  }

  function toHex(rgb) {
    function h(v) { return clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'); }
    return '#' + h(rgb.r) + h(rgb.g) + h(rgb.b);
  }

  // Binary-searches lightness toward 0 or 100 to guarantee >= target contrast
  // while preserving original hue & saturation as closely as mathematically possible.
  function ensureContrast(textColorStr, bgHex, target = 4.5) {
    const text = parseColor(textColorStr);
    const bg = parseColor(bgHex);
    if (!text || !bg) return textColorStr;
    if (contrastRatio(text, bg) >= target) return toHex(text);

    const hsl = rgbToHsl(text.r, text.g, text.b);
    const bgLum = relativeLuminance(bg.r, bg.g, bg.b);

    const whiteContrast = contrastRatio({ r: 255, g: 255, b: 255 }, bg);
    const blackContrast = contrastRatio({ r: 0, g: 0, b: 0 }, bg);
    const goLighter = whiteContrast >= blackContrast;

    let lo = hsl.l;
    let hi = goLighter ? 100 : 0;
    let best = null;

    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      const cand = hslToRgb(hsl.h, hsl.s, mid);
      if (contrastRatio(cand, bg) >= target) {
        best = cand;
        hi = mid;
      } else {
        lo = mid;
      }
    }

    if (best) return toHex(best);
    return bgLum > 0.179 ? '#000000' : '#ffffff';
  }

  // ---------------------------------------------------------------------
  // 4. Palette resolution (mode + preset + brightness/contrast/warmth)
  // ---------------------------------------------------------------------

  // True color-temperature / sepia shift that ALSO works on achromatic grays
  // (#121214, #fafafa, #18181b) where HSL saturation is 0!
  function applyWarmth(hex, warmth) {
    if (!warmth) return hex;
    const c = parseColor(hex);
    if (!c) return hex;
    const t = clamp(warmth, -100, 100) / 100;
    const r = clamp(c.r + t * 22, 0, 255);
    const g = clamp(c.g + t * 7, 0, 255);
    const b = clamp(c.b - t * 24, 0, 255);
    return toHex({ r, g, b });
  }

  function applyBrightnessContrast(hex, brightness, contrast) {
    const c = parseColor(hex);
    if (!c) return hex;
    const b = (brightness === undefined ? 100 : brightness) / 100;
    const k = (contrast === undefined ? 100 : contrast) / 100;
    function ch(v) {
      v = v * b;
      v = (v - 127.5) * k + 127.5;
      return clamp(v, 0, 255);
    }
    return toHex({ r: ch(c.r), g: ch(c.g), b: ch(c.b) });
  }

  function resolvePalette(effective, userPresets) {
    let base;
    if (effective.mode === 'light') {
      base = { ...FORCED_LIGHT };
    } else if (effective.mode === 'dark') {
      base = { ...SMART_DARK };
    } else if (effective.mode === 'custom') {
      const presetId = effective.presetId;
      const userMatch = Array.isArray(userPresets)
        ? userPresets.find((p) => p.id === presetId)
        : null;
      if (presetId && PRESETS[presetId]) {
        base = { ...PRESETS[presetId] };
      } else if (userMatch) {
        base = { ...userMatch };
      } else {
        base = { ...(effective.custom || DEFAULT_SETTINGS.custom) };
      }
    } else {
      return null; // 'off'
    }

    const c = effective.custom || DEFAULT_SETTINGS.custom;
    const brightness = c.brightness !== undefined ? c.brightness : 100;
    const contrast = c.contrast !== undefined ? c.contrast : 100;
    const warmth = c.warmth || 0;

    const palette = {
      bg: base.bg,
      surface: base.surface,
      text: base.text,
      accent: base.accent
    };

    ['bg', 'surface'].forEach((k) => {
      palette[k] = applyWarmth(applyBrightnessContrast(palette[k], brightness, contrast), warmth);
    });

    palette.text = applyWarmth(applyBrightnessContrast(palette.text, clamp(brightness, 75, 125), 100), warmth * 0.35);
    palette.text = ensureContrast(palette.text, palette.bg, 4.5);
    palette.accent = ensureContrast(palette.accent, palette.bg, 3.0);

    const surfaceRgb = parseColor(palette.surface);
    const bgRgb = parseColor(palette.bg);
    const borderLum = relativeLuminance(surfaceRgb.r, surfaceRgb.g, surfaceRgb.b);
    const borderHsl = rgbToHsl(surfaceRgb.r, surfaceRgb.g, surfaceRgb.b);
    borderHsl.l = clamp(borderHsl.l + (borderLum > 0.5 ? -12 : 14), 0, 100);
    palette.border = toHex(hslToRgb(borderHsl.h, borderHsl.s, borderHsl.l));

    const surf2Hsl = rgbToHsl(surfaceRgb.r, surfaceRgb.g, surfaceRgb.b);
    surf2Hsl.l = clamp(surf2Hsl.l + (borderLum > 0.5 ? -5 : 6), 0, 100);
    palette.surfaceAlt = toHex(hslToRgb(surf2Hsl.h, surf2Hsl.s, surf2Hsl.l));

    const textParsed = parseColor(palette.text);
    const mutedHsl = rgbToHsl(textParsed.r, textParsed.g, textParsed.b);
    const bgLum = relativeLuminance(bgRgb.r, bgRgb.g, bgRgb.b);
    mutedHsl.l = clamp(mutedHsl.l + (bgLum > 0.5 ? 18 : -18), 10, 90);
    palette.mutedText = ensureContrast(toHex(hslToRgb(mutedHsl.h, mutedHsl.s, mutedHsl.l)), palette.bg, 4.5);

    palette.textOnSurface = ensureContrast(palette.text, palette.surface, 4.5);
    palette.accentOnSurface = ensureContrast(palette.accent, palette.surface, 3.0);
    palette.dark = bgLum < 0.5;
    palette.bgLum = bgLum;

    return palette;
  }

  // ---------------------------------------------------------------------
  // 5. Settings resolution (global + per-site pin)
  // ---------------------------------------------------------------------

  function getSiteKey() {
    if (location.protocol === 'file:') return 'local-file';
    return location.hostname || '';
  }

  function deepMergeSettings(override) {
    const out = structuredClone(DEFAULT_SETTINGS);
    if (!override || typeof override !== 'object') return out;
    Object.keys(override).forEach((k) => {
      if (k === 'custom' && override.custom && typeof override.custom === 'object') {
        Object.assign(out.custom, override.custom);
      } else if (override[k] !== undefined) {
        out[k] = override[k];
      }
    });
    return out;
  }

  function getEffectiveSettings(settings) {
    const host = getSiteKey();
    const site = host && settings.sites ? settings.sites[host] : null;
    if (!settings.globalEnabled) {
      return { mode: 'off', custom: settings.custom };
    }
    if (site && site.pinned) {
      return {
        mode: site.mode || settings.defaultMode,
        presetId: site.presetId || settings.defaultPresetId,
        custom: site.custom ? { ...DEFAULT_SETTINGS.custom, ...site.custom } : settings.custom
      };
    }
    return {
      mode: settings.defaultMode,
      presetId: settings.defaultPresetId,
      custom: settings.custom
    };
  }

  // ---------------------------------------------------------------------
  // 6. Base stylesheet (Phase 1: instant, non-destructive override)
  // ---------------------------------------------------------------------

  function buildBaseCSS(p) {
    if (!p) return '';
    return [
      ':root{',
      '  --cs-bg:' + p.bg + ';',
      '  --cs-surface:' + p.surface + ';',
      '  --cs-surface-alt:' + p.surfaceAlt + ';',
      '  --cs-text:' + p.text + ';',
      '  --cs-text-on-surface:' + p.textOnSurface + ';',
      '  --cs-muted:' + p.mutedText + ';',
      '  --cs-accent:' + p.accent + ';',
      '  --cs-accent-surface:' + p.accentOnSurface + ';',
      '  --cs-border:' + p.border + ';',
      '  color-scheme:' + (p.dark ? 'dark' : 'light') + ';',
      '}',
      'html,body{background-color:var(--cs-bg) !important;color:var(--cs-text) !important;border-color:var(--cs-border) !important;}',
      'img,video,canvas,picture,svg,iframe,[' + SKIP_ATTR + ']{filter:none !important;}',
      'a,a:visited{color:var(--cs-accent) !important;}',
      '[' + ROLE_ATTR + '="elevated"] a{color:var(--cs-accent-surface) !important;}',
      '::selection{background:var(--cs-accent) !important;color:var(--cs-bg) !important;}',
      'input::placeholder,textarea::placeholder{color:var(--cs-muted) !important;opacity:0.85 !important;}',
      'hr{border-color:var(--cs-border) !important;}',
      'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]):not([type="image"]),textarea,select{',
      '  background-color:var(--cs-surface-alt) !important;',
      '  color:var(--cs-text-on-surface) !important;',
      '  border-color:var(--cs-border) !important;',
      '  caret-color:var(--cs-text-on-surface) !important;',
      '}',
      '[contenteditable],[contenteditable="true"]{caret-color:var(--cs-text) !important;}',
      '[' + DIM_ATTR + ']:not(:hover):not(:focus):not(:focus-within){opacity:' + OPACITY_FLOOR + ' !important;}',
      '[' + ROLE_ATTR + '="base-bg"]{background-color:var(--cs-bg) !important;color:var(--cs-text) !important;border-color:var(--cs-border) !important;}',
      '[' + ROLE_ATTR + '="elevated"]{background-color:var(--cs-surface) !important;color:var(--cs-text-on-surface) !important;border-color:var(--cs-border) !important;}',
      '.monaco-editor .cursor,.cm-cursor,.CodeMirror-cursor,.ace_cursor{background-color:var(--cs-text) !important;border-color:var(--cs-text) !important;opacity:1 !important;}'
    ].join('\n');
  }

  function installStylesheet(css) {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    if (el.textContent !== css) {
      el.textContent = css;
    }
  }

  function removeStylesheet() {
    const el = document.getElementById(STYLE_ID);
    if (el) el.remove();
    document.querySelectorAll(
      '[' + ROLE_ATTR + '],[' + PROCESSED_ATTR + '],[' + DIM_ATTR + ']'
    ).forEach((n) => {
      n.removeAttribute(ROLE_ATTR);
      n.removeAttribute(PROCESSED_ATTR);
      n.removeAttribute(ORIG_COLOR_ATTR);
      n.removeAttribute(DIM_ATTR);
      n.removeAttribute(ICON_FILL_ATTR);
      n.removeAttribute(ICON_STROKE_ATTR);
      n.style.removeProperty('color');
      n.style.removeProperty('fill');
      n.style.removeProperty('stroke');
    });
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    classificationStarted = false;
  }

  // ---------------------------------------------------------------------
  // 7. Phase 2: Semantic Luminance Mapping
  // ---------------------------------------------------------------------

  function shouldSkipSvg(svgNode) {
    const rect = svgNode.getBoundingClientRect ? svgNode.getBoundingClientRect() : null;
    if (rect && (rect.width > 64 || rect.height > 64)) return true;
    const wAttr = parseFloat(svgNode.getAttribute('width'));
    const hAttr = parseFloat(svgNode.getAttribute('height'));
    if ((wAttr && wAttr > 64) || (hAttr && hAttr > 64)) return true;
    return false;
  }

  function isSkippable(node) {
    const tag = node.tagName;
    if (!tag) return true;
    const upper = tag.toUpperCase();
    if (SKIPPABLE_TAGS.has(upper)) return true;
    if (upper === 'SVG') return true;
    if (node.hasAttribute(SKIP_ATTR) || node.closest('[' + SKIP_ATTR + ']')) return true;
    if (SVG_SHAPE_TAGS.has(upper)) {
      const ownerSvg = node.closest('svg');
      if (ownerSvg && shouldSkipSvg(ownerSvg)) return true;
    }
    return false;
  }

  function wrapsMediaDirectly(node) {
    const kids = node.children;
    for (let i = 0; i < kids.length; i++) {
      if (MEDIA_WRAPPER_TAGS.has(kids[i].tagName.toUpperCase())) return true;
    }
    return false;
  }

  function colorsApproxEqual(a, b, tol = 4) {
    return Math.abs(a.r - b.r) <= tol && Math.abs(a.g - b.g) <= tol && Math.abs(a.b - b.b) <= tol;
  }

  const DIM_INTERACTIVE_TAGS = new Set(['BUTTON', 'A', 'SUMMARY']);
  const DIM_INTERACTIVE_ROLES = new Set(['button', 'link', 'tab', 'menuitem']);

  function checkDimControl(node, cs) {
    const upper = node.tagName.toUpperCase();
    const isInteractive = DIM_INTERACTIVE_TAGS.has(upper) ||
      DIM_INTERACTIVE_ROLES.has(node.getAttribute('role'));
    if (!isInteractive) return;
    if (node.disabled || node.getAttribute('aria-disabled') === 'true') return;
    const opacity = parseFloat(cs.opacity);
    if (!Number.isNaN(opacity) && opacity > 0 && opacity < OPACITY_FLOOR) {
      node.setAttribute(DIM_ATTR, '1');
    }
  }

  function getContextBackgroundHex(node, palette) {
    const surfaceAncestor = node.closest('[' + ROLE_ATTR + '="elevated"]');
    return surfaceAncestor ? palette.surface : palette.bg;
  }

  function fixSvgShape(node, cs, palette) {
    let fixedAny = false;
    const elementColor = parseColor(cs.color);
    const contextBgHex = getContextBackgroundHex(node, palette);
    const bgRgb = parseColor(contextBgHex);

    ['fill', 'stroke'].forEach((prop) => {
      const attrVal = node.getAttribute(prop);
      if (attrVal && /^\s*currentcolor\s*$/i.test(attrVal)) return;
      const val = cs[prop];
      if (!val || val === 'none' || /currentcolor/i.test(val) || val.startsWith('url(')) return;
      const color = parseColor(val);
      if (!color || color.a < 0.05) return;
      if (elementColor && colorsApproxEqual(color, elementColor, 2)) return;
      if (contrastRatio(color, bgRgb) >= 3.0) return;
      node.setAttribute(prop === 'fill' ? ICON_FILL_ATTR : ICON_STROKE_ATTR, val);
      fixedAny = true;
    });
    if (fixedAny) node.setAttribute(ROLE_ATTR, 'icon-check');
  }

  function isAccentButton(bgRgb) {
    const hsl = rgbToHsl(bgRgb.r, bgRgb.g, bgRgb.b);
    return hsl.s > 55 && hsl.l > 22 && hsl.l < 72;
  }

  function classifyElement(node, palette) {
    if (node.nodeType !== 1 || node === document.documentElement || node === document.body) return;
    if (node.hasAttribute(PROCESSED_ATTR)) return;
    node.setAttribute(PROCESSED_ATTR, '1');
    if (isSkippable(node)) return;

    let cs;
    try {
      cs = getComputedStyle(node);
    } catch {
      return;
    }

    const upper = node.tagName.toUpperCase();
    if (SVG_SHAPE_TAGS.has(upper)) {
      fixSvgShape(node, cs, palette);
      return;
    }

    if (FORM_SURFACE_TAGS.has(upper) && upper !== 'BUTTON') {
      const type = (node.getAttribute('type') || '').toLowerCase();
      if (!NON_SURFACE_INPUT_TYPES.has(type)) return;
    }

    checkDimControl(node, cs);

    const hasBgImage = cs.backgroundImage && cs.backgroundImage !== 'none';
    const bg = parseColor(cs.backgroundColor);

    if (bg && bg.a > 0.08 && !hasBgImage) {
      if (wrapsMediaDirectly(node)) {
        return;
      }

      if ((upper === 'BUTTON' || upper === 'A' || upper === 'SPAN') && isAccentButton(bg)) {
        const fg = parseColor(cs.color);
        if (fg && contrastRatio(fg, bg) < 4.5) {
          node.style.setProperty('color', ensureContrast(cs.color, toHex(bg), 4.5), 'important');
        }
        return;
      }

      const lum = relativeLuminance(bg.r, bg.g, bg.b);
      const hsl = rgbToHsl(bg.r, bg.g, bg.b);
      const hasVisibleBorder = parseFloat(cs.borderTopWidth) > 0 && parseColor(cs.borderTopColor)?.a > 0.08;
      const hasShadow = cs.boxShadow && cs.boxShadow !== 'none';
      const isCardLikeTag = upper === 'NAV' || upper === 'HEADER' || upper === 'ASIDE' ||
        upper === 'DIALOG' || upper === 'MENU' || upper === 'PRE' || upper === 'CODE' ||
        upper === 'BLOCKQUOTE' || upper === 'BUTTON' || upper === 'TH';

      const isPureCanvasTone = (lum > 0.93 || lum < 0.03) && hsl.s < 12;
      if (isPureCanvasTone && !hasVisibleBorder && !hasShadow && !isCardLikeTag) {
        node.setAttribute(ROLE_ATTR, 'base-bg');
      } else {
        node.setAttribute(ROLE_ATTR, 'elevated');
      }
      return;
    }

    const fg = parseColor(cs.color);
    if (!fg || fg.a < 0.05) return;

    const contextBgHex = getContextBackgroundHex(node, palette);
    const expectedTextHex = contextBgHex === palette.surface ? palette.textOnSurface : palette.text;
    const expectedRgb = parseColor(expectedTextHex);
    if (expectedRgb && colorsApproxEqual(fg, expectedRgb)) return;

    node.setAttribute(ORIG_COLOR_ATTR, cs.color);
    node.setAttribute(ROLE_ATTR, 'text-check');
  }

  function reapplyTextFixes(palette) {
    if (!palette) return;
    const nodes = document.querySelectorAll('[' + ROLE_ATTR + '="text-check"]');
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const orig = node.getAttribute(ORIG_COLOR_ATTR);
      const fg = parseColor(orig);
      if (!fg) continue;
      const targetBgHex = getContextBackgroundHex(node, palette);
      const bgRgb = parseColor(targetBgHex);
      if (contrastRatio(fg, bgRgb) >= 4.5) {
        node.style.removeProperty('color');
      } else {
        node.style.setProperty('color', ensureContrast(orig, targetBgHex, 4.5), 'important');
      }
    }
  }

  function reapplyIconFixes(palette) {
    if (!palette) return;
    const nodes = document.querySelectorAll('[' + ROLE_ATTR + '="icon-check"]');
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const targetBgHex = getContextBackgroundHex(node, palette);
      const bgRgb = parseColor(targetBgHex);
      [['fill', ICON_FILL_ATTR], ['stroke', ICON_STROKE_ATTR]].forEach(([prop, attrName]) => {
        const orig = node.getAttribute(attrName);
        if (!orig) return;
        const c = parseColor(orig);
        if (!c) return;
        if (contrastRatio(c, bgRgb) >= 3.0) {
          node.style.removeProperty(prop);
        } else {
          node.style.setProperty(prop, ensureContrast(orig, targetBgHex, 3.0), 'important');
        }
      });
    }
  }

  const CLASSIFY_CHUNK_SIZE = 750;

  function scheduleIdle(fn) {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(fn, { timeout: 100 });
    } else {
      setTimeout(fn, 0);
    }
  }

  function runClassificationPass(root, palette, onDone) {
    if (!palette || !root) {
      if (onDone) onDone();
      return;
    }
    const queue = root.nodeType === 1 ? [root] : [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, null);
    let n;
    while ((n = walker.nextNode())) queue.push(n);

    let i = 0;
    function processChunk() {
      if (!currentPalette) {
        if (onDone) onDone();
        return;
      }
      const end = Math.min(i + CLASSIFY_CHUNK_SIZE, queue.length);
      for (; i < end; i++) classifyElement(queue[i], currentPalette);
      if (i < queue.length) {
        scheduleIdle(processChunk);
      } else if (onDone) {
        onDone();
      }
    }
    processChunk();
  }

  // ---------------------------------------------------------------------
  // 8. SPA support: rAF-batched MutationObserver (childList + class changes)
  // ---------------------------------------------------------------------

  const pendingNodes = new Set();
  let rafScheduled = false;
  let observer = null;
  let currentPalette = null;
  let classificationStarted = false;

  function scheduleBatch() {
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      if (!currentPalette) {
        pendingNodes.clear();
        return;
      }
      const batch = Array.from(pendingNodes);
      pendingNodes.clear();
      batch.forEach((n) => {
        if (n.isConnected) runClassificationPass(n, currentPalette);
      });
      reapplyTextFixes(currentPalette);
      reapplyIconFixes(currentPalette);
    });
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type === 'childList') {
          const added = m.addedNodes;
          for (let j = 0; j < added.length; j++) {
            if (added[j].nodeType === 1) pendingNodes.add(added[j]);
          }
        } else if (m.type === 'attributes' && m.target && m.target.nodeType === 1) {
          const t = m.target;
          if (!t.hasAttribute(ROLE_ATTR)) {
            t.removeAttribute(PROCESSED_ATTR);
            pendingNodes.add(t);
          }
        }
      }
      if (pendingNodes.size > 0) scheduleBatch();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class']
    });
  }

  // ---------------------------------------------------------------------
  // 9. Apply / teardown
  // ---------------------------------------------------------------------

  function applySettings(rawSettings) {
    const settings = deepMergeSettings(rawSettings);
    const effective = getEffectiveSettings(settings);
    const palette = resolvePalette(effective, settings.userPresets);
    currentPalette = palette;

    if (!palette) {
      removeStylesheet();
      revealPage();
      return;
    }

    installStylesheet(buildBaseCSS(palette));
    revealPage();
    reapplyTextFixes(palette);
    reapplyIconFixes(palette);

    if (classificationStarted) return;
    classificationStarted = true;

    const kickoff = () => {
      if (!currentPalette) return;
      runClassificationPass(document.body || document.documentElement, currentPalette, () => {
        reapplyTextFixes(currentPalette);
        reapplyIconFixes(currentPalette);
        startObserver();
      });
    };

    if (document.body) {
      kickoff();
    } else {
      document.addEventListener('DOMContentLoaded', kickoff, { once: true });
    }
  }

  function loadAndApply() {
    if (isRestricted) return;
    try {
      chrome.storage.local.get([STORAGE_KEY], (data) => {
        if (chrome.runtime.lastError) {
          revealPage();
          return;
        }
        applySettings(data[STORAGE_KEY] || {});
      });
    } catch {
      revealPage();
    }
  }

  loadAndApply();

  window.addEventListener('load', () => {
    if (!currentPalette) return;
    reapplyTextFixes(currentPalette);
    reapplyIconFixes(currentPalette);
  }, { once: true });

  // ---------------------------------------------------------------------
  // 10. Messages from popup + cross-tab storage sync
  // ---------------------------------------------------------------------

  try {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || msg.target !== 'chromashift-content') return false;
      if (msg.type === 'PREVIEW_SETTINGS') {
        applySettings(msg.settings || {});
        sendResponse({ ok: true });
        return false;
      }
      if (msg.type === 'GET_STATUS') {
        sendResponse({ ok: true, restricted: isRestricted, host: getSiteKey() });
        return false;
      }
      return false;
    });
  } catch { /* ignore in non-extension contexts */ }

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[STORAGE_KEY]) {
        applySettings(changes[STORAGE_KEY].newValue || {});
      }
    });
  } catch { /* ignore */ }
})();
