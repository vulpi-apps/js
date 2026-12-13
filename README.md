# @vulpi-apps/* — Vulpi JavaScript & TypeScript Ecosystem

[![npm version](https://img.shields.io/npm/v/@vulpi-apps/cli)](https://www.npmjs.com/package/@vulpi-apps/cli)
[![Vulpi release](https://img.shields.io/github/v/release/vulpi-apps/vulpi)](https://github.com/vulpi-apps/vulpi/releases/latest)

Monorepo (npm workspaces) providing the zero-postinstall CLI npm wrapper, canonical TypeScript runtime SDK, Vite plugin, test utilities, plugin SDK, E2E automation driver, and non-reserved official plugin clients for [Vulpi](https://github.com/vulpi-apps/vulpi).

> **Distribution model:** All workspace packages share a single synchronized SemVer version (`package.json` + `scripts/bump-version.mjs`) and are verified via `npm pack` + clean-env `--ignore-scripts` installs across `npm`, `pnpm`, `yarn`, and `bun` on Linux, macOS, and Windows CI. Platform CLI packages (`@vulpi-apps/cli-*`) carry unstaged placeholders in git until CI or release workflows stage and SHA-256-verify the native `vulpi` binaries via `scripts/stage-cli-binaries.mjs`.

## Packages

### CLI Distribution (Zero `postinstall`)

| Package | Role |
|---|---|
| `@vulpi-apps/cli` | Zero-lifecycle-script `vulpi` launcher resolving OS/arch/libc (`glibc` vs `musl`), `VULPI_CLI_BINARY`, and `VULPI_CACHE_DIR`, forwarding stdio, POSIX signals (`128 + signal`), and exit codes |
| `@vulpi-apps/cli-linux-x64` | Native Linux x64 (`glibc`) binary wrapper |
| `@vulpi-apps/cli-linux-arm64` | Native Linux arm64 (`glibc`) binary wrapper |
| `@vulpi-apps/cli-linux-x64-musl` | Native Linux x64 (`musl`) binary wrapper |
| `@vulpi-apps/cli-linux-arm64-musl` | Native Linux arm64 (`musl`) binary wrapper |
| `@vulpi-apps/cli-darwin-x64` | Native macOS x64 binary wrapper |
| `@vulpi-apps/cli-darwin-arm64` | Native macOS arm64 binary wrapper |
| `@vulpi-apps/cli-win32-x64` | Native Windows x64 binary wrapper |

### Core Runtime & Tooling

| Package | Role |
|---|---|
| `@vulpi-apps/api` | Canonical runtime SDK over `window.__vulpi__` (`invoke`, `cancel`, `invokeBinary`, `listen`, `emit`, streaming `Channel` with credit acks & `AbortSignal`, `convertFileSrc` / `asset.*`, `paths`, `grants`, `clipboard`, `secureStorage`, `windowBounds`, `Window` & `App` APIs, capability & renderer discovery, `VulpiError`) |
| `@vulpi-apps/window` | Full native window, monitor, fullscreen, geometry, DevTools, main-webview `onDragDropEvent`, and `window:moved`/`window:resized` event bindings (`window.*` & `file_drop.*` IPC commands) |
| `@vulpi-apps/sdk` | Compatibility re-export of `@vulpi-apps/api`, `@vulpi-apps/window`, `@vulpi-apps/test`, and plugin clients (including `./fs`, `./log`, `./os`, `./storage`, `./i18n`, `./http`, `./window`, `./opener`, `./idle`, `./menu`, `./dialog`, `./notification`, `./sidecar` subpaths) |
| `@vulpi-apps/vite-plugin` | Vite plugin coordinating `vulpi dev` HMR URL discovery, `vulpi build` asset manifest emission (`vulpi-assets-manifest.json`), custom elements/Web Workers passthrough, and TypeScript IPC bindings codegen hooks |
| `@vulpi-apps/test` | `createMockBridge()` with capability & per-frame origin simulation, IPC fixture harness, and `assertCapabilityDenied` / `assertOriginDenied` / `assertIpcCalled` |
| `@vulpi-apps/plugin-sdk` | TypeScript plugin author interfaces (`VulpiPlugin`, `PluginManifest`, `PluginContext`, `validatePluginManifest`, `definePlugin`) |
| `@vulpi-apps/automation` | Headless bridge and W3C WebDriver / `WebKitWebDriver` launcher (`createAutomationSession`, `createWebDriverSession` with `VULPI_WEBVIEW_AUTOMATION=1`) |

### Official Non-Reserved Plugins

| Package | Commands |
|---|---|
| `@vulpi-apps/plugin-fs` | `fs.read`, `fs.write`, `fs.list`, `fs.stat`, `fs.mkdir`, `fs.remove`, `fs.copy`, `fs.move`, `fs.tree`, `fs.canonical_path`, `fs.temp_folders`, `fs.export_file`, `fs.read_bytes`, `fs.write_bytes` |
| `@vulpi-apps/plugin-storage` | `storage.get`, `storage.set`, `storage.delete`, `storage.has`, `storage.list` |
| `@vulpi-apps/plugin-http` | `http.get`, `http.request`, `http.stream`, `http.cancel`, `http.download` |
| `@vulpi-apps/plugin-log` | `log.write` (`debug`, `info`, `warn`, `error`) |
| `@vulpi-apps/plugin-os` | `os.info` |
| `@vulpi-apps/plugin-i18n` | `i18n.locale` |
| `@vulpi-apps/plugin-localhost` | `localhost.start`, `localhost.stop`, `localhost.url` |
| `@vulpi-apps/plugin-oauth` | `oauth.start_pkce`, `oauth.await_callback`, `oauth.exchange_code` |
| `@vulpi-apps/plugin-power` | `power.status`, `power:status_changed` |
| `@vulpi-apps/plugin-connectivity` | `connectivity.status`, `connectivity:changed` |
| `@vulpi-apps/plugin-printing` | `printing.print`, `printing.export_pdf` |
| `@vulpi-apps/plugin-opener` | `opener.open_url`, `opener.open_path`, `opener.reveal_in_dir` |
| `@vulpi-apps/plugin-idle` | `idle.user_idle_ms` |

### Track C Thin IPC Adapters (Co-attributed to `@medvednikov`'s V Modules)

| Package | Commands / Events |
|---|---|
| `@vulpi-apps/plugin-menu` | `menu.set`, `menu.popup`, `menu.set_accelerator`, `menu.set_checked`, `menu.set_enabled`, `menu:action` |
| `@vulpi-apps/plugin-dialog` | `dialog.open`, `dialog.save`, `dialog.message` |
| `@vulpi-apps/plugin-notification` | `notification.show`, `notification:activated` |
| `@vulpi-apps/plugin-sidecar` | `sidecar.run` (streaming `Channel` + sync wait), `sidecar.write_stdin`, `sidecar.cancel`, `sidecar.list` |

## Development & Verification

```bash
npm install --ignore-scripts --no-audit --no-fund
npm run typecheck         # build & typecheck all workspace packages
npm test                  # unit & integration tests via node --test
npm run sbom              # generate and verify CycloneDX 1.5 SBOM
npm run verify:tarballs   # npm pack + clean-env --ignore-scripts verification
node scripts/bump-version.mjs --check   # verify all 32 packages & lockfile align
```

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

## License

MIT — see [LICENSE](LICENSE).
