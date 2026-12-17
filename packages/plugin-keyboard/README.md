# `@vulpi-apps/plugin-keyboard`

Mobile soft-keyboard visibility, viewport resize mode, and `keyboard:will_show` /
`keyboard:will_hide` event IPC client for **Vulpi** applications (Android
`WindowInsets` / `InputMethodManager` and iOS `UIKeyboardWillShowNotification`).

## Install

```bash
npm install @vulpi-apps/plugin-keyboard
```

## Quick Example

```ts
import { keyboard } from "@vulpi-apps/plugin-keyboard";

const unsub = keyboard.onWillShow((ev) => console.log(ev.height_px));
await keyboard.setResizeMode("body");
await keyboard.show();
unsub();
```

## License

MIT — see [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
