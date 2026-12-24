# `@vulpi-apps/plugin-updater`

Typed TypeScript IPC client for Vulpi's signed in-app updater (`updater.check`, `updater.download`, `updater.install`, `updater.cancel`, `updater.confirm_healthy`, `updater.relaunch`, and `updater:progress`).

Public keys and endpoints are embedded at build time in `vulpi.config.json` and can never be supplied by web content.

## Install

```bash
npm install @vulpi-apps/plugin-updater
```

## Usage

```ts
import { check, confirmUpdateHealthy, relaunchApp } from "@vulpi-apps/plugin-updater";

const update = await check();
if (update) {
  const result = await update.downloadAndInstall((ev) => {
    console.log(ev.event, ev.downloaded, ev.total);
  });
  if (result.installed && result.requires_relaunch) {
    await relaunchApp();
  }
}

await confirmUpdateHealthy();
```
