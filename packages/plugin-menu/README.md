# @vulpi-apps/plugin-menu

Thin TypeScript IPC adapter for Vulpi's native menu capability (`menu.*`, co-attributed to `@medvednikov`'s `vulpi/webview/menu*` V implementation).

## Usage

```ts
import { Menu, PredefinedMenuItem, setAccelerator, setChecked } from "@vulpi-apps/plugin-menu";

const appMenu = await Menu.new([
	{
		kind: "submenu",
		id: "file",
		label: "File",
		children: [
			{ id: "save", label: "Save", accelerator: "CmdOrCtrl+S" },
			PredefinedMenuItem.Separator(),
			PredefinedMenuItem.Quit(),
		],
	},
]);
await appMenu.setAsAppMenu();
await setAccelerator("save", "CmdOrCtrl+Shift+S");
await setChecked("autosave", true);
```
