import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const cliPackageJson = JSON.parse(
	fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);
export const CLI_VERSION = String(cliPackageJson.version);

/** Supported `--target` values for `vulpi build` and `vulpi dev`. */
export const VULPI_BUILD_TARGETS = Object.freeze([
	"linux",
	"macos",
	"windows",
	"linux-x86_64",
	"linux-arm64",
	"darwin-x86_64",
	"darwin-arm64",
	"windows-x86_64",
	"android",
	"ios",
	"ios-sim",
]);

/** Mobile `--target` values supporting QR-code `vulpi dev` and mobile packaging. */
export const VULPI_MOBILE_TARGETS = Object.freeze(["android", "ios", "ios-sim"]);

/** Supported `--format` values for `vulpi bundle` and `vulpi package`. */
export const VULPI_BUNDLE_FORMATS = Object.freeze([
	"bundle",
	"deb",
	"appimage",
	"rpm",
	"tar.gz",
	"app",
	"dmg",
	"pkg",
	"windows",
	"nsis",
	"msi",
	"apk",
	"aab",
	"ios-app",
	"ipa",
]);

/** Mobile `--format` values for `vulpi bundle` and `vulpi package`. */
export const VULPI_MOBILE_BUNDLE_FORMATS = Object.freeze(["apk", "aab", "ios-app", "ipa"]);

/** Returns `true` if `target` is a mobile `--target` (`android`, `ios`, or `ios-sim`). */
export function isMobileTarget(target) {
	return typeof target === "string" && VULPI_MOBILE_TARGETS.includes(target);
}

/** Returns `true` if `format` is a mobile `--format` (`apk`, `aab`, `ios-app`, or `ipa`). */
export function isMobileBundleFormat(format) {
	return typeof format === "string" && VULPI_MOBILE_BUNDLE_FORMATS.includes(format);
}

export const TARGET_MAP = Object.freeze({
	"linux:x64:glibc": {
		packageName: "@vulpi-apps/cli-linux-x64",
		slug: "linux-x64",
		binaryName: "vulpi",
		binaryRelPath: "bin/vulpi",
	},
	"linux:arm64:glibc": {
		packageName: "@vulpi-apps/cli-linux-arm64",
		slug: "linux-arm64",
		binaryName: "vulpi",
		binaryRelPath: "bin/vulpi",
	},
	"linux:x64:musl": {
		packageName: "@vulpi-apps/cli-linux-x64-musl",
		slug: "linux-x64-musl",
		binaryName: "vulpi",
		binaryRelPath: "bin/vulpi",
	},
	"linux:arm64:musl": {
		packageName: "@vulpi-apps/cli-linux-arm64-musl",
		slug: "linux-arm64-musl",
		binaryName: "vulpi",
		binaryRelPath: "bin/vulpi",
	},
	"darwin:x64": {
		packageName: "@vulpi-apps/cli-darwin-x64",
		slug: "darwin-x64",
		binaryName: "vulpi",
		binaryRelPath: "bin/vulpi",
	},
	"darwin:arm64": {
		packageName: "@vulpi-apps/cli-darwin-arm64",
		slug: "darwin-arm64",
		binaryName: "vulpi",
		binaryRelPath: "bin/vulpi",
	},
	"win32:x64": {
		packageName: "@vulpi-apps/cli-win32-x64",
		slug: "win32-x64",
		binaryName: "vulpi.exe",
		binaryRelPath: "bin/vulpi.exe",
	},
});

const FALLBACK_SIGNAL_NUMBERS = Object.freeze({
	SIGHUP: 1,
	SIGINT: 2,
	SIGQUIT: 3,
	SIGABRT: 6,
	SIGKILL: 9,
	SIGTERM: 15,
});

export class CliResolutionError extends Error {
	/**
	 * @param {"UNSUPPORTED_PLATFORM"|"MISSING_OPTIONAL_DEPENDENCY"|"BINARY_NOT_FOUND"|"BINARY_NOT_STAGED"} code
	 * @param {string} message
	 */
	constructor(code, message) {
		super(message);
		this.name = "CliResolutionError";
		this.code = code;
	}
}

/**
 * Detect Linux C library (`"glibc"` or `"musl"`).
 * Non-Linux platforms return `null`.
 */
export function detectLibc(options = {}) {
	const platform = options.platform ?? process.platform;
	if (platform !== "linux") {
		return null;
	}
	const env = options.env ?? process.env;
	const override = env?.VULPI_LIBC?.trim().toLowerCase();
	if (override === "glibc" || override === "musl") {
		return override;
	}

	const fsImpl = options.fs ?? fs;
	const reportFn =
		options.getReport ??
		(() => {
			try {
				return process.report?.getReport?.();
			} catch {
				return null;
			}
		});
	const report = reportFn?.();
	const glibcVersion = report?.header?.glibcVersionRuntime;
	if (typeof glibcVersion === "string" && glibcVersion.length > 0) {
		return "glibc";
	}

	// Check /lib/ld-musl-* dynamic linker presence
	try {
		const libEntries = fsImpl.readdirSync("/lib");
		if (libEntries.some((entry) => entry.startsWith("ld-musl-"))) {
			return "musl";
		}
	} catch {
		// Ignore missing /lib
	}

	// Check /etc/os-release for Alpine
	try {
		const osRelease = fsImpl.readFileSync("/etc/os-release", "utf8");
		if (/^ID=alpine$/m.test(osRelease)) {
			return "musl";
		}
	} catch {
		// Ignore missing /etc/os-release
	}

	// Fallback: ldd --version
	if (options.spawnSyncFn !== null) {
		try {
			const runSync = options.spawnSyncFn ?? spawnSync;
			const ldd = runSync("ldd", ["--version"], {
				encoding: "utf8",
				timeout: 1500,
			});
			const output = `${ldd.stdout ?? ""}\n${ldd.stderr ?? ""}`.toLowerCase();
			if (output.includes("musl")) {
				return "musl";
			}
			if (output.includes("glibc") || output.includes("gnu libc")) {
				return "glibc";
			}
		} catch {
			// Ignore ldd errors
		}
	}

	return "glibc";
}

/**
 * Resolve the platform package descriptor for the host or given target.
 */
export function resolveTargetSpec(options = {}) {
	const platform = options.platform ?? process.platform;
	const arch = options.arch ?? process.arch;
	const libc = options.libc !== undefined ? options.libc : detectLibc(options);

	const key =
		platform === "linux"
			? `${platform}:${arch}:${libc ?? "glibc"}`
			: `${platform}:${arch}`;
	const target = TARGET_MAP[key];
	if (!target) {
		const supported = Object.keys(TARGET_MAP).join(", ");
		const winArm64Note =
			platform === "win32" && arch === "arm64"
				? `Windows ARM64 (win32:arm64) does not yet ship a prebuilt native binary in @vulpi-apps/cli ${CLI_VERSION}. ` +
					`Run via x64 emulation, build vulpi from source for Windows ARM64, or set VULPI_CLI_BINARY=/path/to/vulpi.exe. `
				: "";
		throw new CliResolutionError(
			"UNSUPPORTED_PLATFORM",
			`${winArm64Note}Unsupported platform "${key}" for @vulpi-apps/cli. Supported targets: ${supported}. ` +
				`If you built the native vulpi binary yourself, set VULPI_CLI_BINARY=/path/to/vulpi.`,
		);
	}
	return { ...target, platform, arch, libc };
}

function isRegularFile(fsImpl, filePath) {
	try {
		return fsImpl.statSync(filePath).isFile();
	} catch {
		return false;
	}
}

/**
 * Resolve the native `vulpi` executable path.
 * Priority:
 *   1. `VULPI_CLI_BINARY`
 *   2. `VULPI_CACHE_DIR` offline cache
 *   3. Installed optional platform package (`@vulpi-apps/cli-<os>-<arch>[-musl]`)
 */
export function resolveBinaryPath(options = {}) {
	const env = options.env ?? process.env;
	const fsImpl = options.fs ?? fs;
	const platform = options.platform ?? process.platform;

	const envOverride = env?.VULPI_CLI_BINARY?.trim();
	if (envOverride) {
		if (platform === "win32" && /\.(cmd|bat)$/i.test(envOverride)) {
			throw new CliResolutionError(
				"BINARY_NOT_FOUND",
				`VULPI_CLI_BINARY points to "${envOverride}", which is a Windows batch script (.cmd/.bat). ` +
					`Batch wrappers are rejected on Windows to prevent cmd.exe shell injection; point VULPI_CLI_BINARY to a native .exe binary instead.`,
			);
		}
		if (!isRegularFile(fsImpl, envOverride)) {
			throw new CliResolutionError(
				"BINARY_NOT_FOUND",
				`VULPI_CLI_BINARY points to "${envOverride}", but that file does not exist or is not a regular file.`,
			);
		}
		return { binaryPath: envOverride, source: "env", target: null };
	}

	const target = resolveTargetSpec({ ...options, env, fs: fsImpl });

	const cacheDir = env?.VULPI_CACHE_DIR?.trim();
	if (cacheDir) {
		const candidates = [
			path.join(cacheDir, "cli", CLI_VERSION, target.slug, target.binaryName),
			path.join(cacheDir, target.slug, target.binaryName),
			path.join(cacheDir, target.binaryName),
		];
		for (const candidate of candidates) {
			if (isRegularFile(fsImpl, candidate)) {
				return { binaryPath: candidate, source: "cache", target };
			}
		}
	}

	const requireFn = options.requireFn ?? createRequire(import.meta.url);
	let pkgJsonPath;
	try {
		pkgJsonPath = requireFn.resolve(`${target.packageName}/package.json`);
	} catch (err) {
		const isNotFound =
			err &&
			typeof err === "object" &&
			("code" in err ? err.code === "MODULE_NOT_FOUND" : false);
		const extra = isNotFound ? "" : ` (${String(err)})`;
		throw new CliResolutionError(
			"MISSING_OPTIONAL_DEPENDENCY",
			`Missing native CLI package "${target.packageName}" for ${platform}/${target.arch}` +
				`${target.libc ? ` (${target.libc})` : ""}${extra}.\n` +
				`This usually happens when optional dependencies were omitted (e.g. "--no-optional" or "--omit=optional").\n` +
				`Remediation:\n` +
				`  1. Reinstall without "--no-optional" / "--omit=optional".\n` +
				`  2. Or set VULPI_CLI_BINARY=/path/to/${target.binaryName} to use a local native build.\n` +
				`  3. Or set VULPI_CACHE_DIR=/path/to/cache containing "${target.slug}/${target.binaryName}".`,
		);
	}

	const pkgDir = path.dirname(pkgJsonPath);
	const candidate = path.join(pkgDir, target.binaryRelPath);
	const placeholderPath = path.join(pkgDir, "bin", "PLACEHOLDER.json");

	if (!isRegularFile(fsImpl, candidate)) {
		const placeholderNote = fsImpl.existsSync(placeholderPath)
			? `Package "${target.packageName}" is currently an unstaged pre-release wrapper (native binary is injected during release CI).`
			: `Expected native binary at "${candidate}", but it was not found.`;
		throw new CliResolutionError(
			"BINARY_NOT_STAGED",
			`${placeholderNote}\n` +
				`To run a locally built V binary, set VULPI_CLI_BINARY=/path/to/${target.binaryName} ` +
				`or place it in VULPI_CACHE_DIR/${target.slug}/${target.binaryName}.`,
		);
	}

	return { binaryPath: candidate, source: "package", target };
}

/**
 * Convert a POSIX signal name into its `128 + signalNumber` exit code.
 */
export function signalExitCode(signal) {
	const sigNum =
		os.constants?.signals?.[signal] ?? FALLBACK_SIGNAL_NUMBERS[signal] ?? 15;
	return 128 + sigNum;
}

/**
 * Build the child process environment for `runCli`.
 * Inherits `process.env` unless `options.inheritEnv === false`, overlays
 * `options.env`, and sets `VULPI_DEV_URL` / `VULPI_BEFORE_DEV_COMMAND` when
 * `devUrl` / `beforeDevCommand` options are provided.
 */
export function buildCliEnv(options = {}) {
	const base = options.inheritEnv === false ? {} : { ...process.env };
	const merged = { ...base };
	if (options.env && typeof options.env === "object") {
		for (const [k, v] of Object.entries(options.env)) {
			if (v === undefined) {
				delete merged[k];
			} else {
				merged[k] = String(v);
			}
		}
	}
	if (typeof options.devUrl === "string" && options.devUrl.trim().length > 0) {
		const trimmed = options.devUrl.trim();
		if (trimmed.includes("\0") || trimmed.includes("\n") || trimmed.includes("\r")) {
			throw new TypeError("runCli: devUrl must not contain control characters");
		}
		merged.VULPI_DEV_URL = trimmed;
	}
	if (
		typeof options.beforeDevCommand === "string" &&
		options.beforeDevCommand.trim().length > 0
	) {
		const trimmed = options.beforeDevCommand.trim();
		if (trimmed.includes("\0") || trimmed.includes("\n") || trimmed.includes("\r")) {
			throw new TypeError("runCli: beforeDevCommand must not contain control characters");
		}
		merged.VULPI_BEFORE_DEV_COMMAND = trimmed;
	}
	const cleaned = {};
	for (const [k, v] of Object.entries(merged)) {
		if (v !== undefined) {
			cleaned[k] = String(v);
		}
	}
	return cleaned;
}

/**
 * Spawn the resolved native `vulpi` binary with full stdio, signal, and exit-code forwarding.
 */
export async function runCli(argv = [], options = {}) {
	const stderr = options.stderr ?? process.stderr;
	const platform = options.platform ?? process.platform;
	const lookupEnv = options.env ?? process.env;
	const proc = options.proc ?? process;

	let resolved;
	try {
		resolved = resolveBinaryPath({ ...options, platform, env: lookupEnv });
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		stderr.write(`[vulpi] ${message}\n`);
		return 1;
	}

	const spawnEnv = buildCliEnv(options);
	const spawnFn = options.spawnFn ?? spawn;
	const child = spawnFn(resolved.binaryPath, argv, {
		stdio: options.stdio ?? "inherit",
		env: spawnEnv,
		...(options.cwd ? { cwd: options.cwd } : {}),
		windowsHide: false,
	});

	return await new Promise((resolve) => {
		let settled = false;
		const forwardSignals =
			platform === "win32"
				? ["SIGINT", "SIGTERM"]
				: ["SIGINT", "SIGTERM", "SIGHUP"];

		const listeners = new Map();
		const cleanupListeners = () => {
			for (const [sig, fn] of listeners.entries()) {
				proc.off?.(sig, fn);
				proc.removeListener?.(sig, fn);
			}
			listeners.clear();
		};

		for (const sig of forwardSignals) {
			const handler = () => {
				try {
					if (platform === "win32") {
						child.kill();
					} else {
						child.kill(sig);
					}
				} catch {
					// Child may have already exited
				}
			};
			listeners.set(sig, handler);
			proc.on?.(sig, handler);
		}

		child.once("error", (err) => {
			if (settled) return;
			settled = true;
			cleanupListeners();
			stderr.write(
				`[vulpi] Failed to launch "${resolved.binaryPath}": ${err.message}\n`,
			);
			resolve(1);
		});

		child.once("exit", (code, signal) => {
			if (settled) return;
			settled = true;
			cleanupListeners();
			if (platform !== "win32" && signal) {
				resolve(signalExitCode(signal));
				return;
			}
			resolve(code ?? 1);
		});
	});
}
