# `@vulpi-apps/plugin-haptics`

Mobile tactile impact, notification, selection, and vibration haptic feedback IPC client for
**Vulpi** applications (Android `Vibrator`/`HapticFeedbackConstants` and iOS
`UIImpactFeedbackGenerator` / `UINotificationFeedbackGenerator` / `UISelectionFeedbackGenerator`).

## Install

```bash
npm install @vulpi-apps/plugin-haptics
```

## Quick Example

```ts
import { haptics } from "@vulpi-apps/plugin-haptics";

await haptics.impact("medium");
await haptics.notification("success");
await haptics.selection();
await haptics.vibrate(40);
```

## License

MIT — see [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
