import assert from "node:assert/strict";
import { test } from "node:test";
import {
	biometrics,
	getSafeAreaInsets,
	haptics,
	mobile,
	onBackPressed,
	onDeepLink,
	permissions,
	setStatusBar,
	share,
	VulpiError,
} from "@vulpi-apps/api";
import { biometrics as apiBiometrics } from "@vulpi-apps/api/biometrics";
import { haptics as apiHaptics } from "@vulpi-apps/api/haptics";
import { mobile as apiMobile } from "@vulpi-apps/api/mobile";
import { permissions as apiPermissions } from "@vulpi-apps/api/permissions";
import { share as apiShare } from "@vulpi-apps/api/share";
import { getCurrentWindow } from "@vulpi-apps/api/window";
import { biometrics as pluginBiometrics } from "@vulpi-apps/plugin-biometrics";
import { connectivity } from "@vulpi-apps/plugin-connectivity";
import { haptics as pluginHaptics } from "@vulpi-apps/plugin-haptics";
import { os as pluginOs } from "@vulpi-apps/plugin-os";
import { power } from "@vulpi-apps/plugin-power";
import { canShare, share as pluginShare } from "@vulpi-apps/plugin-share";
import {
	biometrics as sdkBiometrics,
	connectivity as sdkConnectivity,
	haptics as sdkHaptics,
	mobile as sdkMobile,
	permissions as sdkPermissions,
	power as sdkPower,
	share as sdkShare,
} from "@vulpi-apps/sdk";
import { biometrics as sdkBiometricsSub } from "@vulpi-apps/sdk/biometrics";
import { connectivity as sdkConnectivitySub } from "@vulpi-apps/sdk/connectivity";
import { haptics as sdkHapticsSub } from "@vulpi-apps/sdk/haptics";
import { mobile as sdkMobileSub } from "@vulpi-apps/sdk/mobile";
import { permissions as sdkPermissionsSub } from "@vulpi-apps/sdk/permissions";
import { power as sdkPowerSub } from "@vulpi-apps/sdk/power";
import { share as sdkShareSub } from "@vulpi-apps/sdk/share";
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
