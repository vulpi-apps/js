<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi — Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/plugin-fs</code></h1>

<p>Capability-scoped filesystem IPC client for <strong>Vulpi</strong> applications.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/plugin-fs"><img src="https://img.shields.io/npm/v/@vulpi-apps/plugin-fs?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/plugin-fs` provides typed, capability-scoped text and binary file operations (`fs.read`, `fs.write`, `fs.list`, `fs.stat`, `fs.mkdir`, `fs.remove`, `fs.copy`, `fs.move`, `fs.tree`, `fs.canonical_path`, `fs.temp_folders`, `fs.export_file`, `fs.read_bytes`, `fs.write_bytes`) constrained to declared base directories.

## Install

```bash
npm install @vulpi-apps/plugin-fs
```

## Quick Example

```ts
import { fs, readTextFile, writeTextFile } from "@vulpi-apps/plugin-fs";

await writeTextFile("notes/welcome.md", "# Hello from Vulpi!", {
  baseDir: "AppData",
});

const content = await readTextFile("notes/welcome.md", { baseDir: "AppData" });
const entries = await fs.list("notes", { baseDir: "AppData" });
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
