import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import {
	binaryStreamResourceUrl,
	invokeBinaryStream,
	IPC_BIN_STREAM_PREFIX,
	openBinaryChannelStream,
	VulpiError,
} from "../packages/api/dist/index.js";
import {
	buildPlatformCapabilities,
	checkWebView2DriverCompatibility,
	createMacOSBridgeSession,
	createWebDriverSession,
	createWindowsWebView2Session,
	parseDriverMajorVersion,
} from "../packages/automation/dist/index.js";
import {
	downloadFile,
	httpRequest,
	httpRequestV2,
	streamHttp,
	uploadFile,
} from "../packages/plugin-http/dist/index.js";
import { Channel } from "../packages/api/dist/index.js";

function withMockBridge(bridge, fn) {
	const prev = globalThis.__vulpi__;
	globalThis.__vulpi__ = bridge;
	return Promise.resolve()
		.then(fn)
		.finally(() => {
			if (prev === undefined) {
				delete globalThis.__vulpi__;
			} else {
				globalThis.__vulpi__ = prev;
			}
		});
}

function startFakeWebDriverServer() {
	const receivedCapabilities = [];
	const sessions = new Map();
	let seq = 0;

	const server = http.createServer(async (req, res) => {
		const chunks = [];
		for await (const chunk of req) {
			chunks.push(chunk);
		}
		const bodyText = Buffer.concat(chunks).toString("utf8");
		const parsed = bodyText ? JSON.parse(bodyText) : {};
		const url = req.url || "/";
		const sendJson = (status, value) => {
			res.writeHead(status, { "content-type": "application/json" });
			res.end(JSON.stringify({ value }));
		};

		if (req.method === "GET" && url === "/status") {
			return sendJson(200, { ready: true, message: "ready" });
		}
		if (req.method === "POST" && url === "/session") {
			seq += 1;
			const sid = `sess-${seq}`;
			receivedCapabilities.push(parsed.capabilities?.alwaysMatch ?? {});
			sessions.set(sid, { url: "vulpi://app/index.html", clicks: 0 });
			return sendJson(200, { sessionId: sid, capabilities: parsed.capabilities?.alwaysMatch ?? {} });
		}
		const match = /^\/session\/([^/]+)(\/.*)?$/.exec(url);
		if (!match) {
			return sendJson(404, { error: "unknown command", message: `Unknown route ${url}` });
		}
		const [, sid, sub = ""] = match;
		const state = sessions.get(sid);
		if (!state) {
			return sendJson(404, { error: "invalid session id", message: "No such session" });
		}
		if (req.method === "DELETE" && sub === "") {
			sessions.delete(sid);
			return sendJson(200, null);
		}
		if (req.method === "GET" && sub === "/title") {
			return sendJson(200, "Vulpi Cross-Platform App");
		}
		if (req.method === "POST" && sub === "/url") {
			state.url = parsed.url;
			return sendJson(200, null);
		}
		if (req.method === "POST" && sub === "/execute/sync") {
			return sendJson(200, state.url);
		}
		if (req.method === "POST" && sub === "/element") {
			return sendJson(200, { "element-6066-11e4-a52e-4f735466cecf": "el-submit" });
		}
		if (req.method === "POST" && sub === "/element/el-submit/click") {
			state.clicks += 1;
			return sendJson(200, null);
		}
		if (req.method === "GET" && sub === "/element/el-submit/text") {
			return sendJson(200, `Clicks: ${state.clicks}`);
		}
		return sendJson(404, { error: "unknown command", message: `Unhandled ${req.method} ${url}` });
	});

	return new Promise((resolve) => {
		server.listen(0, "127.0.0.1", () => {
			const addr = server.address();
			resolve({
				endpointUrl: `http://127.0.0.1:${addr.port}`,
				receivedCapabilities,
				close: () => new Promise((r) => server.close(() => r())),
			});
		});
	});
}

describe("Wave 5 Track 2 (#213): streaming binary IPC helpers", () => {
	it("streams AsyncIterable request and chunked ReadableStream response without buffering whole body", async () => {
		const captured = {};
		const fakeFetch = async (url, init) => {
			captured.url = url;
			captured.headers = init.headers;
			captured.duplex = init.duplex;
			// Consume streaming request body incrementally
			const reader = init.body.getReader();
			let reqBytes = 0;
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				reqBytes += value.byteLength;
			}
			captured.reqBytes = reqBytes;

			let chunksLeft = 3;
			const respStream = new ReadableStream({
				pull(controller) {
					if (chunksLeft <= 0) {
						controller.close();
						return;
					}
					chunksLeft -= 1;
					controller.enqueue(new TextEncoder().encode(`chunk-${chunksLeft}|`));
				},
			});
			return new Response(respStream, {
				status: 200,
				headers: {
					"content-type": "application/octet-stream",
					"x-stream-echo": String(reqBytes),
				},
			});
		};

		async function* genBody() {
			yield new Uint8Array([1, 2, 3, 4]);
			yield new Uint8Array([5, 6, 7, 8, 9]);
		}

		const res = await invokeBinaryStream("files.stream", genBody(), {
			mimeType: "application/octet-stream",
			args: { path: "big.bin" },
			fetchImpl: fakeFetch,
		});

		assert.equal(captured.url, "vulpi://ipc-bin/__invoke/files.stream");
		assert.equal(captured.duplex, "half");
		assert.equal(captured.reqBytes, 9);
		assert.equal(captured.headers["X-Vulpi-Stream"], "1");
		assert.equal(res.headers["x-stream-echo"], "9");

		const out = await res.bytes();
		assert.equal(new TextDecoder().decode(out), "chunk-2|chunk-1|chunk-0|");
	});

	it("opens raw binary channel streams with no Base64 and supports cancel()", async () => {
		assert.equal(binaryStreamResourceUrl("abc123"), `${IPC_BIN_STREAM_PREFIX}abc123`);
		let cancelledReason = null;
		const fakeFetch = async (url) => {
			assert.equal(url, `${IPC_BIN_STREAM_PREFIX}ch-raw-1`);
			const stream = new ReadableStream({
				pull(controller) {
					controller.enqueue(new Uint8Array([0xde, 0xad, 0xbe, 0xef]));
				},
				cancel(reason) {
					cancelledReason = reason;
				},
			});
			return new Response(stream, {
				status: 200,
				headers: { "content-type": "application/octet-stream" },
			});
		};

		const handle = await openBinaryChannelStream("ch-raw-1", { fetchImpl: fakeFetch });
		const reader = handle.stream.getReader();
		const first = await reader.read();
		assert.deepEqual(Array.from(first.value), [0xde, 0xad, 0xbe, 0xef]);
		reader.releaseLock();
		await handle.cancel("stop-now");
		assert.equal(cancelledReason, "stop-now");
	});
});

describe("Wave 5 Track 2 (#254): HTTP/2 option forwarding in @vulpi-apps/plugin-http", () => {
	it("forwards http2 option across request, requestV2, stream, download, and upload", async () => {
		const calls = [];
		const mockBridge = {
			async invoke(cmd, payload) {
				calls.push({ cmd, payload: JSON.parse(payload) });
				if (cmd === "http.stream") return "ok";
				if (cmd === "http.download") return JSON.stringify({ size: 5, status_code: 200 });
				if (cmd === "http.upload") {
					return JSON.stringify({
						status_code: 200,
						headers: {},
						body: "ok",
						bytes_sent: 5,
						total_bytes: 5,
					});
				}
				return JSON.stringify({ status_code: 200, headers: {}, body: "ok" });
			},
			listen() {
				return () => {};
			},
			listenChannel() {
				return () => {};
			},
		};

		await withMockBridge(mockBridge, async () => {
			await httpRequest({ url: "https://example.com/a", http2: true });
			await httpRequestV2({ url: "https://example.com/b", http2: true });
			const ch = new Channel("h2-stream-ch", { stream: true });
			await streamHttp({ url: "https://example.com/c", http2: true }, ch);
			ch.close();
			await downloadFile({ url: "https://example.com/d", http2: true });
			await uploadFile({ url: "https://example.com/e", path: "file.bin", http2: true });
		});

		assert.equal(calls.length, 5);
		for (const call of calls) {
			assert.equal(call.payload.http2, true, `${call.cmd} should forward http2: true`);
		}
	});
});

describe("Wave 5 Track 2 (#283): cross-platform WebDriver (Linux, Windows WebView2, macOS bridge)", () => {
	it("detects Windows msedgedriver and WebView2 Runtime version mismatches with a clear message", () => {
		assert.equal(parseDriverMajorVersion("Microsoft Edge WebDriver 134.0.3124.51 (abc)"), 134);
		assert.equal(parseDriverMajorVersion("134.0.3124.85"), 134);

		const ok = checkWebView2DriverCompatibility(
			"Microsoft Edge WebDriver 134.0.3124.51",
			"134.0.3124.85",
		);
		assert.equal(ok.compatible, true);

		const bad = checkWebView2DriverCompatibility("131.0.2903.51", "134.0.3124.85");
		assert.equal(bad.compatible, false);
		assert.equal(bad.driverMajor, 131);
		assert.equal(bad.runtimeMajor, 134);
		assert.match(bad.message, /131\.0\.2903\.51/);
		assert.match(bad.message, /134\.0\.3124\.85/);
		assert.match(bad.message, /MSEDGEDRIVER_PATH/);
	});

	it("rejects Windows session startup when msedgedriver and WebView2 Runtime majors differ", async () => {
		await assert.rejects(
			() =>
				createWindowsWebView2Session({
					endpointUrl: "http://127.0.0.1:9515",
					driverVersion: "130.0.2849.46",
					runtimeVersion: "134.0.3124.85",
				}),
			(err) =>
				err instanceof VulpiError &&
				err.code === "invalid_argument" &&
				err.message.includes("130.0.2849.46") &&
				err.message.includes("134.0.3124.85"),
		);
	});

	it("runs the exact same E2E test flow across Linux, Windows WebView2, and macOS bridge drivers", async () => {
		const srv = await startFakeWebDriverServer();
		try {
			const linuxCaps = buildPlatformCapabilities("linux", { appBinary: "/tmp/app" });
			assert.deepEqual(linuxCaps["webkitgtk:browserOptions"], { binary: "/tmp/app" });

			const winCaps = buildPlatformCapabilities("win32", {
				appBinary: "C:\\app\\vulpi.exe",
				appArgs: ["--test"],
			});
			assert.equal(winCaps.browserName, "webview2");
			assert.deepEqual(winCaps["ms:edgeOptions"], {
				binary: "C:\\app\\vulpi.exe",
				args: ["--test"],
			});

			const runSharedE2E = async (handle) => {
				try {
					assert.equal(await handle.driver.title(), "Vulpi Cross-Platform App");
					await handle.driver.goto("vulpi://app/dashboard");
					assert.equal(await handle.driver.eval("return location.href"), "vulpi://app/dashboard");
					await handle.driver.click("#submit");
					assert.equal(await handle.driver.textContent("#submit"), "Clicks: 1");
				} finally {
					await handle.stop();
				}
			};

			const linuxSession = await createWebDriverSession({
				platform: "linux",
				endpointUrl: srv.endpointUrl,
				appBinary: "/tmp/app",
			});
			assert.equal(linuxSession.platform, "linux");
			await runSharedE2E(linuxSession);

			const winSession = await createWindowsWebView2Session({
				endpointUrl: srv.endpointUrl,
				appBinary: "C:\\app\\vulpi.exe",
				driverVersion: "134.0.3124.51",
				runtimeVersion: "134.0.3124.85",
			});
			assert.equal(winSession.platform, "win32");
			await runSharedE2E(winSession);

			const macSession = await createMacOSBridgeSession({
				endpointUrl: srv.endpointUrl,
			});
			assert.equal(macSession.platform, "darwin");
			await runSharedE2E(macSession);

			assert.equal(srv.receivedCapabilities.length, 3);
			assert.equal(srv.receivedCapabilities[1].browserName, "webview2");
			assert.equal(srv.receivedCapabilities[2].browserName, "vulpi-bridge");
		} finally {
			await srv.close();
		}
	});
});
