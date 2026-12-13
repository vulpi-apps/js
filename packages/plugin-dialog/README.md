# @vulpi-apps/plugin-dialog

Thin TypeScript IPC adapter for Vulpi's native dialogs (`dialog.*`, co-attributed to `@medvednikov`'s `vulpi/webview/dialogs*` V implementation).

## Usage

```ts
import { open, save, confirm } from "@vulpi-apps/plugin-dialog";

const picked = await open({
	multiple: true,
	filters: [{ name: "Media", extensions: ["mp4", "mp3", "png"] }],
});
const dest = await save({ defaultName: "export.mp4" });
const ok = await confirm("Overwrite existing project?");
```
