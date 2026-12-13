import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
	CLI_VERSION,
	CliResolutionError,
	detectLibc,
	resolveBinaryPath,
	resolveTargetSpec,
	runCli,
	signalExitCode,
} from "@vulpi-apps/cli";
import { parseSha256Sums, stageBinary } from "../scripts/stage-cli-binaries.mjs";
import { SCHEMA_NAMES, syncSchemasFrom, validateBundledSchemas } from "../scripts/sync-schemas.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

test("@vulpi-apps/cli and platform packages have zero lifecycle install scripts", () => {
	const pkgDirs = fs
		.readdirSync(path.join(ROOT, "packages"), { withFileTypes: true })
		.filter((d) => d.isDirectory() && (d.name === "cli" || d.name.startsWith("cli-")))
		.map((d) => d.name);

	assert.equal(pkgDirs.length, 8);
	for (const dirName of pkgDirs) {
		const pkg = JSON.parse(
			fs.readFileSync(path.join(ROOT, "packages", dirName, "package.json"), "utf8"),
		);
		for (const forbidden of ["preinstall", "install", "postinstall", "prepare"]) {
			assert.equal(pkg.scripts?.[forbidden], undefined, `${pkg.name} must not define ${forbidden}`);
		}
	}
});

test("@vulpi-apps/cli optionalDependencies pin the 7 verified targets to workspace version", () => {
	const cliPkg = JSON.parse(
		fs.readFileSync(path.join(ROOT, "packages", "cli", "package.json"), "utf8"),
	);
	assert.deepEqual(cliPkg.optionalDependencies, {
		"@vulpi-apps/cli-linux-x64": CLI_VERSION,
		"@vulpi-apps/cli-linux-arm64": CLI_VERSION,
		"@vulpi-apps/cli-linux-x64-musl": CLI_VERSION,
		"@vulpi-apps/cli-linux-arm64-musl": CLI_VERSION,
		"@vulpi-apps/cli-darwin-x64": CLI_VERSION,
		"@vulpi-apps/cli-darwin-arm64": CLI_VERSION,
		"@vulpi-apps/cli-win32-x64": CLI_VERSION,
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

	assert.throws(
		() => resolveTargetSpec({ platform: "win32", arch: "arm64", libc: null }),
		(err) =>
			err instanceof CliResolutionError &&
			err.code === "UNSUPPORTED_PLATFORM" &&
			err.message.includes("Windows ARM64") &&
			err.message.includes("VULPI_CLI_BINARY"),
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

		// Simulate win32 .cmd wrapper spawning with shell: true (avoids Node CVE-2024-27980 EINVAL)
		{
			const cmdBin = path.join(tmpDir, "vulpi.cmd");
			fs.writeFileSync(cmdBin, "@echo off\r\n");
			const proc = new EventEmitter();
			const child = new EventEmitter();
			child.kill = () => true;
			let capturedSpawnOpts = null;
			const runPromise = runCli(["--version"], {
				platform: "win32",
				env: { VULPI_CLI_BINARY: cmdBin },
				proc,
				spawnFn: (_bin, _args, opts) => {
					capturedSpawnOpts = opts;
					queueMicrotask(() => child.emit("exit", 0, null));
					return child;
				},
			});
			assert.equal(await runPromise, 0);
			assert.equal(capturedSpawnOpts?.shell, true);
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
