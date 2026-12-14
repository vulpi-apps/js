<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/automation</code></h1>

<p>Headless bridge and W3C WebDriver E2E test driver for <strong>Vulpi</strong> applications.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/automation"><img src="https://img.shields.io/npm/v/@vulpi-apps/automation?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/automation` drives Vulpi apps end-to-end either headlessly over a `VulpiBridge` (`createAutomationSession`) or against a real WebView via W3C WebDriver / `WebKitWebDriver` (`createWebDriverSession` with `VULPI_WEBVIEW_AUTOMATION=1`).

## Install

```bash
npm install --save-dev @vulpi-apps/automation
```

## Quick Example

```ts
import { createWebDriverSession } from "@vulpi-apps/automation";

const handle = await createWebDriverSession({
  binaryPath: "./target/my-app",
});

try {
  const title = await handle.driver.getTitle();
  console.log("Window title:", title);
} finally {
  await handle.close();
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

MIT — see [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
