import assert from "node:assert/strict";
import { test } from "node:test";
import {
	clipboard,
	createStreamChannel,
	draggedFilePaths,
	getCurrentWebview,
	grantDroppedPaths,
	secureStorage,
	VulpiError,
	windowBounds,
} from "@vulpi-apps/api";
import {
	ask,
	confirm,
	dialog,
	message,
	open,
	openExact,
	save,
	saveExact,
} from "@vulpi-apps/plugin-dialog";
import {
	fs as pluginFs,
	fsExportFile,
	fsReadBytes,
	fsStat,
	fsWriteBytes,
	readTextFile,
	readTextFileByToken,
	writeTextFile,
	writeTextFileByToken,
} from "@vulpi-apps/plugin-fs";
import {
	Menu,
	menu,
	onMenuAction,
	onMenuClosed,
	popupMenu,
	PredefinedMenuItem,
	setAccelerator,
	setAccelerators,
	setAsAppMenu,
	setChecked,
	setEnabled,
} from "@vulpi-apps/plugin-menu";
import {
	notification,
	onNotificationActivated,
	onNotificationClosed,
	showNotification,
} from "@vulpi-apps/plugin-notification";
import {
	cancelSidecar,
	listSidecars,
	runSidecar,
	sidecar,
	writeSidecarStdin,
} from "@vulpi-apps/plugin-sidecar";
import { dialog as sdkDialog } from "@vulpi-apps/sdk/dialog";
import { menu as sdkMenu } from "@vulpi-apps/sdk/menu";
import { notification as sdkNotification } from "@vulpi-apps/sdk/notification";
import { sidecar as sdkSidecar } from "@vulpi-apps/sdk/sidecar";
import { createMockBridge } from "@vulpi-apps/test";
import { getCurrentWebview as getWindowWebview, getCurrentWindow } from "@vulpi-apps/window";

test("Track C-1 webview drag-drop, clipboard, secureStorage, and windowBounds", async () => {
	assert.equal(getWindowWebview, getCurrentWebview);
	const mock = createMockBridge({
		"file_drop.dragged_paths": () => JSON.stringify(["/tmp/clip.mp4"]),
		"file_drop.grant_paths": (p) => {
			const parsed = JSON.parse(String(p));
			return JSON.stringify(
				parsed.paths.map((target, i) => ({
					id: `drop-grant-${i + 1}`,
					path: target,
					mode: "read",
					persistent: parsed.persistent,
				})),
			);
		},
		"clipboard.read_text": () => JSON.stringify({ has_text: true, text: "hello clipboard" }),
		"clipboard.write_text": () => "ok",
		"secure_storage.get": () => JSON.stringify({ found: true, value: "tok-123" }),
		"secure_storage.set": () => "ok",
		"secure_storage.delete": () => "ok",
		"window_bounds.capture": () =>
			JSON.stringify({ x: 50, y: 60, width: 1200, height: 800, has_position: true }),
		"window_bounds.restore": () => "ok",
	});
	const uninstall = mock.install();
	try {
		const dropped = [];
		const wv = getCurrentWebview();
		const off = wv.onDragDropEvent((ev) => dropped.push(ev));
		await mock.emit(
			"file_drop:event",
			JSON.stringify({ kind: "drop", paths: ["/tmp/clip.mp4"], x: 42, y: 84 }),
		);
		assert.deepEqual(dropped, [{ kind: "drop", paths: ["/tmp/clip.mp4"], x: 42, y: 84 }]);
		off();

		const winDropped = [];
		const offWin = getCurrentWindow().onDragDropEvent((ev) => winDropped.push(ev));
		await mock.emit("file_drop:event", { kind: "enter", paths: ["/tmp/a.png"], x: 1, y: 2 });
		assert.equal(winDropped[0].kind, "enter");
		offWin();

		assert.deepEqual(await draggedFilePaths(), ["/tmp/clip.mp4"]);
		const grants = await grantDroppedPaths(["/tmp/clip.mp4"], { persistent: true });
		assert.equal(grants[0].id, "drop-grant-1");

		assert.deepEqual(await clipboard.readText(), { has_text: true, text: "hello clipboard" });
		await clipboard.writeText("copied");

		assert.deepEqual(await secureStorage.get("copilot_token", "dev.dez.app"), {
			found: true,
			value: "tok-123",
		});
		await secureStorage.set("copilot_token", "tok-456", "dev.dez.app");
		await secureStorage.delete("copilot_token", "dev.dez.app");

		const bounds = await windowBounds.capture();
		assert.equal(bounds.width, 1200);
		await windowBounds.restore({ x: 50, y: 60, width: 1200, height: 800, hasPosition: true });
	} finally {
		uninstall();
	}
});

test("Track C-1 @vulpi-apps/plugin-menu, plugin-dialog, and plugin-notification", async () => {
	assert.equal(sdkMenu, menu);
	assert.equal(sdkDialog, dialog);
	assert.equal(sdkNotification, notification);

	let lastMenuPayload = null;
	const mock = createMockBridge({
		"menu.set": (p) => {
			lastMenuPayload = JSON.parse(String(p));
			return "ok";
		},
		"menu.popup": () => "ok",
		"menu.set_accelerator": () => "ok",
		"menu.set_checked": () => "ok",
		"menu.set_enabled": () => "ok",
		"dialog.open": (p) => {
			const inp = JSON.parse(String(p));
			assert.equal(inp.multiple, true);
			return JSON.stringify({
				cancelled: false,
				path: "/tmp/video.mp4",
				paths: ["/tmp/video.mp4"],
				granted_ids: ["g-open-1"],
			});
		},
		"dialog.save": (p) => {
			const inp = JSON.parse(String(p));
			assert.equal(inp.default_name, "out.mp4");
			return JSON.stringify({
				cancelled: false,
				path: "/tmp/out.mp4",
				paths: ["/tmp/out.mp4"],
				granted_ids: ["g-save-1"],
			});
		},
		"dialog.message": () => JSON.stringify({ confirmed: true, button: "ok" }),
		"notification.show": () => JSON.stringify({ id: "notif-1", state: "submitted" }),
	});
	const uninstall = mock.install();
	try {
		const m = await Menu.new([
			{
				id: "file",
				label: "File",
				children: [
					{ id: "save", label: "Save", accelerator: "CmdOrCtrl+S", checked: true },
					PredefinedMenuItem.Separator(),
					PredefinedMenuItem.About({ appName: "Dez", version: "1.0.0" }),
					PredefinedMenuItem.Quit(),
				],
			},
		]);
		await m.setAsAppMenu();
		assert.equal(lastMenuPayload.items[0].kind, "submenu");
		assert.equal(lastMenuPayload.items[0].children[0].is_check, true);
		assert.equal(lastMenuPayload.items[0].children[2].about_options.app_name, "Dez");

		await setAsAppMenu([{ id: "copy", label: "Copy" }]);
		await popupMenu([{ id: "paste", label: "Paste" }]);
		await setAccelerator("save", "CmdOrCtrl+Shift+S");
		await setChecked("save", false);
		await setEnabled("save", false);

		const actions = [];
		const offMenu = onMenuAction((ev) => actions.push(ev));
		await mock.emit("menu:action", JSON.stringify({ id: "save" }));
		assert.deepEqual(actions, [{ id: "save" }]);
		offMenu();

		const openRes = await open({
			multiple: true,
			filters: [{ name: "Media", extensions: ["mp4", "mp3"] }],
		});
		assert.equal(openRes.path, "/tmp/video.mp4");
		assert.deepEqual(openRes.grantedIds, ["g-open-1"]);

		const saveRes = await save({ defaultName: "out.mp4", confirmOverwrite: true });
		assert.equal(saveRes.path, "/tmp/out.mp4");
		assert.deepEqual(saveRes.grantedIds, ["g-save-1"]);

		const msgRes = await message("Saved cleanly", { title: "Info" });
		assert.equal(msgRes.confirmed, true);
		assert.equal(await confirm("Continue?"), true);
		assert.equal(await ask("Delete file?"), true);

		const notifRes = await showNotification({
			id: "notif-1",
			title: "Render ready",
			body: "Video exported",
			actionLabel: "Open",
		});
		assert.equal(notifRes.id, "notif-1");
		assert.equal(notifRes.state, "submitted");

		const activated = [];
		const offNotif = onNotificationActivated((ev) => activated.push(ev));
		await mock.emit(
			"notification:activated",
			JSON.stringify({ id: "notif-1", action: "default", activation_token: "xdg-tok" }),
		);
		assert.deepEqual(activated, [
			{ id: "notif-1", action: "default", activation_token: "xdg-tok" },
		]);
		offNotif();
	} finally {
		uninstall();
	}
});

test("Track C-2 @vulpi-apps/plugin-sidecar supports streaming Channel, stdin, cancel, list, and sync wait", async () => {
	assert.equal(sdkSidecar, sidecar);

	const mock = createMockBridge({
		"sidecar.run": (p) => {
			const inp = JSON.parse(String(p));
			if (inp.stream) {
				return JSON.stringify({
					run_id: "run-1",
					channel_id: inp.channel_id,
					command: inp.name,
					streaming: true,
				});
			}
			return JSON.stringify({
				run_id: "run-sync-1",
				command: inp.name,
				exit_code: 0,
				signal: 0,
				stdout_b64: "b2s=",
				stderr_b64: "",
				stdout_text: "ok",
				stderr_text: "",
				cancelled: false,
				timed_out: false,
				output_exceeded: false,
			});
		},
		"sidecar.write_stdin": () => JSON.stringify({ written: 5, closed: true }),
		"sidecar.cancel": () => "true",
		"sidecar.list": () =>
			JSON.stringify({ commands: [{ name: "ffmpeg" }], active_runs: [{ run_id: "run-1" }] }),
	});
	const uninstall = mock.install();
	try {
		const seen = [];
		const ch = createStreamChannel("sc-ch-1", {
			onData: (ev) => seen.push(ev),
		});
		const streamRes = await runSidecar("ffmpeg", {
			args: ["-version"],
			channel: ch,
		});
		assert.equal(streamRes.runId, "run-1");
		assert.equal(streamRes.channelId, "sc-ch-1");
		await mock.emit(
			"channel:sc-ch-1:data",
			JSON.stringify({
				kind: "stdout",
				run_id: "run-1",
				command: "ffmpeg",
				data_b64: "ZmZtcGVn",
				text: "ffmpeg",
				bytes: 6,
			}),
		);
		await mock.emit("channel:sc-ch-1:end", {});
		assert.equal(seen[0].kind, "stdout");
		assert.equal(seen[0].text, "ffmpeg");

		const stdinRes = await writeSidecarStdin("run-1", "hello", true);
		assert.deepEqual(stdinRes, { written: 5, closed: true });
		assert.equal(await cancelSidecar("run-1"), true);

		const listed = await listSidecars();
		assert.equal(listed.commands.length, 1);

		const syncRes = await runSidecar("ffprobe", { args: ["-v", "error"], wait: true });
		assert.equal(syncRes.exit_code, 0);
		assert.equal(syncRes.stdout_text, "ok");

		await assert.rejects(
			() => runSidecar(""),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);

		// CONF-7: typed end_reason in exit/error events and sync results
		const endEvents = [];
		const chEnd = createStreamChannel("sc-end-1", {
			onData: (ev) => endEvents.push(ev),
		});
		await runSidecar("ffmpeg", { args: ["-i", "a.mp4"], channel: chEnd });
		await mock.emit(
			"channel:sc-end-1:data",
			JSON.stringify({
				kind: "exit",
				run_id: "run-1",
				command: "ffmpeg",
				exit_code: -1,
				signal: 9,
				end_reason: "output_exceeded",
				output_exceeded: true,
			}),
		);
		await mock.emit("channel:sc-end-1:end", {});
		assert.equal(endEvents[0].end_reason, "output_exceeded");
		assert.equal(endEvents[0].output_exceeded, true);
	} finally {
		uninstall();
	}
});

test("NAT-8, NAT-9, NAT-12, NAT-18, NAT-19: plugin-menu roles/about/popup/onMenuClosed and plugin-notification empty body", async () => {
	let lastMenuPayload = null;
	let lastPopupPayload = null;
	let lastAccelsPayload = null;
	let lastNotifPayload = null;
	let notifFailMode = false;
	const mock = createMockBridge({
		"menu.set": (p) => {
			lastMenuPayload = JSON.parse(String(p));
			return "ok";
		},
		"menu.popup": (p) => {
			lastPopupPayload = JSON.parse(String(p));
			return "ok";
		},
		"menu.set_accelerators": (p) => {
			lastAccelsPayload = JSON.parse(String(p));
			return "ok";
		},
		"notification.show": (p) => {
			lastNotifPayload = JSON.parse(String(p));
			if (notifFailMode) {
				return JSON.stringify({ id: "notif-fail", state: "failed", error: "dbus unavailable" });
			}
			return JSON.stringify({ id: "notif-empty", state: "submitted" });
		},
	});
	const uninstall = mock.install();
	try {
		const m = await Menu.new([
			{
				id: "edit",
				label: "Edit",
				children: [
					PredefinedMenuItem.Undo({ emitEventOnly: true }),
					PredefinedMenuItem.Redo({ customEvent: true }),
				],
			},
			PredefinedMenuItem.WindowMenu("Window", [
				PredefinedMenuItem.Minimize(),
				PredefinedMenuItem.Maximize(),
			]),
			PredefinedMenuItem.HelpMenu("Help", [
				PredefinedMenuItem.About({
					appName: "Dez",
					version: "0.20.0",
					website: "https://vulpi.dev",
					websiteLabel: "Vulpi Home",
					iconPath: "icons/about.png",
					iconPng: new Uint8Array([137, 80, 78, 71]),
					iconRgba: {
						data: new Uint8Array([255, 0, 0, 255]),
						width: 1,
						height: 1,
					},
				}),
			]),
			{ id: "win-alias", label: "WinAlias", role: "windowMenu", children: [] },
			{ id: "help-alias", label: "HelpAlias", role: "helpMenu", children: [] },
		]);
		await m.setAsAppMenu();
		assert.equal(lastMenuPayload.items[0].children[0].role, "undo");
		assert.equal(lastMenuPayload.items[0].children[0].emit_event_only, true);
		assert.equal(lastMenuPayload.items[0].children[1].role, "redo");
		assert.equal(lastMenuPayload.items[0].children[1].emit_event_only, true);
		assert.equal(lastMenuPayload.items[1].role, "window_menu");
		assert.equal(lastMenuPayload.items[1].children[0].role, "minimize");
		assert.equal(lastMenuPayload.items[1].children[1].role, "maximize");
		assert.equal(lastMenuPayload.items[2].role, "help_menu");
		assert.equal(lastMenuPayload.items[2].children[0].about_options.website_label, "Vulpi Home");
		assert.equal(lastMenuPayload.items[2].children[0].about_options.icon_path, "icons/about.png");
		assert.deepEqual(lastMenuPayload.items[2].children[0].about_options.icon_png, [137, 80, 78, 71]);
		assert.deepEqual(lastMenuPayload.items[2].children[0].about_options.icon_rgba, [255, 0, 0, 255]);
		assert.equal(lastMenuPayload.items[2].children[0].about_options.icon_width, 1);
		assert.equal(lastMenuPayload.items[2].children[0].about_options.icon_height, 1);
		assert.equal(lastMenuPayload.items[3].role, "window_menu");
		assert.equal(lastMenuPayload.items[4].role, "help_menu");

		// DESK-11: batch setAccelerators
		await setAccelerators({ save: "CmdOrCtrl+S", close: "" });
		assert.deepEqual(lastAccelsPayload, {
			accelerators: { save: "CmdOrCtrl+S", close: "" },
		});
		await menu.setAccelerators([{ id: "find", accelerator: "CmdOrCtrl+F" }]);
		assert.deepEqual(lastAccelsPayload, {
			accelerators: { find: "CmdOrCtrl+F" },
		});
		await assert.rejects(
			() => setAccelerators([{ id: "", accelerator: "A" }]),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);

		await popupMenu([{ id: "ctx-1", label: "Action" }], { x: 120, y: 240 });
		assert.equal(lastPopupPayload.x, 120);
		assert.equal(lastPopupPayload.y, 240);
		await m.popup({ x: 10, y: 20 });
		assert.equal(lastPopupPayload.x, 10);
		assert.equal(lastPopupPayload.y, 20);

		const closedEvents = [];
		const offClosed = onMenuClosed((ev) => closedEvents.push(ev));
		await mock.emit("menu:closed", JSON.stringify({ reason: "dismissed" }));
		assert.deepEqual(closedEvents, [{ reason: "dismissed" }]);
		offClosed();

		const notifEmpty = await showNotification({ title: "Status", body: "" });
		assert.equal(notifEmpty.id, "notif-empty");
		assert.equal(lastNotifPayload.body, "");

		const notifOmitted = await showNotification({ title: "Only Title" });
		assert.equal(notifOmitted.id, "notif-empty");
		assert.equal(lastNotifPayload.body, "");

		// DESK-2: notification failure error propagation and closed event
		notifFailMode = true;
		const failedNotif = await showNotification({ title: "Fail" });
		assert.equal(failedNotif.state, "failed");
		assert.equal(failedNotif.error, "dbus unavailable");

		const notifClosed = [];
		const offNotifClosed = onNotificationClosed((ev) => notifClosed.push(ev));
		await mock.emit(
			"notification:closed",
			JSON.stringify({ id: "notif-1", reason: "dismissed", code: 2 }),
		);
		assert.deepEqual(notifClosed, [{ id: "notif-1", reason: "dismissed", code: 2 }]);
		offNotifClosed();

		await assert.rejects(
			showNotification({ title: "Bad", body: null }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
	} finally {
		uninstall();
	}
});

test("SEC-6: @vulpi-apps/plugin-dialog exact tokens and @vulpi-apps/plugin-fs token-based read/write/export", async () => {
	const fsCalls = [];
	const mock = createMockBridge({
		"dialog.open": (p) => {
			const inp = JSON.parse(String(p));
			if (inp.exact) {
				return JSON.stringify({
					cancelled: false,
					path: "/tmp/picked-open.txt",
					paths: ["/tmp/picked-open.txt", "/tmp/picked-2.txt"],
					granted_ids: [],
					token: "ptok-open-1",
					tokens: ["ptok-open-1", "ptok-open-2"],
				});
			}
			return JSON.stringify({
				cancelled: false,
				path: "/tmp/legacy-open.txt",
				paths: ["/tmp/legacy-open.txt"],
				granted_ids: ["g-legacy-1"],
			});
		},
		"dialog.save": (p) => {
			const inp = JSON.parse(String(p));
			if (inp.exact) {
				return JSON.stringify({
					cancelled: false,
					path: "/tmp/picked-save.txt",
					paths: ["/tmp/picked-save.txt"],
					granted_ids: [],
					token: "ptok-save-1",
					tokens: ["ptok-save-1"],
				});
			}
			return JSON.stringify({
				cancelled: false,
				path: "/tmp/legacy-save.txt",
				paths: ["/tmp/legacy-save.txt"],
				granted_ids: ["g-legacy-2"],
			});
		},
		"fs.read": (p) => {
			fsCalls.push({ cmd: "fs.read", payload: JSON.parse(String(p)) });
			return "content-from-token";
		},
		"fs.write": (p) => {
			fsCalls.push({ cmd: "fs.write", payload: JSON.parse(String(p)) });
			return '{"ok":true}';
		},
		"fs.read_bytes": (p) => {
			fsCalls.push({ cmd: "fs.read_bytes", payload: JSON.parse(String(p)) });
			return JSON.stringify({ data_b64: "AQID", size: 3 });
		},
		"fs.write_bytes": (p) => {
			fsCalls.push({ cmd: "fs.write_bytes", payload: JSON.parse(String(p)) });
			return '{"ok":true}';
		},
		"fs.stat": (p) => {
			fsCalls.push({ cmd: "fs.stat", payload: JSON.parse(String(p)) });
			return JSON.stringify({
				size: 42,
				is_dir: false,
				is_file: true,
				is_link: false,
				modified_at: 1000,
				mode: 0o644,
			});
		},
		"fs.export_file": (p) => {
			fsCalls.push({ cmd: "fs.export_file", payload: JSON.parse(String(p)) });
			return '{"ok":true}';
		},
	});
	const uninstall = mock.install();
	try {
		// Backward-compatible non-exact dialog calls omit token fields
		const legacyOpen = await open();
		assert.equal(legacyOpen.path, "/tmp/legacy-open.txt");
		assert.equal(legacyOpen.token, undefined);

		// exact: true and openExact / saveExact return exact tokens
		const exactOpen = await open({ multiple: true, exact: true });
		assert.equal(exactOpen.path, "/tmp/picked-open.txt");
		assert.equal(exactOpen.token, "ptok-open-1");
		assert.deepEqual(exactOpen.tokens, ["ptok-open-1", "ptok-open-2"]);

		const exactOpenHelper = await openExact({ multiple: true });
		assert.equal(exactOpenHelper.token, "ptok-open-1");
		assert.deepEqual(exactOpenHelper.tokens, ["ptok-open-1", "ptok-open-2"]);

		const exactSave = await save({ defaultName: "out.txt", exact: true });
		assert.equal(exactSave.token, "ptok-save-1");

		const exactSaveHelper = await saveExact({ defaultName: "out.txt" });
		assert.equal(exactSaveHelper.token, "ptok-save-1");
		assert.deepEqual(exactSaveHelper.tokens, ["ptok-save-1"]);
		assert.equal(dialog.openExact, openExact);
		assert.equal(dialog.saveExact, saveExact);

		// @vulpi-apps/plugin-fs accepts { token }, options.token, and *ByToken helpers without raw paths
		assert.equal(await readTextFile({ token: exactOpen.token }), "content-from-token");
		assert.equal(await readTextFile("", { token: "ptok-open-2" }), "content-from-token");
		assert.equal(await readTextFileByToken("ptok-open-3"), "content-from-token");

		await writeTextFile({ token: exactSave.token }, "hello exact");
		await writeTextFile("", "hello opts", { token: "ptok-save-2" });
		await writeTextFileByToken("ptok-save-3", "hello helper");

		assert.deepEqual(
			await fsReadBytes({ token: "ptok-bin-read" }),
			new Uint8Array([1, 2, 3]),
		);
		await fsWriteBytes({ token: "ptok-bin-write" }, new Uint8Array([4, 5]));
		const statByRef = await fsStat({ token: "ptok-stat-1" });
		assert.equal(statByRef.size, 42);
		const statByOpts = await fsStat("", { token: "ptok-stat-2" });
		assert.equal(statByOpts.is_file, true);
		await fsExportFile("local/out.txt", { token: "ptok-export" }, { root: "App", overwrite: true });

		assert.deepEqual(fsCalls, [
			{ cmd: "fs.read", payload: { token: "ptok-open-1" } },
			{ cmd: "fs.read", payload: { token: "ptok-open-2" } },
			{ cmd: "fs.read", payload: { token: "ptok-open-3" } },
			{ cmd: "fs.write", payload: { token: "ptok-save-1", content: "hello exact" } },
			{ cmd: "fs.write", payload: { token: "ptok-save-2", content: "hello opts" } },
			{ cmd: "fs.write", payload: { token: "ptok-save-3", content: "hello helper" } },
			{ cmd: "fs.read_bytes", payload: { token: "ptok-bin-read" } },
			{ cmd: "fs.write_bytes", payload: { token: "ptok-bin-write", data_b64: "BAU=" } },
			{ cmd: "fs.stat", payload: { token: "ptok-stat-1" } },
			{ cmd: "fs.stat", payload: { token: "ptok-stat-2" } },
			{
				cmd: "fs.export_file",
				payload: { root: "App", src: "local/out.txt", token: "ptok-export", overwrite: true },
			},
		]);
		assert.equal(pluginFs.readTextFileByToken, readTextFileByToken);
		assert.equal(pluginFs.writeTextFileByToken, writeTextFileByToken);

		await assert.rejects(
			() => readTextFile({ token: "" }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			() => readTextFile({ token: "ptok-open-1" }, { root: "App" }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			() => fsStat({ token: "ptok-stat-1" }, { root: "App" }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			() => writeTextFileByToken("bad\ntoken", "x"),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
	} finally {
		uninstall();
	}
});
