import assert from "node:assert/strict";
import { test } from "node:test";
import {
	app,
	confinement,
	createStreamChannel,
	emitNative,
	emitTo,
	getConfinementCapabilities,
	getProcessInfo,
	invokeBinary,
	readResponseBytes,
	VulpiError,
} from "@vulpi-apps/api";
import { fs as fsPlugin } from "@vulpi-apps/plugin-fs";
import { http } from "@vulpi-apps/plugin-http";
import { i18n } from "@vulpi-apps/plugin-i18n";
import { localhost } from "@vulpi-apps/plugin-localhost";
import { oauth } from "@vulpi-apps/plugin-oauth";
import { createMockBridge } from "@vulpi-apps/test";
import { checkCommandParity } from "../scripts/check-command-parity.mjs";

test("JS packages and Vulpi V command manifest have 100% symmetric command parity (#259)", () => {
	const res = checkCommandParity();
	assert.equal(res.adapterCount, 221);
	assert.equal(res.builtinCount, 1);
	assert.equal(res.total, 222);
});

test("new symmetric JS wrappers invoke exact V command names (#259)", async () => {
	const mock = createMockBridge({
		"localhost.status": () =>
			JSON.stringify({ id: "default", running: true, port: 4100, base_url: "http://127.0.0.1:4100", url: "http://127.0.0.1:4100" }),
		"oauth.start": () =>
			JSON.stringify({
				url: "https://id.example.com/auth?state=s1",
				state: "s1",
				code_verifier: "v".repeat(43),
				code_challenge: "ch",
				code_challenge_method: "S256",
			}),
		"oauth.callback": () =>
			JSON.stringify({
				grant_type: "authorization_code",
				client_id: "cid",
				code: "code-1",
				redirect_uri: "http://127.0.0.1:4200/callback",
				code_verifier: "v".repeat(43),
				token_endpoint: "https://id.example.com/token",
			}),
		"i18n.native": () =>
			JSON.stringify({
				locale: "en-US",
				language: "en",
				region: "US",
				encoding: "UTF-8",
				timezone: "UTC",
			}),
		"http.request_v2": () =>
			JSON.stringify({ status_code: 200, headers: { "x-v": "2" }, body: "ok-v2" }),
		"confinement.capabilities": () =>
			JSON.stringify({ os: "linux", landlock_fs: true, seccomp_net: true }),
		"process.info": () =>
			JSON.stringify({ pid: 1234, uptime_ms: 500, executable: "/usr/bin/vulpi", rss_bytes: 1024 }),
		"event.emit": (payload) => {
			const parsed = JSON.parse(String(payload));
			return JSON.stringify({ ok: true, delivered: parsed.target_window ? 1 : 2 });
		},
	});
	const uninstall = mock.install();
	try {
		const st = await localhost.status();
		assert.equal(st.running, true);
		assert.equal(st.port, 4100);
		assert.equal(st.base_url, "http://127.0.0.1:4100");
		assert.equal(st.url, "http://127.0.0.1:4100");

		const authReq = await oauth.start({
			client_id: "cid",
			auth_endpoint: "https://id.example.com/auth",
			token_endpoint: "https://id.example.com/token",
			redirect_uri: "http://127.0.0.1:4200/callback",
		});
		assert.equal(authReq.code_challenge_method, "S256");

		const exchReq = await oauth.callback({ state: authReq.state, code: "code-1" });
		assert.equal(exchReq.grant_type, "authorization_code");

		const nativeLoc = await i18n.native();
		assert.equal(nativeLoc.locale, "en-US");

		const v2Resp = await http.requestV2({ url: "https://example.com/v2", method: "GET" });
		assert.equal(v2Resp.status_code, 200);
		assert.equal(v2Resp.body, "ok-v2");

		const conf = await confinement.capabilities();
		assert.equal(conf.landlock_fs, true);
		assert.equal((await getConfinementCapabilities()).seccomp_net, true);

		const proc = await app.processInfo();
		assert.equal(proc.pid, 1234);
		assert.equal((await getProcessInfo()).executable, "/usr/bin/vulpi");

		const evRes1 = await emitNative("doc:updated", { id: 1 });
		assert.deepEqual(evRes1, { ok: true, delivered: 2 });
		const evRes2 = await emitTo("inspector", "doc:updated", { id: 2 });
		assert.deepEqual(evRes2, { ok: true, delivered: 1 });
	} finally {
		uninstall();
	}
});

test("createStreamChannel preserves end-frame payloads across onEnd, onend, result, and async iterator (#217)", async () => {
	const mock = createMockBridge();
	const uninstall = mock.install();
	try {
		// 1. Callback form: options.onEnd + channel.result + endPayload
		let cbPayload = null;
		let cbFrame = null;
		const ch1 = createStreamChannel("end-cb-1", {
			onEnd: (payload, frame) => {
				cbPayload = payload;
				cbFrame = frame;
			},
		});
		await mock.emit("channel:end-cb-1:end", {
			channel_id: "end-cb-1",
			event: "channel:end-cb-1:end",
			kind: "end",
			seq: 3,
			payload: { total: 42, status: "complete" },
		});
		assert.deepEqual(cbPayload, { total: 42, status: "complete" });
		assert.equal(cbFrame?.seq, 3);
		assert.deepEqual(ch1.endPayload, { total: 42, status: "complete" });
		assert.deepEqual(await ch1.result, { total: 42, status: "complete" });

		// 2. Property callback form: ch.onend with JSON-stringified frame
		let propPayload = null;
		const ch2 = createStreamChannel("end-prop-2");
		ch2.onend = (payload) => {
			propPayload = payload;
		};
		await mock.emit(
			"channel:end-prop-2:end",
			JSON.stringify({
				channel_id: "end-prop-2",
				event: "channel:end-prop-2:end",
				kind: "end",
				seq: 2,
				payload: { exit_code: 0 },
			}),
		);
		assert.deepEqual(propPayload, { exit_code: 0 });
		assert.deepEqual(await ch2.result, { exit_code: 0 });

		// 3. Async iterator return value + ch.result
		const ch3 = createStreamChannel("end-iter-3");
		const iter = ch3[Symbol.asyncIterator]();
		const next1 = iter.next();
		await mock.emit("channel:end-iter-3:data", "item-a");
		assert.deepEqual(await next1, { value: "item-a", done: false });

		const next2 = iter.next();
		await mock.emit("channel:end-iter-3:end", {
			channel_id: "end-iter-3",
			event: "channel:end-iter-3:end",
			kind: "end",
			seq: 2,
			payload: { count: 1, checksum: "abc" },
		});
		assert.deepEqual(await next2, {
			value: { count: 1, checksum: "abc" },
			done: true,
		});
		assert.deepEqual(await ch3.result, { count: 1, checksum: "abc" });

		// 4. Payload-less end frames still resolve cleanly to undefined
		let emptyEnded = false;
		let emptyArg = "sentinel";
		const ch4 = createStreamChannel("end-empty-4", {
			onEnd: (payload) => {
				emptyEnded = true;
				emptyArg = payload;
			},
		});
		await mock.emit("channel:end-empty-4:end", {
			channel_id: "end-empty-4",
			event: "channel:end-empty-4:end",
			kind: "end",
			seq: 1,
		});
		assert.equal(emptyEnded, true);
		assert.equal(emptyArg, undefined);
		assert.equal(await ch4.result, undefined);

		// 5. Error rejects ch.result without unhandled rejection when accessed
		const ch5 = createStreamChannel("end-err-5");
		await mock.emit("channel:end-err-5:error", "boom");
		await assert.rejects(ch5.result, (e) => e instanceof VulpiError && e.code === "channel_error");

		// 6. Manual close resolves result to undefined
		const ch6 = createStreamChannel("end-close-6");
		const resPromise = ch6.result;
		ch6.close();
		assert.equal(await resPromise, undefined);
	} finally {
		uninstall();
	}
});

test("Channel.ack always invokes ipc.channel_ack so backpressure reaches V (#216)", async () => {
	let credits = 2;
	const ackedFrames = [];
	const mock = createMockBridge({
		"ipc.channel_ack": (raw) => {
			const frame = JSON.parse(String(raw));
			ackedFrames.push(frame);
			credits = Math.min(2, credits + frame.credits);
			return JSON.stringify({
				ok: true,
				channel_id: frame.channel_id,
				credits: frame.credits,
				available_credits: credits,
			});
		},
	});
	const uninstall = mock.install();
	try {
		const got = [];
		const ch = createStreamChannel("bp-js-1", {
			windowSize: 2,
			autoAck: false,
			onData: (p) => got.push(p),
		});

		// Simulate producer consuming credits down to 0
		credits -= 1;
		await mock.emit("channel:bp-js-1:data", "chunk-1");
		credits -= 1;
		await mock.emit("channel:bp-js-1:data", "chunk-2");
		assert.equal(credits, 0);
		assert.equal(ch.availableCredits, 0);

		// Consumer acks 2 credits -> must invoke ipc.channel_ack (NOT local bridge.emit)
		await ch.ack(2);
		assert.equal(credits, 2);
		assert.equal(ch.availableCredits, 2);
		assert.equal(ackedFrames.length, 1);
		assert.equal(ackedFrames[0].channel_id, "bp-js-1");
		assert.equal(ackedFrames[0].credits, 2);
		assert.equal(
			mock.calls.some((c) => c.type === "emit" && c.event === "channel:bp-js-1:ack"),
			false,
		);
		assert.equal(
			mock.calls.some((c) => c.type === "invoke" && c.command === "ipc.channel_ack"),
			true,
		);
	} finally {
		uninstall();
	}
});

function makeStreamResponse(chunks, headers = {}) {
	let idx = 0;
	let arrayBufferCalled = false;
	const body = new ReadableStream({
		pull(controller) {
			if (idx < chunks.length) {
				controller.enqueue(chunks[idx]);
				idx += 1;
			} else {
				controller.close();
			}
		},
	});
	const res = new Response(body, { status: 200, headers });
	res.arrayBuffer = async () => {
		arrayBufferCalled = true;
		throw new Error("arrayBuffer() must not be called when body.getReader() is available");
	};
	return { res, wasArrayBufferCalled: () => arrayBufferCalled };
}

test("readResponseBytes streams via getReader() without calling arrayBuffer() and detects short responses (#214)", async () => {
	// 1. Preallocated path with exact Content-Length
	const c1 = new Uint8Array([1, 2, 3, 4]);
	const c2 = new Uint8Array([5, 6, 7]);
	const { res: r1, wasArrayBufferCalled: ab1 } = makeStreamResponse([c1, c2], {
		"content-length": "7",
		"content-type": "application/octet-stream",
	});
	const got1 = await readResponseBytes(r1, "test-exact");
	assert.deepEqual(got1, new Uint8Array([1, 2, 3, 4, 5, 6, 7]));
	assert.equal(ab1(), false);

	// 2. Chunk-collecting fallback when Content-Length is absent
	const { res: r2, wasArrayBufferCalled: ab2 } = makeStreamResponse(
		[new Uint8Array([10, 20]), new Uint8Array([30, 40, 50])],
		{ "content-type": "application/octet-stream" },
	);
	const got2 = await readResponseBytes(r2, "test-unknown-len");
	assert.deepEqual(got2, new Uint8Array([10, 20, 30, 40, 50]));
	assert.equal(ab2(), false);

	// 3. Short response relative to Content-Length is reported as VulpiError("invalid_response")
	const { res: rShort } = makeStreamResponse([new Uint8Array([1, 2, 3])], {
		"content-length": "10",
	});
	await assert.rejects(
		readResponseBytes(rShort, "test-short"),
		(e) => e instanceof VulpiError && e.code === "invalid_response" && /short binary response/i.test(e.message),
	);

	// 4. Safe fallback when response.body is null
	const fallbackRes = {
		ok: true,
		status: 200,
		headers: new Headers({ "content-length": "3" }),
		body: null,
		arrayBuffer: async () => new Uint8Array([9, 8, 7]).buffer,
	};
	const gotFallback = await readResponseBytes(fallbackRes, "test-fallback");
	assert.deepEqual(gotFallback, new Uint8Array([9, 8, 7]));

	// 5. fs.readBytes uses streaming getReader() for vulpi://ipc-bin/ URLs
	const mock = createMockBridge({
		"fs.read_bytes": () => JSON.stringify({ binary_url: "vulpi://ipc-bin/chunked-1" }),
	});
	const uninstall = mock.install();
	try {
		const { res: fsRes, wasArrayBufferCalled: fsAb } = makeStreamResponse(
			[new Uint8Array([65, 66]), new Uint8Array([67, 68])],
			{ "content-length": "4" },
		);
		const bytes = await fsPlugin.readBytes("demo.bin", {
			binary: true,
			fetchImpl: async () => fsRes,
		});
		assert.deepEqual(bytes, new Uint8Array([65, 66, 67, 68]));
		assert.equal(fsAb(), false);

		// 6. invokeBinary protocol fetch path uses streaming getReader()
		const prevFetch = globalThis.fetch;
		const prevToken = globalThis.__vulpi_frame_token__;
		globalThis.__vulpi_frame_token__ = "tok-stream";
		const { res: protoRes, wasArrayBufferCalled: protoAb } = makeStreamResponse(
			[new Uint8Array([100, 101, 102])],
			{ "content-length": "3", "content-type": "application/octet-stream" },
		);
		globalThis.fetch = async () => protoRes;
		try {
			const out = await invokeBinary("fs.read_bytes", new Uint8Array([1]), "application/octet-stream", {
				responseType: "bytes",
			});
			assert.deepEqual(out, new Uint8Array([100, 101, 102]));
			assert.equal(protoAb(), false);
		} finally {
			globalThis.fetch = prevFetch;
			if (prevToken === undefined) delete globalThis.__vulpi_frame_token__;
			else globalThis.__vulpi_frame_token__ = prevToken;
		}
	} finally {
		uninstall();
	}
});
