<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/plugin-sidecar</code></h1>

<p>Thin TypeScript IPC client for <strong>Vulpi</strong> OS-confined sidecar execution and streaming.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/plugin-sidecar"><img src="https://img.shields.io/npm/v/@vulpi-apps/plugin-sidecar?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/plugin-sidecar` launches, streams stdout/stderr from, writes stdin to, lists, and cancels allowlisted native sidecar binaries (`sidecar.run`, `sidecar.write_stdin`, `sidecar.cancel`, `sidecar.list`, co-attributed to `@medvednikov`'s `vulpi/plugins/sidecar` V backend).

## Install

```bash
npm install @vulpi-apps/plugin-sidecar
```

## Quick Example

```ts
import { createStreamChannel } from "@vulpi-apps/api";
import { runSidecar, writeSidecarStdin } from "@vulpi-apps/plugin-sidecar";

const ch = createStreamChannel("ffmpeg-1", {
  onData: (ev) => console.log(ev),
});

const handle = await runSidecar("ffmpeg", {
  args: ["-version"],
  channel: ch,
});

await writeSidecarStdin(handle.runId, { close: true });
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
