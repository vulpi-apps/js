<div align="center">

<a href="https://vulpi-apps.github.io/">
  <img src="https://raw.githubusercontent.com/vulpi-apps/.github/main/assets/vulpi-hero-banner.png" width="680" alt="Vulpi: Web technologies. Native power. Built with V." />
</a>

<h1><code>@vulpi-apps/plugin-oauth</code></h1>

<p>System-browser PKCE loopback OAuth IPC client for <strong>Vulpi</strong>.</p>

<p>
  <a href="https://www.npmjs.com/package/@vulpi-apps/plugin-oauth"><img src="https://img.shields.io/npm/v/@vulpi-apps/plugin-oauth?style=flat-square&color=CB3837" alt="npm version" /></a>
  <a href="https://vulpi-apps.github.io/docs/security/"><img src="https://img.shields.io/badge/OIDC-Provenance-2EA44F?style=flat-square" alt="OIDC Provenance" /></a>
  <a href="https://github.com/vulpi-apps/js/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-2EA44F?style=flat-square" alt="License MIT" /></a>
  <a href="https://vulpi-apps.github.io/docs/"><img src="https://img.shields.io/badge/docs-vulpi--apps.github.io-E67E22?style=flat-square" alt="Docs" /></a>
</p>

</div>

---

`@vulpi-apps/plugin-oauth` implements RFC 8252 native desktop OAuth 2.0 + PKCE flows using the user's system browser and a loopback callback (`oauth.start_pkce`, `oauth.await_callback`, `oauth.exchange_code`), without embedded login webviews.

## Install

```bash
npm install @vulpi-apps/plugin-oauth
```

## Quick Example

```ts
import {
  oauthAwaitCallback,
  oauthExchangeCode,
  oauthStartPkce,
} from "@vulpi-apps/plugin-oauth";

const session = await oauthStartPkce({
  authorizationEndpoint: "https://auth.example.com/authorize",
  clientId: "my-vulpi-client",
  scopes: ["openid", "profile"],
});

const cb = await oauthAwaitCallback(session.state);
const tokens = await oauthExchangeCode({
  tokenEndpoint: "https://auth.example.com/oauth/token",
  clientId: "my-vulpi-client",
  code: cb.code,
  redirectUri: session.redirect_uri,
  codeVerifier: session.code_verifier,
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

MIT. See [LICENSE](https://github.com/vulpi-apps/js/blob/main/LICENSE).
