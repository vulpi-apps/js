<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/window</code></h1>

<p>Native window, monitor, fullscreen, drag-and-drop, and DevTools bindings for <strong>Vulpi</strong>.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/window"><img src="https://img.shields.io/npm/v/@vulpi-apps/window?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/window` provides typed IPC controls for native desktop windows, monitor inspection, fullscreen and geometry management, DevTools toggling, main-webview drag-and-drop (`onDragDropEvent`), and `window:moved` / `window:resized` events.

## Install

```bash
npm install @vulpi-apps/window
```

## Quick Example

```ts
import { getCurrentWindow, getCurrentWebview } from "@vulpi-apps/window";

const win = getCurrentWindow();
await win.setTitle("My Cozy Vulpi App");
await win.center();

const webview = getCurrentWebview();
const unlisten = webview.onDragDropEvent((event) => {
  if (event.type === "drop") {
    console.log("Dropped files:", event.paths);
  }
});
```

---

<div align="center">
  <a href="https://vulpi-apps.github.io/docs/">Docs Hub</a> ·
  <a href="https://vulpi-apps.github.io/docs/security/">Security Posture</a> ·
  <a href="https://vulpi-apps.github.io/benchmarks/">Benchmarks</a> ·
  <a href="https://vulpi-apps.github.io/blog/migrating-dez-from-tauri-to-vulpi/">Dez Case Study</a> ·
  <a href="https://github.com/vulpi-apps/vulpi">GitHub</a>
</div>

## License

MIT — see [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
