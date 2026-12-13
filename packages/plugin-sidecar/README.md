# @vulpi-apps/plugin-sidecar

Thin TypeScript IPC adapter for Vulpi's OS-confined sidecar runner (`sidecar.*`, co-attributed to `@medvednikov`'s `vulpi/plugins/sidecar` V implementation).

## Usage

```ts
import { createStreamChannel } from "@vulpi-apps/api";
import { runSidecar, writeSidecarStdin, cancelSidecar, listSidecars } from "@vulpi-apps/plugin-sidecar";

const ch = createStreamChannel("ffmpeg-1", {
	onData: (ev) => console.log(ev.kind, ev.text ?? ev.exit_code),
});
const handle = await runSidecar("ffmpeg", {
	args: ["-version"],
	channel: ch,
});
await writeSidecarStdin(handle.runId, { close: true });
```
