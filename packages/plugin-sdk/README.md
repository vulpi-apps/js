<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/plugin-sdk</code></h1>

<p>TypeScript plugin author contracts, manifest validation, and helper utilities for <strong>Vulpi</strong>.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/plugin-sdk"><img src="https://img.shields.io/npm/v/@vulpi-apps/plugin-sdk?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/plugin-sdk` gives plugin authors strongly typed interfaces (`VulpiPlugin`, `PluginManifest`, `PluginContext`) and runtime helpers (`definePlugin`, `validatePluginManifest`, `requirePluginCapability`) to build deny-by-default Vulpi plugins.

## Install

```bash
npm install @vulpi-apps/plugin-sdk
```

## Quick Example

```ts
import { definePlugin } from "@vulpi-apps/plugin-sdk";

export const greeterPlugin = definePlugin({
  manifest: {
    name: "acme.greeter",
    version: "1.0.0",
    capabilities: ["greeter.hello"],
  },
  setup(ctx) {
    return {
      hello: (name: string) => ctx.invoke<string>("greeter.hello", { name }),
    };
  },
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
