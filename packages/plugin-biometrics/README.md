# `@vulpi-apps/plugin-biometrics`

Native biometric hardware availability and authentication prompt IPC client for **Vulpi**
applications (iOS `LocalAuthentication` / `LAContext` and Android `BiometricPrompt`, fail-closed
on desktop hosts).

## Install

```bash
npm install @vulpi-apps/plugin-biometrics
```

## Quick Example

```ts
import { biometrics } from "@vulpi-apps/plugin-biometrics";

const avail = await biometrics.isAvailable();
if (avail.available) {
  const res = await biometrics.authenticate({
    reason: "Confirm your identity",
    allowDeviceCredential: true,
  });
  console.log(res.authenticated);
}
```

## License

MIT — see [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
