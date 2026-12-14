<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/test</code></h1>

<p>Mock bridge, IPC fixture harness, and capability/origin assertion helpers for testing <strong>Vulpi</strong> apps.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/test"><img src="https://img.shields.io/npm/v/@vulpi-apps/test?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/test` lets you unit-test Vulpi frontend code without launching a native webview. Simulate `window.__vulpi__`, enforce deny-by-default capabilities and per-frame origins, replay IPC fixtures, and assert security denials cleanly.

## Install

```bash
npm install --save-dev @vulpi-apps/test
```

## Quick Example

```ts
import {
  assertCapabilityDenied,
  assertIpcCalled,
  createMockBridge,
} from "@vulpi-apps/test";
import { invoke } from "@vulpi-apps/api";

const mock = createMockBridge(
  { "storage.get": () => "cozy" },
  { capabilities: ["storage.get"] },
);

const theme = await invoke<string>("storage.get", "theme");
assertIpcCalled(mock, "storage.get", "theme");
await assertCapabilityDenied(() => invoke("fs.remove", "secret.txt"), "fs.remove");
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
