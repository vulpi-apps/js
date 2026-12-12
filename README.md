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

## API

| Export | Behaviour |
|---|---|
| `invoke(command, args?)` | `Promise<T>` via `bridge.invoke`; throws `VulpiError(bridge_unavailable)` with no bridge, `invalid_argument` for an empty command |
| `listen(event, handler)` | Returns an unsubscribe function; calling it removes the handler (idempotent), including for async bridge cleanups |
| `emit(event, payload?)` | `Promise<void>` via `bridge.emit` |
| `getBridge()` / `isBridgeAvailable()` | Resolve `window.__vulpi__` (or `globalThis.__vulpi__`) |
| `createMockBridge(handlers?)` | In-memory `VulpiBridge` + `install()`, `calls`, `listenerCount()`, `clearCalls()` |
| `VulpiError` | `Error` with a stable `code` string |

Bridge contract expected from the native host: `invoke(command, args) => Promise<unknown>`, optional `listen(event, handler) => unsubscribe | Promise<unsubscribe>` (or `on`), optional `emit(event, payload)`.

## Layout

```text
src/index.ts      # the whole SDK (single module, no runtime deps)
test/sdk.test.mjs # node:test suite against built dist/
dist/             # tsc output (git-ignored)
```

## License

MIT — see [LICENSE](LICENSE).
