# @vulpi-apps/api

Canonical TypeScript runtime SDK for [Vulpi](https://github.com/vulpi-apps/vulpi) desktop applications.

- `invoke(command, args?, options?)` with `timeoutMs` and `AbortSignal` (`ipc.cancel`)
- `invokeBinary(command, bytes, mimeType?)` & `chunkBinaryPayload` / `vulpi://ipc-bin/`
- `listen`, `emit`, and streaming `Channel` / `createStreamChannel` with credit acks and `AsyncIterable`
- `getCurrentWindow()`, `app.info()`, `discoverCapabilities()`, and `getRendererCapabilities()`
