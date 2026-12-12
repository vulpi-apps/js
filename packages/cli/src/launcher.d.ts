import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export const CLI_VERSION: string;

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
export function signalExitCode(signal: NodeJS.Signals): number;
export function runCli(
	argv?: string[],
	options?: ResolveOptions & {
		stdio?: import("node:child_process").StdioOptions;
		stderr?: { write(chunk: string): boolean };
		proc?: NodeJS.Process;
		spawnFn?: typeof import("node:child_process").spawn;
	},
): Promise<number>;
