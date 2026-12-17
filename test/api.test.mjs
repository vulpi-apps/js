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

test("IPC-5 & IPC-6: Channel stops on throw by default, supports stopOnError=false, and decodes binary frames", async () => {
	const mock = createMockBridge();
	const closeCalls = [];
	mock.closeChannel = (id) => closeCalls.push(id);
	const uninstall = mock.install();
	try {
		const seen = [];
		let caughtErr = null;
		const ch = createStreamChannel("thr-1", {
			onData: (payload) => {
				seen.push(payload);
				if (seen.length === 2) {
					throw new Error("listener exploded");
				}
			},
			onError: (err) => {
				caughtErr = err;
			},
		});

		await mock.emit("channel:thr-1:data", {
			kind: "bytes",
			seq: 1,
			data_b64: "AQID",
		});
		await mock.emit("channel:thr-1:data", {
			kind: "bytes",
			seq: 2,
			data_b64: "BAUG",
		});
		await mock.emit("channel:thr-1:data", {
			kind: "bytes",
			seq: 3,
			data_b64: "BwgJ",
		});

		assert.equal(seen.length, 2);
		assert.ok(seen[0] instanceof Uint8Array);
		assert.deepEqual(seen[0], new Uint8Array([1, 2, 3]));
		assert.deepEqual(seen[1], new Uint8Array([4, 5, 6]));
		assert.equal(ch.closed, true);
		assert.match(caughtErr?.message ?? "", /listener exploded/);
		assert.equal(mock.listenerCount("channel:thr-1:data"), 0);
		assert.ok(closeCalls.includes("thr-1"));
		assert.ok(mock.cancelledIds.includes("thr-1"));

		// Default non-stream Channel also stops on throw
		let plainCount = 0;
		let plainErr = null;
		const plainCh = new Channel("plain:ev");
		plainCh.onerror = (e) => {
			plainErr = e;
		};
		plainCh.onmessage = () => {
			plainCount += 1;
			throw new Error("plain throw");
		};
		await mock.emit("plain:ev", "first");
		await mock.emit("plain:ev", "second");
		assert.equal(plainCount, 1);
		assert.equal(plainCh.closed, true);
		assert.match(plainErr?.message ?? "", /plain throw/);

		// stopOnError: false keeps channel open
		const kept = [];
		const softErrs = [];
		const softCh = createStreamChannel("soft-1", {
			stopOnError: false,
			onData: (v) => {
				if (v === "bad") throw new Error("soft error");
				kept.push(v);
			},
			onError: (e) => softErrs.push(e.message),
		});
		await mock.emit("channel:soft-1:data", "ok1");
		await mock.emit("channel:soft-1:data", "bad");
		await mock.emit("channel:soft-1:data", "ok2");
		assert.equal(softCh.closed, false);
		assert.deepEqual(kept, ["ok1", "ok2"]);
		assert.deepEqual(softErrs, ["soft error"]);
		softCh.close();
	} finally {
		uninstall();
	}
});

test("SCH-8: convertFileSrc preserves POSIX backslashes as %5C and converts Windows separators", () => {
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
});
