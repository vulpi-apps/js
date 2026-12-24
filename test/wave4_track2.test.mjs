import assert from "node:assert/strict";
import { test } from "node:test";
import { Channel, encodeBase64 } from "@vulpi-apps/api";
import {
	clipboard as clipboardPlugin,
	clearClipboard,
	readHtml,
	readImage,
	writeHtml,
	writeImage,
} from "@vulpi-apps/plugin-clipboard";
import {
	appendTextFile,
	fsOpen,
	fsReadLines,
	fsWatch,
	readTextFileLines,
} from "@vulpi-apps/plugin-fs";
import { uploadFile } from "@vulpi-apps/plugin-http";
import {
	openDatabase,
	sqlBlob,
	sqlInt,
	sqlNull,
	sqlReal,
	sqlText,
} from "@vulpi-apps/plugin-sql";
import { loadStore } from "@vulpi-apps/plugin-storage";
import { connectWebSocket } from "@vulpi-apps/plugin-websocket";
import { createMockBridge } from "@vulpi-apps/test";

test("plugin-sql preserves NULL vs empty text, 64-bit bigint, real, blobs, and migrations (#273)", async () => {
	const big = 9223372036854775807n;
	const blob = new Uint8Array([0, 1, 2, 255, 0]);
	const mock = createMockBridge({
		"sql.execute": (payload) => {
			const req = JSON.parse(String(payload));
			assert.equal(req.db, "app");
			assert.equal(req.statement, "insert_row");
			assert.deepEqual(req.params[0], { type: "null" });
			assert.deepEqual(req.params[1], { type: "text", value: "" });
			assert.deepEqual(req.params[2], { type: "integer", value: "9223372036854775807" });
			assert.deepEqual(req.params[3], { type: "real", value: 3.5 });
			assert.deepEqual(req.params[4], { type: "blob", value: encodeBase64(blob) });
			return JSON.stringify({ rows_affected: 1, last_insert_rowid: "42" });
		},
		"sql.query": () =>
			JSON.stringify({
				columns: ["n", "e", "i", "r", "b"],
				rows: [
					[
						{ type: "null" },
						{ type: "text", value: "" },
						{ type: "integer", value: "9223372036854775807" },
						{ type: "real", value: 3.5 },
						{ type: "blob", value: encodeBase64(blob) },
					],
				],
			}),
		"sql.list_statements": () =>
			JSON.stringify([{ db: "app", name: "insert_row", kind: "execute" }]),
		"sql.migrations": () =>
			JSON.stringify([{ version: 1, description: "init", applied_at: 1700000000 }]),
	});
	const uninstall = mock.install();
	try {
		const db = openDatabase("app");
		const execRes = await db.execute("insert_row", [
			sqlNull(),
			sqlText(""),
			sqlInt(big),
			sqlReal(3.5),
			sqlBlob(blob),
		]);
		assert.equal(execRes.rows_affected, 1);
		assert.equal(execRes.last_insert_rowid, 42n);

		const qRes = await db.query("select_all");
		assert.deepEqual(qRes.columns, ["n", "e", "i", "r", "b"]);
		assert.deepEqual(qRes.rows[0][0], { type: "null" });
		assert.deepEqual(qRes.rows[0][1], { type: "text", value: "" });
		assert.deepEqual(qRes.rows[0][2], { type: "integer", value: big });
		assert.deepEqual(qRes.rows[0][3], { type: "real", value: 3.5 });
		assert.deepEqual(qRes.rows[0][4], { type: "blob", value: blob });

		const stmts = await db.listStatements();
		assert.equal(stmts.length, 1);
		const migs = await db.migrations();
		assert.equal(migs[0].version, 1);
	} finally {
		uninstall();
	}
});

test("plugin-websocket and http.upload with progress channel (#274)", async () => {
	let capturedWsChannel = "";
	const sentFrames = [];
	const mock = createMockBridge({
		"websocket.connect": (payload) => {
			const req = JSON.parse(String(payload));
			capturedWsChannel = req.channel_id;
			assert.equal(req.headers.Authorization, "Bearer secret");
			assert.equal(req.proxy_url, "http://127.0.0.1:8080");
			return JSON.stringify({
				id: "ws-1",
				url: req.url,
				protocol: "v1",
				headers: { upgrade: "websocket" },
				channel_id: req.channel_id,
			});
		},
		"websocket.send": (payload) => {
			sentFrames.push(JSON.parse(String(payload)));
			return JSON.stringify({ ok: true });
		},
		"websocket.close": () => JSON.stringify({ ok: true }),
		"http.upload": (payload) => {
			const req = JSON.parse(String(payload));
			assert.equal(req.path, "video.bin");
			assert.equal(req.multipart, true);
			if (req.channel_id) {
				mock.emit(`channel:${req.channel_id}:data`, JSON.stringify({
					kind: "progress",
					sent: 512,
					total: 1024,
					percent: 50,
				}));
				mock.emit(`channel:${req.channel_id}:end`, JSON.stringify({
					kind: "done",
					status_code: 201,
					bytes_sent: 1024,
					total_bytes: 1024,
				}));
			}
			return JSON.stringify({
				status_code: 201,
				headers: {},
				body: "uploaded",
				bytes_sent: 1024,
				total_bytes: 1024,
				final_url: req.url,
			});
		},
	});
	const uninstall = mock.install();
	try {
		const ws = await connectWebSocket("wss://example.com/ws", {
			headers: { Authorization: "Bearer secret" },
			proxyUrl: "http://127.0.0.1:8080",
			protocols: ["v1"],
		});
		const received = [];
		ws.addListener((ev) => received.push(ev));

		await ws.send("hello");
		await ws.send(new Uint8Array([1, 2, 3]));
		await ws.ping("hb");
		mock.emit(`channel:${capturedWsChannel}:data`, JSON.stringify({ kind: "text", text: "echo" }));
		mock.emit(`channel:${capturedWsChannel}:data`, JSON.stringify({ kind: "binary", data_b64: encodeBase64(new Uint8Array([9, 8])) }));
		await ws.close(1000, "bye");

		assert.equal(sentFrames.length, 3);
		assert.equal(sentFrames[0].kind, "text");
		assert.equal(sentFrames[1].kind, "binary");
		assert.equal(sentFrames[2].kind, "ping");
		assert.deepEqual(received[0], { kind: "text", text: "echo" });
		assert.deepEqual(received[1], { kind: "binary", data: new Uint8Array([9, 8]) });

		const progress = [];
		const upRes = await uploadFile({
			url: "https://example.com/upload",
			path: "video.bin",
			multipart: true,
			onProgress: (ev) => progress.push(ev),
		});
		assert.equal(upRes.status_code, 201);
		assert.equal(upRes.bytes_sent, 1024);
		assert.ok(progress.some((p) => p.kind === "progress" && p.percent === 50));
	} finally {
		uninstall();
	}
});

test("plugin-fs append, file handles, line streaming, and watch (#275)", async () => {
	let watchChannel = "";
	const mock = createMockBridge({
		"fs.append": () => "ok",
		"fs.open": () => JSON.stringify({ handle_id: "fh-1" }),
		"fs.handle_write": () => JSON.stringify({ bytes_written: 5 }),
		"fs.handle_seek": () => JSON.stringify({ position: 0 }),
		"fs.handle_read": () =>
			JSON.stringify({ data_b64: encodeBase64(new TextEncoder().encode("hello")), bytes_read: 5, eof: false }),
		"fs.handle_stat": () =>
			JSON.stringify({ size: 5, is_dir: false, is_file: true, is_link: false, modified_at: 1, mode: 0o644 }),
		"fs.handle_truncate": () => JSON.stringify({ ok: true }),
		"fs.handle_close": () => JSON.stringify({ ok: true }),
		"fs.read_lines": (payload) => {
			const req = JSON.parse(String(payload));
			if (req.channel_id) {
				mock.emit(`channel:${req.channel_id}:data`, JSON.stringify({ kind: "line", index: 0, line: "a" }));
				mock.emit(`channel:${req.channel_id}:data`, JSON.stringify({ kind: "line", index: 1, line: "b" }));
				mock.emit(`channel:${req.channel_id}:end`, JSON.stringify({ kind: "done", total_lines: 2 }));
				return JSON.stringify({ total_lines: 2, channel_id: req.channel_id });
			}
			return JSON.stringify({ lines: ["a", "b"], truncated: false });
		},
		"fs.watch": (payload) => {
			const req = JSON.parse(String(payload));
			watchChannel = req.channel_id;
			return JSON.stringify({ watch_id: "fw-1", channel_id: req.channel_id });
		},
		"fs.unwatch": () => JSON.stringify({ ok: true }),
	});
	const uninstall = mock.install();
	try {
		await appendTextFile("app.log", "entry\n");
		const handle = await fsOpen("work.bin", { read: true, write: true, create: true });
		assert.equal(await handle.write("hello"), 5);
		assert.equal(await handle.seek(0, "start"), 0);
		const read = await handle.read(16);
		assert.equal(new TextDecoder().decode(read.data), "hello");
		assert.equal((await handle.stat()).size, 5);
		await handle.truncate(2);
		await handle.close();

		const inlineLines = await fsReadLines("app.log");
		assert.deepEqual(inlineLines.lines, ["a", "b"]);

		const streamed = [];
		const total = await readTextFileLines("app.log", (line) => streamed.push(line));
		assert.equal(total, 2);
		assert.deepEqual(streamed, ["a", "b"]);

		const watchEvents = [];
		const watcher = await fsWatch("", (ev) => watchEvents.push(ev), { immediate: true });
		mock.emit(
			`channel:${watchChannel}:data`,
			JSON.stringify({ watch_id: "fw-1", kind: "create", paths: ["x.txt"], timestamp_ms: 123 }),
		);
		assert.equal(watchEvents.length, 1);
		assert.equal(watchEvents[0].kind, "create");
		await watcher.stop();
	} finally {
		uninstall();
	}
});

test("plugin-storage JsonStore typed values, defaults, reset, and cross-window events (#276)", async () => {
	const state = new Map([["theme", "light"]]);
	const mock = createMockBridge({
		"store.load": () => JSON.stringify({ name: "settings", length: 1, loaded: true, corrupt_recovered: false }),
		"store.get": (p) => {
			const { key } = JSON.parse(String(p));
			return JSON.stringify(state.has(key) ? { found: true, value: state.get(key) } : { found: false, value: null });
		},
		"store.set": (p) => {
			const { key, value } = JSON.parse(String(p));
			state.set(key, value);
			return JSON.stringify({ ok: true });
		},
		"store.delete": (p) => {
			const { key } = JSON.parse(String(p));
			return JSON.stringify({ deleted: state.delete(key) });
		},
		"store.has": (p) => JSON.stringify({ has: state.has(JSON.parse(String(p)).key) }),
		"store.keys": () => JSON.stringify([...state.keys()]),
		"store.values": () => JSON.stringify([...state.values()]),
		"store.entries": () => JSON.stringify([...state.entries()]),
		"store.length": () => JSON.stringify({ length: state.size }),
		"store.reset": () => {
			state.clear();
			state.set("theme", "light");
			return JSON.stringify({ ok: true });
		},
		"store.clear": () => {
			state.clear();
			return JSON.stringify({ ok: true });
		},
		"store.save": () => JSON.stringify({ ok: true }),
		"store.reload": () => JSON.stringify({ ok: true, length: state.size }),
	});
	const uninstall = mock.install();
	try {
		const store = await loadStore("settings", {
			defaults: { theme: "light" },
			autoSave: true,
			autoSaveDelayMs: 100,
		});
		const changed = [];
		const unsub = store.onKeyChange("nested", (val) => changed.push(val));

		await store.set("nested", { count: 7, ok: true, tags: ["a", "b"] });
		assert.deepEqual(await store.get("nested"), { count: 7, ok: true, tags: ["a", "b"] });
		assert.equal(await store.has("nested"), true);
		assert.equal(await store.length(), 2);
		assert.equal((await store.entries()).length, 2);
		assert.equal((await store.values()).length, 2);
		assert.equal((await store.keys()).length, 2);

		mock.emit(
			"storage:change",
			JSON.stringify({ store: "settings", key: "nested", value: { count: 8 }, exists: true }),
		);
		assert.deepEqual(changed, [{ count: 8 }]);
		unsub();

		await store.save();
		await store.reload();
		await store.reset();
		assert.equal(await store.get("theme"), "light");
		assert.equal(await store.delete("theme"), true);
		await store.clear();
	} finally {
		uninstall();
	}
});

test("plugin-clipboard HTML with text fallback, images, and clear (#279)", async () => {
	const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	const mock = createMockBridge({
		"clipboard.write_text": () => "ok",
		"clipboard.read_text": () => JSON.stringify({ has_text: true, text: "plain" }),
		"clipboard.write_html": (p) => {
			const req = JSON.parse(String(p));
			assert.equal(req.html, "<b>Hi</b>");
			assert.equal(req.alt_text, "Hi");
			return JSON.stringify({ ok: true });
		},
		"clipboard.read_html": () => JSON.stringify({ has_html: true, html: "<b>Hi</b>" }),
		"clipboard.write_image": () => JSON.stringify({ ok: true }),
		"clipboard.read_image": () =>
			JSON.stringify({
				has_image: true,
				width: 1,
				height: 1,
				png_b64: encodeBase64(pngBytes),
				size: pngBytes.byteLength,
			}),
		"clipboard.clear": () => JSON.stringify({ ok: true }),
	});
	const uninstall = mock.install();
	try {
		await clipboardPlugin.writeText("plain");
		assert.deepEqual(await clipboardPlugin.readText(), { has_text: true, text: "plain" });
		await writeHtml("<b>Hi</b>", "Hi");
		assert.deepEqual(await readHtml(), { has_html: true, html: "<b>Hi</b>" });
		await writeImage({ png: pngBytes });
		const img = await readImage();
		assert.equal(img.has_image, true);
		assert.equal(img.width, 1);
		assert.deepEqual(img.png, pngBytes);
		await clearClipboard();
	} finally {
		uninstall();
	}
});
