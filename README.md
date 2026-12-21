# ChromaShift-for-testpad
A Manifest V3 browser extension for instant **Light**, **Dark**, **Preset**, and **Custom** page themes — with per-domain memory, live preview without reloading, and zero flash-of-unstyled-content (FOUC).
Built by [Dushyant Rana (@dushyantrana-afk)](https://github.com/dushyantrana-afk).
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
