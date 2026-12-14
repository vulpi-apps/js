<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/plugin-dialog</code></h1>

<p>Thin TypeScript IPC client for <strong>Vulpi</strong> native file and message dialogs.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/plugin-dialog"><img src="https://img.shields.io/npm/v/@vulpi-apps/plugin-dialog?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/plugin-dialog` opens native OS file pickers, save dialogs, and confirmation/alert prompts (`dialog.open`, `dialog.save`, `dialog.message`, co-attributed to `@medvednikov`'s `vulpi/webview/dialogs*` V backend).

## Install

```bash
npm install @vulpi-apps/plugin-dialog
```

## Quick Example

```ts
import { confirm, open, save } from "@vulpi-apps/plugin-dialog";

const picked = await open({
  multiple: true,
  filters: [{ name: "Media", extensions: ["mp4", "mp3", "png"] }],
});

const dest = await save({ defaultName: "export.mp4" });
const ok = await confirm("Overwrite existing project?");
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
