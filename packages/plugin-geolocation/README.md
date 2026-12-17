# `@vulpi-apps/plugin-geolocation`

Mobile GPS/network geolocation (`getCurrentPosition`, streaming `watchPosition` over
`Channel`, `clearWatch`) IPC client for **Vulpi** applications (Android `LocationManager`
and iOS `CLLocationManager`).

## Install

```bash
npm install @vulpi-apps/plugin-geolocation
```

## Quick Example

```ts
import { geolocation } from "@vulpi-apps/plugin-geolocation";

const pos = await geolocation.getCurrentPosition({ enableHighAccuracy: true });
const sub = await geolocation.watchPosition((upd) => console.log(upd.position));
await sub.stop();
```

## License

MIT — see [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
