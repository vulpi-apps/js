# `@vulpi-apps/plugin-single-instance`

Thin TypeScript IPC client for Vulpi single-instance status (`single_instance.status`) and forwarded second-launch events (`single-instance`).

## Install

```bash
npm install @vulpi-apps/plugin-single-instance
```

## Usage

```ts
import { getStatus, onSecondInstance } from "@vulpi-apps/plugin-single-instance";

const status = await getStatus();
const unsub = onSecondInstance(({ args, cwd }) => {
  console.log("Second launch:", args, cwd);
});
```
