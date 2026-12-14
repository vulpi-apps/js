<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/plugin-http</code></h1>

<p>Allowlisted HTTP(S) client with streaming and file downloads for <strong>Vulpi</strong>.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/plugin-http"><img src="https://img.shields.io/npm/v/@vulpi-apps/plugin-http?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/plugin-http` performs capability-allowlisted native HTTP(S) requests from your V backend (`http.get`, `http.request`, `http.stream`, `http.cancel`, `http.download`), bypassing browser CORS limitations safely under explicit host allowlists.

## Install

```bash
npm install @vulpi-apps/plugin-http
```

## Quick Example

```ts
import { httpRequest, downloadFile } from "@vulpi-apps/plugin-http";

const res = await httpRequest({
  url: "https://api.example.com/status",
  method: "GET",
  headers: { accept: "application/json" },
});
console.log(res.status, res.body);

await downloadFile({
  url: "https://example.com/archive.zip",
  destPath: "downloads/archive.zip",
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
