# @vulpi-apps/plugin-idle

System user idle-time detection IPC client for Vulpi desktop applications.

## Usage

```ts
import { userIdleMs } from "@vulpi-apps/plugin-idle";

const idleMs = await userIdleMs();
if (idleMs !== null && idleMs > 60_000) {
	console.log("User idle for", idleMs, "ms");
}
```
