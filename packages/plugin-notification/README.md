# @vulpi-apps/plugin-notification

Thin TypeScript IPC adapter for Vulpi's native notifications (`notification.show` & `notification:activated`, co-attributed to `@medvednikov`'s `vulpi/webview/notifications*` V implementation).

## Usage

```ts
import { showNotification, onNotificationActivated } from "@vulpi-apps/plugin-notification";

const unlisten = onNotificationActivated((ev) => {
	console.log("Clicked notification", ev.id, ev.action);
});
await showNotification({ id: "render-done", title: "Export complete", body: "video.mp4 is ready" });
```
