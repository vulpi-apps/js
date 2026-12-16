# `@vulpi-apps/plugin-share`

Native OS share sheet IPC client for **Vulpi** applications (Android `Intent.ACTION_SEND` +
`FileProvider` and iOS `UIActivityViewController`).

## Install

```bash
npm install @vulpi-apps/plugin-share
```

## Quick Example

```ts
import { canShare, share } from "@vulpi-apps/plugin-share";

if (await canShare()) {
  await share({
    title: "Vulpi",
    text: "Web technologies. Native power. Built with V.",
    url: "https://vulpi-apps.github.io/",
  });
}
```

## License

MIT — see [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
