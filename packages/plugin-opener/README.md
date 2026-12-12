# @vulpi-apps/plugin-opener

Capability-scoped URL, path, and file-manager reveal IPC client for Vulpi applications.

## Usage

```ts
import { openUrl, openPath, revealItemInDir } from "@vulpi-apps/plugin-opener";

await openUrl("https://example.com");
await openPath("notes.txt", { root: "App" });
await revealItemInDir("/path/to/exported.mp4");
```
