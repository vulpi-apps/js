<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="780" alt="Vulpi: Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/*</code></h1>

<p><strong>Vulpi JavaScript &amp; TypeScript Ecosystem</strong><br />
Zero-postinstall CLI distribution, canonical TypeScript runtime SDK, Vite plugin, test &amp; automation harnesses, and official native plugins for <a href="https://github.com/vulpi-apps/vulpi">Vulpi</a>.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/cli"><img src="https://img.shields.io/npm/v/@vulpi-apps/cli?style=flat-square&label=npm%20%40vulpi-apps%2Fcli&color=CB3837" alt="npm @vulpi-apps/cli" /></a>
  <a href="https://github.com/vulpi-apps/vulpi/releases/latest"><img src="https://img.shields.io/github/v/release/vulpi-apps/vulpi?style=flat-square&color=E67E22" alt="Vulpi release" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://securityscorecards.dev/viewer/?uri=github.com/vulpi-apps/js"><img src="https://img.shields.io/ossf-scorecard/github.com/vulpi-apps/js?style=flat-square&label=OpenSSF%20Scorecard" alt="OpenSSF Scorecard" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

<p>
  <a href="https://vulpi-apps.github.io/"><strong>Website</strong></a> ·
  <a href="https://vulpi-apps.github.io/docs/"><strong>Docs Hub</strong></a> ·
  <a href="https://vulpi-apps.github.io/docs/security/"><strong>Security Posture</strong></a> ·
  <a href="https://vulpi-apps.github.io/benchmarks/"><strong>Benchmarks</strong></a> ·
  <a href="https://vulpi-apps.github.io/blog/migrating-dez-from-tauri-to-vulpi/"><strong>Dez Case Study</strong></a> ·
  <a href="https://github.com/vulpi-apps/vulpi"><strong>Core Repo</strong></a>
</p>

</div>

---

> **Distribution model:** All 32 workspace packages share a single synchronized SemVer version
> (`package.json` + `scripts/bump-version.mjs`), publish with npm OIDC provenance, and are verified
> via `npm pack` + clean-env `--ignore-scripts` installs across `npm`, `pnpm`, `yarn`, and `bun`
> on Linux, macOS, and Windows CI. Platform CLI packages (`@vulpi-apps/cli-*`) carry unstaged
> placeholders in git until CI or release workflows stage and SHA-256-verify the native `vulpi`
> binaries via `scripts/stage-cli-binaries.mjs`.

## Packages (32)

### CLI Distribution (Zero `postinstall`)

| Package                                                                       | Role                                                                                                                                                                                           |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@vulpi-apps/cli`](packages/cli/README.md)                                   | Zero-lifecycle-script `vulpi` launcher resolving OS/arch/libc (`glibc` vs `musl`), `VULPI_CLI_BINARY`, and `VULPI_CACHE_DIR`, forwarding stdio, POSIX signals (`128 + signal`), and exit codes; supports desktop & mobile `--target` (`android`, `ios`, `ios-sim`), `--format` (`apk`, `aab`, `ios-app`, `ipa`), and QR `vulpi dev` |
| [`@vulpi-apps/cli-linux-x64`](packages/cli-linux-x64/README.md)               | Internal prebuilt native Linux x64 (`glibc`) binary                                                                                                                                            |
| [`@vulpi-apps/cli-linux-arm64`](packages/cli-linux-arm64/README.md)           | Internal prebuilt native Linux arm64 (`glibc`) binary                                                                                                                                          |
| [`@vulpi-apps/cli-linux-x64-musl`](packages/cli-linux-x64-musl/README.md)     | Internal prebuilt native Linux x64 (`musl`) binary                                                                                                                                             |
| [`@vulpi-apps/cli-linux-arm64-musl`](packages/cli-linux-arm64-musl/README.md) | Internal prebuilt native Linux arm64 (`musl`) binary                                                                                                                                           |
| [`@vulpi-apps/cli-darwin-x64`](packages/cli-darwin-x64/README.md)             | Internal prebuilt native macOS x64 binary                                                                                                                                                      |
| [`@vulpi-apps/cli-darwin-arm64`](packages/cli-darwin-arm64/README.md)         | Internal prebuilt native macOS arm64 binary                                                                                                                                                    |
| [`@vulpi-apps/cli-win32-x64`](packages/cli-win32-x64/README.md)               | Internal prebuilt native Windows x64 binary                                                                                                                                                    |
| [`@vulpi-apps/cli-win32-arm64`](packages/cli-win32-arm64/README.md)           | Internal prebuilt native Windows arm64 binary                                                                                                                                                  |

### Core Runtime & Tooling

| Package                                                     | Role                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@vulpi-apps/api`](packages/api/README.md)                 | Canonical runtime SDK over `window.__vulpi__` (including Android `vulpiAndroid` fallback awareness, `isMobilePlatform`, and `mobile:pause`/`mobile:resume`/`mobile:low_memory` helpers, `invoke`, `cancel`, `invokeBinary`, `listen`, `emit`, streaming `Channel` with credit acks & `AbortSignal`, `convertFileSrc` / `asset.*`, `paths`, `grants`, `clipboard`, `secureStorage`, `windowBounds`, `Window` & `App` APIs, capability & renderer discovery, `VulpiError`) |
| [`@vulpi-apps/window`](packages/window/README.md)           | Full native window, monitor, fullscreen, geometry, DevTools, main-webview `onDragDropEvent`, and `window:moved`/`window:resized` event bindings (`window.*` & `file_drop.*` IPC commands)                                                                                                                                       |
| [`@vulpi-apps/sdk`](packages/sdk/README.md)                 | Compatibility re-export of `@vulpi-apps/api`, `@vulpi-apps/window`, `@vulpi-apps/test`, and plugin clients (including `./fs`, `./log`, `./os`, `./storage`, `./i18n`, `./http`, `./window`, `./opener`, `./idle`, `./menu`, `./dialog`, `./notification`, `./sidecar` subpaths)                                                 |
| [`@vulpi-apps/vite-plugin`](packages/vite-plugin/README.md) | Vite plugin coordinating `vulpi dev` HMR URL discovery, `vulpi build` asset manifest emission (`vulpi-assets-manifest.json`), custom elements/Web Workers passthrough, and TypeScript IPC bindings codegen hooks                                                                                                                |
| [`@vulpi-apps/test`](packages/test/README.md)               | `createMockBridge()` with capability & per-frame origin simulation, IPC fixture harness, and `assertCapabilityDenied` / `assertOriginDenied` / `assertIpcCalled`                                                                                                                                                                |
| [`@vulpi-apps/plugin-sdk`](packages/plugin-sdk/README.md)   | TypeScript plugin author interfaces (`VulpiPlugin`, `PluginManifest`, `PluginContext`, `validatePluginManifest`, `definePlugin`)                                                                                                                                                                                                |
| [`@vulpi-apps/automation`](packages/automation/README.md)   | Headless bridge and W3C WebDriver / `WebKitWebDriver` launcher (`createAutomationSession`, `createWebDriverSession` with `VULPI_WEBVIEW_AUTOMATION=1`)                                                                                                                                                                          |

### Official Non-Reserved Plugins

| Package                                                                     | Commands / Events                                                                                                                                                                                  |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@vulpi-apps/plugin-fs`](packages/plugin-fs/README.md)                     | `fs.read`, `fs.write`, `fs.list`, `fs.stat`, `fs.mkdir`, `fs.remove`, `fs.copy`, `fs.move`, `fs.tree`, `fs.canonical_path`, `fs.temp_folders`, `fs.export_file`, `fs.read_bytes`, `fs.write_bytes` |
| [`@vulpi-apps/plugin-storage`](packages/plugin-storage/README.md)           | `storage.get`, `storage.set`, `storage.delete`, `storage.has`, `storage.list`                                                                                                                      |
| [`@vulpi-apps/plugin-http`](packages/plugin-http/README.md)                 | `http.get`, `http.request`, `http.stream`, `http.cancel`, `http.download`                                                                                                                          |
| [`@vulpi-apps/plugin-log`](packages/plugin-log/README.md)                   | `log.write` (`debug`, `info`, `warn`, `error`)                                                                                                                                                     |
| [`@vulpi-apps/plugin-os`](packages/plugin-os/README.md)                     | `os.info`                                                                                                                                                                                          |
| [`@vulpi-apps/plugin-i18n`](packages/plugin-i18n/README.md)                 | `i18n.locale`                                                                                                                                                                                      |
| [`@vulpi-apps/plugin-localhost`](packages/plugin-localhost/README.md)       | `localhost.start`, `localhost.stop`, `localhost.url`                                                                                                                                               |
| [`@vulpi-apps/plugin-oauth`](packages/plugin-oauth/README.md)               | `oauth.start_pkce`, `oauth.await_callback`, `oauth.exchange_code`                                                                                                                                  |
| [`@vulpi-apps/plugin-power`](packages/plugin-power/README.md)               | `power.status`, `power:status_changed`                                                                                                                                                             |
| [`@vulpi-apps/plugin-connectivity`](packages/plugin-connectivity/README.md) | `connectivity.status`, `connectivity:changed`                                                                                                                                                      |
| [`@vulpi-apps/plugin-printing`](packages/plugin-printing/README.md)         | `printing.print`, `printing.export_pdf`                                                                                                                                                            |
| [`@vulpi-apps/plugin-opener`](packages/plugin-opener/README.md)             | `opener.open_url`, `opener.open_path`, `opener.reveal_in_dir`                                                                                                                                      |
| [`@vulpi-apps/plugin-idle`](packages/plugin-idle/README.md)                 | `idle.user_idle_ms`                                                                                                                                                                                |

### Track C Thin IPC Adapters (Co-attributed to `@medvednikov`'s V Modules)

| Package                                                                     | Commands / Events                                                                                        |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| [`@vulpi-apps/plugin-menu`](packages/plugin-menu/README.md)                 | `menu.set`, `menu.popup`, `menu.set_accelerator`, `menu.set_checked`, `menu.set_enabled`, `menu:action`  |
| [`@vulpi-apps/plugin-dialog`](packages/plugin-dialog/README.md)             | `dialog.open`, `dialog.save`, `dialog.message`                                                           |
| [`@vulpi-apps/plugin-notification`](packages/plugin-notification/README.md) | `notification.show`, `notification:activated`                                                            |
| [`@vulpi-apps/plugin-sidecar`](packages/plugin-sidecar/README.md)           | `sidecar.run` (streaming `Channel` + sync wait), `sidecar.write_stdin`, `sidecar.cancel`, `sidecar.list` |

## Quick Start (`@vulpi-apps/api`)

```ts
import {
  app,
  createStreamChannel,
  getCurrentWindow,
  invoke,
  invokeBinary,
} from "@vulpi-apps/api";

const info = await app.info();
const win = getCurrentWindow();
await win.setTitle(`${info.name} v${info.version}`);

const ac = new AbortController();
const res = await invoke<string>("fs.read", "notes/hello.txt", {
  timeoutMs: 5000,
  signal: ac.signal,
});

const stream = createStreamChannel<string>("export-1", {
  autoAck: true,
  signal: ac.signal,
});
for await (const chunk of stream) {
  console.log(chunk);
}

await invokeBinary("upload.bin", new Uint8Array([1, 2, 3]), "application/octet-stream");
```

### Mobile CLI & Lifecycle Support (`v0.17.0`)

```bash
# Build & package for Android / iOS / iOS Simulator
npx vulpi build --target android
npx vulpi build --target ios-sim
npx vulpi bundle --format apk
npx vulpi bundle --format ipa

# Start LAN install server + terminal QR code for device/simulator testing
npx vulpi dev --target android
npx vulpi dev --target ios-sim
```

```ts
import { onMobileLowMemory, onMobilePause, onMobileResume } from "@vulpi-apps/api";

onMobilePause(() => console.log("App moved to background"));
onMobileResume(() => console.log("App returned to foreground"));
onMobileLowMemory(() => console.warn("Release non-essential caches"));
```

## Development & Verification

```bash
npm install --ignore-scripts --no-audit --no-fund
npm run typecheck         # build & typecheck all workspace packages
npm test                  # unit & integration tests via node --test
npm run sbom              # generate and verify CycloneDX 1.5 SBOM
npm run verify:tarballs   # npm pack + clean-env --ignore-scripts verification
node scripts/bump-version.mjs --check   # verify all 32 packages & lockfile align
```

## License

MIT. See [LICENSE](LICENSE).
