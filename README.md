# ChromaShift-for-testpad
A Manifest V3 browser extension for instant **Light**, **Dark**, **Preset**, and **Custom** page themes — with per-domain memory, live preview without reloading, and zero flash-of-unstyled-content (FOUC).

Built by [Dushyant Rana (@dushyantrana-afk)](https://github.com/dushyantrana-afk).

---

## Screenshots

### Course View & Popup Controls
![ChromaShift popup on TestPad course modules page](./assets/course-popup.png)

### Dashboard & Expanded Palette Studio
![ChromaShift Palette Studio with Cyberpunk preset on TestPad dashboard](./assets/dashboard-studio.jpg)

### Coding Problem & Editor View
![Themed TestPad C programming problem and code editor](./assets/editor-dark.jpg)

---

## Features

- **Zero-FOUC Theme Bootstrap** — Runs at `document_start` with a brief visibility gate so pages paint directly into your chosen theme instead of flashing bright white first.
- **Smart Rendering Engine** — Parses CSS Color 3/4 formats (`hex`, `rgb`/`rgba`, `hsl`/`hsla`), maps backgrounds and surfaces by relative luminance, maintains readable contrast (targeting WCAG 4.5:1), and preserves images, video, canvas, and iframes.
- **Live Preview (No Reload)** — Theme mode, preset, color token, and slider adjustments update the active tab immediately over `chrome.tabs.sendMessage`.
- **SPA & Dynamic DOM Support** — Handles dynamically mounted elements and class updates via a `requestAnimationFrame`-batched `MutationObserver`.
- **Per-Domain Memory** — Pin a theme mode, preset, or custom palette to a specific host (like TestPad or any web app) while keeping a separate global default everywhere else.
- **Built-in & Custom Presets** — Includes Smart Dark, Clean Light, Catppuccin Mocha, Dracula, Nord, Solarized Sepia, and Cyberpunk Midnight, plus unlimited user-saved presets.
- **Palette Studio** — Edit `Bg`, `Surface`, `Text`, and `Accent` tokens with live hex readouts, plus `Brightness` (`50–150%`), `Contrast` (`50–150%`), and `Warmth` (`-100 to 100`) sliders.
- **Honest Toolbar Badge** — Displays active mode per tab (`DRK`, `LGT`, `CST`, or blank when off/unavailable) and flags restricted browser-internal or Web Store pages clearly.
- **100% Local & Private** — All preferences, overrides, and saved presets live in `chrome.storage.local`. Zero analytics, zero external servers, zero network requests.

---

## Popup UI & Motion System

The popup uses a clean, restraint-first instrument aesthetic with adaptive dark/light polarity and five hardware-accelerated micro-interactions (all respecting `prefers-reduced-motion`):

| Interaction | Behavior |
| --- | --- |
| **Toggle Squash** | Tactile squash-and-stretch detent on the global power switch thumb on press and toggle. |
| **Tap Pill Glide** | Shared spring-eased indicator pill that smoothly glides and morphs across `Off` / `Light` / `Dark` / `Custom`. |
| **Origin-Aware Menu** | Both the header quick-actions menu (`⋯`) and collapsible Palette Studio compute `transform-origin` directly from the trigger/click position. |
| **Spotlight Border** | Cursor-tracked radial sheen and masked 1px hairline border glow across the popup shell and cards. |
| **Theme Mode Wipe Ink** | Circular `clip-path` ink wipe via the View Transitions API (with CSS fallback) expanding from the click origin on mode, preset, and power changes. |

Quick actions inside the `⋯` menu:
- **Copy palette JSON** — copies the active mode, hex tokens, and slider values to the clipboard.
- **Reset sliders** — resets Brightness (`100%`), Contrast (`100%`), and Warmth (`0`).
- **Reload active tab** — reloads the current tab for a fresh paint.
- **Clear site override** — removes the pinned configuration for the active host.

---

## Installation (Unpacked)

Requires a Chromium-based browser (`Chrome 102+`, Edge, Brave, Arc, etc.).

1. Clone this repository or download and extract the ZIP:
   ```bash
   git clone https://github.com/dushyantrana-afk/chromashift.git
   ```
2. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the `chromashift` folder.
5. Pin **ChromaShift-for-testpad** to your toolbar.

---

## Usage

1. Open any `http://`, `https://`, or `file://` page and click the **ChromaShift-for-testpad** toolbar icon.
2. Toggle the top-right switch to enable or disable ChromaShift globally.
3. Pick **Off**, **Light**, **Dark**, or **Custom** from the mode bar, or click any preset swatch directly.
4. Expand **Palette Studio** to customize `Bg`, `Surface`, `Text`, and `Accent` colors or tune `Brightness`, `Contrast`, and `Warmth`, then click **Save Preset** to store it.
5. Check **Pin setting to `<domain>`** to lock a theme specifically for that site without affecting your global default.

> **Note:** Browser-internal pages (`chrome://`, `edge://`, `brave://`, `about:`, `devtools://`, `view-source:`) and extension web stores block content scripts by policy. ChromaShift detects these automatically and displays an unavailable notice.

---

## Built-in Presets

| Preset | Background | Surface | Text | Accent |
| --- | --- | --- | --- | --- |
| Smart Dark | `#121214` | `#1e1e21` | `#e9e9ec` | `#8ab4f8` |
| Clean Light | `#fafafa` | `#ffffff` | `#18181b` | `#2563eb` |
| Catppuccin Mocha | `#1e1e2e` | `#313244` | `#cdd6f4` | `#cba6f7` |
| Dracula | `#282a36` | `#44475a` | `#f8f8f2` | `#bd93f9` |
| Nord | `#2e3440` | `#3b4252` | `#eceff4` | `#88c0d0` |
| Solarized Sepia | `#fdf6e3` | `#eee8d5` | `#586e75` | `#b58900` |
| Cyberpunk Midnight | `#0d0221` | `#1a0b2e` | `#f6f6f6` | `#ff2a6d` |

---

## Project Structure

```text
chromashift/
├── manifest.json     # MV3 manifest (ChromaShift-for-testpad v1.0.1)
├── background.js     # Service worker: default seeding & per-tab badge/title updates
├── content.js        # Zero-FOUC gate, luminance/contrast engine, SPA observer
├── popup.html        # Popup layout & controls
├── popup.css         # Design tokens, adaptive themes, spotlight borders & animations
├── popup.js          # Storage sync, live preview, ink wipe & interaction controllers
├── icons/            # Extension icons (16, 32, 48, 128 px)
└── assets/           # README screenshots
```

---

## Permissions

| Permission | Why it's used |
| --- | --- |
| `storage` | Persists global defaults, custom palettes, saved presets, and pinned per-domain overrides locally. |
| `tabs` | Reads the active tab URL for domain pinning, badge labels, and restricted-page detection. |
| `activeTab` | Enables live preview updates and manual tab reload from the popup. |
| `scripting` | Injects `content.js` on demand if a tab was already open before installing/reloading the extension. |
| `<all_urls>` | Applies themes at `document_start` across websites with zero FOUC. |

---

## Privacy

ChromaShift-for-testpad collects no telemetry, sends no network requests, and stores all settings locally inside `chrome.storage.local`.

---

## Contributing

Issues and pull requests are welcome:

1. Fork the repository.
2. Create a feature branch (`git checkout -b feat/your-change`).
3. Verify there are no console errors in the popup or content script.
4. Open a pull request describing what changed.

---


## Author

**Dushyant Rana** — [@dushyantrana-afk](https://github.com/dushyantrana-afk)
