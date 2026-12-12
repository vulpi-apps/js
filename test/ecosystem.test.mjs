import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createAutomationSession } from "@vulpi-apps/automation";
import { connectivity } from "@vulpi-apps/plugin-connectivity";
import { fs as pluginFs } from "@vulpi-apps/plugin-fs";
import { http } from "@vulpi-apps/plugin-http";
import { i18n } from "@vulpi-apps/plugin-i18n";
import { localhost } from "@vulpi-apps/plugin-localhost";
import { log } from "@vulpi-apps/plugin-log";
import { oauth } from "@vulpi-apps/plugin-oauth";
import { os as pluginOs } from "@vulpi-apps/plugin-os";
import { power } from "@vulpi-apps/plugin-power";
import { printing } from "@vulpi-apps/plugin-printing";
import { definePlugin, validatePluginManifest } from "@vulpi-apps/plugin-sdk";
import { storage } from "@vulpi-apps/plugin-storage";
import {
	assertCapabilityDenied,
	assertIpcCalled,
	assertOriginDenied,
	createIpcFixtureHarness,
	createMockBridge,
} from "@vulpi-apps/test";
import { createAssetManifest, vulpiVitePlugin } from "@vulpi-apps/vite-plugin";
import {
	generateCycloneDxSbom,
	RESERVED_CAPABILITY_SLUGS,
	verifyCycloneDxSbom,
} from "../scripts/generate-sbom.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

test("zero packages exist for any of @medvednikov's 14 reserved capabilities", () => {
	const pkgDirs = fs
		.readdirSync(path.join(ROOT, "packages"), { withFileTypes: true })
		.filter((d) => d.isDirectory())
		.map((d) => d.name);

	for (const dirName of pkgDirs) {
		if (dirName.startsWith("plugin-")) {
			const slug = dirName.slice("plugin-".length);
			assert.equal(
				RESERVED_CAPABILITY_SLUGS.has(slug),
				false,
				`Forbidden reserved plugin package: ${dirName}`,
			);
		}
	}
});

test("@vulpi-apps/vite-plugin handles config, dev-url, codegen hook, and asset manifest", async () => {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulpi-vite-test-"));
	try {
		fs.writeFileSync(
			path.join(tmpDir, "vulpi.config.json"),
			JSON.stringify({
				name: "notes",
				app_id: "dev.vulpi.notes",
				distDir: "dist",
				devUrl: "http://127.0.0.1:4173",
				remote: { csp: "default-src 'self'" },
			}),
		);

		let codegenCalls = 0;
		let notifiedUrl = null;
		const plugin = vulpiVitePlugin({
			projectRoot: tmpDir,
			onDevUrl: (url) => {
				notifiedUrl = url;
			},
			codegen: {
				enabled: true,
				run: () => {
					codegenCalls += 1;
				},
			},
		});

		const buildPatch = plugin.config({ command: "build" }, { command: "build" });
		assert.equal(buildPatch.base, "./");
		assert.equal(buildPatch.build?.outDir, "dist");

		const servePatch = plugin.config({ command: "serve" }, { command: "serve" });
		assert.equal(servePatch.server?.port, 4173);

		plugin.configResolved({
			root: tmpDir,
			base: "./",
			command: "build",
			build: { outDir: "dist" },
		});
		await plugin.buildStart();
		assert.equal(codegenCalls, 1);

		let watchListener = null;
		plugin.configureServer({
			config: { root: tmpDir, base: "/", command: "serve", build: { outDir: "dist" } },
			httpServer: {
				address: () => ({ address: "0.0.0.0", port: 4173 }),
				once: (_ev, cb) => cb(),
			},
			watcher: {
				on: (ev, cb) => {
					if (ev === "change") watchListener = cb;
				},
			},
		});
		assert.equal(notifiedUrl, "http://127.0.0.1:4173");
		assert.equal(
			fs.readFileSync(path.join(tmpDir, ".vulpi", "dev-url"), "utf8").trim(),
			"http://127.0.0.1:4173",
		);
		watchListener?.(path.join(tmpDir, "main.v"));
		assert.equal(codegenCalls, 2);

		const emitted = [];
		plugin.generateBundle.call(
			{ emitFile: (f) => emitted.push(f) },
			{},
			{ "index.html": { fileName: "index.html", source: "<h1>hi</h1>" } },
		);
		assert.equal(emitted.length, 1);
		assert.equal(emitted[0].fileName, "vulpi-assets-manifest.json");
		const manifest = JSON.parse(emitted[0].source);
		assert.equal(manifest.appId, "dev.vulpi.notes");
		assert.equal(manifest.csp, "default-src 'self'");
		assert.equal(manifest.assets[0].mimeType, "text/html; charset=utf-8");

		const directManifest = createAssetManifest({ "app.js": { code: "console.log(1)" } });
		assert.equal(directManifest.assets[0].mimeType, "application/javascript; charset=utf-8");
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});

test("@vulpi-apps/test enforces capability, origin, and IPC fixtures", async () => {
	const mock = createMockBridge(
		{ "fs.read": "hello", "fs.write": "ok" },
		{
			grantedCapabilities: ["fs.read"],
			expectedOrigin: "vulpi://app",
			currentOrigin: "vulpi://app",
		},
	);
	assert.equal(await mock.invoke("fs.read", "a.txt"), "hello");
	assertIpcCalled(mock, "fs.read", "a.txt");
	await assertCapabilityDenied(() => mock.invoke("fs.write", "a.txt\nhi"), "fs.write");

	mock.setOrigin("https://evil.example");
	await assertOriginDenied(() => mock.invoke("fs.read", "a.txt"));

	const harness = createIpcFixtureHarness([{ command: "ping", payload: "hi", response: "pong" }]);
	assert.equal(await harness.invoke("ping", "hi"), "pong");
	await assert.rejects(() => harness.invoke("ping", "wrong"));
});

test("@vulpi-apps/plugin-sdk validates manifests and enforces declared capabilities", async () => {
	assert.throws(() =>
		validatePluginManifest({ name: "", version: "1.0.0", capabilities: [] }),
	);
	assert.throws(() =>
		validatePluginManifest({ name: "p", version: "bad", capabilities: [] }),
	);
	assert.throws(() =>
		validatePluginManifest({ name: "p", version: "1.0.0", capabilities: ["a", "a"] }),
	);

	const mock = createMockBridge({ "custom.ping": (v) => `pong:${v}` });
	const uninstall = mock.install();
	try {
		const plugin = definePlugin({
			manifest: {
				name: "acme.ping",
				version: "1.0.0",
				capabilities: ["custom.ping"],
				trusted: true,
			},
			setup(ctx) {
				return {
					ping: (v) => ctx.invoke("custom.ping", v),
					forbidden: () => ctx.invoke("fs.read", "secret"),
				};
			},
		});
		const api = plugin.init();
		assert.equal(await api.ping("1"), "pong:1");
		await assertCapabilityDenied(() => api.forbidden(), "fs.read");
		await plugin.shutdown();
	} finally {
		uninstall();
	}
});

test("@vulpi-apps/automation runs bridge and WebDriver sessions cleanly", async () => {
	let clicked = false;
	const mock = createMockBridge({ echo: (x) => `ok:${x}` });
	const session = createAutomationSession({
		mode: "bridge",
		bridge: mock,
		selectors: {
			"#go": {
				text: "Go",
				onClick: () => {
					clicked = true;
				},
			},
		},
	});
	assert.equal(await session.invoke("echo", "1"), "ok:1");
	await session.waitForSelector("#go");
	assert.equal(await session.textContent("#go"), "Go");
	await session.click("#go");
	assert.equal(clicked, true);
	await session.close();

	const wd = createAutomationSession({
		mode: "webdriver",
		endpointUrl: "http://127.0.0.1:4444",
		fetchImpl: async (url, init) => {
			const u = String(url);
			if (u.endsWith("/session") && init?.method === "POST") {
				return new Response(JSON.stringify({ value: { sessionId: "s1" } }), { status: 200 });
			}
			if (u.endsWith("/title")) {
				return new Response(JSON.stringify({ value: "Vulpi E2E" }), { status: 200 });
			}
			return new Response(JSON.stringify({ value: null }), { status: 200 });
		},
	});
	assert.equal(await wd.title(), "Vulpi E2E");
	await wd.close();
});

test("all 11 non-reserved @vulpi-apps/plugin-* packages follow core adapter wire formats", async () => {
	const mock = createMockBridge({
		"fs.stat": () => JSON.stringify({ size: 12, is_dir: false, is_file: true, is_link: false, modified_at: 1, mode: 0o644 }),
		"fs.mkdir": () => "ok",
		"fs.remove": () => "ok",
		"fs.copy": () => "ok",
		"fs.read_bytes": () => JSON.stringify({ data_b64: "AQID", size: 3 }),
		"fs.write_bytes": () => "ok",
		"storage.has": () => "true",
		"storage.list": () => JSON.stringify(["theme", "lang"]),
		"http.request": () => JSON.stringify({ status_code: 201, headers: { "x-ok": "1" }, body: "created" }),
		"log.write": (p) => `rendered:${p}`,
		"os.info": () => JSON.stringify({ os_name: "linux", arch: "x64", hostname: "h", home_dir: "/home/u", temp_dir: "/tmp" }),
		"i18n.locale": () => JSON.stringify({ locale: "en_US", language: "en", region: "US", encoding: "UTF-8", timezone: "UTC" }),
		"localhost.start": () => JSON.stringify({ id: "srv-1", url: "http://127.0.0.1:9001", port: 9001 }),
		"localhost.url": () => "http://127.0.0.1:9001",
		"localhost.stop": () => "ok",
		"oauth.start_pkce": () => JSON.stringify({ authorization_url: "https://a", redirect_uri: "http://127.0.0.1:8888/cb", state: "st", code_verifier: "cv" }),
		"oauth.await_callback": () => JSON.stringify({ code: "c1", state: "st" }),
		"oauth.exchange_code": () => JSON.stringify({ access_token: "tok", token_type: "Bearer" }),
		"power.status": () => JSON.stringify({ on_ac: true, on_battery: false, battery_percent: 100, charging: false }),
		"connectivity.status": () => JSON.stringify({ online: true, interfaces: [{ name: "eth0", kind: "ethernet", up: true }] }),
		"printing.print": () => "ok",
		"printing.export_pdf": () => JSON.stringify({ data_b64: "JVBERg==" }),
	});
	const uninstall = mock.install();
	try {
		assert.equal((await pluginFs.stat("a.txt")).size, 12);
		assert.equal(await pluginFs.mkdir("dir"), "ok");
		assert.equal(await pluginFs.remove("dir"), "ok");
		assert.equal(await pluginFs.copy("a.txt", "b.txt"), "ok");
		assert.deepEqual(await pluginFs.readBytes("a.bin"), new Uint8Array([1, 2, 3]));
		assert.equal(await pluginFs.writeBytes("a.bin", new Uint8Array([4, 5])), "ok");

		assert.equal(await storage.has("theme"), true);
		assert.deepEqual(await storage.list(), ["theme", "lang"]);

		const httpRes = await http.request({ method: "POST", url: "https://api.example.com", body: "{}" });
		assert.equal(httpRes.status_code, 201);

		assert.equal(await log.info("hello"), "rendered:info:hello");
		assert.equal((await pluginOs.info()).os_name, "linux");
		assert.equal((await i18n.locale()).locale, "en_US");

		const srv = await localhost.start({ port: 9001 });
		assert.equal(srv.port, 9001);
		assert.equal(await localhost.url("srv-1"), "http://127.0.0.1:9001");
		assert.equal(await localhost.stop("srv-1"), "ok");

		const pkce = await oauth.startPkce({ authorizationEndpoint: "https://a", clientId: "cid" });
		assert.equal(pkce.state, "st");
		assert.equal((await oauth.awaitCallback("st")).code, "c1");
		assert.equal(
			(await oauth.exchangeCode({ tokenEndpoint: "https://t", clientId: "cid", code: "c1", redirectUri: pkce.redirect_uri, codeVerifier: pkce.code_verifier })).access_token,
			"tok",
		);

		let powerEvent = null;
		const offPower = power.onStatusChange((s) => {
			powerEvent = s;
		});
		await mock.emit("power:status_changed", { on_ac: false, on_battery: true, battery_percent: 80, charging: false });
		assert.equal(powerEvent.battery_percent, 80);
		offPower();

		let netEvent = null;
		const offNet = connectivity.onChange((s) => {
			netEvent = s;
		});
		await mock.emit("connectivity:changed", { online: false, interfaces: [] });
		assert.equal(netEvent.online, false);
		offNet();

		assert.equal(await printing.print({ silent: true }), "ok");
		const pdf = await printing.exportPdf({ pageSize: "A4" });
		assert.equal(pdf.bytes.length, 4);
	} finally {
		uninstall();
	}
});

test("CycloneDX SBOM generation covers all 25 packages and validates cleanly", () => {
	const sbom = generateCycloneDxSbom({ rootDir: ROOT });
	assert.equal(sbom.bomFormat, "CycloneDX");
	assert.equal(sbom.specVersion, "1.5");
	assert.equal(sbom.components.length, 25);
	assert.deepEqual(verifyCycloneDxSbom(sbom), []);
});
