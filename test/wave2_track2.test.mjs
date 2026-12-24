import assert from "node:assert/strict";
import { test } from "node:test";
import { VulpiError } from "@vulpi-apps/api";
import { deepLink, getCurrent, getSchemes, onOpenUrl } from "@vulpi-apps/plugin-deep-link";
import { getStatus, onSecondInstance, singleInstance } from "@vulpi-apps/plugin-single-instance";
import {
	getTrayHostStatus,
	onTrayEvent,
	onTrayMenuAction,
	TrayIcon,
	tray,
} from "@vulpi-apps/plugin-tray";
import {
	cancelUpdate,
	check,
	confirmUpdateHealthy,
	relaunchApp,
	Update,
	updater,
} from "@vulpi-apps/plugin-updater";
import { createMockBridge } from "@vulpi-apps/test";

test("@vulpi-apps/plugin-tray supports custom menus, PNG/RGBA/template icons, runtime updates, events, and host status (#270)", async () => {
	const calls = [];
	const mock = createMockBridge({
		"tray.create": (payload) => {
			calls.push(["tray.create", JSON.parse(String(payload))]);
			return JSON.stringify({
				id: "main",
				visible: true,
				host_status: { available: true, backend: "sni", reason: "SNI active" },
			});
		},
		"tray.set_icon": (payload) => {
			calls.push(["tray.set_icon", JSON.parse(String(payload))]);
			return "ok";
		},
		"tray.set_title": (payload) => {
			calls.push(["tray.set_title", JSON.parse(String(payload))]);
			return "ok";
		},
		"tray.set_tooltip": (payload) => {
			calls.push(["tray.set_tooltip", JSON.parse(String(payload))]);
			return "ok";
		},
		"tray.set_menu": (payload) => {
			calls.push(["tray.set_menu", JSON.parse(String(payload))]);
			return "ok";
		},
		"tray.set_visible": (payload) => {
			calls.push(["tray.set_visible", JSON.parse(String(payload))]);
			return "ok";
		},
		"tray.remove": (payload) => {
			calls.push(["tray.remove", JSON.parse(String(payload))]);
			return "ok";
		},
		"tray.host_status": () =>
			JSON.stringify({
				available: false,
				backend: "unavailable",
				reason: "missing tray host on Linux",
			}),
	});
	const uninstall = mock.install();
	try {
		const icon = await TrayIcon.new({
			id: "main",
			title: "Ready",
			tooltip: "Vulpi Tray",
			startHidden: true,
			icon: {
				png: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
				isTemplate: true,
			},
			menu: [
				{ id: "show", label: "Show" },
				{ id: "sync", label: "Auto Sync", isCheck: true, checked: false },
				{ kind: "separator" },
				{ id: "more", label: "More", children: [{ id: "about", label: "About" }] },
			],
		});
		assert.equal(icon.id, "main");
		assert.equal(icon.hostStatus.backend, "sni");

		await icon.setIcon({ rgba: new Uint8Array(16), width: 2, height: 2 });
		await icon.setTitle("Syncing");
		await icon.setTooltip("Vulpi Syncing");
		await icon.setMenu([{ id: "quit", label: "Quit" }]);
		await icon.setVisible(false);

		const host = await getTrayHostStatus();
		assert.equal(host.available, false);
		assert.match(host.reason, /missing tray host/);

		const events = [];
		const actions = [];
		const unsubEv = onTrayEvent((ev) => events.push(ev));
		const unsubAct = onTrayMenuAction((act) => actions.push(act));

		await mock.emit(
			"tray:event",
			JSON.stringify({
				tray_id: "main",
				kind: "double_click",
				button: "left",
				position: { x: 10, y: 20 },
				rect: { x: 0, y: 0, width: 24, height: 24 },
				menu_item_id: "",
				checked: false,
			}),
		);
		await mock.emit("tray:menu_action", JSON.stringify({ tray_id: "main", id: "sync", checked: "true" }));

		assert.equal(events.length, 1);
		assert.equal(events[0].kind, "double_click");
		assert.equal(actions.length, 1);
		assert.deepEqual(actions[0], { tray_id: "main", id: "sync", checked: true });

		unsubEv();
		unsubAct();
		await icon.remove();
		assert.equal(typeof tray.create, "function");
		assert.equal(calls.length, 7);
	} finally {
		uninstall();
	}
});

test("@vulpi-apps/plugin-deep-link and @vulpi-apps/plugin-single-instance deliver cold-start and pushed events (#272)", async () => {
	const mock = createMockBridge({
		"deep_link.get_current": () => JSON.stringify({ urls: ["myapp://open/cold-1"] }),
		"deep_link.schemes": () =>
			JSON.stringify({ routes: [{ scheme: "myapp", authority: "open" }] }),
		"single_instance.status": () =>
			JSON.stringify({ active: true, is_primary: true, forwarded: false, app_id: "dev.vulpi.app" }),
	});
	const uninstall = mock.install();
	try {
		const cur = await getCurrent();
		assert.deepEqual(cur, ["myapp://open/cold-1"]);

		const schemes = await getSchemes();
		assert.deepEqual(schemes, [{ scheme: "myapp", authority: "open" }]);

		const st = await getStatus();
		assert.equal(st.is_primary, true);
		assert.equal(st.app_id, "dev.vulpi.app");

		const opened = [];
		const secondLaunches = [];
		const unsubDl = onOpenUrl((urls) => opened.push(urls));
		const unsubSi = onSecondInstance((ev) => secondLaunches.push(ev));

		await mock.emit(
			"deep-link",
			JSON.stringify({ urls: ["myapp://open/live-2"], url: "myapp://open/live-2" }),
		);
		await mock.emit(
			"single-instance",
			JSON.stringify({ args: ["--open", "doc.md"], cwd: "/home/user/docs", pid: 4242 }),
		);

		assert.deepEqual(opened, [["myapp://open/live-2"]]);
		assert.deepEqual(secondLaunches, [
			{ args: ["--open", "doc.md"], cwd: "/home/user/docs", pid: 4242 },
		]);

		unsubDl();
		unsubSi();
		assert.equal(typeof deepLink.getCurrent, "function");
		assert.equal(typeof singleInstance.getStatus, "function");
	} finally {
		uninstall();
	}
});

test("@vulpi-apps/plugin-updater runs check, progress download, install, cancel, confirmHealthy, relaunch and rejects page-supplied keys (#243)", async () => {
	let checkCount = 0;
	const mock = createMockBridge({
		"updater.check": (payload) => {
			checkCount += 1;
			const parsed = JSON.parse(String(payload));
			if (parsed.headers?.["X-Test"] === "uptodate") {
				return JSON.stringify({
					available: false,
					current_version: "1.0.1",
					version: "1.0.1",
					channel: "stable",
					notes: "",
					pub_date: "",
					platform: "linux",
					arch: "x86_64",
					format: {
						format: "standalone_binary",
						strategy: "atomic_swap",
						self_updatable: true,
						managed_by_package_manager: false,
						package_manager: "",
						install_root: "/opt/app",
						reason: "standalone",
					},
				});
			}
			return JSON.stringify({
				available: true,
				current_version: "1.0.0",
				version: "1.0.1",
				channel: "stable",
				notes: "Release 1.0.1",
				pub_date: "2026-01-01T00:00:00Z",
				platform: "linux",
				arch: "x86_64",
				format: {
					format: "standalone_binary",
					strategy: "atomic_swap",
					self_updatable: true,
					managed_by_package_manager: false,
					package_manager: "",
					install_root: "/opt/app",
					reason: "standalone",
				},
			});
		},
		"updater.download": async () => {
			await mock.emit(
				"updater:progress",
				JSON.stringify({ event: "started", downloaded: 0, total: 100, version: "1.0.1" }),
			);
			await mock.emit(
				"updater:progress",
				JSON.stringify({ event: "progress", downloaded: 50, total: 100, version: "1.0.1" }),
			);
			await mock.emit(
				"updater:progress",
				JSON.stringify({ event: "finished", downloaded: 100, total: 100, version: "1.0.1" }),
			);
			return JSON.stringify({
				staged: true,
				version: "1.0.1",
				sha256: "a".repeat(64),
				is_bundle: false,
			});
		},
		"updater.install": () =>
			JSON.stringify({
				installed: true,
				version: "1.0.1",
				previous_version: "1.0.0",
				strategy: "atomic_swap",
				requires_relaunch: true,
				managed_by_package_manager: false,
				detail: "applied update 1.0.1",
			}),
		"updater.cancel": () => JSON.stringify({ ok: true, cancelled: true }),
		"updater.confirm_healthy": () => "ok",
		"updater.relaunch": () => JSON.stringify({ ok: true, command: ["/opt/app"] }),
	});
	const uninstall = mock.install();
	try {
		// Security invariant: page-supplied pubkey or endpoints are rejected client-side too.
		await assert.rejects(
			check({ pubkey: "deadbeef" }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			check({ endpoints: ["https://evil.example.com/latest.json"] }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);

		const upToDate = await check({ headers: { "X-Test": "uptodate" } });
		assert.equal(upToDate, null);

		const update = await check({ headers: { "X-Test": "new" }, timeoutMs: 5000 });
		assert.ok(update instanceof Update);
		assert.equal(update.version, "1.0.1");
		assert.equal(update.currentVersion, "1.0.0");

		const progress = [];
		const instRes = await update.downloadAndInstall((ev) => progress.push(ev.event));
		assert.deepEqual(progress, ["started", "progress", "finished"]);
		assert.equal(instRes.installed, true);
		assert.equal(instRes.requires_relaunch, true);

		assert.equal(await confirmUpdateHealthy(), true);
		const rel = await relaunchApp();
		assert.equal(rel.ok, true);
		assert.deepEqual(rel.command, ["/opt/app"]);

		const can = await cancelUpdate();
		assert.equal(can.cancelled, true);
		assert.equal(checkCount, 2);
		assert.equal(typeof updater.downloadAndInstall, "function");
	} finally {
		uninstall();
	}
});
