# `@vulpi-apps/plugin-terminal`

Typed TypeScript IPC client for Vulpi's first-party PTY terminal plugin (`terminal.spawn`, `terminal.write`, `terminal.resize`, `terminal.snapshot`, `terminal.kill`, `terminal.list`, `terminal.engine_info`), backed by `libwitty-vt` when installed and Vulpi's built-in V VT state engine everywhere else.

## Usage

```ts
import {
  spawnTerminal,
  getTerminalEngineInfo,
  onTerminalOutput,
} from "@vulpi-apps/plugin-terminal";

const engine = await getTerminalEngineInfo();
console.log(engine.backend, engine.abi_version);

const session = await spawnTerminal({ command: "/bin/sh", cols: 100, rows: 30 });
const off = session.onOutput((ev) => console.log(ev.text));
await session.write("echo hello\n");
const snap = await session.snapshot();
console.log(snap.lines);
off();
await session.close();
```
