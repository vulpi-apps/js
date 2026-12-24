import assert from "node:assert/strict";
import { test } from "node:test";
import { autostart } from "@vulpi-apps/plugin-autostart";
import { globalShortcut } from "@vulpi-apps/plugin-global-shortcut";
import { Position, positioner } from "@vulpi-apps/plugin-positioner";
import { windowState } from "@vulpi-apps/plugin-window-state";
import {
	autostart as sdkAutostart,
	globalShortcut as sdkGlobalShortcut,
	positioner as sdkPositioner,
	windowState as sdkWindowState,
} from "@vulpi-apps/sdk";
import { createMockBridge } from "@vulpi-apps/test";
import { getCurrentWindow } from "@vulpi-apps/window";

test("Wave 4 Track 1 window polish APIs (#262-#265) invoke exact commands and handle events", async () => {
	const seen = [];
	const mock = createMockBridge({
		"window.start_dragging": (p) => {
			seen.push(["window.start_dragging", JSON.parse(String(p))]);
			return "ok";
		},
		"window.start_resize_dragging": (p) => {
			seen.push(["window.start_resize_dragging", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_title_bar_style": (p) => {
			seen.push(["window.set_title_bar_style", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_hidden_title": (p) => {
			seen.push(["window.set_hidden_title", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_traffic_light_position": (p) => {
			seen.push(["window.set_traffic_light_position", JSON.parse(String(p))]);
			return "ok";
		},
		"window.theme": () => JSON.stringify({ theme: "dark" }),
		"window.set_theme": (p) => {
			seen.push(["window.set_theme", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_close_handler": (p) => {
			seen.push(["window.set_close_handler", JSON.parse(String(p))]);
			return "ok";
		},
		"window.respond_close_request": (p) => {
			seen.push(["window.respond_close_request", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_progress_bar": (p) => {
			seen.push(["window.set_progress_bar", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_badge_count": (p) => {
			seen.push(["window.set_badge_count", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_badge_label": (p) => {
			seen.push(["window.set_badge_label", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_overlay_icon": (p) => {
			seen.push(["window.set_overlay_icon", JSON.parse(String(p))]);
			return "ok";
		},
		"window.request_user_attention": (p) => {
			seen.push(["window.request_user_attention", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_skip_taskbar": (p) => {
			seen.push(["window.set_skip_taskbar", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_effects": (p) => {
			seen.push(["window.set_effects", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_content_protected": (p) => {
			seen.push(["window.set_content_protected", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_background_color": (p) => {
			seen.push(["window.set_background_color", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_cursor_icon": (p) => {
			seen.push(["window.set_cursor_icon", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_cursor_visible": (p) => {
			seen.push(["window.set_cursor_visible", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_cursor_position": (p) => {
			seen.push(["window.set_cursor_position", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_cursor_grab": (p) => {
			seen.push(["window.set_cursor_grab", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_ignore_cursor_events": (p) => {
			seen.push(["window.set_ignore_cursor_events", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_visible_on_all_workspaces": (p) => {
			seen.push(["window.set_visible_on_all_workspaces", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_shadow": (p) => {
			seen.push(["window.set_shadow", JSON.parse(String(p))]);
			return "ok";
		},
		"window.set_simple_fullscreen": (p) => {
			seen.push(["window.set_simple_fullscreen", JSON.parse(String(p))]);
			return "ok";
		},
	});
	const uninstall = mock.install();
	try {
		const win = getCurrentWindow({ label: "main", windowId: 1 });
		await win.startDragging();
		await win.startResizeDragging("SouthEast");
		await win.setTitleBarStyle("overlay");
		await win.setHiddenTitle(true);
		await win.setTrafficLightPosition({ x: 14, y: 16 });
		assert.equal(await win.theme(), "dark");
		await win.setTheme("light");
		await win.setProgressBar({ status: "normal", progress: 55 });
		await win.setBadgeCount(4);
		await win.setBadgeLabel("99+");
		await win.setOverlayIcon({ path: "/tmp/icon.ico" });
		await win.setOverlayIcon(null);
		await win.requestUserAttention("critical");
		await win.setSkipTaskbar(true);
		await win.setEffects({ effect: "mica", radius: 8 });
		await win.setContentProtected(true);
		await win.setBackgroundColor("#112233ff");
		await win.setBackgroundColor({ r: 10, g: 20, b: 30, a: 255 });
		await win.setCursorIcon("pointer");
		await win.setCursorVisible(false);
		await win.setCursorPosition({ x: 40, y: 50 }, true);
		await win.setCursorGrab(true);
		await win.setIgnoreCursorEvents(true);
		await win.setVisibleOnAllWorkspaces(true);
		await win.setShadow(false);
		await win.setSimpleFullscreen(true);

		const focusEvents = [];
		const offFocus = win.onFocusChanged((f) => focusEvents.push(f));
		await mock.emit("window:focus_changed", JSON.stringify({ focused: true }));
		await mock.emit("window:focus_changed", JSON.stringify({ focused: false }));
		offFocus();
		assert.deepEqual(focusEvents, [true, false]);

		const scaleEvents = [];
		const offScale = win.onScaleChanged((ev) => scaleEvents.push(ev));
		await mock.emit("window:scale_changed", JSON.stringify({ scale_factor: 2, width: 1600, height: 1200 }));
		offScale();
		assert.equal(scaleEvents[0].scaleFactor, 2);
		assert.deepEqual(scaleEvents[0].size, { width: 1600, height: 1200 });

		const themeEvents = [];
		const offTheme = win.onThemeChanged((t) => themeEvents.push(t));
		await mock.emit("window:theme_changed", JSON.stringify({ theme: "dark" }));
		offTheme();
		assert.deepEqual(themeEvents, ["dark"]);

		const destroyedEvents = [];
		const offDestroyed = win.onDestroyed((ev) => destroyedEvents.push(ev));
		await mock.emit("window:destroyed", JSON.stringify({ window_id: 2, label: "editor" }));
		offDestroyed();
		assert.deepEqual(destroyedEvents, [{ windowId: 2, label: "editor" }]);

		const offClose = win.onCloseRequested(async (ev) => {
			ev.preventDefault();
		}, { timeoutMs: 1200 });
		await mock.emit(
			"window:close_requested",
			JSON.stringify({ request_id: "close-1-1", window_id: 1, label: "main" }),
		);
		await new Promise((r) => setTimeout(r, 10));
		offClose();

		assert.ok(
			seen.some(
				([cmd, body]) =>
					cmd === "window.respond_close_request" &&
					body.request_id === "close-1-1" &&
					body.prevent_default === true,
			),
		);
	} finally {
		uninstall();
	}
});

test("Wave 4 Track 1 plugins (#271): global-shortcut, autostart, window-state, positioner", async () => {
	assert.equal(sdkGlobalShortcut, globalShortcut);
	assert.equal(sdkAutostart, autostart);
	assert.equal(sdkWindowState, windowState);
	assert.equal(sdkPositioner, positioner);

	const mock = createMockBridge({
		"global_shortcut.register": (p) => {
			const parsed = JSON.parse(String(p));
			return JSON.stringify({
				id: parsed.id ?? "ctrl_shift_k",
				shortcut: parsed.shortcut,
				description: parsed.description ?? "Open",
				status: "registered",
			});
		},
		"global_shortcut.is_registered": () => "true",
		"global_shortcut.list": () =>
			JSON.stringify([
				{ id: "palette", shortcut: "Ctrl+Shift+K", description: "Open", status: "registered" },
			]),
		"global_shortcut.unregister": () => JSON.stringify({ ok: true, removed: true }),
		"global_shortcut.unregister_all": () => JSON.stringify({ ok: true, removed: 1 }),
		"autostart.is_enabled": () => "true",
		"autostart.state": () =>
			JSON.stringify({ app_id: "dev.vulpi.demo", enabled: true, state: "enabled" }),
		"autostart.enable": () =>
			JSON.stringify({ app_id: "dev.vulpi.demo", enabled: true, state: "enabled" }),
		"autostart.disable": () =>
			JSON.stringify({ app_id: "dev.vulpi.demo", enabled: false, state: "disabled" }),
		"window_state.save": () =>
			JSON.stringify({
				label: "main",
				x: 100,
				y: 80,
				width: 1024,
				height: 768,
				has_position: true,
				maximized: true,
				fullscreen: false,
				visible: true,
				decorations: true,
			}),
		"window_state.get": () =>
			JSON.stringify({
				label: "main",
				x: 100,
				y: 80,
				width: 1024,
				height: 768,
				has_position: true,
				maximized: true,
				fullscreen: false,
				visible: true,
				decorations: true,
			}),
		"window_state.restore": () =>
			JSON.stringify({
				label: "main",
				x: 100,
				y: 80,
				width: 1024,
				height: 768,
				has_position: true,
				maximized: true,
				fullscreen: false,
				visible: true,
				decorations: true,
			}),
		"window_state.clear": () => "ok",
		"positioner.move_window": () => JSON.stringify({ x: 1520, y: 40 }),
	});
	const uninstall = mock.install();
	try {
		const triggered = [];
		const reg = await globalShortcut.register("Ctrl+Shift+K", (ev) => triggered.push(ev), {
			id: "palette",
		});
		assert.equal(reg.record.id, "palette");
		await mock.emit(
			"global_shortcut:triggered",
			JSON.stringify({ id: "palette", shortcut: "Ctrl+Shift+K", state: "pressed" }),
		);
		await mock.emit(
			"global_shortcut:triggered",
			JSON.stringify({ id: "palette", shortcut: "Ctrl+Shift+K", state: "released" }),
		);
		reg.unlisten?.();
		assert.deepEqual(
			triggered.map((e) => e.state),
			["pressed", "released"],
		);
		assert.equal(await globalShortcut.isRegistered("palette"), true);
		assert.equal((await globalShortcut.list()).length, 1);
		assert.equal((await globalShortcut.unregister("palette")).removed, true);
		assert.equal((await globalShortcut.unregisterAll()).removed, 1);

		assert.equal(await autostart.isEnabled(), true);
		assert.equal((await autostart.state()).state, "enabled");
		assert.equal((await autostart.enable()).enabled, true);
		assert.equal((await autostart.disable()).enabled, false);

		const saved = await windowState.saveWindowState({ label: "main" });
		assert.equal(saved.maximized, true);
		const fetched = await windowState.getWindowState({ label: "main" });
		assert.equal(fetched?.width, 1024);
		const restored = await windowState.restoreWindowState({ label: "main" });
		assert.equal(restored.height, 768);
		await windowState.clearWindowState({ label: "main" });

		const moved = await positioner.moveWindow(Position.TopRight);
		assert.deepEqual(moved, { x: 1520, y: 40 });
	} finally {
		uninstall();
	}
});
