import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeBase64, VulpiError } from "@vulpi-apps/api";
import {
	getTerminalEngineInfo,
	getTerminalSnapshot,
	killTerminal,
	listTerminals,
	onTerminalExit,
	onTerminalOutput,
	onTerminalTitle,
	resizeTerminal,
	spawnTerminal,
	TerminalSession,
	terminal,
	writeTerminal,
} from "@vulpi-apps/plugin-terminal";
import { terminal as sdkTerminal, spawnTerminal as sdkSpawnTerminal } from "@vulpi-apps/sdk";
import { terminal as sdkTerminalSubpath } from "@vulpi-apps/sdk/terminal";
import { assertCapabilityDenied, createMockBridge } from "@vulpi-apps/test";

test("@vulpi-apps/plugin-terminal re-exports cleanly from @vulpi-apps/sdk and ./terminal", () => {
	assert.equal(sdkTerminal, terminal);
	assert.equal(sdkTerminalSubpath, terminal);
	assert.equal(sdkSpawnTerminal, spawnTerminal);
});

test("@vulpi-apps/plugin-terminal full session lifecycle, streaming events, and Symbol.dispose", async () => {
	let spawnedChannelId = "";
	const calls = [];
	const mock = createMockBridge({
		"terminal.engine_info": () =>
			JSON.stringify({
				backend: "libwitty-vt",
				abi_version: "ghostty-vt-c-1",
				witty_vt_available: true,
				library_path: "/usr/lib/libwitty-vt.so.0",
				capabilities: ["vt100", "truecolor", "libwitty-vt-sgr", "libwitty-vt-osc"],
				max_cols: 512,
				max_rows: 256,
				max_scrollback: 20000,
			}),
		"terminal.spawn": (payload) => {
			const parsed = JSON.parse(String(payload));
			calls.push({ cmd: "terminal.spawn", parsed });
			spawnedChannelId = parsed.channel_id;
			return JSON.stringify({
				session_id: parsed.session_id ?? "term-1",
				channel_id: spawnedChannelId,
				window: "main",
				command: parsed.command ?? "/bin/sh",
				cwd: parsed.cwd ?? "/workspace",
				pid: 4242,
				cols: parsed.cols ?? 80,
				rows: parsed.rows ?? 24,
				running: true,
				exited: false,
				exit_code: 0,
				signal: 0,
				title: "",
				backend: "libwitty-vt",
				created_at_ms: 1700000000000,
				dropped_chunks: 0,
			});
		},
		"terminal.write": (payload) => {
			const parsed = JSON.parse(String(payload));
			calls.push({ cmd: "terminal.write", parsed });
			const len =
				typeof parsed.data === "string"
					? parsed.data.length
					: typeof parsed.data_b64 === "string"
						? Buffer.from(parsed.data_b64, "base64").length
						: 0;
			return JSON.stringify({ session_id: parsed.session_id, written: len });
		},
		"terminal.resize": (payload) => {
			const parsed = JSON.parse(String(payload));
			calls.push({ cmd: "terminal.resize", parsed });
			return JSON.stringify({
				session_id: parsed.session_id,
				cols: parsed.cols,
				rows: parsed.rows,
				ok: true,
			});
		},
		"terminal.snapshot": (payload) => {
			const parsed = JSON.parse(String(payload));
			calls.push({ cmd: "terminal.snapshot", parsed });
			return JSON.stringify({
				session_id: parsed.session_id,
				cols: 120,
				rows: 36,
				cursor_row: 0,
				cursor_col: 12,
				cursor_visible: true,
				title: "Vulpi Shell",
				cwd: "/workspace",
				alt_screen: false,
				bracketed_paste: true,
				app_cursor_keys: false,
				scrollback_len: 2,
				dirty_rows: [0],
				lines: ["VULPI_TERM_OK"],
				scrollback_lines: parsed.scrollback_limit ? ["old-1", "old-2"] : [],
				cells: [],
			});
		},
		"terminal.list": () =>
			JSON.stringify([
				{
					session_id: "sess-a",
					channel_id: spawnedChannelId,
					window: "main",
					command: "/bin/sh",
					cwd: "/workspace",
					pid: 4242,
					cols: 120,
					rows: 36,
					running: true,
					exited: false,
					exit_code: 0,
					signal: 0,
					title: "Vulpi Shell",
					backend: "libwitty-vt",
					created_at_ms: 1700000000000,
					dropped_chunks: 0,
				},
			]),
		"terminal.kill": (payload) => {
			const parsed = JSON.parse(String(payload));
			calls.push({ cmd: "terminal.kill", parsed });
			return JSON.stringify({
				session_id: parsed.session_id,
				killed: true,
				closed: Boolean(parsed.close),
			});
		},
	});

	const uninstall = mock.install();
	try {
		const engine = await getTerminalEngineInfo();
		assert.equal(engine.backend, "libwitty-vt");
		assert.equal(engine.witty_vt_available, true);
		assert.equal(engine.abi_version, "ghostty-vt-c-1");

		const channelOutputs = [];
		const channelTitles = [];
		const channelExits = [];

		const session = await spawnTerminal({
			sessionId: "sess-a",
			command: "/bin/sh",
			args: ["-l"],
			cwd: "/workspace",
			cols: 100,
			rows: 30,
			maxScrollback: 500,
			onOutput: (ev) => channelOutputs.push(ev),
			onTitle: (ev) => channelTitles.push(ev),
			onExit: (ev) => channelExits.push(ev),
		});
		assert.ok(session instanceof TerminalSession);
		assert.equal(session.sessionId, "sess-a");
		assert.equal(session.pid, 4242);
		assert.equal(session.backend, "libwitty-vt");

		// Write string and binary bytes.
		const w1 = await session.write("echo hi\n");
		assert.equal(w1.written, 8);
		const w2 = await writeTerminal("sess-a", new Uint8Array([0x1b, 0x5b, 0x41]));
		assert.equal(w2.written, 3);

		// Resize updates session dimensions.
		const r1 = await session.resize(120, 36);
		assert.equal(r1.ok, true);
		assert.equal(session.cols, 120);
		assert.equal(session.rows, 36);

		// Snapshot with scrollback + cells options.
		const snap = await session.snapshot({
			includeCells: false,
			scrollbackOffset: 0,
			scrollbackLimit: 10,
			clearDirty: true,
		});
		assert.equal(snap.title, "Vulpi Shell");
		assert.deepEqual(snap.scrollback_lines, ["old-1", "old-2"]);
		assert.equal(snap.lines[0], "VULPI_TERM_OK");

		const listed = await listTerminals();
		assert.equal(listed.length, 1);
		assert.equal(listed[0]?.session_id, "sess-a");

		// Simulate channel stream frames (output, title, exit).
		await mock.emit(`channel:${spawnedChannelId}:data`, {
			kind: "output",
			session_id: "sess-a",
			data_b64: encodeBase64(new TextEncoder().encode("hello")),
			text: "hello",
			bytes: 5,
			seq: 1,
			dropped_chunks: 0,
		});
		await mock.emit(`channel:${spawnedChannelId}:data`, {
			kind: "title",
			session_id: "sess-a",
			title: "Vulpi Shell",
		});
		await mock.emit(`channel:${spawnedChannelId}:data`, {
			kind: "exit",
			session_id: "sess-a",
			exit_code: 0,
			signal: 0,
		});
		await mock.emit(`channel:${spawnedChannelId}:end`, {
			channel_id: spawnedChannelId,
			event: `channel:${spawnedChannelId}:end`,
			kind: "end",
			payload: {
				kind: "exit",
				session_id: "sess-a",
				exit_code: 0,
				signal: 0,
			},
		});
		assert.equal(channelOutputs.length, 1);
		assert.equal(channelOutputs[0].text, "hello");
		assert.deepEqual(Array.from(channelOutputs[0].data), [104, 101, 108, 108, 111]);
		assert.equal(channelTitles[0].title, "Vulpi Shell");
		assert.equal(channelExits.length, 1);
		assert.equal(channelExits[0].exit_code, 0);

		// Global event listeners with sessionId filtering.
		const globalOut = [];
		const globalTitle = [];
		const globalExit = [];
		const offOut = onTerminalOutput((ev) => globalOut.push(ev), "sess-a");
		const offTitle = onTerminalTitle((ev) => globalTitle.push(ev), "sess-a");
		const offExit = onTerminalExit((ev) => globalExit.push(ev), "sess-a");

		await mock.emit("terminal:output", {
			session_id: "other-session",
			data_b64: "",
			text: "ignored",
			bytes: 7,
			seq: 1,
		});
		await mock.emit("terminal:output", {
			session_id: "sess-a",
			data_b64: encodeBase64(new TextEncoder().encode("live")),
			text: "live",
			bytes: 4,
			seq: 2,
		});
		await mock.emit("terminal:title", { session_id: "sess-a", title: "LiveTitle" });
		await mock.emit("terminal:exit", { session_id: "sess-a", exit_code: 130, signal: 2 });
		offOut();
		offTitle();
		offExit();

		assert.equal(globalOut.length, 1);
		assert.equal(globalOut[0].text, "live");
		assert.equal(globalTitle.length, 1);
		assert.equal(globalTitle[0].title, "LiveTitle");
		assert.equal(globalExit.length, 1);
		assert.equal(globalExit[0].exit_code, 130);

		// Signal without closing, then dispose via Symbol.dispose.
		const sigRes = await session.signal("SIGINT");
		assert.equal(sigRes.killed, true);
		assert.equal(sigRes.closed, false);
		assert.equal(session.isClosed, false);

		const disposeSym =
			typeof Symbol.dispose === "symbol" ? Symbol.dispose : Symbol.for("Symbol.dispose");
		session[disposeSym]();
		assert.equal(session.isClosed, true);
		await new Promise((r) => setTimeout(r, 10));
		assert.ok(
			calls.some(
				(c) => c.cmd === "terminal.kill" && c.parsed.signal === "SIGTERM" && c.parsed.close === true,
			),
		);
	} finally {
		uninstall();
	}
});

test("@vulpi-apps/plugin-terminal validates inputs and surfaces capability denials", async () => {
	const mock = createMockBridge(
		{
			"terminal.spawn": () => JSON.stringify({ session_id: "never" }),
		},
		{ grantedCapabilities: ["terminal.list"] },
	);
	const uninstall = mock.install();
	try {
		await assertCapabilityDenied(() => spawnTerminal({ command: "/bin/sh" }), "terminal.spawn");
		await assert.rejects(
			() => writeTerminal("", "hi"),
			(err) => err instanceof VulpiError && err.code === "invalid_argument",
		);
		await assert.rejects(
			() => resizeTerminal("s1", 1, 24),
			(err) => err instanceof VulpiError && err.code === "invalid_argument",
		);
		await assert.rejects(
			() => resizeTerminal("s1", 80, 999),
			(err) => err instanceof VulpiError && err.code === "invalid_argument",
		);
		await assert.rejects(
			() => getTerminalSnapshot(""),
			(err) => err instanceof VulpiError && err.code === "invalid_argument",
		);
		await assert.rejects(
			() => killTerminal(""),
			(err) => err instanceof VulpiError && err.code === "invalid_argument",
		);
	} finally {
		uninstall();
	}
});
