import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createStreamChannel, VulpiError } from "@vulpi-apps/api";
import { createAutomationSession, createWebDriverSession } from "@vulpi-apps/automation";
import { connectivity } from "@vulpi-apps/plugin-connectivity";
import { fs as pluginFs, readTextFile, writeTextFile } from "@vulpi-apps/plugin-fs";
import {
	cancelHttpStream,
	downloadFile,
	http,
	HTTP_NO_TIMEOUT_MS,
	normalizeHttpStreamEvent,
	parseHttpError,
	streamHttp,
} from "@vulpi-apps/plugin-http";
import { i18n } from "@vulpi-apps/plugin-i18n";
import { idle, userIdleMs } from "@vulpi-apps/plugin-idle";
import { localhost } from "@vulpi-apps/plugin-localhost";
import { log } from "@vulpi-apps/plugin-log";
import { oauth } from "@vulpi-apps/plugin-oauth";
import { opener, openPath, openUrl, revealItemInDir } from "@vulpi-apps/plugin-opener";
import { os as pluginOs } from "@vulpi-apps/plugin-os";
import { power } from "@vulpi-apps/plugin-power";
import { printing } from "@vulpi-apps/plugin-printing";
import { definePlugin, validatePluginManifest } from "@vulpi-apps/plugin-sdk";
import { storage } from "@vulpi-apps/plugin-storage";
import { idle as sdkIdle } from "@vulpi-apps/sdk/idle";
import { opener as sdkOpener } from "@vulpi-apps/sdk/opener";
import {
	assertCapabilityDenied,
	assertIpcCalled,
	assertOriginDenied,
	createIpcFixtureHarness,
	createMockBridge,
} from "@vulpi-apps/test";
import { createAssetManifest, vulpiVitePlugin } from "@vulpi-apps/vite-plugin";
import {
	AUTHORIZED_TRACK_C_ADAPTER_SLUGS,
	generateCycloneDxSbom,
	RESERVED_CAPABILITY_SLUGS,
	verifyCycloneDxSbom,
} from "../scripts/generate-sbom.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

test("zero unauthorized packages exist for @medvednikov's reserved capabilities (Track C wrappers stay thin IPC-only)", () => {
	const pkgDirs = fs
		.readdirSync(path.join(ROOT, "packages"), { withFileTypes: true })
		.filter((d) => d.isDirectory())
		.map((d) => d.name);

	for (const dirName of pkgDirs) {
		if (dirName.startsWith("plugin-")) {
			const slug = dirName.slice("plugin-".length);
			if (AUTHORIZED_TRACK_C_ADAPTER_SLUGS.has(slug)) {
				const pkg = JSON.parse(
					fs.readFileSync(path.join(ROOT, "packages", dirName, "package.json"), "utf8"),
				);
				assert.deepEqual(
					Object.keys(pkg.dependencies ?? {}),
					["@vulpi-apps/api"],
					`Track C adapter ${dirName} must remain a thin @vulpi-apps/api wrapper`,
				);
				continue;
			}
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

	const seenWdRequests = [];
	const wd = createAutomationSession({
		mode: "webdriver",
		endpointUrl: "http://127.0.0.1:4444",
		fetchImpl: async (url, init) => {
			const u = String(url);
			const parsedBody = init?.body ? JSON.parse(String(init.body)) : undefined;
			seenWdRequests.push({ method: init?.method ?? "GET", url: u, body: parsedBody });
			if (u.endsWith("/session") && init?.method === "POST") {
				return new Response(JSON.stringify({ value: { sessionId: "s1" } }), { status: 200 });
			}
			if (u.endsWith("/title")) {
				return new Response(JSON.stringify({ value: "Vulpi E2E" }), { status: 200 });
			}
			if (u.endsWith("/execute/async")) {
				const cmd = parsedBody?.args?.[0];
				if (cmd === "fail.cmd") {
					return new Response(
						JSON.stringify({ value: { ok: false, error: "capability denied" } }),
						{ status: 200 },
					);
				}
				return new Response(
					JSON.stringify({ value: { ok: true, value: { cmd, argc: parsedBody?.args?.length } } }),
					{ status: 200 },
				);
			}
			return new Response(JSON.stringify({ value: null }), { status: 200 });
		},
	});
	assert.equal(await wd.title(), "Vulpi E2E");
	const invRes = await wd.invoke("get_app_dir");
	assert.deepEqual(invRes, { cmd: "get_app_dir", argc: 1 });
	await wd.emit("menu:action", { id: "save" });
	assert.ok(seenWdRequests.some((r) => r.url.endsWith("/execute/async")));
	await assert.rejects(
		() => wd.invoke("fail.cmd"),
		(e) => e instanceof VulpiError && e.message.includes("capability denied"),
	);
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

test("CycloneDX SBOM generation covers all 50 packages and validates cleanly", () => {
	const sbom = generateCycloneDxSbom({ rootDir: ROOT });
	assert.equal(sbom.bomFormat, "CycloneDX");
	assert.equal(sbom.specVersion, "1.5");
	assert.equal(sbom.components.length, 50);
	assert.deepEqual(verifyCycloneDxSbom(sbom), []);
});

test("Track E: plugin-http streaming/download, plugin-fs multi-root/tree/binary, plugin-opener, plugin-idle", async () => {
	assert.equal(sdkOpener, opener);
	assert.equal(sdkIdle, idle);

	const mock = createMockBridge({
		"http.request": (p) => {
			const parsed = JSON.parse(String(p));
			return JSON.stringify({
				status_code: 200,
				headers: { "x-redirects": String(parsed.redirects ?? "") },
				body: typeof parsed.body === "string" ? parsed.body : parsed.body?.type ?? "",
			});
		},
		"http.stream": () => "ok",
		"http.cancel": () => "true",
		"http.download": (p) => {
			const parsed = JSON.parse(String(p));
			return JSON.stringify({
				path: `${parsed.root ?? "App"}/${parsed.path ?? "file.bin"}`,
				size: 4096,
				content_type: "video/mp4",
				status_code: 200,
			});
		},
		"fs.read": (p) => {
			const parsed = JSON.parse(String(p));
			return `${parsed.root}:${parsed.path}`;
		},
		"fs.write": () => "ok",
		"fs.move": () => "ok",
		"fs.tree": () =>
			JSON.stringify([{ path: "clips/a.mp4", name: "a.mp4", is_dir: false, size: 100, modified_ms: 1 }]),
		"fs.canonical_path": () => "/var/app/clips/a.mp4",
		"fs.temp_folders": () => JSON.stringify(["/tmp/vulpi-1"]),
		"fs.export_file": () => "ok",
		"fs.read_bytes": () => JSON.stringify({ url: "vulpi://ipc-bin/bin-99" }),
		"fs.write_bytes": (p) => {
			const parsed = JSON.parse(String(p));
			assert.equal(parsed.root, "Cache");
			assert.equal(parsed.path, "out.bin");
			assert.equal(parsed.data_b64, "AQI=");
			return "ok";
		},
		"opener.open_url": () => "ok",
		"opener.open_path": () => "ok",
		"opener.reveal_in_dir": () => "ok",
		"idle.start": () => "ok",
		"idle.user_idle_ms": () => "4200",
	});
	const uninstall = mock.install();
	try {
		const resText = await http.request({
			url: "https://api.example.com/v1/chat",
			method: "POST",
			body: { type: "text", data: "hi" },
			redirects: 3,
		});
		assert.equal(resText.body, "text");
		assert.equal(resText.headers["x-redirects"], "3");

		const resBin = await http.request({
			url: "https://api.example.com/v1/bin",
			method: "POST",
			body: new Uint8Array([1, 2, 3]),
		});
		assert.equal(resBin.body, "base64");

		const events = [];
		const ch = createStreamChannel("http-stream-1", {
			onData: (ev) => events.push(ev),
		});
		const handle = await streamHttp(
			{ url: "https://api.example.com/sse", streamId: "hs-1" },
			ch,
		);
		await mock.emit("channel:http-stream-1:data", {
			channel_id: "http-stream-1",
			event: "channel:http-stream-1:data",
			kind: "data",
			seq: 1,
			payload: { kind: "chunk", text: "data: ping\n\n" },
		});
		await mock.emit("channel:http-stream-1:end", {});
		assert.equal(events.length, 1);
		assert.equal(events[0].text, "data: ping\n\n");
		assert.equal(await cancelHttpStream(handle.streamId), true);

		const dl = await downloadFile({
			url: "https://cdn.example.com/clip.mp4",
			root: "Cache",
			path: "clip.mp4",
			maxBytes: 1024 * 1024,
			contentTypes: ["video/"],
		});
		assert.equal(dl.path, "Cache/clip.mp4");
		assert.equal(dl.size, 4096);

		assert.equal(await pluginFs.read("cfg.json", { root: "App" }), "App:cfg.json");
		assert.equal(await readTextFile("cfg.json", { root: "App" }), "App:cfg.json");
		assert.equal(await writeTextFile("/tmp/exported.md", "# hello"), undefined);
		assert.equal(
			mock.calls.some(
				(c) =>
					c.type === "invoke" &&
					c.command === "fs.write" &&
					c.args === "/tmp/exported.md\n# hello",
			),
			true,
		);
		assert.equal(await pluginFs.move("a.txt", "b.txt", { root: "App", dstRoot: "Cache" }), "ok");
		const tree = await pluginFs.fileTree("clips", { root: "App", depth: 2 });
		assert.equal(tree[0].name, "a.mp4");
		assert.equal(await pluginFs.canonicalPath("clips/a.mp4", { root: "App" }), "/var/app/clips/a.mp4");
		assert.deepEqual(await pluginFs.tempFolders(), ["/tmp/vulpi-1"]);
		assert.equal(await pluginFs.exportFile("clips/a.mp4", "/home/alice/Desktop/a.mp4", { root: "App", overwrite: true }), "ok");
		const binBytes = await pluginFs.readBytes("clips/a.mp4", {
			root: "App",
			binary: true,
			fetchImpl: async () => new Response(new Uint8Array([7, 8, 9]), { status: 200 }),
		});
		assert.deepEqual(binBytes, new Uint8Array([7, 8, 9]));
		assert.equal(await pluginFs.writeBytes("out.bin", new Uint8Array([1, 2]), { root: "Cache", binary: true }), "ok");

		await openUrl("https://vulpi.dev");
		await openUrl("tel:+15551234567");
		await openPath("notes.txt", { root: "App" });
		await openPath("/home/alice/notes.txt", {
			exact: true,
			cwd: "/home/alice",
			env: { LANG: "C" },
			restoreHostEnv: true,
		});
		await revealItemInDir("/home/alice/export.mp4");
		await idle.start();
		assert.equal(await userIdleMs(), 4200);
	} finally {
		uninstall();
	}

	const nullMock = createMockBridge({ "idle.user_idle_ms": () => "null" });
	const uninstallNull = nullMock.install();
	try {
		assert.equal(await userIdleMs(), null);
	} finally {
		uninstallNull();
	}
});

test("Track E: createWebDriverSession launches WebKitWebDriver with VULPI_WEBVIEW_AUTOMATION=1 and @vulpi-apps/vite-plugin preserves workers/HMR/custom-elements", async () => {
	let spawnedCmd = "";
	let spawnedEnv = {};
	let killedSignal = "";
	let exitCb = null;
	const fakeChild = {
		killed: false,
		exitCode: null,
		once: (ev, cb) => {
			if (ev === "exit") exitCb = cb;
			return fakeChild;
		},
		kill: (sig) => {
			killedSignal = sig;
			fakeChild.exitCode = 0;
			exitCb?.(0, sig);
			return true;
		},
	};
	const session = await createWebDriverSession({
		platform: "linux",
		port: 4445,
		appBinary: "/tmp/dez-app",
		spawnImpl: (cmd, _args, opts) => {
			spawnedCmd = cmd;
			spawnedEnv = opts.env;
			return fakeChild;
		},
		fetchImpl: async (url, init) => {
			const u = String(url);
			if (u.endsWith("/status")) return new Response('{"value":{"ready":true}}', { status: 200 });
			if (u.endsWith("/session") && init?.method === "POST") {
				return new Response('{"value":{"sessionId":"wd-1"}}', { status: 200 });
			}
			if (u.endsWith("/title")) return new Response('{"value":"Dez App"}', { status: 200 });
			return new Response('{"value":null}', { status: 200 });
		},
	});
	assert.equal(spawnedCmd, "WebKitWebDriver");
	assert.equal(spawnedEnv.VULPI_WEBVIEW_AUTOMATION, "1");
	assert.equal(session.sessionId, "wd-1");
	assert.equal(await session.driver.title(), "Dez App");
	await session.stop();
	assert.equal(killedSignal, "SIGTERM");

	const plugin = vulpiVitePlugin({ emitManifest: true });
	const userConfig = {
		command: "serve",
		worker: { format: "es" },
		server: { hmr: { overlay: true } },
	};
	const patch = plugin.config(userConfig, { command: "serve" });
	assert.equal(patch.worker, undefined);

	const manifest = createAssetManifest({
		"worker.mjs": { code: "self.onmessage=()=>{}" },
		"audio/clip.mp4": { source: new Uint8Array([0, 1]) },
	});
	assert.equal(manifest.assets[0].mimeType, "video/mp4");
	assert.equal(manifest.assets[1].mimeType, "application/javascript; charset=utf-8");
	assert.equal(new VulpiError("invalid_argument", "boom").code, "invalid_argument");

	// Verify Vite 6 BuildEnvironmentOptions `build: { target: false }` passes strict tsc without TS2769
	const buildFalsePatch = plugin.config(
		{ command: "build", build: { target: false, outDir: "dist" } },
		{ command: "build" },
	);
	assert.equal(buildFalsePatch.base, "./");

	const typeTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulpi-vite-types-"));
	try {
		const checkFile = path.join(typeTmpDir, "vite6-compat.ts");
		const vitePluginEntry = path.join(ROOT, "packages", "vite-plugin", "dist", "index.js").replace(/\\/g, "/");
		fs.writeFileSync(
			checkFile,
			`import { vulpiVitePlugin, type ViteMinimalConfig, type ViteConfigPatch } from ${JSON.stringify(vitePluginEntry)};
interface StrictBuildEnvironmentOptions {
	outDir?: string;
	target?: "modules" | (string & {}) | string[] | false;
	minify?: boolean | "terser" | "esbuild";
}
interface StrictWorkerOptions {
	format?: "es" | "iife";
	plugins?: () => unknown[];
}
interface StrictServerOptions {
	port?: number;
	strictPort?: boolean;
	host?: string | boolean;
	hmr?: boolean | { overlay?: boolean; port?: number };
}
type StrictPluginOption =
	| StrictPlugin
	| null
	| undefined
	| false
	| Promise<StrictPlugin | null | undefined | false>
	| StrictPluginOption[];
interface StrictPlugin {
	name: string;
	config?: (c: StrictViteUserConfig, env: { command: "build" | "serve"; mode: string }) => StrictViteUserConfig | ViteConfigPatch | void | Promise<StrictViteUserConfig | ViteConfigPatch | void>;
}
interface StrictViteUserConfig {
	root?: string;
	base?: string;
	plugins?: StrictPluginOption[];
	build?: StrictBuildEnvironmentOptions;
	worker?: StrictWorkerOptions;
	server?: StrictServerOptions;
	clearScreen?: boolean;
}
type StrictUserConfigExport =
	| StrictViteUserConfig
	| Promise<StrictViteUserConfig>
	| ((env: { command: "build" | "serve"; mode: string }) => StrictViteUserConfig | Promise<StrictViteUserConfig>);
function strictDefineConfig(config: StrictViteUserConfig): StrictViteUserConfig;
function strictDefineConfig(config: Promise<StrictViteUserConfig>): Promise<StrictViteUserConfig>;
function strictDefineConfig(config: (env: { command: "build" | "serve"; mode: string }) => StrictViteUserConfig | Promise<StrictViteUserConfig>): typeof config;
function strictDefineConfig(config: StrictUserConfigExport): StrictUserConfigExport {
	return config;
}
const plugin = vulpiVitePlugin();
const strictUserConfig: StrictViteUserConfig = {
	build: { target: false, outDir: "dist", minify: false },
	worker: { format: "es", plugins: () => [] },
	server: { hmr: { overlay: false } },
	plugins: [plugin],
};
const asyncConfig = strictDefineConfig(async () => ({
	plugins: [vulpiVitePlugin()],
	build: { target: false as const },
	clearScreen: false,
	server: {
		port: 1420,
		strictPort: true,
		host: false,
		hmr: { overlay: false },
	},
}));
const cfg: ViteMinimalConfig = strictUserConfig;
const patch = plugin.config(cfg, { command: "build" });
void patch;
void asyncConfig;
`,
		);
		const tscBin = path.join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
		const tscRes = spawnSync(
			tscBin,
			[
				"--noEmit",
				"--strict",
				"--target",
				"ES2022",
				"--module",
				"NodeNext",
				"--moduleResolution",
				"NodeNext",
				"--skipLibCheck",
				"--ignoreConfig",
				checkFile,
			],
			{ cwd: ROOT, encoding: "utf8", shell: process.platform === "win32" },
		);
		assert.equal(tscRes.status, 0, `strict tsc check failed: ${tscRes.stdout}\n${tscRes.stderr}`);
	} finally {
		fs.rmSync(typeTmpDir, { recursive: true, force: true });
	}
});

test("HTTP-1, HTTP-3, HTTP-9, HTTP-11, HTTP-12: plugin-http exposes OPTIONS, timeouts, redirect, autoDecompress, proxyUrl, rawHeaders, finalUrl", async () => {
	let lastReqPayload = null;
	let lastStreamPayload = null;
	const mock = createMockBridge({
		"http.request": (p) => {
			lastReqPayload = JSON.parse(String(p));
			return JSON.stringify({
				status_code: 200,
				headers: { "content-type": "application/json", "set-cookie": "a=1, b=2" },
				raw_headers: [
					["content-type", "application/json"],
					["set-cookie", "a=1"],
					["set-cookie", "b=2"],
				],
				body: '{"ok":true}',
				final_url: "https://api.example.com/final",
			});
		},
		"http.stream": (p) => {
			lastStreamPayload = JSON.parse(String(p));
			return "ok";
		},
	});
	const uninstall = mock.install();
	try {
		const res = await http.request({
			method: "OPTIONS",
			url: "https://api.example.com/v1/cors",
			headers: [
				["X-Multi", "1"],
				["X-Multi", "2"],
			],
			redirect: "follow",
			maxRedirects: 8,
			connectTimeoutMs: 2500,
			timeoutMs: 15000,
			autoDecompress: false,
			proxyUrl: "http://127.0.0.1:8888",
		});
		assert.equal(lastReqPayload.method, "OPTIONS");
		assert.equal(lastReqPayload.redirects, "follow");
		assert.equal(lastReqPayload.max_redirects, 8);
		assert.equal(lastReqPayload.connect_timeout_ms, 2500);
		assert.equal(lastReqPayload.timeout_ms, 15000);
		assert.equal(lastReqPayload.auto_decompress, false);
		assert.equal(lastReqPayload.proxy_url, "http://127.0.0.1:8888");
		assert.deepEqual(lastReqPayload.raw_headers, [
			["X-Multi", "1"],
			["X-Multi", "2"],
		]);
		assert.equal(lastReqPayload.headers["x-multi"], "1, 2");
		assert.equal(res.final_url, "https://api.example.com/final");
		assert.equal(res.finalUrl, "https://api.example.com/final");
		assert.deepEqual(res.rawHeaders, [
			["content-type", "application/json"],
			["set-cookie", "a=1"],
			["set-cookie", "b=2"],
		]);

		const events = [];
		const ch = createStreamChannel("http-head-1", {
			onData: (ev) => events.push(normalizeHttpStreamEvent(ev)),
		});
		await streamHttp(
			{
				url: "https://api.example.com/stream",
				streamId: "hs-head-1",
				redirect: "manual",
				connectTimeoutMs: 1500,
				timeoutMs: 9000,
				decompress: false,
				proxyUrl: "http://127.0.0.1:8888",
			},
			ch,
		);
		assert.equal(lastStreamPayload.redirects, "manual");
		assert.equal(lastStreamPayload.connect_timeout_ms, 1500);
		assert.equal(lastStreamPayload.timeout_ms, 9000);
		assert.equal(lastStreamPayload.auto_decompress, false);
		assert.equal(lastStreamPayload.proxy_url, "http://127.0.0.1:8888");

		await mock.emit("channel:http-head-1:data", {
			kind: "head",
			status_code: 200,
			raw_headers: [
				["content-type", "text/event-stream"],
				["set-cookie", "s=1"],
			],
			final_url: "https://api.example.com/stream",
		});
		await mock.emit("channel:http-head-1:data", {
			kind: "chunk",
			text: "data: hello\n\n",
		});
		await mock.emit("channel:http-head-1:end", {});

		assert.equal(events[0].kind, "headers");
		assert.equal(events[0].headers["content-type"], "text/event-stream");
		assert.deepEqual(events[0].rawHeaders, [
			["content-type", "text/event-stream"],
			["set-cookie", "s=1"],
		]);
		assert.equal(events[0].finalUrl, "https://api.example.com/stream");
		assert.equal(events[1].kind, "chunk");

		// HTTP-5, HTTP-6, SEC-12: noTimeout, idleTimeoutMs, totalTimeoutMs, redirect policy, structured errors
		await http.request({
			method: "PUT",
			url: "https://api.example.com/v1/upload",
			body: "payload",
			noTimeout: true,
			idleTimeoutMs: 60000,
			totalTimeoutMs: HTTP_NO_TIMEOUT_MS,
			noCrossOriginBodyRedirect: true,
			crossOriginBodyRedirectPolicy: "refuse",
		});
		assert.equal(lastReqPayload.no_timeout, true);
		assert.equal(lastReqPayload.timeout_ms, -1);
		assert.equal(lastReqPayload.idle_timeout_ms, 60000);
		assert.equal(lastReqPayload.total_timeout_ms, -1);
		assert.equal(lastReqPayload.no_cross_origin_body_redirect, true);
		assert.equal(lastReqPayload.cross_origin_body_redirect_policy, "refuse");

		const errEv = normalizeHttpStreamEvent({
			kind: "error",
			code: "redirect_denied",
			stage: "redirect",
			url: "https://other.example.com/target",
			os_error: "cross-origin body redirect refused",
			message: "[redirect] https://other.example.com/target: cross-origin body redirect refused",
		});
		assert.equal(errEv.kind, "error");
		if (errEv.kind === "error") {
			assert.equal(errEv.stage, "redirect");
			assert.equal(errEv.url, "https://other.example.com/target");
			assert.equal(errEv.os_error, "cross-origin body redirect refused");
		}
		const parsedErr = parseHttpError("[read] https://api.example.com/chat: connection reset");
		assert.equal(parsedErr, null);
		const parsedObjErr = parseHttpError(
			new VulpiError("timeout", "[read] https://api.example.com/chat: idle timeout"),
		);
		assert.equal(parsedObjErr?.stage, "read");
		assert.equal(parsedObjErr?.url, "https://api.example.com/chat");
		assert.equal(parsedObjErr?.os_error, "idle timeout");
		const parsedPortErr = parseHttpError(
			new VulpiError("invalid_response", "[connect] https://host:8443/path: connection refused"),
		);
		assert.equal(parsedPortErr?.stage, "connect");
		assert.equal(parsedPortErr?.url, "https://host:8443/path");
		assert.equal(parsedPortErr?.os_error, "connection refused");
		assert.equal(
			parseHttpError(new VulpiError("invalid_response", `[read] ${"a:".repeat(50000)}:`)),
			null,
		);

		await assert.rejects(
			() =>
				http.request({
					url: "https://api.example.com",
					crossOriginBodyRedirectPolicy: "invalid",
				}),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
	} finally {
		uninstall();
	}
});
