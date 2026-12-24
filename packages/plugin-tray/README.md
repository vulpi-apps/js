# `@vulpi-apps/plugin-tray`

Thin TypeScript IPC client for Vulpi system tray icons (`tray.create`, `tray.set_icon`, `tray.set_title`, `tray.set_tooltip`, `tray.set_menu`, `tray.set_visible`, `tray.remove`, `tray.host_status`, `tray:event`, and `tray:menu_action`).

## Install

```bash
npm install @vulpi-apps/plugin-tray
```

## Usage

```ts
import { TrayIcon, onTrayEvent } from "@vulpi-apps/plugin-tray";

const icon = await TrayIcon.new({
  id: "main",
  tooltip: "My Vulpi App",
  menu: [
    { id: "show", label: "Show Window" },
    { kind: "separator" },
    { id: "quit", label: "Quit" },
  ],
});

onTrayEvent((ev) => console.log(ev.kind, ev.menu_item_id));
await icon.setTitle("Online");
```
