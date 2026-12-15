<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/api</code></h1>

<p>Canonical TypeScript runtime SDK for <strong>Vulpi</strong> desktop and mobile applications.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/api"><img src="https://img.shields.io/npm/v/@vulpi-apps/api?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/api` is the primary typed bridge over `window.__vulpi__` (supporting WebKit `window.webkit.messageHandlers.vulpi`, WebView2, and Android `window.vulpiAndroid.postMessage` fallback) for calling native V commands, streaming data over backpressure-aware `Channel`s, transferring binary payloads, listening to host & mobile lifecycle events, and working with `app`, `paths`, `grants`, `clipboard`, `secureStorage`, `windowBounds`, and `Window` APIs.

## Install

```bash
npm install @vulpi-apps/api
```

## Quick Example

```ts
import {
  app,
  createStreamChannel,
  getCurrentWindow,
  invoke,
  invokeBinary,
} from "@vulpi-apps/api";

const info = await app.info();
const win = getCurrentWindow();
await win.setTitle(`${info.name} v${info.version}`);

const ac = new AbortController();
const text = await invoke<string>("fs.read", "notes/hello.txt", {
  timeoutMs: 5000,
  signal: ac.signal,
});

const stream = createStreamChannel<string>("export-1", {
  autoAck: true,
  signal: ac.signal,
});
for await (const chunk of stream) {
  console.log(chunk);
}

await invokeBinary("upload.bin", new Uint8Array([1, 2, 3]), "application/octet-stream");
```

## Mobile Platform & Lifecycle Helpers

`@vulpi-apps/api` includes typed platform detection (`VulpiPlatform` with `"android"` and `"ios"`, `isMobilePlatform`, `getBridgeTransport`, `hasAndroidBridge`) and mobile Activity / `UIApplication` lifecycle listeners matching `vulpi`'s `WebviewBackend`:

```ts
import {
  app,
  getBridgeTransport,
  isMobilePlatform,
  onMobileLowMemory,
  onMobilePause,
  onMobileResume,
} from "@vulpi-apps/api";

const info = await app.info();
if (isMobilePlatform(info.platform)) {
  console.log("Mobile bridge transport:", getBridgeTransport());
}

const offPause = onMobilePause((ev) => console.log("paused", ev.event));
const offResume = onMobileResume((ev) => console.log("resumed", ev.event));
const offLowMem = onMobileLowMemory((ev) => console.warn("low memory", ev.event));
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
