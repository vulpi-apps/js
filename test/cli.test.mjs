import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
	buildCliEnv,
	CLI_VERSION,
	CliResolutionError,
	detectLibc,
	isMobileBundleFormat,
	isMobileTarget,
	resolveBinaryPath,
	resolveTargetSpec,
	runCli,
	signalExitCode,
	VULPI_BUILD_TARGETS,
	VULPI_BUNDLE_FORMATS,
	VULPI_MOBILE_BUNDLE_FORMATS,
	VULPI_MOBILE_TARGETS,
} from "@vulpi-apps/cli";
import { bumpWorkspaceVersion, normalizeVersion } from "../scripts/bump-version.mjs";
import { parseSha256Sums, resolveReleaseTag, stageBinary } from "../scripts/stage-cli-binaries.mjs";
import { SCHEMA_NAMES, syncSchemasFrom, validateBundledSchemas } from "../scripts/sync-schemas.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

test("@vulpi-apps/cli and platform packages have zero lifecycle install scripts", () => {
	const pkgDirs = fs
		.readdirSync(path.join(ROOT, "packages"), { withFileTypes: true })
		.filter((d) => d.isDirectory() && (d.name === "cli" || d.name.startsWith("cli-")))
		.map((d) => d.name);

	assert.equal(pkgDirs.length, 9);
	for (const dirName of pkgDirs) {
		const pkg = JSON.parse(
			fs.readFileSync(path.join(ROOT, "packages", dirName, "package.json"), "utf8"),
		);
		for (const forbidden of ["preinstall", "install", "postinstall", "prepare"]) {
			assert.equal(pkg.scripts?.[forbidden], undefined, `${pkg.name} must not define ${forbidden}`);
		}
	}
});

test("@vulpi-apps/cli optionalDependencies pin the 8 verified targets to workspace version", () => {
	const cliPkg = JSON.parse(
		fs.readFileSync(path.join(ROOT, "packages", "cli", "package.json"), "utf8"),
	);
	assert.equal(CLI_VERSION, cliPkg.version);
	const launcherSrc = fs.readFileSync(
		path.join(ROOT, "packages", "cli", "src", "launcher.js"),
		"utf8",
	);
	assert.equal(
		/CLI_VERSION\s*=\s*["']\d+\.\d+\.\d+["']/.test(launcherSrc),
		false,
		"launcher.js must read CLI_VERSION dynamically from package.json",
	);
	assert.deepEqual(cliPkg.optionalDependencies, {
		"@vulpi-apps/cli-linux-x64": CLI_VERSION,
		"@vulpi-apps/cli-linux-arm64": CLI_VERSION,
		"@vulpi-apps/cli-linux-x64-musl": CLI_VERSION,
		"@vulpi-apps/cli-linux-arm64-musl": CLI_VERSION,
		"@vulpi-apps/cli-darwin-x64": CLI_VERSION,
		"@vulpi-apps/cli-darwin-arm64": CLI_VERSION,
		"@vulpi-apps/cli-win32-x64": CLI_VERSION,
		"@vulpi-apps/cli-win32-arm64": CLI_VERSION,
	});
});

test("detectLibc handles non-linux, env overrides, report header, /lib/ld-musl, os-release, and ldd", () => {
	assert.equal(detectLibc({ platform: "darwin" }), null);
	assert.equal(detectLibc({ platform: "win32" }), null);
	assert.equal(detectLibc({ platform: "linux", env: { VULPI_LIBC: "musl" } }), "musl");
	assert.equal(detectLibc({ platform: "linux", env: { VULPI_LIBC: "glibc" } }), "glibc");

	assert.equal(
		detectLibc({
			platform: "linux",
			env: {},
			getReport: () => ({ header: { glibcVersionRuntime: "2.39" } }),
		}),
		"glibc",
	);

	assert.equal(
		detectLibc({
			platform: "linux",
			env: {},
			getReport: () => ({ header: {} }),
			fs: {
				readdirSync: () => ["ld-musl-x86_64.so.1"],
				readFileSync: () => "",
			},
		}),
		"musl",
	);

	assert.equal(
		detectLibc({
			platform: "linux",
			env: {},
			getReport: () => ({ header: {} }),
			fs: {
				readdirSync: () => [],
				readFileSync: () => "NAME=Alpine Linux\nID=alpine\n",
			},
		}),
		"musl",
	);

	assert.equal(
		detectLibc({
			platform: "linux",
			env: {},
			getReport: () => ({ header: {} }),
			fs: {
				readdirSync: () => {
					throw new Error("no /lib");
				},
				readFileSync: () => {
					throw new Error("no /etc/os-release");
				},
			},
			spawnSyncFn: () => ({ stdout: "", stderr: "musl libc (x86_64)\nVersion 1.2.5\n" }),
		}),
		"musl",
	);
});

test("resolveTargetSpec maps all 8 supported platforms and rejects unsupported ones", () => {
	assert.equal(
		resolveTargetSpec({ platform: "linux", arch: "x64", libc: "glibc" }).packageName,
		"@vulpi-apps/cli-linux-x64",
	);
	assert.equal(
		resolveTargetSpec({ platform: "linux", arch: "arm64", libc: "glibc" }).packageName,
		"@vulpi-apps/cli-linux-arm64",
	);
	assert.equal(
		resolveTargetSpec({ platform: "linux", arch: "x64", libc: "musl" }).packageName,
		"@vulpi-apps/cli-linux-x64-musl",
	);
	assert.equal(
		resolveTargetSpec({ platform: "linux", arch: "arm64", libc: "musl" }).packageName,
		"@vulpi-apps/cli-linux-arm64-musl",
	);
	assert.equal(
		resolveTargetSpec({ platform: "darwin", arch: "x64", libc: null }).packageName,
		"@vulpi-apps/cli-darwin-x64",
	);
	assert.equal(
		resolveTargetSpec({ platform: "darwin", arch: "arm64", libc: null }).packageName,
		"@vulpi-apps/cli-darwin-arm64",
	);
	assert.equal(
		resolveTargetSpec({ platform: "win32", arch: "x64", libc: null }).packageName,
		"@vulpi-apps/cli-win32-x64",
	);
	assert.equal(
		resolveTargetSpec({ platform: "win32", arch: "arm64", libc: null }).packageName,
		"@vulpi-apps/cli-win32-arm64",
	);

	assert.throws(
		() => resolveTargetSpec({ platform: "freebsd", arch: "x64", libc: null }),
		(err) => err instanceof CliResolutionError && err.code === "UNSUPPORTED_PLATFORM",
	);
});

test("resolveBinaryPath supports VULPI_CLI_BINARY, VULPI_CACHE_DIR, and actionable missing/unstaged errors", () => {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulpi-cli-test-"));
	try {
		const fakeBin = path.join(tmpDir, "vulpi-custom");
		fs.writeFileSync(fakeBin, "#!/bin/sh\necho ok\n");

		const fromEnv = resolveBinaryPath({ env: { VULPI_CLI_BINARY: fakeBin } });
		assert.equal(fromEnv.source, "env");
		assert.equal(fromEnv.binaryPath, fakeBin);

		assert.throws(
			() => resolveBinaryPath({ env: { VULPI_CLI_BINARY: path.join(tmpDir, "missing") } }),
			(err) => err instanceof CliResolutionError && err.code === "BINARY_NOT_FOUND",
		);

		const cacheDir = path.join(tmpDir, "cache");
		const cachedPath = path.join(cacheDir, "cli", CLI_VERSION, "linux-x64", "vulpi");
		fs.mkdirSync(path.dirname(cachedPath), { recursive: true });
		fs.writeFileSync(cachedPath, "cached-bin");

		const fromCache = resolveBinaryPath({
			platform: "linux",
			arch: "x64",
			libc: "glibc",
			env: { VULPI_CACHE_DIR: cacheDir },
		});
		assert.equal(fromCache.source, "cache");
		assert.equal(fromCache.binaryPath, cachedPath);

		assert.throws(
			() =>
				resolveBinaryPath({
					platform: "linux",
					arch: "x64",
					libc: "glibc",
					env: {},
					requireFn: {
						resolve() {
							const err = new Error("Cannot find module");
							err.code = "MODULE_NOT_FOUND";
							throw err;
						},
					},
				}),
			(err) =>
				err instanceof CliResolutionError &&
				err.code === "MISSING_OPTIONAL_DEPENDENCY" &&
				err.message.includes("--no-optional") &&
				err.message.includes("VULPI_CLI_BINARY"),
		);

		const stagedPkgDir = path.join(tmpDir, "pkg-staged");
		fs.mkdirSync(path.join(stagedPkgDir, "bin"), { recursive: true });
		fs.writeFileSync(path.join(stagedPkgDir, "package.json"), "{}");
		fs.writeFileSync(path.join(stagedPkgDir, "bin", "PLACEHOLDER.json"), "{}");
		assert.throws(
			() =>
				resolveBinaryPath({
					platform: "linux",
					arch: "x64",
					libc: "glibc",
					env: {},
					requireFn: {
						resolve: () => path.join(stagedPkgDir, "package.json"),
					},
				}),
			(err) => err instanceof CliResolutionError && err.code === "BINARY_NOT_STAGED",
		);

		const nativeBin = path.join(stagedPkgDir, "bin", "vulpi");
		fs.writeFileSync(nativeBin, "native");
		const fromPkg = resolveBinaryPath({
			platform: "linux",
			arch: "x64",
			libc: "glibc",
			env: {},
			requireFn: {
				resolve: () => path.join(stagedPkgDir, "package.json"),
			},
		});
		assert.equal(fromPkg.source, "package");
		assert.equal(fromPkg.binaryPath, nativeBin);
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});

test("runCli forwards exit codes, signals on Unix (128+sig), and graceful termination on win32", async () => {
	assert.equal(signalExitCode("SIGHUP"), 129);
	assert.equal(signalExitCode("SIGINT"), 130);
	assert.equal(signalExitCode("SIGTERM"), 143);

	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulpi-runcli-"));
	try {
		const fakeBin = path.join(tmpDir, "vulpi");
		fs.writeFileSync(fakeBin, "stub");

		// Simulate Unix signal forwarding + exit 128 + SIGTERM
		{
			const proc = new EventEmitter();
			const child = new EventEmitter();
			const killedWith = [];
			child.kill = (sig) => {
				killedWith.push(sig);
				queueMicrotask(() => child.emit("exit", null, sig));
				return true;
			};

			const runPromise = runCli(["dev"], {
				platform: "linux",
				env: { VULPI_CLI_BINARY: fakeBin },
				proc,
				spawnFn: () => child,
			});
			proc.emit("SIGTERM");
			const code = await runPromise;
			assert.deepEqual(killedWith, ["SIGTERM"]);
			assert.equal(code, 128 + (os.constants.signals.SIGTERM ?? 15));
		}

		// Simulate win32 graceful termination + code ?? 1 propagation
		{
			const proc = new EventEmitter();
			const child = new EventEmitter();
			let killCalls = 0;
			let capturedSpawnOpts = null;
			child.kill = () => {
				killCalls += 1;
				queueMicrotask(() => child.emit("exit", 0, null));
				return true;
			};

			const runPromise = runCli(["--version"], {
				platform: "win32",
				env: { VULPI_CLI_BINARY: fakeBin },
				proc,
				spawnFn: (_bin, _args, opts) => {
					capturedSpawnOpts = opts;
					return child;
				},
			});
			proc.emit("SIGINT");
			const code = await runPromise;
			assert.equal(killCalls, 1);
			assert.equal(code, 0);
			assert.equal(capturedSpawnOpts?.shell, undefined);
		}

		// Reject win32 .cmd/.bat VULPI_CLI_BINARY overrides to prevent cmd.exe shell injection (M-6)
		for (const ext of ["cmd", "bat", "CMD", "BAT"]) {
			const batchBin = path.join(tmpDir, `vulpi.${ext}`);
			fs.writeFileSync(batchBin, "@echo off\r\n");
			assert.throws(
				() =>
					resolveBinaryPath({
						platform: "win32",
						env: { VULPI_CLI_BINARY: batchBin },
					}),
				(err) =>
					err instanceof CliResolutionError &&
					err.code === "BINARY_NOT_FOUND" &&
					err.message.includes("batch"),
			);
			let spawnCalled = false;
			let errOut = "";
			const code = await runCli(["--version"], {
				platform: "win32",
				env: { VULPI_CLI_BINARY: batchBin },
				stderr: {
					write(chunk) {
						errOut += String(chunk);
						return true;
					},
				},
				spawnFn: () => {
					spawnCalled = true;
					return new EventEmitter();
				},
			});
			assert.equal(code, 1);
			assert.equal(spawnCalled, false);
			assert.match(errOut, /batch/i);
		}

		// Simulate null exit code on win32 -> falls back to 1
		{
			const proc = new EventEmitter();
			const child = new EventEmitter();
			child.kill = () => true;
			const runPromise = runCli(["build"], {
				platform: "win32",
				env: { VULPI_CLI_BINARY: fakeBin },
				proc,
				spawnFn: () => child,
			});
			queueMicrotask(() => child.emit("exit", null, "SIGTERM"));
			assert.equal(await runPromise, 1);
		}
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});

test("stage-cli-binaries validates ELF/Mach-O/PE magic headers and stages cleanly", () => {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulpi-stage-test-"));
	try {
		const packagesRoot = path.join(tmpDir, "packages");
		fs.mkdirSync(path.join(packagesRoot, "cli-linux-x64", "bin"), { recursive: true });
		fs.writeFileSync(path.join(packagesRoot, "cli-linux-x64", "bin", "PLACEHOLDER.json"), "{}");

		const badBin = path.join(tmpDir, "not-elf");
		fs.writeFileSync(badBin, "NOT_ELF_DATA");
		assert.throws(() => stageBinary("linux-x64", badBin, { packagesRoot }), /ELF magic/);

		const elfBin = path.join(tmpDir, "vulpi-elf");
		fs.writeFileSync(elfBin, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]));
		const res = stageBinary("linux-x64", elfBin, { packagesRoot });
		assert.equal(fs.existsSync(res.destPath), true);
		assert.equal(
			fs.existsSync(path.join(packagesRoot, "cli-linux-x64", "bin", "PLACEHOLDER.json")),
			false,
		);
		assert.equal(
			fs.existsSync(path.join(packagesRoot, "cli-linux-x64", "bin", "STAGED.json")),
			true,
		);

		const sums = parseSha256Sums(
			"c790f553fbf1047fdbd512208922bfaf3a6394f3d4d82e62db2dae731b7d55b6  vulpi-cli-v0.14.0-linux-x86_64.tar.gz\n",
		);
		assert.equal(
			sums.get("vulpi-cli-v0.14.0-linux-x86_64.tar.gz"),
			"c790f553fbf1047fdbd512208922bfaf3a6394f3d4d82e62db2dae731b7d55b6",
		);
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});

test("@vulpi-apps/cli bundles and exports all 4 Draft 2020-12 JSON Schemas", async () => {
	const validated = validateBundledSchemas();
	assert.equal(validated.length, 4);

	const rootRequire = createRequire(import.meta.url);
	for (const name of SCHEMA_NAMES) {
		const resolvedV1 = rootRequire.resolve(`@vulpi-apps/cli/schemas/v1/${name}`);
		const resolvedAlias = rootRequire.resolve(`@vulpi-apps/cli/schemas/${name}`);
		assert.equal(fs.realpathSync(resolvedV1), fs.realpathSync(resolvedAlias));
		const parsed = JSON.parse(fs.readFileSync(resolvedV1, "utf8"));
		assert.equal(parsed.$schema, "https://json-schema.org/draft/2020-12/schema");
		assert.equal(parsed.$id, `https://vulpi-apps.github.io/schemas/v1/${name}`);
	}

	const siblingVulpi = path.resolve(import.meta.dirname, "..", "..", "vulpi");
	if (fs.existsSync(path.join(siblingVulpi, "schemas", "v1", "vulpi.config.schema.json"))) {
		const matched = syncSchemasFrom(siblingVulpi, { checkOnly: true });
		assert.equal(matched.length, 4);
	}
});

test("bump-version.mjs enforces alignment and atomically bumps manifests + lockfile", () => {
	const checkLive = bumpWorkspaceVersion(null, { rootDir: ROOT, checkOnly: true });
	assert.equal(checkLive.packagesCount, 50);
	assert.equal(checkLive.changedFiles.length, 0);
	assert.equal(normalizeVersion("v1.2.3-rc.1"), "1.2.3-rc.1");
	assert.throws(() => normalizeVersion("not-a-semver"), /Invalid SemVer/);

	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulpi-bump-test-"));
	try {
		fs.mkdirSync(path.join(tmpDir, "packages", "api"), { recursive: true });
		fs.mkdirSync(path.join(tmpDir, "packages", "cli"), { recursive: true });
		fs.mkdirSync(path.join(tmpDir, "packages", "sdk"), { recursive: true });
		fs.writeFileSync(
			path.join(tmpDir, "package.json"),
			JSON.stringify({ name: "@vulpi-apps/js-monorepo", version: "1.0.0", private: true }, null, 2) + "\n",
		);
		fs.writeFileSync(
			path.join(tmpDir, "packages", "api", "package.json"),
			JSON.stringify({ name: "@vulpi-apps/api", version: "1.0.0" }, null, 2) + "\n",
		);
		fs.writeFileSync(
			path.join(tmpDir, "packages", "cli", "package.json"),
			JSON.stringify(
				{
					name: "@vulpi-apps/cli",
					version: "1.0.0",
					optionalDependencies: { "@vulpi-apps/cli-linux-x64": "1.0.0" },
				},
				null,
				2,
			) + "\n",
		);
		fs.writeFileSync(
			path.join(tmpDir, "packages", "sdk", "package.json"),
			JSON.stringify(
				{
					name: "@vulpi-apps/sdk",
					version: "1.0.0",
					dependencies: { "@vulpi-apps/api": "1.0.0" },
				},
				null,
				2,
			) + "\n",
		);
		fs.writeFileSync(
			path.join(tmpDir, "package-lock.json"),
			JSON.stringify(
				{
					name: "@vulpi-apps/js-monorepo",
					version: "1.0.0",
					packages: {
						"": { version: "1.0.0" },
						"packages/api": { version: "1.0.0" },
						"packages/cli": { version: "1.0.0", optionalDependencies: { "@vulpi-apps/cli-linux-x64": "1.0.0" } },
						"packages/sdk": { version: "1.0.0", dependencies: { "@vulpi-apps/api": "1.0.0" } },
					},
				},
				null,
				2,
			) + "\n",
		);

		const dry = bumpWorkspaceVersion("1.1.0", { rootDir: tmpDir, dryRun: true });
		assert.equal(dry.changedFiles.length, 5);
		assert.equal(JSON.parse(fs.readFileSync(path.join(tmpDir, "package.json"), "utf8")).version, "1.0.0");

		const applied = bumpWorkspaceVersion("v1.1.0", { rootDir: tmpDir });
		assert.equal(applied.version, "1.1.0");
		assert.equal(applied.changedFiles.length, 5);

		const aligned = bumpWorkspaceVersion(null, { rootDir: tmpDir, checkOnly: true });
		assert.equal(aligned.version, "1.1.0");
		assert.equal(
			JSON.parse(fs.readFileSync(path.join(tmpDir, "packages", "cli", "package.json"), "utf8"))
				.optionalDependencies["@vulpi-apps/cli-linux-x64"],
			"1.1.0",
		);
		assert.equal(
			JSON.parse(fs.readFileSync(path.join(tmpDir, "packages", "sdk", "package.json"), "utf8"))
				.dependencies["@vulpi-apps/api"],
			"1.1.0",
		);
		assert.equal(
			JSON.parse(fs.readFileSync(path.join(tmpDir, "package-lock.json"), "utf8"))
				.packages["packages/sdk"].dependencies["@vulpi-apps/api"],
			"1.1.0",
		);

		assert.throws(
			() => bumpWorkspaceVersion("1.1.1", { rootDir: tmpDir, checkOnly: true }),
			/Version alignment check failed/,
		);
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});

test("resolveReleaseTag handles exact tags, latest, and auto fallback without hardcoded versions", async () => {
	assert.equal(await resolveReleaseTag("v1.2.3"), "v1.2.3");

	const latestSeen = [];
	const latest = await resolveReleaseTag("latest", {
		repo: "vulpi-apps/vulpi",
		fetchImpl: async (url) => {
			latestSeen.push(String(url));
			return new Response(JSON.stringify({ tag_name: "v9.9.9" }), { status: 200 });
		},
	});
	assert.equal(latest, "v9.9.9");
	assert.equal(latestSeen[0], "https://api.github.com/repos/vulpi-apps/vulpi/releases/latest");

	const autoExact = await resolveReleaseTag("auto", {
		repo: "vulpi-apps/vulpi",
		preferredTag: "v1.0.1",
		cliVersion: "1.0.0",
		fetchImpl: async (url) => {
			const u = String(url);
			if (u.endsWith("/releases/tags/v1.0.1")) return new Response("{}", { status: 404 });
			if (u.endsWith("/releases/tags/v1.0.0")) return new Response("{}", { status: 200 });
			throw new Error(`Unexpected URL ${u}`);
		},
	});
	assert.equal(autoExact, "v1.0.0");

	const autoFallback = await resolveReleaseTag("auto", {
		repo: "vulpi-apps/vulpi",
		preferredTag: "v1.0.1",
		cliVersion: "1.0.1",
		fetchImpl: async (url) => {
			const u = String(url);
			if (u.includes("/releases/tags/")) return new Response("{}", { status: 404 });
			if (u.endsWith("/releases/latest")) return new Response(JSON.stringify({ tag_name: "v1.0.0" }), { status: 200 });
			throw new Error(`Unexpected URL ${u}`);
		},
	});
	assert.equal(autoFallback, "v1.0.0");
});

test("@vulpi-apps/cli exports mobile targets/formats and synced mobile config schema", () => {
	assert.deepEqual(VULPI_MOBILE_TARGETS, ["android", "ios", "ios-sim"]);
	assert.deepEqual(VULPI_BUILD_TARGETS, [
		"linux",
		"macos",
		"windows",
		"linux-x86_64",
		"linux-arm64",
		"darwin-x86_64",
		"darwin-arm64",
		"macos-universal",
		"darwin-universal",
		"universal-apple-darwin",
		"windows-x86_64",
		"windows-arm64",
		"android",
		"ios",
		"ios-sim",
	]);
	assert.deepEqual(VULPI_MOBILE_BUNDLE_FORMATS, ["apk", "aab", "ios-app", "ipa"]);
	for (const fmt of VULPI_MOBILE_BUNDLE_FORMATS) {
		assert.ok(VULPI_BUNDLE_FORMATS.includes(fmt), `Missing format ${fmt}`);
		assert.equal(isMobileBundleFormat(fmt), true);
	}
	assert.equal(isMobileBundleFormat("deb"), false);
	assert.equal(isMobileTarget("android"), true);
	assert.equal(isMobileTarget("ios"), true);
	assert.equal(isMobileTarget("ios-sim"), true);
	assert.equal(isMobileTarget("linux"), false);

	const rootRequire = createRequire(import.meta.url);
	const configSchemaPath = rootRequire.resolve("@vulpi-apps/cli/schemas/v1/vulpi.config.schema.json");
	const configSchema = JSON.parse(fs.readFileSync(configSchemaPath, "utf8"));
	assert.deepEqual(
		configSchema.properties.build.properties.target.enum,
		[
			"linux",
			"macos",
			"windows",
			"linux-x86_64",
			"linux-arm64",
			"darwin-x86_64",
			"darwin-arm64",
			"macos-universal",
			"darwin-universal",
			"universal-apple-darwin",
			"windows-x86_64",
			"windows-arm64",
			"android",
			"ios",
			"ios-sim",
		],
	);
	const bundleFormats = configSchema.$defs.bundleConfig.properties.formats.items.enum;
	for (const fmt of ["apk", "aab", "ios-app", "ipa"]) {
		assert.ok(bundleFormats.includes(fmt), `Schema bundleConfig.formats missing ${fmt}`);
	}
	const resourceOs = configSchema.$defs.resourceEntry.properties.os.items.enum;
	assert.ok(resourceOs.includes("android"));
	assert.ok(resourceOs.includes("ios"));
	assert.deepEqual(
		configSchema.properties.mobile.properties.android.properties.abis.items.enum,
		["arm64-v8a", "armeabi-v7a", "x86_64", "x86"],
	);
	assert.equal(configSchema.properties.mobile.properties.android.properties.permissions.type, "array");
	assert.ok(Array.isArray(configSchema.$defs.bundleConfig.properties.resource_dirs.oneOf));
});

test("@vulpi-apps/cli passthrough preserves mobile dev, bundle, and doctor flags", async () => {
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulpi-cli-mobile-"));
	try {
		const fakeBin = path.join(tmpDir, "vulpi");
		fs.writeFileSync(fakeBin, "stub");
		const invocations = [
			["dev", "--target", "android", "--json"],
			["dev", "--target", "ios-sim"],
			["bundle", "--format", "apk"],
			["bundle", "--format", "ipa"],
			["doctor", "--target", "android", "--json"],
			["doctor", "--target", "ios", "--json"],
		];
		for (const argv of invocations) {
			let capturedArgs = null;
			const proc = new EventEmitter();
			const child = new EventEmitter();
			const exitPromise = runCli(argv, {
				platform: "linux",
				env: { VULPI_CLI_BINARY: fakeBin },
				proc,
				spawnFn: (_bin, args) => {
					capturedArgs = args;
					queueMicrotask(() => child.emit("exit", 0, null));
					return child;
				},
			});
			const code = await exitPromise;
			assert.equal(code, 0);
			assert.deepEqual(capturedArgs, argv);
		}
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});

test("PRE-1: runCli and buildCliEnv preserve inherited environment and forward devUrl / beforeDevCommand", async () => {
	const prevTestVar = process.env.VULPI_TEST_INHERIT_ENV;
	process.env.VULPI_TEST_INHERIT_ENV = "inherited-ok";
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulpi-cli-env-"));
	try {
		const fakeBin = path.join(tmpDir, "vulpi");
		fs.writeFileSync(fakeBin, "stub");

		const merged = buildCliEnv({
			env: { CUSTOM_FLAG: "1" },
			devUrl: "http://127.0.0.1:5173",
			beforeDevCommand: "npm run dev",
		});
		assert.equal(merged.VULPI_TEST_INHERIT_ENV, "inherited-ok");
		assert.equal(merged.CUSTOM_FLAG, "1");
		assert.equal(merged.VULPI_DEV_URL, "http://127.0.0.1:5173");
		assert.equal(merged.VULPI_BEFORE_DEV_COMMAND, "npm run dev");

		const isolated = buildCliEnv({
			inheritEnv: false,
			env: { ONLY_THIS: "yes" },
		});
		assert.equal(isolated.VULPI_TEST_INHERIT_ENV, undefined);
		assert.equal(isolated.ONLY_THIS, "yes");

		let capturedOpts = null;
		const proc = new EventEmitter();
		const child = new EventEmitter();
		const code = await runCli(["dev"], {
			platform: "linux",
			env: { VULPI_CLI_BINARY: fakeBin },
			devUrl: "http://127.0.0.1:5173",
			beforeDevCommand: "npm run dev",
			cwd: tmpDir,
			proc,
			spawnFn: (_bin, _args, opts) => {
				capturedOpts = opts;
				queueMicrotask(() => child.emit("exit", 0, null));
				return child;
			},
		});
		assert.equal(code, 0);
		assert.equal(capturedOpts.cwd, tmpDir);
		assert.equal(capturedOpts.env.VULPI_TEST_INHERIT_ENV, "inherited-ok");
		assert.equal(capturedOpts.env.VULPI_DEV_URL, "http://127.0.0.1:5173");
		assert.equal(capturedOpts.env.VULPI_BEFORE_DEV_COMMAND, "npm run dev");
	} finally {
		if (prevTestVar === undefined) {
			delete process.env.VULPI_TEST_INHERIT_ENV;
		} else {
			process.env.VULPI_TEST_INHERIT_ENV = prevTestVar;
		}
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
});
