import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export const CLI_VERSION: string;

export type VulpiMobileTarget = "android" | "ios" | "ios-sim";
export type VulpiBuildTarget =
	| "linux"
	| "macos"
	| "windows"
	| "linux-x86_64"
	| "linux-arm64"
	| "darwin-x86_64"
	| "darwin-arm64"
	| "macos-universal"
	| "darwin-universal"
	| "universal-apple-darwin"
	| "windows-x86_64"
	| "windows-arm64"
	| VulpiMobileTarget;

export type VulpiMobileBundleFormat = "apk" | "aab" | "ios-app" | "ipa";
export type VulpiBundleFormat =
	| "bundle"
	| "deb"
	| "appimage"
	| "rpm"
	| "tar.gz"
	| "app"
	| "dmg"
	| "pkg"
	| "windows"
	| "nsis"
	| "msi"
	| VulpiMobileBundleFormat;

export const VULPI_BUILD_TARGETS: readonly VulpiBuildTarget[];
export const VULPI_MOBILE_TARGETS: readonly VulpiMobileTarget[];
export const VULPI_BUNDLE_FORMATS: readonly VulpiBundleFormat[];
export const VULPI_MOBILE_BUNDLE_FORMATS: readonly VulpiMobileBundleFormat[];

export function isMobileTarget(target: string): target is VulpiMobileTarget;
export function isMobileBundleFormat(format: string): format is VulpiMobileBundleFormat;

export interface CliTargetSpec {
	packageName: string;
	slug: string;
	binaryName: string;
	binaryRelPath: string;
	platform: NodeJS.Platform;
	arch: string;
	libc: "glibc" | "musl" | null;
}

export class CliResolutionError extends Error {
	readonly code:
		| "UNSUPPORTED_PLATFORM"
		| "MISSING_OPTIONAL_DEPENDENCY"
		| "BINARY_NOT_FOUND"
		| "BINARY_NOT_STAGED";
	constructor(
		code:
			| "UNSUPPORTED_PLATFORM"
			| "MISSING_OPTIONAL_DEPENDENCY"
			| "BINARY_NOT_FOUND"
			| "BINARY_NOT_STAGED",
		message: string,
	);
}

export interface ResolveOptions {
	platform?: NodeJS.Platform;
	arch?: string;
	libc?: "glibc" | "musl" | null;
	env?: Record<string, string | undefined>;
	fs?: typeof fs;
	requireFn?: ReturnType<typeof createRequire>;
	getReport?: () => { header?: { glibcVersionRuntime?: string } } | null;
	spawnSyncFn?: typeof import("node:child_process").spawnSync | null;
}

export function detectLibc(options?: ResolveOptions): "glibc" | "musl" | null;
export function resolveTargetSpec(options?: ResolveOptions): CliTargetSpec;
export function resolveBinaryPath(options?: ResolveOptions): {
	binaryPath: string;
	source: "env" | "cache" | "package";
	target: CliTargetSpec | null;
};
export interface RunCliOptions extends ResolveOptions {
	stdio?: import("node:child_process").StdioOptions;
	stderr?: { write(chunk: string): boolean };
	proc?: NodeJS.Process;
	spawnFn?: typeof import("node:child_process").spawn;
	inheritEnv?: boolean;
	devUrl?: string;
	beforeDevCommand?: string;
	cwd?: string;
}

export function buildCliEnv(options?: Pick<RunCliOptions, "env" | "inheritEnv" | "devUrl" | "beforeDevCommand">): Record<string, string>;
export function signalExitCode(signal: NodeJS.Signals): number;
export function runCli(
	argv?: string[],
	options?: RunCliOptions,
): Promise<number>;
