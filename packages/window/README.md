# @vulpi-apps/window

Native window, monitor, fullscreen, geometry, and DevTools IPC client for Vulpi desktop applications (`vulpi.plugins.adapters.window_host`).

## Usage

```ts
import { getCurrentWindow } from "@vulpi-apps/window";

const win = getCurrentWindow();
await win.show();
await win.setFocus();
const monitors = await win.availableMonitors();
const unlisten = win.onResized(({ width, height }) => {
	console.log("resized", width, height);
});
```
