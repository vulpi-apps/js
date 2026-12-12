# @vulpi-apps/cli-linux-arm64-musl

Platform-specific native binary wrapper for [`@vulpi-apps/cli`](../cli) targeting `linux-arm64-musl`.

> **Pre-release staging note:** Native `vulpi` binaries are injected during release CI via `scripts/stage-cli-binaries.mjs`. If `bin/vulpi` is not staged yet, `@vulpi-apps/cli` fails with an actionable `BINARY_NOT_STAGED` diagnostic instead of executing an unverified stub.
