# @vulpi-apps/sdk

TypeScript SDK for [Vulpi](https://github.com/vulpi-apps/vulpi) applications: typed `invoke`, `listen`, and `emit` over the `window.__vulpi__` bridge, plus an in-memory mock bridge for browser tests.

## Maturity — read this first

**Pre-release, unpublished, not production-ready.** Vulpi core is at maturity 3–4 (implemented, unit-tested on Linux; see core `STATUS.md`), and the JS SDK line is still level 1 (backlog) in core. Core's `vulpi.ipc` router exists in V and fails closed on unknown commands, but **core does not yet inject a `window.__vulpi__` bridge into the webview**. This package therefore:

- defines the expected bridge contract (`VulpiBridge` in `src/index.ts`),
- fails explicitly with `VulpiError` code `bridge_unavailable` when no bridge is present — never silently no-ops,
- ships `createMockBridge()` so apps and tests can run today without a native host.

> **Branding / naming gate:** the package name `@vulpi-apps/sdk` is **configurable and unproven**. The npm scope `@vulpi-apps` has not been verified as owned or available, and the Vulpi name/trademark position has not been cleared. **Do not publish to npm** (or any registry) under this name until that gate is resolved. Change the name in `package.json` if needed; no other file depends on it.

## Install (local development only)

```bash
npm install
npm test        # builds with tsc, then runs node --test (Node >= 22, verified on Node 26)
```

No runtime dependencies. `typescript` is a devDependency only, installed locally by npm — no global install required. ESM only.

## Usage

```ts
import { invoke, listen, emit, VulpiError } from "@vulpi-apps/sdk";

const version = await invoke<string>("app.version");

const off = listen("window.ready", (payload) => console.log(payload));
// later, when the component unmounts:
off();

await emit("ui.ready");
```

Streaming channels wrap `listen` with a settable handler and explicit close:

```ts
import { createChannel } from "@vulpi-apps/sdk";

const channel = createChannel<{ v: number }>("window.ready");
channel.onmessage = (payload) => console.log(payload.v);
channel.closed; // false
channel.close(); // unsubscribes once; later payloads are dropped
channel.close(); // safe no-op
```

Without a bridge, `invoke`/`emit` reject and `listen`/`getBridge` throw:

```ts
try {
  await invoke("app.version");
} catch (err) {
  if (err instanceof VulpiError && err.code === "bridge_unavailable") {
    // not running inside a Vulpi webview
  }
}
```

## Mock bridge (browser tests / local dev)

```ts
import { createMockBridge, invoke, listen } from "@vulpi-apps/sdk";

const mock = createMockBridge({ echo: (args) => `echo:${args}` });
const uninstall = mock.install();   // sets window.__vulpi__

await invoke("echo", "hello");      // "echo:hello"
await mock.emit("ready", { v: 1 }); // deliver native -> web events
mock.calls;                         // recorded invoke/listen/emit calls
mock.listenerCount("ready");

uninstall();
```

Unknown commands on the mock fail closed with code `unknown_command`, mirroring `vulpi.ipc` dispatch in core.

## Plugin clients

Typed clients for the native plugin adapters (`vulpi.plugins.adapters` in core). They go through the same `invoke` bridge, send the native string payloads (not JSON), and propagate bridge/native errors unchanged. They do not add a native bridge — without one they reject with `bridge_unavailable`, as above.

```ts
import { fs, http, i18n, log, os, storage } from "@vulpi-apps/sdk";
// or, tree-shakeable: import { fs } from "@vulpi-apps/sdk/fs";

const text = await fs.read("data/file.txt");       // "fs.read", payload: the path
await fs.write("data/file.txt", "hello\nworld");   // "fs.write", payload: "data/file.txt\nhello\nworld"
const names = await fs.list("data");               // "fs.list", payload: "data" ("" = root) -> string[]
await log.write("low disk", "warn");               // "log.write", payload: "warn:low disk" (level defaults to "info")
const info = await os.info();                      // "os.info", no payload -> parsed OsInfo
const theme = await storage.get("theme");          // "storage.get", payload: the key
await storage.set("theme", "dark");                // "storage.set", payload: "theme\ndark"
await storage.delete("theme");                     // "storage.delete", payload: the key
const locale = await i18n.locale();                // "i18n.locale", no payload -> parsed LocaleInfo
const body = await http.get("https://example.com/"); // "http.get", payload: the URL -> body (native host allowlist)
```

| Client | Command | Payload | Resolves with |
|---|---|---|---|
| `fs.read(path)` / `fsRead` | `fs.read` | relative path | file contents |
| `fs.write(path, content)` / `fsWrite` | `fs.write` | `"<path>\n<content>"` | native `"ok"` |
| `fs.list(path?)` / `fsList` | `fs.list` | relative path, or `""` for the root | entry names as `string[]` |
| `log.write(message, level?)` / `logWrite` | `log.write` | `"<level>:<message>"`, level `debug`/`info`/`warn`/`error` (default `info`) | rendered log line |
| `os.info()` / `osInfo` | `os.info` | none | `OsInfo` parsed from the native JSON string |
| `storage.get(key)` / `storageGet` | `storage.get` | storage key | stored value |
| `storage.set(key, value)` / `storageSet` | `storage.set` | `"<key>\n<value>"` | native `"ok"` |
| `storage.delete(key)` / `storageDelete` | `storage.delete` | storage key | native `"ok"` |
| `i18n.locale()` / `i18nLocale` | `i18n.locale` | none | `LocaleInfo` (`locale`/`language`/`region`/`encoding`/`timezone`) parsed from the native JSON string |
| `http.get(url)` / `httpGet` | `http.get` | absolute URL | response body; allowed hosts are enforced natively |

Paths and storage keys must fit on the first payload line (no newlines), storage keys must be non-empty, storage values must be strings, and log levels are validated; violations reject with `invalid_argument` before any bridge call. `log.debug/info/warn/error(message)` are level shortcuts. `i18n.locale` (like `os.info`) rejects invalid JSON with `invalid_response`.

> **Storage/i18n maturity:** the `storage` and `i18n` clients are new and **mock-bridge tested only** — they have not been exercised against a live native host, because core does not yet inject a `window.__vulpi__` bridge (see Maturity above). Their payloads mirror `vulpi.plugins.adapters` exactly, but end-to-end behaviour in a real webview is unverified.

## API

| Export | Behaviour |
|---|---|
| `invoke(command, args?)` | `Promise<T>` via `bridge.invoke`; throws `VulpiError(bridge_unavailable)` with no bridge, `invalid_argument` for an empty command |
| `listen(event, handler)` | Returns an unsubscribe function; calling it removes the handler (idempotent), including for async bridge cleanups |
| `Channel` / `createChannel(event)` | Streaming wrapper over `listen`: set `onmessage`, check `closed`, call `close()` to unsubscribe once; payloads after close are dropped; empty event throws `invalid_argument` |
| `emit(event, payload?)` | `Promise<void>` via `bridge.emit` |
| `getBridge()` / `isBridgeAvailable()` | Resolve `window.__vulpi__` (or `globalThis.__vulpi__`) |
| `createMockBridge(handlers?)` | In-memory `VulpiBridge` + `install()`, `calls`, `listenerCount()`, `clearCalls()` |
| `fs` / `log` / `os` / `storage` / `i18n` (also `@vulpi-apps/sdk/fs`, `/log`, `/os`, `/storage`, `/i18n`) | Typed plugin clients — see Plugin clients above |
| `VulpiError` | `Error` with a stable `code` string |

Bridge contract expected from the native host: `invoke(command, args) => Promise<unknown>`, optional `listen(event, handler) => unsubscribe | Promise<unsubscribe>` (or `on`), optional `emit(event, payload)`.

## Layout

```text
src/index.ts        # core bridge + plugin clients (no runtime deps)
src/fs.ts, log.ts, os.ts, storage.ts, i18n.ts # tree-shakeable subpath re-exports (@vulpi-apps/sdk/fs, /log, /os, /storage, /i18n)
test/sdk.test.mjs   # core bridge node:test suite against built dist/
test/plugins.test.mjs # plugin-client node:test suite against built dist/
dist/               # tsc output (git-ignored)
```

## License

MIT — see [LICENSE](LICENSE).
