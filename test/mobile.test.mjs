import assert from "node:assert/strict";
import { test } from "node:test";
import {
	biometrics,
	camera,
	captureSnapshot,
	geolocation,
	getSafeAreaInsets,
	haptics,
	keyboard,
	mobile,
	onBackPressed,
	onDeepLink,
	permissions,
	push,
	setStatusBar,
	share,
	VulpiError,
} from "@vulpi-apps/api";
import { biometrics as apiBiometrics } from "@vulpi-apps/api/biometrics";
import { camera as apiCamera } from "@vulpi-apps/api/camera";
import { geolocation as apiGeolocation } from "@vulpi-apps/api/geolocation";
import { haptics as apiHaptics } from "@vulpi-apps/api/haptics";
import { keyboard as apiKeyboard } from "@vulpi-apps/api/keyboard";
import { mobile as apiMobile } from "@vulpi-apps/api/mobile";
import { permissions as apiPermissions } from "@vulpi-apps/api/permissions";
import { push as apiPush } from "@vulpi-apps/api/push";
import { share as apiShare } from "@vulpi-apps/api/share";
import {
	captureSnapshot as winCaptureSnapshot,
	getCurrentWebview,
	getCurrentWindow,
} from "@vulpi-apps/api/window";
import { biometrics as pluginBiometrics } from "@vulpi-apps/plugin-biometrics";
import { camera as pluginCamera } from "@vulpi-apps/plugin-camera";
import { connectivity } from "@vulpi-apps/plugin-connectivity";
import { geolocation as pluginGeolocation } from "@vulpi-apps/plugin-geolocation";
import { haptics as pluginHaptics } from "@vulpi-apps/plugin-haptics";
import { keyboard as pluginKeyboard } from "@vulpi-apps/plugin-keyboard";
import { os as pluginOs } from "@vulpi-apps/plugin-os";
import { power } from "@vulpi-apps/plugin-power";
import { canShare, share as pluginShare } from "@vulpi-apps/plugin-share";
import {
	biometrics as sdkBiometrics,
	camera as sdkCamera,
	captureSnapshot as sdkCaptureSnapshot,
	connectivity as sdkConnectivity,
	geolocation as sdkGeolocation,
	haptics as sdkHaptics,
	keyboard as sdkKeyboard,
	mobile as sdkMobile,
	permissions as sdkPermissions,
	power as sdkPower,
	push as sdkPush,
	share as sdkShare,
} from "@vulpi-apps/sdk";
import { biometrics as sdkBiometricsSub } from "@vulpi-apps/sdk/biometrics";
import { camera as sdkCameraSub } from "@vulpi-apps/sdk/camera";
import { connectivity as sdkConnectivitySub } from "@vulpi-apps/sdk/connectivity";
import { geolocation as sdkGeolocationSub } from "@vulpi-apps/sdk/geolocation";
import { haptics as sdkHapticsSub } from "@vulpi-apps/sdk/haptics";
import { keyboard as sdkKeyboardSub } from "@vulpi-apps/sdk/keyboard";
import { mobile as sdkMobileSub } from "@vulpi-apps/sdk/mobile";
import { permissions as sdkPermissionsSub } from "@vulpi-apps/sdk/permissions";
import { power as sdkPowerSub } from "@vulpi-apps/sdk/power";
import { push as sdkPushSub } from "@vulpi-apps/sdk/push";
import { share as sdkShareSub } from "@vulpi-apps/sdk/share";
import { captureSnapshot as pkgWinCaptureSnapshot } from "@vulpi-apps/window";
import { assertCapabilityDenied, assertIpcCalled, createMockBridge } from "@vulpi-apps/test";

test("mobile and P0 plugin subpath exports align across api, plugins, and sdk", () => {
	assert.equal(apiHaptics, haptics);
	assert.equal(pluginHaptics, haptics);
	assert.equal(sdkHaptics, haptics);
	assert.equal(sdkHapticsSub, haptics);

	assert.equal(apiShare, share);
	assert.equal(pluginShare, share);
	assert.equal(sdkShare, share);
	assert.equal(sdkShareSub, share);

	assert.equal(apiBiometrics, biometrics);
	assert.equal(pluginBiometrics, biometrics);
	assert.equal(sdkBiometrics, biometrics);
	assert.equal(sdkBiometricsSub, biometrics);

	assert.equal(apiPermissions, permissions);
	assert.equal(sdkPermissions, permissions);
	assert.equal(sdkPermissionsSub, permissions);

	assert.equal(apiMobile, mobile);
	assert.equal(sdkMobile, mobile);
	assert.equal(sdkMobileSub, mobile);

	assert.equal(sdkPower, power);
	assert.equal(sdkPowerSub, power);
	assert.equal(sdkConnectivity, connectivity);
	assert.equal(sdkConnectivitySub, connectivity);

	assert.equal(apiGeolocation, geolocation);
	assert.equal(pluginGeolocation, geolocation);
	assert.equal(sdkGeolocation, geolocation);
	assert.equal(sdkGeolocationSub, geolocation);

	assert.equal(apiKeyboard, keyboard);
	assert.equal(pluginKeyboard, keyboard);
	assert.equal(sdkKeyboard, keyboard);
	assert.equal(sdkKeyboardSub, keyboard);

	assert.equal(apiCamera, camera);
	assert.equal(pluginCamera, camera);
	assert.equal(sdkCamera, camera);
	assert.equal(sdkCameraSub, camera);

	assert.equal(winCaptureSnapshot, captureSnapshot);
	assert.equal(sdkCaptureSnapshot, captureSnapshot);
	assert.equal(pkgWinCaptureSnapshot, captureSnapshot);
});

test("haptics, share, biometrics, permissions, statusBar, deep links, and back button", async () => {
	const mock = createMockBridge(
		{
			"haptics.impact": () => '{"ok":true}',
			"haptics.notification": () => '{"ok":true}',
			"haptics.selection": () => '{"ok":true}',
			"haptics.vibrate": () => '{"ok":true}',
			"share.can_share": () => JSON.stringify({ supported: true }),
			"share.share": () => JSON.stringify({ shared: true, platform: "ios" }),
			"biometrics.is_available": () =>
				JSON.stringify({
					available: true,
					enrolled: true,
					biometry_type: "face_id",
					reason: "",
				}),
			"biometrics.authenticate": () =>
				JSON.stringify({
					authenticated: true,
					cancelled: false,
					error_code: "",
					message: "",
				}),
			"permissions.check": (payload) => {
				const parsed = JSON.parse(String(payload));
				return JSON.stringify({
					permission: parsed.permission,
					state: "prompt",
					granted: false,
					can_ask_again: true,
					reason: "os permission state: prompt",
				});
			},
			"permissions.query": (payload) => {
				const parsed = JSON.parse(String(payload));
				return JSON.stringify({
					permission: parsed.permission,
					state: "granted",
					granted: true,
					can_ask_again: false,
					reason: "granted",
				});
			},
			"permissions.request": (payload) => {
				const parsed = JSON.parse(String(payload));
				return JSON.stringify({
					permission: parsed.permission,
					state: "granted",
					granted: true,
					can_ask_again: false,
					reason: "granted",
				});
			},
			"window.set_status_bar": () => "ok",
			"os.info": () =>
				JSON.stringify({
					os_name: "ios",
					arch: "arm64",
					hostname: "iPhone",
					home_dir: "/var/mobile/Containers/Data/Application/1",
					temp_dir: "/tmp",
					os_version: "26.0",
					device_model: "iPhone17,1",
					manufacturer: "Apple",
				}),
			"power.info": () =>
				JSON.stringify({
					source: "battery",
					on_battery: true,
					has_battery: true,
					battery_percent: 82,
					thermal: "nominal",
					platform_supported: true,
				}),
			"connectivity.info": () =>
				JSON.stringify({
					status: "online",
					online: true,
					has_default_route: true,
					interfaces: [{ name: "en0", addrs: ["192.168.1.42"], up: true, is_loopback: false }],
					transport: "wifi",
				}),
		},
		{
			grantedCapabilities: [
				"haptics.impact",
				"haptics.notification",
				"haptics.selection",
				"haptics.vibrate",
				"share.can_share",
				"share.share",
				"biometrics.is_available",
				"biometrics.authenticate",
				"permissions.check",
				"permissions.query",
				"permissions.request",
				"window.set_status_bar",
				"os.info",
				"power.info",
				"connectivity.info",
			],
		},
	);
	const uninstall = mock.install();
	try {
		await pluginHaptics.impact("heavy");
		await pluginHaptics.notification("warning");
		await pluginHaptics.selection();
		await pluginHaptics.vibrate(50);
		assertIpcCalled(mock, "haptics.impact", JSON.stringify({ style: "heavy" }));
		assertIpcCalled(mock, "haptics.vibrate", JSON.stringify({ duration_ms: 50 }));

		assert.equal(await canShare(), true);
		const shareRes = await pluginShare({
			title: "Vulpi",
			text: "Hello",
			url: "https://vulpi-apps.github.io/",
			files: ["notes/readme.txt"],
		});
		assert.deepEqual(shareRes, { shared: true, platform: "ios" });

		const bioAvail = await pluginBiometrics.isAvailable();
		assert.equal(bioAvail.available, true);
		assert.equal(bioAvail.biometry_type, "face_id");
		const bioAuth = await pluginBiometrics.authenticate({
			reason: "Unlock vault",
			allowDeviceCredential: true,
		});
		assert.equal(bioAuth.authenticated, true);

		assert.equal((await permissions.check("camera")).can_ask_again, true);
		assert.equal((await permissions.query("microphone")).granted, true);
		assert.equal((await permissions.request("notifications")).state, "granted");

		await setStatusBar({ style: "light", background: "#0f172a", overlay: true, visible: true });
		mock.clearCalls();
		const win = getCurrentWindow("main");
		await win.setStatusBar({ style: "dark" });
		assertIpcCalled(
			mock,
			"window.set_status_bar",
			JSON.stringify({ window_id: 0, style: "dark" }),
		);

		const osRes = await pluginOs.info();
		assert.equal(osRes.os_version, "26.0");
		assert.equal(osRes.device_model, "iPhone17,1");
		assert.equal(osRes.manufacturer, "Apple");

		const powerRes = await power.info();
		assert.equal(powerRes.source, "battery");
		assert.equal(powerRes.battery_percent, 82);

		const connRes = await connectivity.info();
		assert.equal(connRes.online, true);
		assert.equal(connRes.transport, "wifi");

		const deepLinks = [];
		const backEvents = [];
		const offDl = onDeepLink((ev) => deepLinks.push(ev));
		const offBack = onBackPressed((ev) => backEvents.push(ev));
		await mock.emitDeepLink("vulpiprobe://ci-check?source=test");
		await mock.emitBackPressed({ handled: false });
		assert.deepEqual(deepLinks, [{ url: "vulpiprobe://ci-check?source=test" }]);
		assert.deepEqual(backEvents, [{ handled: false }]);
		offDl();
		offBack();

		// Safe-area CSS fallback in headless Node
		assert.deepEqual(getSafeAreaInsets(), { top: 0, right: 0, bottom: 0, left: 0 });
	} finally {
		uninstall();
	}
});

test("mobile and P0 plugin client validation and capability denial fail closed", async () => {
	const mock = createMockBridge(
		{
			"biometrics.is_available": () => ({
				available: false,
				enrolled: false,
				biometry_type: "none",
				reason: "unsupported",
			}),
		},
		{ grantedCapabilities: [] },
	);
	const uninstall = mock.install();
	try {
		await assert.rejects(
			haptics.impact("extreme"),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			haptics.vibrate(0),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			share({}),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			share({ url: "javascript:alert(1)" }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			share({ files: ["../secret.txt"] }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			biometrics.authenticate({ reason: "   " }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			permissions.check("root_shell"),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			setStatusBar({ background: "not-hex" }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assertCapabilityDenied(() => biometrics.isAvailable(), "biometrics.is_available");
	} finally {
		uninstall();
	}
});

test("geolocation, keyboard, camera, and webview.capture_snapshot work cleanly over MockBridge", async () => {
	const mock = createMockBridge(
		{
			"geolocation.get_current_position": (raw) => {
				const args = JSON.parse(String(raw));
				assert.equal(args.enable_high_accuracy, true);
				return JSON.stringify({
					latitude: 37.7749,
					longitude: -122.4194,
					accuracy: 5,
					altitude: 12,
					altitude_accuracy: 3,
					heading: 90,
					speed: 1.5,
					timestamp_ms: 1700000000000,
				});
			},
			"geolocation.watch_position": () => JSON.stringify({ watch_id: "watch-1" }),
			"geolocation.clear_watch": (raw) => {
				const args = JSON.parse(String(raw));
				assert.equal(args.watch_id, "watch-1");
				return JSON.stringify({ cleared: true });
			},
			"keyboard.show": () => '{"ok":true}',
			"keyboard.hide": () => '{"ok":true}',
			"keyboard.set_resize_mode": (raw) => {
				const args = JSON.parse(String(raw));
				return JSON.stringify({ mode: args.mode });
			},
			"camera.capture_photo": () =>
				JSON.stringify({
					cancelled: false,
					assets: [
						{
							path: "/sandbox/photo.jpg",
							mime_type: "image/jpeg",
							width: 1280,
							height: 720,
							size_bytes: 1024,
							data_b64: "",
						},
					],
				}),
			"camera.pick_image": () =>
				JSON.stringify({
					cancelled: false,
					assets: [{ path: "/sandbox/pick.png", mime_type: "image/png", width: 640, height: 480, size_bytes: 512, data_b64: "" }],
				}),
			"camera.scan_barcode": () => JSON.stringify({ cancelled: false, value: "https://vulpi.dev", format: "qr" }),
			"webview.capture_snapshot": (raw) => {
				const args = JSON.parse(String(raw));
				return JSON.stringify({
					format: args.format,
					mime_type: args.format === "jpeg" ? "image/jpeg" : "image/png",
					bytes_len: 12,
					data_b64: "iVBORw0KGgo=",
				});
			},
		},
		{
			grantedCapabilities: [
				"geolocation.get_current_position",
				"geolocation.watch_position",
				"geolocation.clear_watch",
				"keyboard.show",
				"keyboard.hide",
				"keyboard.set_resize_mode",
				"camera.capture_photo",
				"camera.pick_image",
				"camera.scan_barcode",
				"webview.capture_snapshot",
			],
		},
	);
	const uninstall = mock.install();
	try {
		const pos = await geolocation.getCurrentPosition({ enableHighAccuracy: true });
		assert.equal(pos.latitude, 37.7749);
		assert.equal(pos.longitude, -122.4194);

		const updates = [];
		const sub = await geolocation.watchPosition(
			(upd) => updates.push(upd),
			{ channelId: "geo-test-ch", minDistanceM: 10 },
		);
		assert.equal(sub.watchId, "watch-1");
		await mock.emit("channel:geo-test-ch:data", {
			channel_id: "geo-test-ch",
			kind: "data",
			payload: JSON.stringify({
				watch_id: "watch-1",
				position: { ...pos, latitude: 37.775 },
				error: "",
			}),
		});
		assert.equal(updates.length, 1);
		assert.equal(updates[0].position.latitude, 37.775);
		assert.equal(await sub.stop(), true);

		const kbEvents = [];
		const offShow = keyboard.onWillShow((ev) => kbEvents.push(ev));
		const offHide = keyboard.onWillHide((ev) => kbEvents.push(ev));
		await keyboard.show();
		assert.equal(await keyboard.setResizeMode("body"), "body");
		await mock.emitKeyboardWillShow(312, 220);
		await keyboard.hide();
		await mock.emitKeyboardWillHide(180);
		assert.deepEqual(kbEvents, [
			{ visible: true, height_px: 312, duration_ms: 220 },
			{ visible: false, height_px: 0, duration_ms: 180 },
		]);
		offShow();
		offHide();

		const photo = await camera.capturePhoto({ quality: 90, facing: "back" });
		assert.equal(photo.cancelled, false);
		assert.equal(photo.assets[0].mime_type, "image/jpeg");

		const picked = await camera.pickImage({ allowMultiple: true, limit: 3 });
		assert.equal(picked.assets[0].path, "/sandbox/pick.png");

		const qr = await camera.scanBarcode({ formats: ["qr"] });
		assert.equal(qr.value, "https://vulpi.dev");
		assert.equal(qr.format, "qr");

		const snap = await captureSnapshot({ format: "png", quality: 95 });
		assert.equal(snap.format, "png");
		assert.equal(snap.bytes_len, 12);
		const winSnap = await getCurrentWindow().captureSnapshot({ format: "jpg", quality: 80 });
		assert.equal(winSnap.format, "jpeg");
		const wvSnap = await getCurrentWebview().captureSnapshot({ format: "png" });
		assert.equal(wvSnap.mime_type, "image/png");

		assertIpcCalled(mock, "geolocation.watch_position");
		assertIpcCalled(mock, "geolocation.clear_watch");
		assertIpcCalled(mock, "webview.capture_snapshot");
	} finally {
		uninstall();
	}
});

test("P1 mobile plugins and captureSnapshot fail closed on invalid args and capability denial", async () => {
	const mock = createMockBridge({}, { grantedCapabilities: [] });
	const uninstall = mock.install();
	try {
		await assert.rejects(
			geolocation.getCurrentPosition({ timeoutMs: 0 }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			keyboard.setResizeMode("floating"),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			camera.capturePhoto({ quality: 101 }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			camera.pickImage({ limit: 99 }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assert.rejects(
			captureSnapshot({ format: "bmp" }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
		await assertCapabilityDenied(() => camera.scanBarcode(), "camera.scan_barcode");
		await assertCapabilityDenied(() => captureSnapshot(), "webview.capture_snapshot");
	} finally {
		uninstall();
	}
});

test("push client APIs and event streams work cleanly over MockBridge", async () => {
	assert.equal(apiPush, push);
	assert.equal(sdkPush, push);
	assert.equal(sdkPushSub, push);

	const mock = createMockBridge(
		{
			"push.get_permission_state": () =>
				JSON.stringify({ state: "prompt", granted: false, can_ask_again: true, reason: "" }),
			"push.request_permission": () =>
				JSON.stringify({ state: "granted", granted: true, can_ask_again: false, reason: "" }),
			"push.register": (raw) => {
				const args = JSON.parse(String(raw));
				return JSON.stringify({
					endpoint: "https://ntfy.sh/up_vulpi_js_1",
					token: "up_vulpi_js_1",
					transport: args.transport === "auto" ? "unifiedpush" : args.transport,
					distributor: args.distributor ?? "io.heckel.ntfy",
					p256dh: "",
					auth_secret: "",
					registered_at_ms: 1700000000000,
				});
			},
			"push.get_endpoint": () =>
				JSON.stringify({
					endpoint: "https://ntfy.sh/up_vulpi_js_1",
					token: "up_vulpi_js_1",
					transport: "unifiedpush",
					distributor: "io.heckel.ntfy",
					p256dh: "",
					auth_secret: "",
					registered_at_ms: 1700000000000,
				}),
			"push.deliver_incoming": (raw) => {
				const args = JSON.parse(String(raw));
				return JSON.stringify({
					...args,
					received_at_ms: 1700000001000,
				});
			},
			"push.unregister": () => JSON.stringify({ unregistered: true }),
		},
		{
			grantedCapabilities: [
				"push.get_permission_state",
				"push.request_permission",
				"push.register",
				"push.get_endpoint",
				"push.deliver_incoming",
				"push.unregister",
			],
		},
	);
	const uninstall = mock.install();
	try {
		const perm0 = await push.getPermissionState();
		assert.equal(perm0.state, "prompt");
		const perm1 = await push.requestPermission();
		assert.equal(perm1.granted, true);

		const reg = await push.register({
			transport: "unifiedpush",
			distributor: "io.heckel.ntfy",
			topics: ["alerts"],
		});
		assert.equal(reg.endpoint, "https://ntfy.sh/up_vulpi_js_1");
		assert.equal(reg.transport, "unifiedpush");

		const ep = await push.getEndpoint();
		assert.equal(ep.token, "up_vulpi_js_1");

		const received = [];
		const opened = [];
		const refreshed = [];
		const offRecv = push.onReceived((m) => received.push(m));
		const offOpen = push.onOpened((m) => opened.push(m));
		const offRef = push.onTokenRefreshed((r) => refreshed.push(r));

		await mock.emit(
			"push:received",
			JSON.stringify({
				id: "m-enc-1",
				transport: "unifiedpush",
				encrypted: true,
				envelope: { content_encoding: "aes128gcm", ciphertext: "AAAA" },
				received_at_ms: 1700000002000,
			}),
		);
		await mock.emit(
			"push:opened",
			JSON.stringify({ id: "m-open-2", title: "Hi", body: "Tap", transport: "apns" }),
		);
		await mock.emit(
			"push:token_refreshed",
			JSON.stringify({
				endpoint: "https://ntfy.sh/up_vulpi_js_2",
				token: "up_vulpi_js_2",
				transport: "unifiedpush",
				distributor: "io.heckel.ntfy",
			}),
		);

		assert.equal(received.length, 1);
		assert.equal(received[0].encrypted, true);
		assert.equal(received[0].envelope?.content_encoding, "aes128gcm");
		assert.equal(opened.length, 1);
		assert.equal(opened[0].id, "m-open-2");
		assert.equal(refreshed.length, 1);
		assert.equal(refreshed[0].token, "up_vulpi_js_2");

		offRecv();
		offOpen();
		offRef();

		const delivered = await push.deliverIncoming({
			id: "local-1",
			title: "Test",
			body: "Body",
			transport: "unifiedpush",
		});
		assert.equal(delivered.id, "local-1");
		assert.equal(await push.unregister(), true);

		await assert.rejects(
			push.register({ transport: "bogus" }),
			(e) => e instanceof VulpiError && e.code === "invalid_argument",
		);
	} finally {
		uninstall();
	}
});
