<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/cli</code></h1>

<p>Zero-postinstall npm launcher for the native <strong>Vulpi</strong> CLI binary.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/cli"><img src="https://img.shields.io/npm/v/@vulpi-apps/cli?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/cli` delivers the native [`vulpi`](https://github.com/vulpi-apps/vulpi) command-line tool
through platform-specific `optionalDependencies` with **zero** `install`/`postinstall`/`prepare`
lifecycle scripts. It works cleanly with `--ignore-scripts` across `npm`, `pnpm`, `yarn`, and
`bun`, forwards stdio and POSIX signals (`128 + signal`), supports `VULPI_CLI_BINARY` /
`VULPI_CACHE_DIR` overrides, and bundles offline Draft 2020-12 JSON Schemas.

## Install

```bash
npm install --save-dev @vulpi-apps/cli
```

## Quick Example

```bash
# Verify your local environment and webview toolchain
npx vulpi doctor

# Launch live development with HMR
npx vulpi dev

# Launch mobile QR dev server (builds APK / Simulator .app / IPA & prints terminal QR code)
npx vulpi dev --target android
npx vulpi dev --target ios-sim --devtools
npx vulpi dev --target ios --host 192.168.1.42 --port 8787 --no-qr

# Build and bundle a release application (desktop or mobile)
npx vulpi build
npx vulpi bundle

# Mobile builds and packages (Android APK/AAB, iOS Simulator .app, iOS IPA)
npx vulpi build --target android
npx vulpi build --target ios-sim
npx vulpi build --target ios
npx vulpi bundle --format apk
npx vulpi bundle --format aab
npx vulpi bundle --format ios-app
npx vulpi bundle --format ipa
```

## Supported Targets & Formats

- `--target`: `linux`, `macos`, `windows`, `android`, `ios`, `ios-sim`
- `--format`: `bundle`, `deb`, `appimage`, `rpm`, `tar.gz`, `app`, `dmg`, `pkg`, `windows`, `nsis`, `msi`, `apk`, `aab`, `ios-app`, `ipa`
- `vulpi dev --target <android|ios|ios-sim>` starts a LAN HTTP install server, serves `/install`, `/status.json`, `/app.apk`, `/app.ipa`, and `/manifest.plist`, and renders a terminal QR code (disable with `--no-qr`, override bind/advertise address with `--host` and `--port`, inspect deterministically with `--json`).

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
