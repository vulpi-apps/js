# @vulpi-apps/cli

Zero-postinstall npm wrapper for the canonical native [`vulpi`](https://github.com/vulpi-apps/vulpi) CLI binary.

- Uses platform-specific `optionalDependencies` (`@vulpi-apps/cli-{linux,darwin,win32}-x64`, `linux-arm64`, `darwin-arm64`, plus Linux `musl` variants) with **zero** `install`/`postinstall`/`prepare` lifecycle scripts.
- Works with `--ignore-scripts` across `npm`, `pnpm`, `yarn`, and `bun`.
- Supports `VULPI_CLI_BINARY` and `VULPI_CACHE_DIR` overrides for local builds and offline caches.
- Forwards `stdio: "inherit"`, POSIX signals (`128 + signal`), Windows graceful termination, and exit codes.
- Bundles offline Draft 2020-12 JSON Schemas (`@vulpi-apps/cli/schemas/vulpi.config.schema.json` and `@vulpi-apps/cli/schemas/v1/{vulpi.config,capabilities,updater,resource-manifest}.schema.json`).
