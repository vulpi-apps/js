# Changelog

All notable changes to `@vulpi-apps/*` packages are documented in this file.

## [0.24.0] - 2026-12-24

### Added

- **Window polish APIs, events, and desktop runtime plugin packages (`#60`)**: Added typed
  `@vulpi-apps/api/window` and `@vulpi-apps/window` methods for drag regions, resize dragging,
  macOS title bar style/hidden title/traffic lights, theme API (`theme`, `setTheme`), window
  events (`onFocusChanged`, `onCloseRequested` veto handshake, `onDestroyed`, `onScaleChanged`,
  `onThemeChanged`), taskbar/dock integration (progress bar, badge count/label, overlay icon,
  user attention, skip taskbar), and advanced window attributes (effects, content protection,
  background color, cursor controls, click-through, all-workspaces, shadow, simple fullscreen).
  Added `@vulpi-apps/plugin-global-shortcut`, `@vulpi-apps/plugin-autostart`,
  `@vulpi-apps/plugin-window-state`, and `@vulpi-apps/plugin-positioner` with `@vulpi-apps/sdk`
  re-exports.
- **Core data and productivity plugin packages (`#61`)**: Added `@vulpi-apps/plugin-sql` (typed
  SQLite client with exact `bigint`, `NULL`, and `Uint8Array` blobs, migrations, and named
  statements), `@vulpi-apps/plugin-websocket` (native WebSocket client over `Channel`),
  `@vulpi-apps/plugin-clipboard` (plain text, HTML with fallback, PNG/RGBA images, clear),
  streaming file-backed `uploadFile` / `http.upload` in `@vulpi-apps/plugin-http`,
  `fsAppend` / `fsWatch` / `fsOpen` (`FileHandle`) / `fsReadLines` in `@vulpi-apps/plugin-fs`,
  and `JsonStore` / `loadStore` in `@vulpi-apps/plugin-storage`. Updated
  `packages/api/commands.json` to `259` commands (`258` adapter + `1` builtin) with symmetric
  parity against `vulpi` `v0.24.0`.
- **Windows arm64 CLI package, universal macOS target, and synced schemas (`#62`)**: Added
  `@vulpi-apps/cli-win32-arm64` optional platform package, wired `win32:arm64` and
  `macos-universal` / `darwin-universal` / `universal-apple-darwin` / `windows-arm64` targets in
  `@vulpi-apps/cli`, and synced bundled Draft 2020-12 schemas with `vulpi` `v0.24.0`.

### Changed

- Aligned all 50 workspace packages, `package-lock.json`, bundled schemas, and staged CLI
  binaries to `0.24.0` (matching `vulpi` `v0.24.0`).

## [0.23.1] - 2026-12-24

### Added

- **Process exit/relaunch and declarative CLI matches (`#58`)**: Added `process.exit`
  (`exitProcess`, `process.exit`, `app.exit`), `process.relaunch` (`relaunchProcess`,
  `process.relaunch`, `app.relaunch`), and `cli.matches` (`getCliMatches`, `cli.getMatches`,
  `cli.matches`, `app.cliMatches`) wrappers, TypeScript types, and unit tests in `@vulpi-apps/api`,
  updating `packages/api/commands.json` to `182` commands (`181` adapter + `1` builtin) aligned
  with `vulpi` `v0.23.1`.

### Changed

- Aligned all 42 workspace packages, `package-lock.json`, bundled schemas, and staged CLI binaries to `0.23.1` (matching `vulpi` `v0.23.1`).

## [0.23.0] - 2026-12-24

### Added

- **Multi-window APIs and native window option setters (`#56`)**: Added `createWindow`, `WebviewWindow`, `getAllWindows`, `getByLabel`, `WindowHandle.emitTo`, and all 11 capability-gated native option setters (`setDecorations`, `setAlwaysOnTop`, `setAlwaysOnBottom`, `setResizable`, `setClosable`, `setMinimizable`, `setMaximizable`, `setMinSize`, `setMaxSize`, `setIcon`, `center`) in `@vulpi-apps/api/window`, re-exported from `@vulpi-apps/window` and `@vulpi-apps/sdk/window`.
- **Wave 2 runtime plugin packages (`#55`)**: Added `@vulpi-apps/plugin-updater`, `@vulpi-apps/plugin-tray`, `@vulpi-apps/plugin-deep-link`, and `@vulpi-apps/plugin-single-instance` with typed IPC clients, `@vulpi-apps/sdk` re-exports, SBOM allowlist entries, and full command contract parity (`179` commands in `packages/api/commands.json`, aligned with `vulpi` `v0.23.0`).

### Changed

- Aligned all 42 workspace packages, `package-lock.json`, and staged CLI binaries to `0.23.0` (matching `vulpi` `v0.23.0`).

## [0.22.3] - 2026-12-24

### Fixed and Added

- **Command parity, streaming channels, and binary reader (`#53`)**: Added bundled `packages/api/commands.json` manifest and `scripts/check-command-parity.mjs` contract gate, preserved final payload on `Channel` / `createStreamChannel` end frames, wired `channel_ack` / `channel_cancel` backpressure helpers, added streaming binary reader support, and aligned plugin clients (`@vulpi-apps/plugin-fs`, `@vulpi-apps/plugin-http`, `@vulpi-apps/plugin-i18n`, `@vulpi-apps/plugin-localhost`, `@vulpi-apps/plugin-oauth`, `@vulpi-apps/sdk`, `@vulpi-apps/test`) with `vulpi` `v0.22.3`.
- **Schemas (`@vulpi-apps/cli`)**: Synced bundled Draft 2020-12 `vulpi.config.schema.json` with `vulpi` `v0.22.3`.

## [0.22.2] - 2026-12-23

### Changed

- Aligned workspace package versions and staged CLI binaries with `vulpi` `v0.22.2` (`#51`).

## [0.22.1] - 2026-12-22

### Security

- **SEC-6 (`@vulpi-apps/plugin-dialog`, `@vulpi-apps/plugin-fs`)**: Added `exact?: boolean` on `open()` / `save()` options, `openExact()` / `saveExact()` helpers, and `token` / `tokens` fields on `DialogResult` / `ExactDialogResult`. Added `{ token }` (`PickedTargetRef` / `PathOrToken`), `options.token`, `readTextFileByToken()`, and `writeTextFileByToken()` support in `@vulpi-apps/plugin-fs` (`readTextFile`, `writeTextFile`, `fsRead`, `fsWrite`, `fsReadBytes`, `fsWriteBytes`, `fsExportFile`) so exact picked-target tokens can be consumed without passing raw filesystem paths.

### Fixed

- **IPC-11 (`@vulpi-apps/api`, `@vulpi-apps/plugin-http`, `@vulpi-apps/plugin-sidecar`)**: Added `parseOkResponse()` and `decodeJsonResponse()` helpers and updated `cancel()`, `revokeAssetUrl()`, `revokeGrant()`, `cancelHttpStream()`, and `cancelSidecar()` to accept both uniform JSON (`{"ok":true}`) and legacy plain-text (`"ok"`, `"true"`) responses.

## [0.22.0] - 2026-12-22

### Breaking Changes

- **IPC-7 (`@vulpi-apps/api`)**: `ChannelOptions.stopOnError` now defaults to `false` (previously `true`) so an application listener exception no longer cancels native streaming work by default. Pass `{ stopOnError: true }` to opt back into immediate close and cancellation on listener errors.
- **IPC-7 (`@vulpi-apps/api`)**: `Channel` now buffers payloads into its internal async queue only while an async iterator consumer (`for await`) is active, preventing unbounded memory retention on callback-only (`onData` / `onmessage`) streams.

### Security

- **SEC-8 (`@vulpi-apps/api`)**: `tryInvokeBinaryViaProtocol` and binary resource fetches now forward `X-Vulpi-Frame-Token` from `window.__vulpi_frame_token__` (or `bridge.frameToken`).
- **SEC-12 (`@vulpi-apps/plugin-http`)**: Added `noCrossOriginBodyRedirect` and `crossOriginBodyRedirectPolicy` (`"allow" | "strip_body_to_get" | "refuse"`) on HTTP request, stream, and download options.

### Fixed and Added

- **IPC-4 (`@vulpi-apps/api`)**: `invokeBinary` now attempts the binary protocol path on dev origins when a frame token or binary-protocol flag is present (with safe fallback on transport failure), auto-decodes `application/octet-stream` and `__vulpi_bin_uri` / `binary_url` responses to `Uint8Array` unless `responseType: "json"` is set (while preserving plain JSON and `text/*` responses when `responseType` is omitted), and throws `VulpiError("unknown_command")` on HTTP `404` only when `X-Vulpi-Error-Code: unknown_command` or `{ "code": "unknown_command" }` is returned.
- **IPC-5 (`@vulpi-apps/api`)**: `buildBinaryIpcHeaders` now escapes UTF-16 code units `>= 0x80` as `\uXXXX` in `X-Vulpi-Args` so non-ASCII metadata stays valid pure ASCII in HTTP headers.
- **WEB-14 (`@vulpi-apps/api`)**: `convertFileSrc` now percent-encodes `\n` and `\r` instead of throwing, rejecting only NUL (`\0`) bytes.
- **DESK-1 (`@vulpi-apps/plugin-idle`)**: Added `idle.start()` to initialize native idle monitoring early at startup.
- **DESK-2 (`@vulpi-apps/plugin-notification`)**: Added `onNotificationClosed` (`notification.onClosed`) for `notification:closed` events and `NotificationResult.error` propagation.
- **DESK-3 (`@vulpi-apps/plugin-opener`)**: Added optional `env`, `cwd`, `restoreHostEnv`, and `exact` launch/path options alongside `tel:` URI support.
- **DESK-6 & DESK-10 (`@vulpi-apps/api`, `@vulpi-apps/window`)**: Added `unminimize()`, `minSize()`, and `WindowSize.frameKnown` normalization on `outerSize()`.
- **DESK-11 & DESK-12 (`@vulpi-apps/plugin-menu`)**: Added batch `setAccelerators()`, `iconPng` / `iconPngB64` support on `AboutOptions`, and `emitEventOnly` / `customEvent` options on `PredefinedMenuItem.Undo` and `PredefinedMenuItem.Redo`.
- **HTTP-5 & HTTP-6 (`@vulpi-apps/plugin-http`)**: Added `HTTP_NO_TIMEOUT_MS` (`-1`), `noTimeout`, `idleTimeoutMs`, `totalTimeoutMs`, structured `stage` / `url` / `os_error` / `status_code` fields on stream errors, and `parseHttpError()`.
- **CONF-7 (`@vulpi-apps/plugin-sidecar`)**: Added `SidecarEndReason` (`"exited" | "timed_out" | "output_exceeded" | "cancelled" | "spawn_failed"`) on sidecar exit/error events and sync results.
