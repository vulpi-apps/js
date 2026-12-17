# `@vulpi-apps/plugin-camera`

Mobile camera photo capture, photo library picker, and native QR/barcode scanning
(`capturePhoto`, `pickImage`, `scanBarcode`) IPC client for **Vulpi** applications
(Android `Camera2` and iOS `UIImagePickerController` / `AVCaptureMetadataOutput`).

## Install

```bash
npm install @vulpi-apps/plugin-camera
```

## Quick Example

```ts
import { camera } from "@vulpi-apps/plugin-camera";

const photo = await camera.capturePhoto({ quality: 85, facing: "back" });
const qr = await camera.scanBarcode({ formats: ["qr"] });
```

## License

MIT — see [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
