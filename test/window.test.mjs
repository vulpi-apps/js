import assert from "node:assert/strict";
import { test } from "node:test";
import { VulpiError } from "@vulpi-apps/api";
import { getCurrentWindow as getApiSubpathWindow } from "@vulpi-apps/api/window";
import { getCurrentWindow as getSdkSubpathWindow } from "@vulpi-apps/sdk/window";
import { createMockBridge } from "@vulpi-apps/test";
import {
	createWindow,
	getAllWindows,
	getByLabel,
	getCurrentWindow,
	getWindow,
	WebviewWindow,
} from "@vulpi-apps/window";

test("@vulpi-apps/window binds all 22 window_host commands and move/resize events", async () => {
	assert.equal(getApiSubpathWindow, getCurrentWindow);
	assert.equal(getSdkSubpathWindow, getCurrentWindow);

	const mock = createMockBridge({
		"window.set_title": () => "ok",
		"window.show": () => "ok",
		"window.hide": () => "ok",
		"window.focus": () => "ok",
		"window.is_focused": () => "true",
		"window.set_size": () => "ok",
		"window.set_position": () => "ok",
		"window.maximize": () => "ok",
		"window.unmaximize": () => "ok",
		"window.minimize": () => "ok",
		"window.unminimize": () => "ok",
		"window.is_maximized": () => "false",
		"window.is_minimized": () => "false",
		"window.is_visible": () => "true",
		"window.is_fullscreen": () => "true",
		"window.set_fullscreen": () => "ok",
		"window.inner_size": () => JSON.stringify({ width: 1280, height: 800 }),
		"window.outer_size": () => JSON.stringify({ width: 1300, height: 840 }),
		"window.min_size": () => JSON.stringify({ width: 600, height: 400 }),
		"window.outer_position": () => JSON.stringify({ x: 100, y: 50 }),
		"window.scale_factor": () => "2",
		"window.available_monitors": () =>
			JSON.stringify([
				{
					name: "eDP-1",
					x: 0,
					y: 0,
					width: 2560,
					height: 1600,
					scale_factor: 2,
					is_primary: true,
					work_area: { x: 0, y: 40, width: 2560, height: 1560 },
				},
			]),
		"window.primary_monitor": () =>
			JSON.stringify({
				name: "eDP-1",
				x: 0,
				y: 0,
				width: 2560,
				height: 1600,
				scale_factor: 2,
				is_primary: true,
			}),
		"window.open_devtools": () => "ok",
		"window.gdk_backend": () => "wayland",
		"window.close": () => "ok",
	});
	const uninstall = mock.install();
	try {
		const win = getCurrentWindow({ label: "main", windowId: 0 });
		assert.equal(win.label, "main");
		assert.equal(win.windowId, 0);

		await win.setTitle("Dez Studio");
		await win.show();
		await win.hide();
		await win.setFocus();
		assert.equal(await win.isFocused(), true);
		await win.setSize({ width: 1024, height: 768 }, true);
		await win.setSize(800, 600, false);
		await win.resize(1280, 720);
		await win.setPosition({ x: 10, y: 20 });
		await win.setPosition(30, 40, false);
		await win.maximize();
		await win.unmaximize();
		await win.minimize();
		await win.unminimize();
		assert.equal(await win.isMaximized(), false);
		assert.equal(await win.isMinimized(), false);
		assert.equal(await win.isVisible(), true);
		assert.equal(await win.isFullscreen(), true);
		await win.setFullscreen(false);
		assert.deepEqual(await win.innerSize(), { width: 1280, height: 800 });
		assert.deepEqual(await win.outerSize(), { width: 1300, height: 840 });
		assert.deepEqual(await win.minSize(), { width: 600, height: 400 });
		assert.deepEqual(await win.outerPosition(), { x: 100, y: 50 });
		assert.equal(await win.scaleFactor(), 2);

		const monitors = await win.availableMonitors();
		assert.equal(monitors.length, 1);
		assert.equal(monitors[0].name, "eDP-1");
		assert.deepEqual(monitors[0].workArea, { x: 0, y: 40, width: 2560, height: 1560 });
		const primary = await win.primaryMonitor();
		assert.equal(primary?.is_primary, true);
		assert.deepEqual(primary?.workArea, { x: 0, y: 0, width: 2560, height: 1600 });

		await win.openDevtools();
		assert.equal(await win.gdkBackend(), "wayland");
		await win.close();

		const win2 = getWindow(2);
		await win2.show();
		assert.equal(
			mock.calls.some(
				(c) =>
					c.type === "invoke" &&
					c.command === "window.show" &&
					c.args === JSON.stringify({ window_id: 2 }),
			),
			true,
		);

		const moved = [];
		const resized = [];
		const offMove = win.onMoved((pos) => moved.push(pos));
		const offResize = win.onResized((sz) => resized.push(sz));
		await mock.emit("window:moved", JSON.stringify({ x: 120, y: 240 }));
		await mock.emit("window:resized", { width: 1440, height: 900 });
		assert.deepEqual(moved, [{ x: 120, y: 240 }]);
		assert.deepEqual(resized, [{ width: 1440, height: 900 }]);
		offMove();
		offResize();

		await assert.rejects(
			win.setTitle(""),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			win.setSize(0, 100),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			win.setPosition(Number.NaN, 0),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
	} finally {
		uninstall();
	}

	// DESK-10: outerSize exposes frameKnown when provided by backend
	const fkMock = createMockBridge({
		"window.outer_size": () =>
			JSON.stringify({ width: 900, height: 700, frame_known: false }),
	});
	const uninstallFk = fkMock.install();
	try {
		const win = getCurrentWindow("main");
		assert.deepEqual(await win.outerSize(), {
			width: 900,
			height: 700,
			frameKnown: false,
		});
	} finally {
		uninstallFk();
	}
});

test("@vulpi-apps/window supports multi-window creation, lookup, label events, and native option setters (#260, #261)", async () => {
	const mock = createMockBridge({
		"window.create": (payload) => {
			const inp = JSON.parse(String(payload));
			return JSON.stringify({
				window_id: 2,
				label: inp.label,
				title: inp.title ?? inp.label,
				url: inp.url ?? "",
				visible: inp.visible ?? true,
				parent_id: 1,
				parent_label: inp.parent ?? "",
			});
		},
		"window.list": () =>
			JSON.stringify([
				{ window_id: 1, label: "main", title: "Main", url: "vulpi://app/", visible: true, parent_id: 0, parent_label: "" },
				{ window_id: 2, label: "settings", title: "Settings", url: "vulpi://app/settings", visible: true, parent_id: 1, parent_label: "main" },
			]),
		"window.get_by_label": (payload) => {
			const { label } = JSON.parse(String(payload));
			if (label === "settings") {
				return JSON.stringify({ window_id: 2, label: "settings", title: "Settings", url: "vulpi://app/settings", visible: true, parent_id: 1, parent_label: "main" });
			}
			return "null";
		},
		"window.set_decorations": () => "ok",
		"window.set_always_on_top": () => "ok",
		"window.set_always_on_bottom": () => "ok",
		"window.set_resizable": () => "ok",
		"window.set_closable": () => "ok",
		"window.set_minimizable": () => "ok",
		"window.set_maximizable": () => "ok",
		"window.set_min_size": () => "ok",
		"window.set_max_size": () => "ok",
		"window.set_icon": () => "ok",
		"window.center": () => "ok",
		"event.emit": () => JSON.stringify({ ok: true, delivered: 1 }),
	});
	const uninstall = mock.install();
	try {
		const settings = await createWindow({
			label: "settings",
			title: "Settings",
			url: "vulpi://app/settings",
			decorations: false,
			transparent: true,
			alwaysOnTop: true,
			parent: "main",
		});
		assert.equal(settings.label, "settings");
		assert.equal(settings.windowId, 2);

		const wvWin = new WebviewWindow("preview", { url: "vulpi://app/preview" });
		const preview = await wvWin.ready;
		assert.equal(preview.label, "preview");

		const all = await getAllWindows();
		assert.equal(all.length, 2);
		assert.equal(all[0].label, "main");
		assert.equal(all[1].label, "settings");

		const found = await getByLabel("settings");
		assert.equal(found?.windowId, 2);
		assert.equal(await getByLabel("missing"), null);
		assert.equal((await WebviewWindow.getByLabel("settings"))?.label, "settings");

		await settings.setDecorations(false);
		await settings.setAlwaysOnTop(true);
		await settings.setAlwaysOnBottom(true);
		await settings.setResizable(false);
		await settings.setClosable(false);
		await settings.setMinimizable(false);
		await settings.setMaximizable(false);
		await settings.setMinSize({ width: 320, height: 240 });
		await settings.setMinSize(null);
		await settings.setMaxSize(1024, 768);
		await settings.setMaxSize(null);
		await settings.setIcon({ path: "/tmp/app.png" });
		await settings.setIcon({ rgba: new Uint8Array([255, 0, 0, 255]), width: 1, height: 1 });
		await settings.center();

		const evRes = await settings.emitTo("theme:changed", { dark: true });
		assert.deepEqual(evRes, { ok: true, delivered: 1 });

		await assert.rejects(
			createWindow({ label: "" }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			settings.setMinSize(-1, 100),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			settings.setIcon({}),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
	} finally {
		uninstall();
	}
});
