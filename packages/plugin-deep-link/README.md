# `@vulpi-apps/plugin-deep-link`

Thin TypeScript IPC client for Vulpi scheme-validated deep links (`deep_link.get_current`, `deep_link.schemes`, and push-based `deep-link` events).

## Install

```bash
npm install @vulpi-apps/plugin-deep-link
```

## Usage

```ts
import { getCurrent, onOpenUrl } from "@vulpi-apps/plugin-deep-link";

const coldStartUrls = await getCurrent();
const unsub = onOpenUrl((urls) => {
  console.log("Opened deep links:", urls);
});
```
