<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/plugin-menu</code></h1>

<p>Thin TypeScript IPC client for <strong>Vulpi</strong> native application and context menus.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/plugin-menu"><img src="https://img.shields.io/npm/v/@vulpi-apps/plugin-menu?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/plugin-menu` builds and updates native OS application menus, context popups, keyboard accelerators, and menu action listeners (`menu.*` & `menu:action`, co-attributed to `@medvednikov`'s `vulpi/webview/menu*` V backend).

## Install

```bash
npm install @vulpi-apps/plugin-menu
```

## Quick Example

```ts
import {
  Menu,
  PredefinedMenuItem,
  onMenuAction,
  setAccelerator,
  setChecked,
} from "@vulpi-apps/plugin-menu";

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

const unlisten = onMenuAction((ev) => {
  console.log("Menu item clicked:", ev.id);
});
```

---

<div align="center">
  <a href="https://vulpi-apps.github.io/docs/">Docs Hub</a> ·
  <a href="https://vulpi-apps.github.io/docs/security/">Security Posture</a> ·
  <a href="https://vulpi-apps.github.io/benchmarks/">Benchmarks</a> ·
  <a href="https://vulpi-apps.github.io/blog/migrating-dez-from-tauri-to-vulpi/">Dez Case Study</a> ·
  <a href="https://github.com/vulpi-apps/vulpi">GitHub</a>
</div>

## License

MIT — see [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
