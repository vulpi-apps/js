<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/sdk</code></h1>

<p>All-in-one compatibility re-export of <code>@vulpi-apps/api</code>, <code>@vulpi-apps/window</code>, and official plugins.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/sdk"><img src="https://img.shields.io/npm/v/@vulpi-apps/sdk?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/sdk` re-exports `@vulpi-apps/api`, `@vulpi-apps/window`, `@vulpi-apps/test`, and official Vulpi plugin clients (including subpath exports like `@vulpi-apps/sdk/fs`, `@vulpi-apps/sdk/http`, `@vulpi-apps/sdk/dialog`, and `@vulpi-apps/sdk/sidecar`). For new projects, prefer installing `@vulpi-apps/api` plus only the specific plugins you need.

## Install

```bash
npm install @vulpi-apps/sdk
```

## Quick Example

```ts
import { app, fs, getCurrentWindow, storage } from "@vulpi-apps/sdk";

const info = await app.info();
await getCurrentWindow().setTitle(info.name);
await storage.set("theme", "cozy");
const notes = await fs.list("notes");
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
