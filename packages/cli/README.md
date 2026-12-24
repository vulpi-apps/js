<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://vulpi-apps.github.io/brand/vulpi-3d-hero.jpg" width="720" alt="Vulpi: cross-platform desktop and mobile apps in V over OS-native WebViews" />
</a>

<h1><code>@vulpi-apps/cli</code></h1>

<p><strong>Build cross-platform desktop and mobile apps over OS-native WebViews in V, with zero bundled Chromium, built by V core team members.</strong></p>

<p>
  <a href="https://vulpi-apps.github.io/"><strong>Website</strong></a> ·
  <a href="https://vulpi-apps.github.io/docs/"><strong>Docs</strong></a> ·
  <a href="https://vulpi-apps.github.io/benchmarks/"><strong>Benchmarks</strong></a> ·
  <a href="https://vulpi-apps.github.io/docs/mobile/"><strong>Mobile</strong></a> ·
  <a href="https://vulpi-apps.github.io/docs/security/"><strong>Security</strong></a> ·
  <a href="https://vulpi-apps.github.io/oss-program/"><strong>OSS Program</strong></a> ·
  <a href="https://github.com/vulpi-apps/vulpi"><strong>GitHub</strong></a>
</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/cli"><img src="https://img.shields.io/npm/v/@vulpi-apps/cli?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://securityscorecards.dev/viewer/?uri=github.com/vulpi-apps/vulpi"><img src="https://api.securityscorecards.dev/projects/github.com/vulpi-apps/vulpi/badge" alt="OpenSSF Scorecard" /></a>
  <a href="https://www.bestpractices.dev/projects/18268"><img src="https://www.bestpractices.dev/projects/18268/badge" alt="OpenSSF Best Practices" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
</p>

</div>

---

## Why `@vulpi-apps/cli`

- **Zero `postinstall` scripts.** Platform `optionalDependencies` deliver the prebuilt native binary with no `install`, `postinstall`, or `prepare` lifecycle scripts. Clean installs work under `--ignore-scripts` across `npm`, `pnpm`, `yarn`, and `bun`, forwarding stdio, exit codes, and POSIX signals (`128 + signal`).
- **Works before V is installed.** Run `vulpi doctor`, `vulpi check`, and `vulpi migrate` immediately from Node `>=22`. When compiling native V backends (`dev`, `build`, `bundle`), `vulpi doctor` checks for V `0.5.3+`, OS WebView headers, and mobile SDKs, then prints the exact install command for anything missing.
- **Small binaries and fast builds.** Reproducible GitHub Actions measurements on [Vulpi Benchmarks](https://vulpi-apps.github.io/benchmarks/) record a ~1.03 MiB Linux release binary, ~10.35 s clean release build, ~115.9 us IPC RTT (p50), ~0.61 MiB Android APK, and ~1.29 MiB iOS `.app` (`0.50` MiB `.ipa`).

## Quickstart

### Scaffold a new app

```bash
npx create-awesome-node-app my-app --template vulpi-vite-starter
cd my-app
npm install
npx vulpi doctor
npx vulpi dev
```

### Add to an existing frontend

```bash
npm install --save-dev @vulpi-apps/cli
npm install @vulpi-apps/api
npx vulpi doctor
npx vulpi check .
```

Or check your machine without adding dependencies first:

```bash
npx @vulpi-apps/cli doctor
```

## CLI command reference

Every subcommand below runs through the prebuilt native `vulpi` binary:

| Command | Purpose | Key flags |
| --- | --- | --- |
| `vulpi doctor` | Verify V `0.5.3+`, OS WebView headers, display server, and mobile SDKs | `--target <os\|android\|ios\|ios-sim>`, `--json` |
| `vulpi check [path]` | Validate project JSON files against Draft 2020-12 schemas, formatting, and tests | `--json`, `--allow-version-mismatch` |
| `vulpi dev [path]` | Watch files, coordinate `devUrl` HMR, rebuild, and relaunch | `--devtools`, `--once`, `--target` |
| `vulpi dev --target <mobile>` | Build mobile app, start LAN install server, and print terminal QR code | `--target android\|ios\|ios-sim`, `--host`, `--port`, `--no-qr`, `--json` |
| `vulpi build [path]` | Build frontend and compile native V binary with embedded `dist/` assets | `--profile dev\|release`, `--prod`, `--target` |
| `vulpi bundle [path]` | Package a built app into installers or app bundles | `--format <fmt>`, `--no-sign`, `--json` |
| `vulpi package [path]` | Build OS packages alongside `SHA256SUMS` and CycloneDX/SPDX SBOMs | `--format <fmt>`, `--json` |
| `vulpi migrate [path]` | Inspect an existing app and generate `vulpi.config.json` and capabilities | `--from tauri\|electron\|wails\|neutralino`, `--write`, `--json` |
| `vulpi codegen [path]` | Emit TypeScript IPC clients, `.d.ts` declarations, or JSON Schema from specs | `--dts`, `--schema`, `--out <path>`, `--json` |
| `vulpi update <action>` | Generate Ed25519 keys, sign v2 manifests, verify, or check updates | `keygen\|sign\|verify\|check`, `--manifest`, `--key`, `--pub`, `--ttl` |
| `vulpi permissions <action>` | Validate, inspect, or scaffold `vulpi.capabilities.json` | `validate\|inspect\|scaffold`, `--json` |
| `vulpi plugin <action>` | Manage official non-reserved plugins (`fs`, `http`, `storage`, and more) | `list\|search\|add\|remove\|update`, `--json` |
| `vulpi info` | Print framework metadata and synced CLI version | `--json` |

Other available commands include `init`, `run`, `test`, `lint`, `inspect`, `capabilities`, `schema`, `benchmark`, `clean`, and `completion <bash|zsh|fish|pwsh>`.

## Native targets and packaging

| `--target` | Native WebView | `--format` outputs | Live dev flow |
| --- | --- | --- | --- |
| `linux` | WebKitGTK 4.1 | `deb`, `appimage`, `rpm`, `tar.gz`, `bundle` | Native watch + HMR |
| `macos` | WKWebView | `app`, `dmg`, `pkg`, `bundle` | Native watch + HMR |
| `windows` | WebView2 | `windows` (`.exe`), `nsis`, `msi`, `bundle` | Native watch + HMR |
| `android` | `android.webkit.WebView` | `apk`, `aab` | LAN HTTP + QR install |
| `ios` / `ios-sim` | `WKWebView` | `ios-app`, `ipa` | LAN HTTP + QR install |

Mobile dev (`vulpi dev --target android|ios|ios-sim`) starts a local HTTP install server serving `/install`, `/status.json`, `/app.apk`, `/app.ipa`, and `/manifest.plist`, with terminal QR output. See the [Mobile Docs](https://vulpi-apps.github.io/docs/mobile/) for Android NDK and Xcode setup.

## Prebuilt platform packages and security

`@vulpi-apps/cli` maps host `process.platform`, `process.arch`, and Linux libc (`glibc` vs `musl`) to 8 optional packages:

| Package | Platform | Architecture | Libc |
| --- | --- | --- | --- |
| `@vulpi-apps/cli-linux-x64` | `linux` | `x64` | `glibc` |
| `@vulpi-apps/cli-linux-arm64` | `linux` | `arm64` | `glibc` |
| `@vulpi-apps/cli-linux-x64-musl` | `linux` | `x64` | `musl` |
| `@vulpi-apps/cli-linux-arm64-musl` | `linux` | `arm64` | `musl` |
| `@vulpi-apps/cli-darwin-x64` | `darwin` | `x64` | n/a |
| `@vulpi-apps/cli-darwin-arm64` | `darwin` | `arm64` | n/a |
| `@vulpi-apps/cli-win32-x64` | `win32` | `x64` | n/a |
| `@vulpi-apps/cli-win32-arm64` | `win32` | `arm64` | n/a |

- **Environment overrides.** Set `VULPI_CLI_BINARY` to point directly at a local native executable (`.cmd` and `.bat` wrappers are rejected on Windows), `VULPI_CACHE_DIR` for offline binary caching, or `VULPI_LIBC=glibc|musl` to override Linux libc detection.
- **Bundled Draft 2020-12 JSON Schemas.** Import offline schemas directly from `@vulpi-apps/cli/schemas/vulpi.config.schema.json`, `capabilities.schema.json`, `updater.schema.json`, and `resource-manifest.schema.json`.
- **Supply-chain verification.** npm packages ship with SLSA OIDC provenance attestations, and GitHub release archives ship with `SHA256SUMS`, CycloneDX SBOMs, and keyless Cosign signatures. Full details live in the [Security Posture](https://vulpi-apps.github.io/docs/security/) guide.

## Migrating from Tauri or Electron

Inspect an existing desktop project and generate a starter Vulpi configuration and deny-by-default capability file:

```bash
npx vulpi migrate --from tauri .
npx vulpi migrate --from electron .
```

- **AI Agent Skills.** Install official Vulpi migration, build, and security playbooks for Claude Code, Cursor, Codex, and compatible agents with `npx skills add vulpi-apps/vulpi`.
- **OSS Migration Program.** Open-source projects moving off Electron or Tauri can apply for free hands-on migration PRs and support through the [OSS Migration Program](https://vulpi-apps.github.io/oss-program/).
- **Production reference.** Read the [Dez case study](https://vulpi-apps.github.io/blog/migrating-dez-from-tauri-to-vulpi/) to see how migrating a real app from Tauri v2 cut binary size and build cache footprint.

## License

MIT. See [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
