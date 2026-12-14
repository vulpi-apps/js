<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/plugin-notification</code></h1>

<p>Thin TypeScript IPC client for <strong>Vulpi</strong> native desktop notifications.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/plugin-notification"><img src="https://img.shields.io/npm/v/@vulpi-apps/plugin-notification?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/plugin-notification` sends native desktop notifications and listens for click/action activations (`notification.show` & `notification:activated`, co-attributed to `@medvednikov`'s `vulpi/webview/notifications*` V backend).

## Install

```bash
npm install @vulpi-apps/plugin-notification
```

## Quick Example

```ts
import {
  onNotificationActivated,
  showNotification,
} from "@vulpi-apps/plugin-notification";

const unlisten = onNotificationActivated((ev) => {
  console.log("Notification clicked:", ev.id, ev.action);
});

await showNotification({
  id: "render-done",
  title: "Export complete",
  body: "video.mp4 is ready",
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
