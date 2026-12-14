<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/plugin-connectivity</code></h1>

<p>Network connectivity and interface metadata IPC client for <strong>Vulpi</strong>.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/plugin-connectivity"><img src="https://img.shields.io/npm/v/@vulpi-apps/plugin-connectivity?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/plugin-connectivity` monitors host online/offline status and network interfaces (`connectivity.status`, `connectivity:changed`) so your app can handle offline states gracefully.

## Install

```bash
npm install @vulpi-apps/plugin-connectivity
```

## Quick Example

```ts
import {
  connectivityStatus,
  onConnectivityChange,
} from "@vulpi-apps/plugin-connectivity";

const current = await connectivityStatus();
console.log("Online:", current.online);

const unlisten = onConnectivityChange((next) => {
  console.log("Connectivity updated:", next.online);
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
