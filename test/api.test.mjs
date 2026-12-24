import assert from "node:assert/strict";
import { test } from "node:test";
import {
	app,
	appendBinaryIpcQuery,
	binaryResourceUrl,
	buildBinaryIpcHeaders,
	cancel,
	Channel,
	checkGrant,
	chunkBinaryPayload,
	convertFileSrc,
	createInvoker,
	createStreamChannel,
	decodeBinaryEnvelope,
	decodeJsonResponse,
	discoverCapabilities,
	encodeBinaryEnvelope,
	getBridgeTransport,
	getCurrentWindow,
	getRendererCapabilities,
	grants,
	hasAndroidBridge,
	hasCapability,
	invoke,
	invokeBinary,
	isMobilePlatform,
	listGrants,
	MOBILE_LIFECYCLE_EVENTS,
	onMobileCreate,
	onMobileDestroy,
	onMobileLifecycle,
	onMobileLowMemory,
	onMobilePause,
	onMobileResume,
	onMobileStart,
	onMobileStop,
	parseOkResponse,
	paths,
	registerAssetUrl,
	revokeAssetUrl,
	revokeGrant,
	VulpiError,
} from "@vulpi-apps/api";
import { createMockBridge } from "@vulpi-apps/test";

test("invoke supports AbortSignal and timeoutMs with ipc.cancel", async () => {
	const mock = createMockBridge({
		slow: () => new Promise((resolve) => setTimeout(() => resolve("late"), 500)),
	});
	const uninstall = mock.install();
	try {
		const ac = new AbortController();
		const p = invoke("slow", "x", { signal: ac.signal, requestId: "req-abort-1" });
		ac.abort("user cancelled");
		await assert.rejects(p, (e) => e instanceof VulpiError && e.code === "aborted");
		assert.ok(mock.cancelledIds.includes("req-abort-1"));

		await assert.rejects(
			invoke("slow", "x", { timeoutMs: 20, requestId: "req-timeout-1" }),
			(e) => e instanceof VulpiError && e.code === "timeout",
		);
		assert.ok(mock.cancelledIds.includes("req-timeout-1"));

		assert.equal(await cancel("req-manual"), true);
		assert.ok(mock.cancelledIds.includes("req-manual"));
	} finally {
		uninstall();
	}
});

test("binary IPC envelope, chunking, binaryResourceUrl, and invokeBinary", async () => {
	const raw = new Uint8Array([0, 1, 2, 250, 255]);
	const env = encodeBinaryEnvelope(raw, "application/octet-stream", "bin-1");
	assert.equal(env.total_bytes, 5);
	const decoded = decodeBinaryEnvelope(JSON.stringify(env));
	assert.equal(decoded.id, "bin-1");
	assert.deepEqual(decoded.data, raw);

	const chunks = chunkBinaryPayload(raw, { id: "bin-1", chunkSize: 2 });
	assert.equal(chunks.length, 3);
	assert.equal(chunks[0].index, 0);
	assert.equal(chunks[2].is_last, true);

	assert.equal(binaryResourceUrl("abc-123"), "vulpi://ipc-bin/abc-123");
	assert.throws(() => binaryResourceUrl("../escape"), (e) => e instanceof VulpiError);

	const mock = createMockBridge({
		"upload.bin": (envJson, opts) => {
			const got = decodeBinaryEnvelope(String(envJson));
			const parsed = JSON.parse(String(envJson));
			return JSON.stringify({
				len: got.data.length,
				root: parsed.root ?? null,
				path: parsed.path ?? null,
				header: opts?.headers?.["X-Vulpi-Args"] ?? null,
			});
		},
	});
	const uninstall = mock.install();
	try {
		const res = JSON.parse(
			await invokeBinary("upload.bin", raw, "application/octet-stream", {
				args: { root: "Cache", path: "clip.bin" },
			}),
		);
		assert.equal(res.len, 5);
		assert.equal(res.root, "Cache");
		assert.equal(res.path, "clip.bin");
		assert.equal(res.header, JSON.stringify({ root: "Cache", path: "clip.bin" }));
		assert.equal(
			appendBinaryIpcQuery("vulpi://ipc-bin/req-1", { root: "Cache", path: "clip.bin" }),
			"vulpi://ipc-bin/req-1?args=%7B%22root%22%3A%22Cache%22%2C%22path%22%3A%22clip.bin%22%7D",
		);
		assert.deepEqual(buildBinaryIpcHeaders({ root: "App" }), {
			"X-Vulpi-Args": '{"root":"App"}',
		});
	} finally {
		uninstall();
	}

	// Legacy 3-arg native bridge fallback preserves structured args in JSON envelope via invoke()
	let legacyInvokeArgs = null;
	globalThis.window = {
		__vulpi__: {
			invoke: async (_cmd, args) => {
				legacyInvokeArgs = JSON.parse(String(args));
				return "ok";
			},
			invokeBinary: async (_cmd, _bytes, _mime) => {
				throw new Error("should not call 3-arg invokeBinary when args metadata is present");
			},
		},
	};
	try {
		assert.equal(
			await invokeBinary("fs.write_bytes", raw, "application/octet-stream", {
				args: { root: "App", path: "nested/file.bin" },
			}),
			"ok",
		);
		assert.equal(legacyInvokeArgs.root, "App");
		assert.equal(legacyInvokeArgs.path, "nested/file.bin");
		assert.equal(legacyInvokeArgs.total_bytes, 5);
	} finally {
		delete globalThis.window;
	}
});

test("streaming Channel handles channel:<id>:{data,end,error}, credit acks, AbortSignal, and async iteration", async () => {
	const mock = createMockBridge();
	const uninstall = mock.install();
	try {
		const received = [];
		let ended = false;
		const ch = createStreamChannel("stream-1", {
			windowSize: 4,
			autoAck: true,
			onData: (payload) => received.push(payload),
			onEnd: () => {
				ended = true;
			},
		});

		await mock.emit("channel:stream-1:data", {
			channel_id: "stream-1",
			event: "channel:stream-1:data",
			kind: "data",
			seq: 1,
			payload: "chunk-1",
		});
		await mock.emit("channel:stream-1:data", {
			channel_id: "stream-1",
			event: "channel:stream-1:data",
			kind: "data",
			seq: 2,
			payload: "chunk-2",
		});
		assert.deepEqual(received, ["chunk-1", "chunk-2"]);
		// autoAck triggered at half window (2) -> replenished back to 4
		assert.equal(ch.availableCredits, 4);
		assert.ok(mock.calls.some((c) => c.type === "emit" && c.event === "channel:stream-1:ack"));

		await mock.emit("channel:stream-1:end", {});
		assert.equal(ended, true);
		assert.equal(ch.closed, true);

		// Async iteration + AbortSignal cancellation
		const ac = new AbortController();
		const iterCh = createStreamChannel("stream-2", { signal: ac.signal });
		const collected = [];
		const consumer = (async () => {
			for await (const val of iterCh) {
				collected.push(val);
			}
		})();
		await mock.emit("channel:stream-2:data", "a");
		await mock.emit("channel:stream-2:data", "b");
		await mock.emit("channel:stream-2:end", {});
		await consumer;
		assert.deepEqual(collected, ["a", "b"]);

		const ac2 = new AbortController();
		let gotErr = null;
		const errCh = createStreamChannel("stream-3", {
			signal: ac2.signal,
			onError: (e) => {
				gotErr = e;
			},
		});
		ac2.abort();
		assert.equal(errCh.aborted, true);
		assert.equal(errCh.closed, true);
		assert.ok(gotErr instanceof VulpiError && gotErr.code === "aborted");
		assert.ok(mock.cancelledIds.includes("stream-3"));

		// JSON-stringified { seq, kind, data, error } ChannelFrame + plain JSON fallback
		const strReceived = [];
		let strErr = null;
		const strCh = createStreamChannel("stream-4", {
			onData: (payload) => strReceived.push(payload),
			onError: (e) => {
				strErr = e;
			},
		});
		await mock.emit(
			"channel:stream-4:data",
			JSON.stringify({ seq: 1, kind: "data", data: { chunk: 42 } }),
		);
		await mock.emit("channel:stream-4:data", '{"plain_user_json":true}');
		await mock.emit(
			"channel:stream-4:error",
			JSON.stringify({ seq: 2, kind: "error", error: "upstream stream failed" }),
		);
		assert.deepEqual(strReceived, [{ chunk: 42 }, '{"plain_user_json":true}']);
		assert.ok(strErr instanceof VulpiError && strErr.code === "channel_error");
		assert.match(strErr.message, /upstream stream failed/);
		assert.equal(strCh.closed, true);
	} finally {
		uninstall();
	}
});

test("Window, App, capability discovery, renderer capabilities, and createInvoker", async () => {
	const mock = createMockBridge({
		"window.set_title": () => "ok",
		"window.set_size": () => "ok",
		"window.show": () => "ok",
		"window.is_focused": () => "true",
		"app.info": () => JSON.stringify({ name: "notes", version: "0.14.1", platform: "linux" }),
		"app.capabilities": () =>
			JSON.stringify({
				policy: "deny-by-default",
				allow: [{ window: "main", command: "fs.read", scopes: ["vulpi://app"] }],
				deny: [{ window: "main", command: "fs.write", scopes: ["*"] }],
			}),
		"app.renderer_capabilities": () =>
			JSON.stringify({
				kind: "system_webview",
				engine_name: "WebKitGTK",
				engine_version: "4.1",
				supports_custom_protocol: true,
				supports_per_frame_origin: true,
				supports_devtools: true,
				available: true,
			}),
		"echo.typed": (p) => `typed:${p}`,
	});
	const uninstall = mock.install();
	try {
		const win = getCurrentWindow("main");
		await win.setTitle("Hello");
		await win.resize(1024, 768);
		await win.show();
		assert.equal(await win.isFocused(), true);
		await assert.rejects(win.resize(-1, 100), (e) => e instanceof VulpiError && e.code === "invalid_argument");

		assert.equal((await app.info()).name, "notes");
		const caps = await discoverCapabilities();
		assert.equal(caps.policy, "deny-by-default");
		assert.equal(await hasCapability("fs.read", "main"), true);
		assert.equal(await hasCapability("fs.write", "main"), false);
		assert.equal((await getRendererCapabilities()).engine_name, "WebKitGTK");

		const invoker = createInvoker();
		assert.equal(await invoker.invoke("echo.typed", "ok"), "typed:ok");
	} finally {
		uninstall();
	}
});

test("convertFileSrc, registerAssetUrl/revokeAssetUrl, paths, and grants namespaces", async () => {
	assert.equal(convertFileSrc("/home/alice/my video.mp4"), "asset://localhost/home/alice/my%20video.mp4");
	assert.equal(convertFileSrc("C:\\Users\\Alice\\file #1.png"), "asset://localhost/C%3A/Users/Alice/file%20%231.png");
	assert.equal(convertFileSrc("media/clip.webm", "dezapp"), "dezapp://localhost/media/clip.webm");
	assert.throws(() => convertFileSrc(""), (e) => e instanceof VulpiError && e.code === "invalid_argument");
	assert.throws(() => convertFileSrc("/tmp/a", "http"), (e) => e instanceof VulpiError && e.code === "invalid_argument");

	const mock = createMockBridge({
		"asset.register": (payload) => {
			const parsed = JSON.parse(String(payload));
			return JSON.stringify({ url: `asset://localhost/${parsed.path.replace(/^\/+/, "")}` });
		},
		"asset.revoke": () => "true",
		"paths.resolve_resource": (p) => `/opt/app/resources/${p}`,
		"paths.resource_dir": () => "/opt/app/resources",
		"paths.executable_dir": () => "/opt/app/bin",
		"paths.app_data_dir": () => "/home/alice/.local/share/app",
		"paths.app_config_dir": () => "/home/alice/.config/app",
		"paths.app_cache_dir": () => "/home/alice/.cache/app",
		"paths.app_log_dir": () => "/home/alice/.local/state/app/logs",
		"paths.home_dir": () => "/home/alice",
		"paths.temp_dir": () => "/tmp",
		"grant.check": () => "true",
		"grant.list": () =>
			JSON.stringify([
				{ id: "g-1", path: "/home/alice/media", mode: "read", persistent: true },
			]),
		"grant.revoke": () => "ok",
	});
	const uninstall = mock.install();
	try {
		assert.equal(
			await registerAssetUrl("/tmp/clip.mp4", { mimeType: "video/mp4" }),
			"asset://localhost/tmp/clip.mp4",
		);
		assert.equal(await revokeAssetUrl("asset://localhost/tmp/clip.mp4"), true);

		assert.equal(await paths.resolveResource("fonts/inter.woff2"), "/opt/app/resources/fonts/inter.woff2");
		assert.equal(await paths.resourceDir(), "/opt/app/resources");
		assert.equal(await paths.executableDir(), "/opt/app/bin");
		assert.equal(await paths.appDataDir(), "/home/alice/.local/share/app");
		assert.equal(await paths.appConfigDir(), "/home/alice/.config/app");
		assert.equal(await paths.appCacheDir(), "/home/alice/.cache/app");
		assert.equal(await paths.appLogDir(), "/home/alice/.local/state/app/logs");
		assert.equal(await paths.homeDir(), "/home/alice");
		assert.equal(await paths.tempDir(), "/tmp");

		assert.equal(await checkGrant("/home/alice/media", "read"), true);
		assert.equal(await grants.check({ path: "/home/alice/media", mode: "read" }), true);
		const listed = await listGrants();
		assert.equal(listed.length, 1);
		assert.equal(listed[0].id, "g-1");
		assert.equal(await revokeGrant("g-1"), true);
	} finally {
		uninstall();
	}
});

test("mobile platform detection, Android bridge transport inspection, and mobile lifecycle event helpers", async () => {
	assert.equal(isMobilePlatform("android"), true);
	assert.equal(isMobilePlatform("ios"), true);
	assert.equal(isMobilePlatform("linux"), false);
	assert.equal(isMobilePlatform("macos"), false);
	assert.equal(isMobilePlatform("windows"), false);
	assert.equal(isMobilePlatform(undefined), false);

	assert.deepEqual(MOBILE_LIFECYCLE_EVENTS, {
		CREATE: "mobile:create",
		START: "mobile:start",
		RESUME: "mobile:resume",
		PAUSE: "mobile:pause",
		STOP: "mobile:stop",
		DESTROY: "mobile:destroy",
		LOW_MEMORY: "mobile:low_memory",
	});

	assert.equal(getBridgeTransport(), "none");
	assert.equal(hasAndroidBridge(), false);

	// Android fallback transport: window.vulpiAndroid.postMessage without webkit.messageHandlers.vulpi
	globalThis.window = {
		vulpiAndroid: {
			postMessage: () => {},
		},
	};
	try {
		assert.equal(hasAndroidBridge(), true);
		assert.equal(getBridgeTransport(), "android");
	} finally {
		delete globalThis.window;
	}

	// WebKit transport (iOS / macOS / Linux) takes precedence over fallback
	globalThis.window = {
		webkit: {
			messageHandlers: {
				vulpi: { postMessage: () => {} },
			},
		},
		vulpiAndroid: {
			postMessage: () => {},
		},
	};
	try {
		assert.equal(getBridgeTransport(), "webkit");
	} finally {
		delete globalThis.window;
	}

	const mock = createMockBridge({
		"app.info": () =>
			JSON.stringify({
				name: "pocket-app",
				version: "0.17.0",
				platform: "android",
				arch: "arm64",
				webview_engine: "Android WebView",
			}),
	});
	const uninstall = mock.install();
	try {
		assert.equal(getBridgeTransport(), "custom");
		const info = await app.info();
		assert.equal(isMobilePlatform(info.platform), true);
		assert.equal(info.webview_engine, "Android WebView");

		const events = [];
		const unsubs = [
			onMobileCreate((ev) => events.push(ev)),
			onMobileStart((ev) => events.push(ev)),
			onMobileResume((ev) => events.push(ev)),
			onMobilePause((ev) => events.push(ev)),
			onMobileStop((ev) => events.push(ev)),
			onMobileLowMemory((ev) => events.push(ev)),
			onMobileDestroy((ev) => events.push(ev)),
		];

		// Native V WebviewBackend emits `'{"event":"on_pause"}'` JSON strings
		await mock.emit("mobile:create", '{"event":"on_create"}');
		await mock.emit("mobile:start", '{"event":"on_start"}');
		await mock.emit("mobile:resume", { event: "on_resume" });
		await mock.emit("mobile:pause", '{"event":"on_pause"}');
		await mock.emit("mobile:stop", '{"event":"on_stop"}');
		await mock.emit("mobile:low_memory", undefined);
		await mock.emit("mobile:destroy", '{"event":"on_destroy"}');

		assert.deepEqual(events, [
			{ name: "mobile:create", event: "on_create" },
			{ name: "mobile:start", event: "on_start" },
			{ name: "mobile:resume", event: "on_resume" },
			{ name: "mobile:pause", event: "on_pause" },
			{ name: "mobile:stop", event: "on_stop" },
			{ name: "mobile:low_memory", event: "on_low_memory" },
			{ name: "mobile:destroy", event: "on_destroy" },
		]);

		for (const off of unsubs) off();
		await mock.emit("mobile:pause", '{"event":"on_pause"}');
		assert.equal(events.length, 7);

		assert.throws(
			() => onMobileLifecycle("mobile:invalid", () => {}),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		assert.throws(
			() => onMobilePause(null),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
	} finally {
		uninstall();
	}
});

test("IPC-2: pre-invoke maxPayloadBytes check rejects oversized invoke and invokeBinary payloads", async () => {
	const mock = createMockBridge({
		"echo.str": (p) => p,
		"echo.bin": (_b) => "ok",
	});
	mock.limits = { maxPayloadBytes: 16 };
	const uninstall = mock.install();
	try {
		assert.equal(await invoke("echo.str", "0123456789abcdef"), "0123456789abcdef");
		await assert.rejects(
			invoke("echo.str", "0123456789abcdef!"),
			(e) => e instanceof VulpiError && e.code === "payload_too_large",
		);
		assert.equal(
			mock.calls.filter((c) => c.command === "echo.str").length,
			1,
			"oversized payload must be rejected before invoking bridge",
		);

		await assert.rejects(
			invokeBinary("echo.bin", new Uint8Array(17)),
			(e) => e instanceof VulpiError && e.code === "payload_too_large",
		);
		assert.equal(
			mock.calls.filter((c) => c.command === "echo.bin").length,
			0,
		);
	} finally {
		uninstall();
	}
});

test("IPC-3 & IPC-4: invokeBinary options overload, headers, and responseType 'bytes' normalization", async () => {
	const mock = createMockBridge({
		"upload.opts": (envJson, opts) => {
			const parsed = JSON.parse(String(envJson));
			return JSON.stringify({
				mime: parsed.mime_type,
				len: parsed.total_bytes,
				root: parsed.root,
				xCustom: opts?.headers?.["X-Custom"] ?? null,
				xArgs: opts?.headers?.["X-Vulpi-Args"] ?? null,
			});
		},
		"download.raw": () => new Uint8Array([10, 20, 30]).buffer,
		"download.b64": () => JSON.stringify({ data_b64: "AQIDBA==" }),
		"download.ipcbin": () => "vulpi://ipc-bin/tok-42",
		"download.vulpibinuri": () =>
			JSON.stringify({ __vulpi_bin_uri: "vulpi://ipc-bin/tok-42", bytes: 4 }),
	});
	const uninstall = mock.install();
	const prevFetch = globalThis.fetch;
	globalThis.fetch = async (url) => {
		assert.equal(String(url), "vulpi://ipc-bin/tok-42");
		return new Response(new Uint8Array([9, 8, 7, 6]), { status: 200 });
	};
	try {
		const res = JSON.parse(
			await invokeBinary("upload.opts", new Uint8Array([1, 2, 3]), {
				mimeType: "image/png",
				args: { root: "Cache" },
				headers: { "X-Custom": "yes" },
			}),
		);
		assert.deepEqual(res, {
			mime: "image/png",
			len: 3,
			root: "Cache",
			xCustom: "yes",
			xArgs: JSON.stringify({ root: "Cache" }),
		});

		const rawBytes = await invoke("download.raw", undefined, { responseType: "bytes" });
		assert.ok(rawBytes instanceof Uint8Array);
		assert.deepEqual(rawBytes, new Uint8Array([10, 20, 30]));

		const b64Bytes = await invokeBinary(
			"download.b64",
			new Uint8Array([1]),
			{ responseType: "bytes" },
		);
		assert.deepEqual(b64Bytes, new Uint8Array([1, 2, 3, 4]));

		const ipcBinBytes = await invoke("download.ipcbin", undefined, { responseType: "bytes" });
		assert.deepEqual(ipcBinBytes, new Uint8Array([9, 8, 7, 6]));

		const vulpiBinUriBytes = await invoke("download.vulpibinuri", undefined, {
			responseType: "bytes",
		});
		assert.ok(vulpiBinUriBytes instanceof Uint8Array);
		assert.deepEqual(vulpiBinUriBytes, new Uint8Array([9, 8, 7, 6]));
	} finally {
		globalThis.fetch = prevFetch;
		uninstall();
	}
});

test("IPC-3: invokeBinary uses raw binary POST fetch under vulpi:// and falls back cleanly to bridge.invokeBinary", async () => {
	let bridgeFallbackHeaders = null;
	const mock = createMockBridge({
		"fs.write_fallback": (_envJson, opts) => {
			bridgeFallbackHeaders = opts?.headers ?? null;
			return "fallback-ok";
		},
	});
	const uninstall = mock.install();
	const prevLocation = globalThis.window?.location;
	const prevFetch = globalThis.fetch;
	if (globalThis.window) {
		globalThis.window.location = { protocol: "vulpi:" };
	}

	const fetchCalls = [];
	globalThis.fetch = async (url, init) => {
		fetchCalls.push({ url: String(url), init });
		if (String(url).includes("fs.write_fallback")) {
			return new Response("Not Found", { status: 404 });
		}
		if (String(url).includes("bin.echo")) {
			return new Response(new Uint8Array([42, 43, 44]), {
				status: 200,
				headers: { "content-type": "application/octet-stream" },
			});
		}
		return new Response("raw-ok", { status: 200 });
	};

	try {
		const rawPayload = new Uint8Array([0, 1, 2, 255]);
		const out = await invokeBinary("fs.write_raw", rawPayload, {
			mimeType: "application/octet-stream",
			args: { root: "Cache", path: "clip.bin" },
			headers: { "X-Trace": "t-1" },
		});
		assert.equal(out, "raw-ok");
		assert.equal(fetchCalls.length, 1);
		assert.equal(fetchCalls[0].url, "vulpi://ipc-bin/__invoke/fs.write_raw");
		assert.equal(fetchCalls[0].init.method, "POST");
		assert.ok(fetchCalls[0].init.body instanceof Uint8Array);
		assert.deepEqual(fetchCalls[0].init.body, rawPayload);
		assert.equal(fetchCalls[0].init.headers["X-Trace"], "t-1");
		assert.equal(
			fetchCalls[0].init.headers["X-Vulpi-Args"],
			JSON.stringify({ root: "Cache", path: "clip.bin" }),
		);
		assert.equal(fetchCalls[0].init.headers["Content-Type"], "application/octet-stream");
		assert.equal(
			mock.calls.some((c) => c.command === "fs.write_raw"),
			false,
			"raw fetch success must bypass base64 JSON bridge",
		);

		const echoed = await invokeBinary("bin.echo", rawPayload, {
			responseType: "bytes",
		});
		assert.deepEqual(echoed, new Uint8Array([42, 43, 44]));

		const fallbackRes = await invokeBinary("fs.write_fallback", rawPayload, {
			args: { root: "App" },
			headers: { "X-Custom": "fb" },
		});
		assert.equal(fallbackRes, "fallback-ok");
		assert.equal(bridgeFallbackHeaders?.["X-Custom"], "fb");
		assert.equal(bridgeFallbackHeaders?.["X-Vulpi-Args"], JSON.stringify({ root: "App" }));
	} finally {
		globalThis.fetch = prevFetch;
		if (globalThis.window) {
			if (prevLocation === undefined) delete globalThis.window.location;
			else globalThis.window.location = prevLocation;
		}
		uninstall();
	}
});

test("IPC-5 & IPC-6 & IPC-7: Channel keeps stopOnError=false by default, buffers only for async consumers, supports stopOnError=true, and decodes binary frames", async () => {
	const mock = createMockBridge();
	const closeCalls = [];
	mock.closeChannel = (id) => closeCalls.push(id);
	const uninstall = mock.install();
	try {
		// Default stopOnError=false keeps channel open and surfaces listener error via onError
		const seen = [];
		const softErrs = [];
		const ch = createStreamChannel("thr-default", {
			onData: (payload) => {
				seen.push(payload);
				if (seen.length === 2) {
					throw new Error("listener exploded");
				}
			},
			onError: (err) => {
				softErrs.push(err.message);
			},
		});

		await mock.emit("channel:thr-default:data", {
			kind: "bytes",
			seq: 1,
			data_b64: "AQID",
		});
		await mock.emit("channel:thr-default:data", {
			kind: "bytes",
			seq: 2,
			data_b64: "BAUG",
		});
		await mock.emit("channel:thr-default:data", {
			kind: "bytes",
			seq: 3,
			data_b64: "BwgJ",
		});

		assert.equal(seen.length, 3);
		assert.ok(seen[0] instanceof Uint8Array);
		assert.deepEqual(seen[0], new Uint8Array([1, 2, 3]));
		assert.deepEqual(seen[1], new Uint8Array([4, 5, 6]));
		assert.deepEqual(seen[2], new Uint8Array([7, 8, 9]));
		assert.equal(ch.closed, false);
		assert.deepEqual(softErrs, ["listener exploded"]);
		assert.equal(ch.bufferedCount, 0, "callback-only channel must not retain payloads in #queue");
		assert.equal(closeCalls.length, 0);
		assert.equal(mock.cancelledIds.length, 0);
		ch.close();

		// Default non-stream Channel also keeps open on throw and does not queue without async consumer
		let plainCount = 0;
		let plainErr = null;
		const plainCh = new Channel("plain:ev");
		plainCh.onerror = (e) => {
			plainErr = e;
		};
		plainCh.onmessage = () => {
			plainCount += 1;
			if (plainCount === 1) {
				throw new Error("plain throw");
			}
		};
		await mock.emit("plain:ev", "first");
		await mock.emit("plain:ev", "second");
		assert.equal(plainCount, 2);
		assert.equal(plainCh.closed, false);
		assert.equal(plainCh.bufferedCount, 0);
		assert.match(plainErr?.message ?? "", /plain throw/);
		plainCh.close();

		// Explicit stopOnError: true closes channel and cancels native work on throw
		const strictSeen = [];
		let caughtErr = null;
		const strictCh = createStreamChannel("thr-strict", {
			stopOnError: true,
			onData: (payload) => {
				strictSeen.push(payload);
				if (strictSeen.length === 2) {
					throw new Error("strict exploded");
				}
			},
			onError: (err) => {
				caughtErr = err;
			},
		});

		await mock.emit("channel:thr-strict:data", "a");
		await mock.emit("channel:thr-strict:data", "b");
		await mock.emit("channel:thr-strict:data", "c");
		assert.deepEqual(strictSeen, ["a", "b"]);
		assert.equal(strictCh.closed, true);
		assert.match(caughtErr?.message ?? "", /strict exploded/);
		assert.equal(mock.listenerCount("channel:thr-strict:data"), 0);
		assert.ok(closeCalls.includes("thr-strict"));
		assert.ok(mock.cancelledIds.includes("thr-strict"));

		// Async consumer buffers only while iteration is active
		const iterCh = createStreamChannel("iter-buf-1");
		const consumed = [];
		const iterPromise = (async () => {
			for await (const item of iterCh) {
				consumed.push(item);
				if (item === "one") {
					await new Promise((r) => setTimeout(r, 15));
				}
			}
		})();
		await mock.emit("channel:iter-buf-1:data", "one");
		await mock.emit("channel:iter-buf-1:data", "two");
		await mock.emit("channel:iter-buf-1:data", "three");
		assert.equal(iterCh.bufferedCount, 2);
		await mock.emit("channel:iter-buf-1:end", {});
		await iterPromise;
		assert.deepEqual(consumed, ["one", "two", "three"]);
		assert.equal(iterCh.bufferedCount, 0);
	} finally {
		uninstall();
	}
});

test("SCH-8 & WEB-14: convertFileSrc preserves POSIX backslashes, percent-encodes newlines, and rejects NUL", () => {
	assert.equal(
		convertFileSrc("/tmp/back\\slash.png"),
		"asset://localhost/tmp/back%5Cslash.png",
	);
	assert.equal(
		convertFileSrc("/home/alice/a\\b\\c.txt"),
		"asset://localhost/home/alice/a%5Cb%5Cc.txt",
	);
	assert.equal(
		convertFileSrc("C:\\Users\\Alice\\file #1.png"),
		"asset://localhost/C%3A/Users/Alice/file%20%231.png",
	);
	assert.equal(
		convertFileSrc("\\\\server\\share\\clip.mp4"),
		"asset://localhost/server/share/clip.mp4",
	);
	assert.equal(
		convertFileSrc("/tmp/line\nbreak\rfile.txt"),
		"asset://localhost/tmp/line%0Abreak%0Dfile.txt",
	);
	assert.throws(
		() => convertFileSrc("/tmp/bad\0file.txt"),
		(e) => e instanceof VulpiError && e.code === "invalid_argument",
	);
});

test("IPC-11: parseOkResponse, decodeJsonResponse, and ack helpers handle both uniform JSON and legacy 'ok'", async () => {
	assert.equal(parseOkResponse('{"ok":true}'), true);
	assert.equal(parseOkResponse({ ok: true }), true);
	assert.equal(parseOkResponse("ok"), true);
	assert.equal(parseOkResponse("true"), true);
	assert.equal(parseOkResponse(true), true);
	assert.equal(parseOkResponse('{"ok":false}'), false);
	assert.equal(parseOkResponse({ ok: false }), false);
	assert.equal(parseOkResponse("false"), false);
	assert.equal(parseOkResponse(false), false);

	assert.deepEqual(decodeJsonResponse('{"ok":true}'), { ok: true });
	assert.deepEqual(decodeJsonResponse("ok"), { ok: true });
	assert.deepEqual(decodeJsonResponse({ ok: true, id: 1 }), { ok: true, id: 1 });
	assert.equal(decodeJsonResponse("plain text"), "plain text");

	const mock = createMockBridge({
		"asset.revoke": () => '{"ok":true}',
		"grant.revoke": () => '{"ok":true}',
		"ipc.cancel": () => '{"ok":true}',
	});
	const uninstall = mock.install();
	try {
		assert.equal(await revokeAssetUrl("asset://localhost/tmp/a.png"), true);
		assert.equal(await revokeGrant("g-1"), true);
		mock.cancel = undefined;
		assert.equal(await cancel("req-json-ok"), true);
	} finally {
		uninstall();
	}
});

test("SEC-8, IPC-4, IPC-5: frame token header, ASCII-escaped X-Vulpi-Args, dev-origin fetch, auto-bytes decoding, and 404 unknown_command", async () => {
	// IPC-5: non-ASCII characters in args are \uXXXX escaped to pure ASCII
	const headers = buildBinaryIpcHeaders({
		path: "日本語/ファイル🚀.bin",
		nested: { note: "café" },
	});
	const rawArgsHeader = headers?.["X-Vulpi-Args"] ?? "";
	assert.equal(/^[\x00-\x7f]*$/.test(rawArgsHeader), true, "X-Vulpi-Args must be pure ASCII");
	assert.match(rawArgsHeader, /\\u65e5\\u672c\\u8a9e/);
	assert.deepEqual(JSON.parse(rawArgsHeader), {
		path: "日本語/ファイル🚀.bin",
		nested: { note: "café" },
	});

	// Regression (IPC-5): caller-supplied X-Vulpi-Args / x-vulpi-args header must also
	// be \uXXXX escaped so Fetch Headers never throws ByteString TypeError.
	const rawExtraHeader = buildBinaryIpcHeaders(undefined, {
		"X-Vulpi-Args": JSON.stringify({ file: "日本語😀.txt" }),
	});
	assert.equal(
		/^[\x00-\x7f]*$/.test(rawExtraHeader?.["X-Vulpi-Args"] ?? ""),
		true,
		"caller-supplied X-Vulpi-Args header must be pure ASCII",
	);
	assert.doesNotThrow(() => new Headers(rawExtraHeader));

	const lowerDedup = buildBinaryIpcHeaders(
		{ file: "新.txt" },
		{ "x-vulpi-args": '{"file":"旧"}', "X-Trace": "1" },
	);
	assert.deepEqual(Object.keys(lowerDedup ?? {}).sort(), ["X-Trace", "X-Vulpi-Args"]);
	assert.deepEqual(JSON.parse(lowerDedup?.["X-Vulpi-Args"] ?? "{}"), { file: "新.txt" });
	assert.doesNotThrow(() => new Headers(lowerDedup));

	const mock = createMockBridge({
		"dev.fallback": () => "dev-bridge-ok",
	});
	const uninstall = mock.install();
	const prevLocation = globalThis.window?.location;
	const prevToken = globalThis.window?.__vulpi_frame_token__;
	const prevFetch = globalThis.fetch;

	if (globalThis.window) {
		globalThis.window.location = { protocol: "http:", host: "localhost:1420" };
		globalThis.window.__vulpi_frame_token__ = "tok-secret-128";
	}

	const seenRequests = [];
	globalThis.fetch = async (url, init) => {
		const u = String(url);
		seenRequests.push({ url: u, headers: init?.headers ?? {} });
		if (u.endsWith("/__invoke/bin.octet")) {
			return new Response(new Uint8Array([11, 22, 33]), {
				status: 200,
				headers: { "content-type": "application/octet-stream" },
			});
		}
		if (u.endsWith("/__invoke/bin.pointer")) {
			return new Response(
				JSON.stringify({ __vulpi_bin_uri: "vulpi://ipc-bin/res-99" }),
				{
					status: 200,
					headers: { "content-type": "application/json" },
				},
			);
		}
		if (u.endsWith("/__invoke/bin.pointer_alt")) {
			return new Response(
				JSON.stringify({ binary_url: "vulpi://ipc-bin/res-99" }),
				{
					status: 200,
					headers: { "content-type": "application/json" },
				},
			);
		}
		if (u === "vulpi://ipc-bin/res-99") {
			return new Response(new Uint8Array([77, 88, 99]), { status: 200 });
		}
		if (u.endsWith("/__invoke/plain.json")) {
			return new Response('{"ok":true}', {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		}
		if (u.endsWith("/__invoke/err.denied")) {
			return new Response("capability denied", { status: 403 });
		}
		if (u.endsWith("/__invoke/err.unknown_hdr")) {
			return new Response("unknown command", {
				status: 404,
				headers: { "x-vulpi-error-code": "unknown_command" },
			});
		}
		if (u.endsWith("/__invoke/err.unknown_json")) {
			return new Response(JSON.stringify({ code: "unknown_command", message: "no such cmd" }), {
				status: 404,
				headers: { "content-type": "application/json" },
			});
		}
		if (u.endsWith("/__invoke/dev.fallback")) {
			throw new TypeError("Failed to fetch vulpi:// on plain dev server");
		}
		return new Response("Not Found", { status: 404 });
	};

	try {
		// Dev origin attempts binary protocol with X-Vulpi-Frame-Token and auto-decodes octet-stream
		const octetRes = await invokeBinary("bin.octet", new Uint8Array([1, 2]));
		assert.ok(octetRes instanceof Uint8Array);
		assert.deepEqual(octetRes, new Uint8Array([11, 22, 33]));
		assert.equal(seenRequests[0].headers["X-Vulpi-Frame-Token"], "tok-secret-128");

		// responseType: "json" disables auto-decoding to Uint8Array
		const jsonModeOctet = await invokeBinary("bin.octet", new Uint8Array([1, 2]), {
			responseType: "json",
		});
		assert.equal(typeof jsonModeOctet, "string");

		// __vulpi_bin_uri and binary_url pointers auto-decode to Uint8Array when responseType is omitted
		const ptrRes = await invokeBinary("bin.pointer", new Uint8Array([1]));
		assert.ok(ptrRes instanceof Uint8Array);
		assert.deepEqual(ptrRes, new Uint8Array([77, 88, 99]));
		const ptrFetchReq = seenRequests.find((r) => r.url === "vulpi://ipc-bin/res-99");
		assert.equal(ptrFetchReq?.headers["X-Vulpi-Frame-Token"], "tok-secret-128");

		const ptrAltRes = await invokeBinary("bin.pointer_alt", new Uint8Array([1]));
		assert.deepEqual(ptrAltRes, new Uint8Array([77, 88, 99]));

		// responseType: "json" keeps __vulpi_bin_uri JSON text untouched
		const ptrJsonMode = await invokeBinary("bin.pointer", new Uint8Array([1]), {
			responseType: "json",
		});
		assert.equal(typeof ptrJsonMode, "string");
		assert.match(ptrJsonMode, /__vulpi_bin_uri/);

		// Plain JSON without binary pointer stays string when responseType is omitted
		assert.equal(await invokeBinary("plain.json", new Uint8Array([1])), '{"ok":true}');

		// 403 capability_denied and explicit 404 unknown_command do NOT fall back
		await assert.rejects(
			invokeBinary("err.denied", new Uint8Array([1])),
			(e) => e instanceof VulpiError && e.code === "capability_denied",
		);
		await assert.rejects(
			invokeBinary("err.unknown_hdr", new Uint8Array([1])),
			(e) => e instanceof VulpiError && e.code === "unknown_command",
		);
		await assert.rejects(
			invokeBinary("err.unknown_json", new Uint8Array([1])),
			(e) => e instanceof VulpiError && e.code === "unknown_command",
		);

		// Dev origin network error falls back cleanly to bridge.invokeBinary
		assert.equal(await invokeBinary("dev.fallback", new Uint8Array([1])), "dev-bridge-ok");
	} finally {
		globalThis.fetch = prevFetch;
		if (globalThis.window) {
			if (prevLocation === undefined) delete globalThis.window.location;
			else globalThis.window.location = prevLocation;
			if (prevToken === undefined) delete globalThis.window.__vulpi_frame_token__;
			else globalThis.window.__vulpi_frame_token__ = prevToken;
		}
		uninstall();
	}
});

test("createStreamChannel preserves end-frame payload across onEnd, onend, result, and async iteration", async () => {
	const mock = createMockBridge();
	const uninstall = mock.install();
	try {
		// 1. onEnd option callback + frame + result promise (awaited after end)
		let optPayload;
		let optFrame;
		const ch1 = createStreamChannel("end-opt-1", {
			onEnd: (payload, frame) => {
				optPayload = payload;
				optFrame = frame;
			},
		});
		const endFrame1 = {
			channel_id: "end-opt-1",
			event: "channel:end-opt-1:end",
			kind: "end",
			seq: 2,
			payload: { total: 42, ok: true },
		};
		await mock.emit("channel:end-opt-1:end", endFrame1);
		assert.deepEqual(optPayload, { total: 42, ok: true });
		assert.deepEqual(optFrame, endFrame1);
		assert.deepEqual(await ch1.result, { total: 42, ok: true });

		// 2. ch.onend property callback with JSON-stringified frame + awaited result before end
		let propPayload;
		let propFrame;
		const ch2 = createStreamChannel("end-prop-1");
		ch2.onend = (payload, frame) => {
			propPayload = payload;
			propFrame = frame;
		};
		const pendingResult = ch2.result;
		await mock.emit(
			"channel:end-prop-1:end",
			JSON.stringify({ seq: 3, kind: "end", data: { exitCode: 0 } }),
		);
		assert.deepEqual(propPayload, { exitCode: 0 });
		assert.equal(propFrame?.kind, "end");
		assert.deepEqual(await pendingResult, { exitCode: 0 });

		// 3. Async iteration: iterator return value + result promise (with buffered items)
		const ch3 = createStreamChannel("end-iter-1");
		const it = ch3[Symbol.asyncIterator]();
		const firstPromise = it.next();
		await mock.emit("channel:end-iter-1:data", "a");
		await mock.emit("channel:end-iter-1:data", "b");
		await mock.emit("channel:end-iter-1:end", {
			channel_id: "end-iter-1",
			event: "channel:end-iter-1:end",
			kind: "end",
			seq: 3,
			payload: { count: 2 },
		});
		assert.deepEqual(await firstPromise, { value: "a", done: false });
		assert.deepEqual(await it.next(), { value: "b", done: false });
		assert.deepEqual(await it.next(), { value: { count: 2 }, done: true });
		assert.deepEqual(await ch3.result, { count: 2 });

		// 4. Async iteration waiting on end (no queued items) + for-await with ch.result
		const ch4 = createStreamChannel("end-iter-2");
		const collected = [];
		const consumer = (async () => {
			for await (const item of ch4) {
				collected.push(item);
			}
			return await ch4.result;
		})();
		await mock.emit("channel:end-iter-2:data", "only");
		await mock.emit("channel:end-iter-2:end", "final-summary");
		assert.equal(await consumer, "final-summary");
		assert.deepEqual(collected, ["only"]);

		// 5. End frames without payload still work and yield undefined
		let emptyCalled = 0;
		let emptyPayload = "sentinel";
		const ch5 = createStreamChannel("end-empty-1", {
			onEnd: (payload) => {
				emptyCalled += 1;
				emptyPayload = payload;
			},
		});
		await mock.emit("channel:end-empty-1:end", {
			channel_id: "end-empty-1",
			event: "channel:end-empty-1:end",
			kind: "end",
			seq: 1,
		});
		assert.equal(emptyCalled, 1);
		assert.equal(emptyPayload, undefined);
		assert.equal(await ch5.result, undefined);

		const ch6 = createStreamChannel("end-empty-2");
		const it6 = ch6[Symbol.asyncIterator]();
		const donePromise6 = it6.next();
		await mock.emit("channel:end-empty-2:end", undefined);
		assert.deepEqual(await donePromise6, { value: undefined, done: true });
		assert.equal(await ch6.result, undefined);

		// 6. Error rejects ch.result; manual close resolves ch.result to undefined
		const ch7 = createStreamChannel("end-err-1");
		const errResult = ch7.result;
		await mock.emit("channel:end-err-1:error", { kind: "error", error: "boom" });
		await assert.rejects(errResult, (e) => e instanceof VulpiError && e.code === "channel_error");

		const ch8 = createStreamChannel("end-close-1");
		const closeResult = ch8.result;
		ch8.close();
		assert.equal(await closeResult, undefined);
	} finally {
		uninstall();
	}
});
