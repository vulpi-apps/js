<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/vite-plugin</code></h1>

<p>Official Vite plugin for <code>vulpi dev</code> HMR, build manifests, and TypeScript IPC codegen.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/vite-plugin"><img src="https://img.shields.io/npm/v/@vulpi-apps/vite-plugin?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/vite-plugin` connects Vite seamlessly with the Vulpi runtime: it coordinates `vulpi dev` HMR URL discovery, emits `vulpi-assets-manifest.json` on production builds, preserves custom elements and Web Workers, and supports TypeScript IPC bindings codegen.

## Install

```bash
npm install --save-dev @vulpi-apps/vite-plugin
```

## Quick Example

```ts
import { defineConfig } from "vite";
import { vulpiVitePlugin } from "@vulpi-apps/vite-plugin";

export default defineConfig({
  plugins: [
    vulpiVitePlugin({
      emitAssetManifest: true,
    }),
  ],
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
