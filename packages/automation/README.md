<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi: Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/automation</code></h1>

<p>Cross-platform headless bridge and W3C WebDriver E2E test driver for <strong>Vulpi</strong> applications.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/automation"><img src="https://img.shields.io/npm/v/@vulpi-apps/automation?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/automation` drives Vulpi apps end-to-end with one JS API across all three desktop platforms:

- **Linux (`WebKitWebDriver`)**: launches `WebKitWebDriver` with `webkitgtk:browserOptions` and `VULPI_WEBVIEW_AUTOMATION=1`.
- **Windows (`msedgedriver` in WebView2 mode)**: launches `msedgedriver` with `browserName: "webview2"` and `ms:edgeOptions`, verifying that `msedgedriver` and the installed Microsoft Edge WebView2 Runtime share the same major version and raising an actionable error on mismatch.
- **macOS (`vulpi.automation` test bridge driver)**: because `WKWebView` has no native WebDriver, test builds compile a loopback W3C-WebDriver-compatible bridge driver (`VULPI_AUTOMATION_PORT`). Release builds (`-prod` without `-d vulpi_allow_automation`) strip all automation entry points completely.

## Install

```bash
npm install --save-dev @vulpi-apps/automation
```

## Quick Example (Same Test File Across Linux, Windows, and macOS)

```ts
import { createWebDriverSession } from "@vulpi-apps/automation";

const handle = await createWebDriverSession({
  appBinary: process.platform === "win32" ? "./target/my-app.exe" : "./target/my-app",
});

try {
  const title = await handle.driver.title();
  console.log("Window title:", title);
} finally {
  await handle.stop();
}
```

## Checking Windows `msedgedriver` / WebView2 Compatibility

```ts
import { checkWebView2DriverCompatibility } from "@vulpi-apps/automation";

const check = checkWebView2DriverCompatibility("134.0.3124.51", "134.0.3124.85");
if (!check.compatible) {
  throw new Error(check.message);
}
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

MIT. See [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
