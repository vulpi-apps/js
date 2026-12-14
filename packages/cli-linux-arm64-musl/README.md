<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/cli-linux-arm64-musl</code></h1>

<p>Internal prebuilt native <strong>Vulpi</strong> CLI binary for <strong>Linux arm64 (`musl` / Alpine)</strong>.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/cli-linux-arm64-musl"><img src="https://img.shields.io/npm/v/@vulpi-apps/cli-linux-arm64-musl?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

This is an **internal optional platform package** containing the prebuilt native `vulpi` binary for **Linux arm64 (`musl` / Alpine)** (`linux-arm64-musl`).

> **Install [`@vulpi-apps/cli`](https://www.npmjs.com/package/@vulpi-apps/cli) instead!**
> `@vulpi-apps/cli` automatically selects and installs the right platform binary via `optionalDependencies` with **zero `postinstall` scripts**. You should not depend on `@vulpi-apps/cli-linux-arm64-musl` directly.

## Install

```bash
npm install --save-dev @vulpi-apps/cli
npx vulpi doctor
```

## How It Works

- Selected automatically by `npm`, `pnpm`, `yarn`, or `bun` on matching `linux-arm64-musl` hosts.
- Works cleanly with `--ignore-scripts` and offline caches (`VULPI_CACHE_DIR` / `VULPI_CLI_BINARY`).
- Native binaries are staged and SHA-256 verified during release CI before publishing with npm OIDC provenance.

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
