#!/usr/bin/env node
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AUTHORIZED_TRACK_C_ADAPTER_SLUGS, RESERVED_CAPABILITY_SLUGS } from "./generate-sbom.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const FORBIDDEN_SCRIPTS = ["preinstall", "install", "postinstall", "prepare"];

function commandExists(cmd) {
	const checkCmd = process.platform === "win32" ? "where" : "which";
	const res = spawnSync(checkCmd, [cmd], { stdio: "ignore" });
	return res.status === 0;
}

function runChecked(cmd, args, opts = {}) {
	return new Promise((resolve, reject) => {
		const isWinBatch =
			process.platform === "win32" &&
			(/\.(cmd|bat)$/i.test(cmd) || ["npm", "pnpm", "yarn"].includes(cmd.toLowerCase()));
		const child = spawn(cmd, args, {
			shell: isWinBatch,
			stdio: ["ignore", "pipe", "pipe"],
			...opts,
		});
		let stdout = "";
		let stderr = "";
		child.stdout?.on("data", (chunk) => {
			stdout += chunk.toString();
		});
		child.stderr?.on("data", (chunk) => {
			stderr += chunk.toString();
		});
		child.once("error", reject);
		child.once("exit", (status) => {
			if (status !== 0) {
				reject(
					new Error(
						`${cmd} ${args.join(" ")} failed (exit ${status}):\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`,
					),
				);
				return;
			}
			resolve({ stdout, stderr, status });
		});
	});
}

function createStubNativeBinary(dir) {
	fs.mkdirSync(dir, { recursive: true });
	const jsImpl = path.join(dir, "vulpi-stub-impl.mjs");
	fs.writeFileSync(
		jsImpl,
		`import fs from "node:fs";
const args = process.argv.slice(2);
if (args[0] === "--version") {
	console.log("vulpi 0.14.0-stub");
	process.exit(0);
}
if (args[0] === "doctor" && args[1] === "--json") {
	console.log(JSON.stringify({ ok: true, stub: true, platform: process.platform, arch: process.arch }));
	process.exit(0);
}
if (args[0] === "--exit-code") {
	process.exit(Number(args[1] ?? "1"));
}
if (args[0] === "--echo-stdin") {
	const data = fs.readFileSync(0, "utf8");
	process.stdout.write("stdin:" + data);
	process.stderr.write("stderr:ok\\n");
	process.exit(0);
}
if (args[0] === "--wait-signal") {
	console.log("READY");
	setInterval(() => {}, 1000);
}
console.log(JSON.stringify({ argv: args }));
`,
	);

	if (process.platform === "win32") {
		const cmdPath = path.join(dir, "vulpi.cmd");
		fs.writeFileSync(cmdPath, `@echo off\r\n"${process.execPath}" "${jsImpl}" %*\r\n`);
		return cmdPath;
	}

	const binPath = path.join(dir, "vulpi");
	fs.writeFileSync(binPath, `#!/usr/bin/env sh\nexec "${process.execPath}" "${jsImpl}" "$@"\n`);
	fs.chmodSync(binPath, 0o755);
	return binPath;
}

function packAllWorkspaces(tarballsDir) {
	fs.mkdirSync(tarballsDir, { recursive: true });
	const packagesDir = path.join(root, "packages");
	const dirs = fs
		.readdirSync(packagesDir, { withFileTypes: true })
		.filter((d) => d.isDirectory())
		.map((d) => d.name)
		.sort();

	const packed = [];
	const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";

	for (const dirName of dirs) {
		const pkgDir = path.join(packagesDir, dirName);
		const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
		if (dirName.startsWith("plugin-")) {
			const slug = dirName.slice("plugin-".length).toLowerCase();
			if (AUTHORIZED_TRACK_C_ADAPTER_SLUGS.has(slug)) {
				assert.deepEqual(
					Object.keys(pkgJson.dependencies ?? {}),
					["@vulpi-apps/api"],
					`Authorized Track C adapter ${dirName} must depend only on @vulpi-apps/api`,
				);
			} else {
				assert.equal(
					RESERVED_CAPABILITY_SLUGS.has(slug),
					false,
					`Forbidden reserved plugin package: ${dirName}`,
				);
			}
		}
		for (const scriptName of FORBIDDEN_SCRIPTS) {
			assert.equal(
				pkgJson.scripts?.[scriptName],
				undefined,
				`${pkgJson.name} must NOT define lifecycle script "${scriptName}"`,
			);
		}

		const out = spawnSync(npmBin, ["pack", "--pack-destination", tarballsDir, "--json"], {
			cwd: pkgDir,
			encoding: "utf8",
			shell: process.platform === "win32",
		});
		if (out.error) throw out.error;
		if (out.status !== 0) {
			throw new Error(`npm pack failed in ${pkgDir}: ${out.stderr}`);
		}
		const info = JSON.parse(out.stdout)[0];
		const tgzPath = path.join(tarballsDir, info.filename);
		const tgzBytes = fs.readFileSync(tgzPath);
		const shasum = crypto.createHash("sha1").update(tgzBytes).digest("hex");
		const integrity = "sha512-" + crypto.createHash("sha512").update(tgzBytes).digest("base64");

		// Validate tarball contents
		const tarList = execFileSync("tar", ["-tzf", tgzPath], { encoding: "utf8" })
			.split(/\r?\n/)
			.filter(Boolean);
		assert.ok(tarList.includes("package/package.json"), `${pkgJson.name} missing package.json in tarball`);
		assert.ok(tarList.includes("package/README.md"), `${pkgJson.name} missing README.md in tarball`);
		assert.ok(tarList.includes("package/LICENSE"), `${pkgJson.name} missing LICENSE in tarball`);

		if (pkgJson.name === "@vulpi-apps/cli") {
			assert.ok(tarList.includes("package/bin/vulpi.js"), "@vulpi-apps/cli missing bin/vulpi.js");
			for (const schemaName of [
				"vulpi.config.schema.json",
				"capabilities.schema.json",
				"updater.schema.json",
				"resource-manifest.schema.json",
			]) {
				assert.ok(
					tarList.includes(`package/schemas/v1/${schemaName}`),
					`@vulpi-apps/cli missing schemas/v1/${schemaName} in tarball`,
				);
			}
			const tarVerbose = execFileSync("tar", ["-tvzf", tgzPath, "package/bin/vulpi.js"], {
				encoding: "utf8",
			});
			if (process.platform !== "win32") {
				assert.match(tarVerbose, /x/, "@vulpi-apps/cli bin/vulpi.js must be executable in tarball");
			}
		} else if (!pkgJson.name.startsWith("@vulpi-apps/cli-")) {
			assert.ok(
				tarList.some((entry) => entry.startsWith("package/dist/") && entry.endsWith(".js")),
				`${pkgJson.name} missing compiled dist/*.js in tarball`,
			);
			assert.ok(
				tarList.some((entry) => entry.startsWith("package/dist/") && entry.endsWith(".d.ts")),
				`${pkgJson.name} missing compiled dist/*.d.ts in tarball`,
			);
		}

		packed.push({
			dirName,
			pkgJson,
			tgzPath,
			filename: info.filename,
			shasum,
			integrity,
		});
	}
	return packed;
}

async function startLocalTarballRegistry(packed) {
	const byName = new Map(packed.map((p) => [p.pkgJson.name, p]));
	const byFile = new Map(packed.map((p) => [p.filename, p]));

	const server = http.createServer((req, res) => {
		const url = new URL(req.url ?? "/", "http://127.0.0.1");
		const pathname = decodeURIComponent(url.pathname);

		if (pathname.startsWith("/tarballs/")) {
			const file = pathname.slice("/tarballs/".length);
			const entry = byFile.get(file);
			if (!entry) {
				res.writeHead(404);
				res.end("Not Found");
				return;
			}
			res.writeHead(200, { "content-type": "application/octet-stream" });
			fs.createReadStream(entry.tgzPath).pipe(res);
			return;
		}

		const pkgName = pathname.replace(/^\/+/, "");
		const entry = byName.get(pkgName);
		if (!entry) {
			res.writeHead(404, { "content-type": "application/json" });
			res.end(JSON.stringify({ error: "Not found" }));
			return;
		}
		const addr = server.address();
		const port = typeof addr === "object" && addr ? addr.port : 80;
		const versionObj = {
			...entry.pkgJson,
			dist: {
				shasum: entry.shasum,
				integrity: entry.integrity,
				tarball: `http://127.0.0.1:${port}/tarballs/${entry.filename}`,
			},
		};
		res.writeHead(200, { "content-type": "application/json" });
		res.end(
			JSON.stringify({
				name: entry.pkgJson.name,
				"dist-tags": { latest: entry.pkgJson.version },
				versions: { [entry.pkgJson.version]: versionObj },
			}),
		);
	});

	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	const addr = server.address();
	return {
		registryUrl: `http://127.0.0.1:${addr.port}`,
		close: () => new Promise((resolve) => server.close(resolve)),
	};
}

function hostCliTargetSlug() {
	if (process.platform === "linux") {
		const report = process.report?.getReport?.();
		const isGlibc = Boolean(report?.header?.glibcVersionRuntime);
		return `${process.platform}-${process.arch}${isGlibc ? "" : "-musl"}`;
	}
	return `${process.platform}-${process.arch}`;
}

async function verifyManagerCleanEnv(manager, registryUrl, packed, tmpRoot, options = {}) {
	const appDir = path.join(tmpRoot, `clean-${manager}`);
	fs.mkdirSync(appDir, { recursive: true });
	const installPackages = packed
		.filter((p) => !p.pkgJson.name.startsWith("@vulpi-apps/cli-"))
		.map((p) => `${p.pkgJson.name}@${p.pkgJson.version}`);

	fs.writeFileSync(
		path.join(appDir, "package.json"),
		JSON.stringify(
			{
				name: `vulpi-clean-env-${manager}`,
				version: "1.0.0",
				private: true,
				type: "module",
			},
			null,
			2,
		) + "\n",
	);

	const env = {
		...process.env,
		npm_config_registry: registryUrl,
		YARN_NPM_REGISTRY_SERVER: registryUrl,
		BUN_CONFIG_REGISTRY: registryUrl,
	};

	if (manager === "npm") {
		await runChecked(
			"npm",
			["install", "--ignore-scripts", "--no-audit", "--no-fund", "--registry", registryUrl, ...installPackages],
			{ cwd: appDir, env },
		);
	} else if (manager === "pnpm") {
		await runChecked(
			"pnpm",
			["add", "--ignore-scripts", "--registry", registryUrl, ...installPackages],
			{ cwd: appDir, env },
		);
	} else if (manager === "yarn") {
		await runChecked(
			"yarn",
			["add", "--ignore-scripts", "--registry", registryUrl, ...installPackages],
			{ cwd: appDir, env },
		);
	} else if (manager === "bun") {
		await runChecked(
			"bun",
			["add", "--ignore-scripts", "--registry", registryUrl, ...installPackages],
			{ cwd: appDir, env },
		);
	} else {
		throw new Error(`Unsupported package manager: ${manager}`);
	}

	// Verify platform-appropriate optional dependency was selected (resolving through npm/pnpm/yarn/bun store layout)
	const hostSlug = hostCliTargetSlug();
	let optPkgDir = null;
	let cliPkgVersion = "";
	if (["linux-x64", "linux-arm64", "linux-x64-musl", "linux-arm64-musl", "darwin-x64", "darwin-arm64", "win32-x64", "win32-arm64"].includes(hostSlug)) {
		const appRequire = createRequire(path.join(appDir, "package.json"));
		const cliPkgJsonPath = appRequire.resolve("@vulpi-apps/cli/package.json");
		cliPkgVersion = String(JSON.parse(fs.readFileSync(cliPkgJsonPath, "utf8")).version ?? "");
		const cliRequire = createRequire(cliPkgJsonPath);
		const optPkgJsonPath = cliRequire.resolve(`@vulpi-apps/cli-${hostSlug}/package.json`);
		assert.ok(
			fs.existsSync(optPkgJsonPath),
			`[${manager}] Expected optionalDependency @vulpi-apps/cli-${hostSlug} to be installed`,
		);
		optPkgDir = path.dirname(optPkgJsonPath);
	}

	// Verify clean ESM imports and runtime SDK + plugin smoke inside isolated appDir
	const smokeScript = path.join(appDir, "smoke.mjs");
	fs.writeFileSync(
		smokeScript,
		`import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { invoke, invokeBinary, createStreamChannel, app, getCurrentWindow, convertFileSrc, paths, grants, clipboard, secureStorage, windowBounds, VulpiError } from "@vulpi-apps/api";
import { getCurrentWindow as getHostWindow, getCurrentWebview } from "@vulpi-apps/window";
import { invoke as sdkInvoke, fs as sdkFs } from "@vulpi-apps/sdk";
import { fs as fsSub } from "@vulpi-apps/sdk/fs";
import { getCurrentWindow as sdkWin } from "@vulpi-apps/sdk/window";
import { opener as sdkOpener } from "@vulpi-apps/sdk/opener";
import { haptics as sdkHaptics } from "@vulpi-apps/sdk/haptics";
import { share as sdkShare } from "@vulpi-apps/sdk/share";
import { biometrics as sdkBiometrics } from "@vulpi-apps/sdk/biometrics";
import { geolocation as sdkGeolocation } from "@vulpi-apps/sdk/geolocation";
import { keyboard as sdkKeyboard } from "@vulpi-apps/sdk/keyboard";
import { camera as sdkCamera } from "@vulpi-apps/sdk/camera";
import { permissions as sdkPermissions } from "@vulpi-apps/sdk/permissions";
import { mobile as sdkMobile } from "@vulpi-apps/sdk/mobile";
import { power as sdkPower } from "@vulpi-apps/sdk/power";
import { connectivity as sdkConnectivity } from "@vulpi-apps/sdk/connectivity";
import { idle as sdkIdle } from "@vulpi-apps/sdk/idle";
import { menu as sdkMenu } from "@vulpi-apps/sdk/menu";
import { dialog as sdkDialog } from "@vulpi-apps/sdk/dialog";
import { notification as sdkNotification } from "@vulpi-apps/sdk/notification";
import { sidecar as sdkSidecar } from "@vulpi-apps/sdk/sidecar";
import { createMockBridge, assertCapabilityDenied } from "@vulpi-apps/test";
import { vulpiVitePlugin } from "@vulpi-apps/vite-plugin";
import { definePlugin } from "@vulpi-apps/plugin-sdk";
import { createAutomationSession, createWebDriverSession } from "@vulpi-apps/automation";
import { fs as pluginFs } from "@vulpi-apps/plugin-fs";
import { storage } from "@vulpi-apps/plugin-storage";
import { http } from "@vulpi-apps/plugin-http";
import { log } from "@vulpi-apps/plugin-log";
import { os as pluginOs } from "@vulpi-apps/plugin-os";
import { i18n } from "@vulpi-apps/plugin-i18n";
import { localhost } from "@vulpi-apps/plugin-localhost";
import { oauth } from "@vulpi-apps/plugin-oauth";
import { power } from "@vulpi-apps/plugin-power";
import { connectivity } from "@vulpi-apps/plugin-connectivity";
import { printing } from "@vulpi-apps/plugin-printing";
import { opener } from "@vulpi-apps/plugin-opener";
import { haptics } from "@vulpi-apps/plugin-haptics";
import { share } from "@vulpi-apps/plugin-share";
import { biometrics } from "@vulpi-apps/plugin-biometrics";
import { geolocation } from "@vulpi-apps/plugin-geolocation";
import { keyboard } from "@vulpi-apps/plugin-keyboard";
import { camera } from "@vulpi-apps/plugin-camera";
import { idle } from "@vulpi-apps/plugin-idle";
import { menu } from "@vulpi-apps/plugin-menu";
import { dialog } from "@vulpi-apps/plugin-dialog";
import { notification } from "@vulpi-apps/plugin-notification";
import { sidecar } from "@vulpi-apps/plugin-sidecar";

assert.equal(sdkFs, fsSub);
assert.equal(sdkOpener, opener);
assert.equal(sdkIdle, idle);
assert.equal(sdkHaptics, haptics);
assert.equal(sdkShare, share);
assert.equal(sdkBiometrics, biometrics);
assert.equal(sdkGeolocation, geolocation);
assert.equal(sdkKeyboard, keyboard);
assert.equal(sdkCamera, camera);
assert.equal(sdkPower, power);
assert.equal(sdkConnectivity, connectivity);
assert.equal(typeof sdkPermissions.check, "function");
assert.equal(typeof sdkMobile.setStatusBar, "function");
assert.equal(sdkMenu, menu);
assert.equal(sdkDialog, dialog);
assert.equal(sdkNotification, notification);
assert.equal(sdkSidecar, sidecar);
assert.equal(typeof sdkWin, "function");
assert.equal(typeof getCurrentWebview, "function");
assert.equal(typeof vulpiVitePlugin, "function");
assert.equal(typeof definePlugin, "function");
assert.equal(typeof createAutomationSession, "function");
assert.equal(typeof createWebDriverSession, "function");
assert.equal(convertFileSrc("/tmp/my song.mp3"), "asset://localhost/tmp/my%20song.mp3");

const smokeReq = createRequire(import.meta.url);
const cliConfigSchema = JSON.parse(
	fs.readFileSync(smokeReq.resolve("@vulpi-apps/cli/schemas/vulpi.config.schema.json"), "utf8"),
);
const cliCapsSchema = JSON.parse(
	fs.readFileSync(smokeReq.resolve("@vulpi-apps/cli/schemas/v1/capabilities.schema.json"), "utf8"),
);
assert.equal(cliConfigSchema.$schema, "https://json-schema.org/draft/2020-12/schema");
assert.equal(cliCapsSchema.$schema, "https://json-schema.org/draft/2020-12/schema");

const mock = createMockBridge({
	"app.info": () => '{"name":"smoke","version":"0.14.2"}',
	"paths.app_data_dir": () => "/home/u/.local/share/smoke",
	"grant.list": () => "[]",
	"window.is_focused": () => "true",
	"clipboard.read_text": () => '{"has_text":true,"text":"clip"}',
	"secure_storage.get": () => '{"found":true,"value":"secret"}',
	"window_bounds.capture": () => '{"x":10,"y":20,"width":800,"height":600,"has_position":true}',
	"fs.read": (p) => "content:" + p,
	"storage.has": () => "true",
	"http.request": () => '{"status_code":200,"headers":{},"body":"ok"}',
	"log.write": (p) => "logged:" + p,
	"os.info": () => '{"os_name":"linux","arch":"x64","hostname":"h","home_dir":"/home/u","temp_dir":"/tmp"}',
	"i18n.locale": () => '{"locale":"en_US","language":"en","region":"US","encoding":"UTF-8","timezone":"UTC"}',
	"localhost.url": (id) => "http://127.0.0.1:8080/" + id,
	"oauth.start_pkce": () => '{"authorization_url":"https://auth.example","redirect_uri":"http://127.0.0.1:9999/cb","state":"s1","code_verifier":"v1"}',
	"power.status": () => '{"on_ac":true,"on_battery":false,"battery_percent":100,"charging":false}',
	"power.info": () => '{"source":"ac","on_battery":false,"has_battery":false,"battery_percent":-1,"thermal":"nominal","platform_supported":true}',
	"connectivity.status": () => '{"online":true,"interfaces":[]}',
	"connectivity.info": () => '{"status":"online","online":true,"has_default_route":true,"interfaces":[],"transport":"wifi"}',
	"permissions.check": () => '{"permission":"camera","state":"prompt","granted":false,"can_ask_again":true,"reason":"os permission state: prompt"}',
	"window.set_status_bar": () => "ok",
	"haptics.impact": () => '{"ok":true}',
	"share.can_share": () => '{"supported":true}',
	"biometrics.is_available": () => '{"available":true,"enrolled":true,"biometry_type":"face_id","reason":""}',
	"printing.print": () => "ok",
	"opener.open_url": () => "ok",
	"idle.user_idle_ms": () => "1250",
	"menu.set": () => "ok",
	"dialog.open": () => '{"cancelled":false,"path":"/tmp/a.mp4","paths":["/tmp/a.mp4"],"granted_ids":["g1"]}',
	"notification.show": () => '{"id":"n1","state":"submitted"}',
	"sidecar.list": () => '{"commands":[],"active_runs":[]}',
	"echo.bin": (envJson) => envJson,
});
const uninstall = mock.install();
try {
	assert.equal((await app.info()).name, "smoke");
	assert.equal(await paths.appDataDir(), "/home/u/.local/share/smoke");
	assert.deepEqual(await grants.list(), []);
	assert.equal(await getHostWindow().isFocused(), true);
	assert.equal((await clipboard.readText()).text, "clip");
	assert.equal((await secureStorage.get("tok")).value, "secret");
	assert.equal((await windowBounds.capture()).width, 800);
	assert.equal(await sdkInvoke("fs.read", "a.txt"), "content:a.txt");
	assert.equal(await pluginFs.read("a.txt"), "content:a.txt");
	assert.equal(await storage.has("k"), true);
	assert.equal((await http.request({ url: "https://example.com" })).status_code, 200);
	assert.equal(await log.info("hi"), "logged:info:hi");
	assert.equal((await pluginOs.info()).os_name, "linux");
	assert.equal((await i18n.locale()).language, "en");
	assert.equal(await localhost.url("s1"), "http://127.0.0.1:8080/s1");
	assert.equal((await oauth.startPkce({ authorizationEndpoint: "https://a", clientId: "c" })).state, "s1");
	assert.equal((await power.status()).on_ac, true);
	assert.equal((await power.info()).source, "ac");
	assert.equal((await connectivity.status()).online, true);
	assert.equal((await connectivity.info()).transport, "wifi");
	assert.equal((await sdkPermissions.check("camera")).state, "prompt");
	await sdkMobile.setStatusBar({ style: "light", background: "#0f172a", overlay: true });
	await haptics.impact("light");
	assert.equal(await share.canShare(), true);
	assert.equal((await biometrics.isAvailable()).biometry_type, "face_id");
	assert.equal(await printing.print(), "ok");
	await opener.openUrl("https://example.com");
	assert.equal(await idle.userIdleMs(), 1250);
	await menu.setAsAppMenu([{ id: "save", label: "Save" }]);
	assert.equal((await dialog.open()).path, "/tmp/a.mp4");
	assert.equal((await notification.show({ title: "Hi", body: "Done" })).state, "submitted");
	assert.deepEqual(await sidecar.list(), { commands: [], active_runs: [] });
	const binRes = await invokeBinary("echo.bin", new Uint8Array([1, 2, 3]), "application/octet-stream");
	assert.ok(String(binRes).includes('"total_bytes":3'));
	await assertCapabilityDenied(() => invoke("window.set_title", "{}"), undefined).catch(async () => {
		await assert.rejects(invoke("unknown.cmd"), (e) => e instanceof VulpiError && e.code === "unknown_command");
	});
	const win = getCurrentWindow("main");
	assert.equal(win.label, "main");
	const ch = createStreamChannel("s1");
	ch.close();
} finally {
	uninstall();
}
`,
	);
	await runChecked(process.execPath, [smokeScript], { cwd: appDir });

	// Verify CLI bin execution from clean-env node_modules/.bin
	const binDir = path.join(appDir, "node_modules", ".bin");
	const binCandidates =
		process.platform === "win32"
			? ["vulpi.cmd", "vulpi.exe", "vulpi", "vulpi.bunx"]
			: ["vulpi"];
	const binPath = binCandidates
		.map((name) => path.join(binDir, name))
		.find((candidate) => fs.existsSync(candidate));
	assert.ok(binPath, `[${manager}] Expected CLI shim in ${binDir} (checked ${binCandidates.join(", ")})`);
	const useWinBatchShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(binPath);

	const isHostStaged = optPkgDir !== null && fs.existsSync(path.join(optPkgDir, "bin", "STAGED.json"));
	if (options.requireRealCli) {
		assert.ok(isHostStaged, `[${manager}] Expected real staged binary in @vulpi-apps/cli-${hostSlug}`);
	}

	if (isHostStaged) {
		const stagedMeta = JSON.parse(fs.readFileSync(path.join(optPkgDir, "bin", "STAGED.json"), "utf8"));
		const expectedVer = String(stagedMeta.releaseTag || cliPkgVersion).replace(/^v/, "");
		const escapedVer = expectedVer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

		// 1a. Execute REAL staged native vulpi binary directly from installed optionalDependency
		const realVer = await runChecked(binPath, ["--version"], {
			cwd: appDir,
			env: { ...process.env, VULPI_CLI_BINARY: "", VULPI_CACHE_DIR: "" },
		});
		assert.match(realVer.stdout, new RegExp(`vulpi ${escapedVer}`));

		const realInfo = await runChecked(binPath, ["info"], {
			cwd: appDir,
			env: { ...process.env, VULPI_CLI_BINARY: "", VULPI_CACHE_DIR: "" },
		});
		assert.match(realInfo.stdout, new RegExp(`version:\\s*${escapedVer}`));

		const realDoctor = spawnSync(binPath, ["doctor", "--json"], {
			cwd: appDir,
			encoding: "utf8",
			shell: useWinBatchShell,
			env: { ...process.env, VULPI_CLI_BINARY: "", VULPI_CACHE_DIR: "" },
		});
		const doctorJson = JSON.parse(realDoctor.stdout);
		assert.equal(doctorJson.command, "doctor");
		assert.ok(Array.isArray(doctorJson.checks));

		const realBadCmd = spawnSync(binPath, ["__nonexistent_subcommand__"], {
			cwd: appDir,
			encoding: "utf8",
			shell: useWinBatchShell,
			env: { ...process.env, VULPI_CLI_BINARY: "", VULPI_CACHE_DIR: "" },
		});
		assert.equal(realBadCmd.status, 2, `[${manager}] Real vulpi invalid command must exit 2`);
		console.log(`[verify-tarballs] ${manager} real native vulpi v${expectedVer} execution PASSED`);
	} else {
		// 1b. Unstaged binary failure diagnostic
		const unstaged = spawnSync(binPath, ["--version"], {
			cwd: appDir,
			encoding: "utf8",
			shell: useWinBatchShell,
			env: { ...process.env, VULPI_CLI_BINARY: "", VULPI_CACHE_DIR: "" },
		});
		assert.notEqual(unstaged.status, 0, `[${manager}] Unstaged wrapper must fail`);
		assert.match(unstaged.stderr, /not.*staged|VULPI_CLI_BINARY/i);
	}

	// 2. Stub binary via VULPI_CLI_BINARY (on win32, verify .cmd/.bat rejection + real .exe override)
	const stubDir = path.join(tmpRoot, `stub-${manager}`);
	const stubBin = createStubNativeBinary(stubDir);
	if (process.platform === "win32") {
		const rejectedBatch = spawnSync(binPath, ["--version"], {
			cwd: appDir,
			encoding: "utf8",
			shell: useWinBatchShell,
			env: { ...process.env, VULPI_CLI_BINARY: stubBin },
		});
		assert.equal(rejectedBatch.status, 1, `[${manager}] win32 .cmd VULPI_CLI_BINARY must be rejected`);
		assert.match(rejectedBatch.stderr, /batch/i);

		if (isHostStaged) {
			const stagedExe = path.join(optPkgDir, "bin", "vulpi.exe");
			const overrideExe = path.join(stubDir, "vulpi-override.exe");
			fs.copyFileSync(stagedExe, overrideExe);
			const verRes = await runChecked(binPath, ["--version"], {
				cwd: appDir,
				env: { ...process.env, VULPI_CLI_BINARY: overrideExe },
			});
			assert.match(verRes.stdout, /vulpi /);

			const cacheDir = path.join(tmpRoot, `cache-${manager}`);
			const cacheTargetDir = path.join(cacheDir, hostSlug);
			fs.mkdirSync(cacheTargetDir, { recursive: true });
			const cachedBin = path.join(cacheTargetDir, "vulpi.exe");
			fs.copyFileSync(stagedExe, cachedBin);
			const cacheRes = await runChecked(binPath, ["--version"], {
				cwd: appDir,
				env: { ...process.env, VULPI_CLI_BINARY: "", VULPI_CACHE_DIR: cacheDir },
			});
			assert.match(cacheRes.stdout, /vulpi /);

			// 4. Windows PowerShell shim check when available
			const ps1Path = path.join(appDir, "node_modules", ".bin", "vulpi.ps1");
			if (fs.existsSync(ps1Path) && commandExists("pwsh")) {
				const psRes = await runChecked("pwsh", ["-NoProfile", "-File", ps1Path, "--version"], {
					cwd: appDir,
					env: { ...process.env, VULPI_CLI_BINARY: overrideExe },
				});
				assert.match(psRes.stdout, /vulpi /);
			}
		}
	} else {
		const verRes = await runChecked(binPath, ["--version"], {
			cwd: appDir,
			env: { ...process.env, VULPI_CLI_BINARY: stubBin },
		});
		assert.match(verRes.stdout, /vulpi 0\.14\.0-stub/);

		const docRes = await runChecked(binPath, ["doctor", "--json"], {
			cwd: appDir,
			env: { ...process.env, VULPI_CLI_BINARY: stubBin },
		});
		assert.equal(JSON.parse(docRes.stdout).ok, true);

		const exit42 = spawnSync(binPath, ["--exit-code", "42"], {
			cwd: appDir,
			encoding: "utf8",
			shell: useWinBatchShell,
			env: { ...process.env, VULPI_CLI_BINARY: stubBin },
		});
		assert.equal(exit42.status, 42, `[${manager}] Exit code 42 must propagate`);

		const echoIo = spawnSync(binPath, ["--echo-stdin"], {
			cwd: appDir,
			input: "hello-vulpi",
			encoding: "utf8",
			shell: useWinBatchShell,
			env: { ...process.env, VULPI_CLI_BINARY: stubBin },
		});
		assert.equal(echoIo.status, 0);
		assert.equal(echoIo.stdout, "stdin:hello-vulpi");
		assert.match(echoIo.stderr, /stderr:ok/);

		// 3. Offline cache VULPI_CACHE_DIR check
		const cacheDir = path.join(tmpRoot, `cache-${manager}`);
		const cacheTargetDir = path.join(cacheDir, hostSlug);
		fs.mkdirSync(cacheTargetDir, { recursive: true });
		const cachedBin = path.join(cacheTargetDir, "vulpi");
		fs.copyFileSync(stubBin, cachedBin);
		fs.chmodSync(cachedBin, 0o755);
		const cacheRes = await runChecked(binPath, ["--version"], {
			cwd: appDir,
			env: { ...process.env, VULPI_CLI_BINARY: "", VULPI_CACHE_DIR: cacheDir },
		});
		assert.match(cacheRes.stdout, /vulpi 0\.14\.0-stub/);
	}

	// 5. Unix signal forwarding check (SIGTERM -> 128 + 15 = 143, SIGINT -> 128 + 2 = 130)
	if (process.platform !== "win32") {
		for (const sig of ["SIGTERM", "SIGINT"]) {
			const child = spawn(binPath, ["--wait-signal"], {
				cwd: appDir,
				env: { ...process.env, VULPI_CLI_BINARY: stubBin },
				stdio: ["ignore", "pipe", "pipe"],
			});
			await new Promise((resolve, reject) => {
				let buf = "";
				const timer = setTimeout(() => reject(new Error("Timed out waiting for stub READY")), 5000);
				child.stdout.on("data", (chunk) => {
					buf += chunk.toString();
					if (buf.includes("READY")) {
						clearTimeout(timer);
						resolve();
					}
				});
			});
			child.kill(sig);
			const exitCode = await new Promise((resolve, reject) => {
				const t = setTimeout(() => {
					child.kill("SIGKILL");
					reject(new Error(`Timed out waiting for wrapper to exit after ${sig}`));
				}, 5000);
				child.once("exit", (code) => {
					clearTimeout(t);
					resolve(code);
				});
			});
			assert.equal(exitCode, 128 + (os.constants.signals[sig] ?? (sig === "SIGINT" ? 2 : 15)));
		}
	}

	console.log(`[verify-tarballs] ${manager} (--ignore-scripts) clean-env checks PASSED`);
}

async function verifyMissingOptionalDep(registryUrl, tmpRoot, cliSpec = "@vulpi-apps/cli") {
	const dir = path.join(tmpRoot, "no-optional");
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, "package.json"), '{"name":"no-opt","version":"1.0.0","private":true}\n');
	await runChecked(
		"npm",
		["install", "--ignore-scripts", "--no-optional", "--no-audit", "--no-fund", "--registry", registryUrl, cliSpec],
		{ cwd: dir },
	);
	const binPath = path.join(dir, "node_modules", ".bin", process.platform === "win32" ? "vulpi.cmd" : "vulpi");
	const res = spawnSync(binPath, ["--version"], {
		cwd: dir,
		encoding: "utf8",
		shell: process.platform === "win32",
		env: { ...process.env, VULPI_CLI_BINARY: "", VULPI_CACHE_DIR: "" },
	});
	assert.notEqual(res.status, 0);
	assert.match(res.stderr, /Missing native CLI package|no-optional/i);
	console.log("[verify-tarballs] --no-optional diagnostic check PASSED");
}

async function main() {
	const args = process.argv.slice(2);
	let managersArg = null;
	let requireAll = false;
	let requireRealCli = false;
	for (let i = 0; i < args.length; i += 1) {
		if (args[i] === "--managers") managersArg = args[++i];
		else if (args[i] === "--require-all") requireAll = true;
		else if (args[i] === "--require-real-cli") requireRealCli = true;
	}

	const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vulpi-tarball-verify-"));
	const tarballsDir = path.join(tmpRoot, "tarballs");
	let registry = null;
	try {
		const packed = packAllWorkspaces(tarballsDir);
		console.log(`[verify-tarballs] Packed & validated ${packed.length} packages.`);
		registry = await startLocalTarballRegistry(packed);

		const requested = managersArg
			? managersArg.split(",").map((s) => s.trim()).filter(Boolean)
			: ["npm", "pnpm", "yarn", "bun"];

		const tested = [];
		for (const mgr of requested) {
			if (!commandExists(mgr)) {
				if (requireAll) {
					throw new Error(`Required package manager "${mgr}" is not installed`);
				}
				console.log(`[verify-tarballs] Skipping unavailable package manager: ${mgr}`);
				continue;
			}
			await verifyManagerCleanEnv(mgr, registry.registryUrl, packed, tmpRoot, { requireRealCli });
			tested.push(mgr);
		}
		assert.ok(tested.length > 0, "At least one package manager must be tested");

		const cliPkg = packed.find((p) => p.pkgJson.name === "@vulpi-apps/cli");
		await verifyMissingOptionalDep(registry.registryUrl, tmpRoot, `@vulpi-apps/cli@${cliPkg.pkgJson.version}`);
		console.log(`[verify-tarballs] ALL CHECKS PASSED (managers: ${tested.join(", ")})`);
	} finally {
		if (registry) await registry.close();
		fs.rmSync(tmpRoot, { recursive: true, force: true });
	}
}

await main();
