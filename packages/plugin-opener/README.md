<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/plugin-opener</code></h1>

<p>Capability-scoped URL opener, file opener, and file-manager reveal IPC client for <strong>Vulpi</strong>.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/plugin-opener"><img src="https://img.shields.io/npm/v/@vulpi-apps/plugin-opener?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/plugin-opener` safely opens external URLs in the default browser, opens local files in their associated app, or reveals files in the OS file manager (`opener.open_url`, `opener.open_path`, `opener.reveal_in_dir`).

## Install

```bash
npm install @vulpi-apps/plugin-opener
```

## Quick Example

```ts
import { openPath, openUrl, revealItemInDir } from "@vulpi-apps/plugin-opener";

await openUrl("https://vulpi-apps.github.io/docs/");
await openPath("reports/summary.pdf");
await revealItemInDir("reports/summary.pdf");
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
