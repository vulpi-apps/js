<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/plugin-localhost</code></h1>

<p>Explicitly scoped loopback asset server helper IPC client for <strong>Vulpi</strong>.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/plugin-localhost"><img src="https://img.shields.io/npm/v/@vulpi-apps/plugin-localhost?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/plugin-localhost` starts, queries, and stops capability-scoped loopback HTTP servers (`localhost.start`, `localhost.url`, `localhost.stop`) when a web app or embedded media tool requires an `http://127.0.0.1` origin.

## Install

```bash
npm install @vulpi-apps/plugin-localhost
```

## Quick Example

```ts
import { localhostStart, localhostStop } from "@vulpi-apps/plugin-localhost";

const server = await localhostStart({
  rootDir: "dist",
  spaFallback: true,
});
console.log("Serving at:", server.url);

// When shutting down:
await localhostStop(server.id);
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
