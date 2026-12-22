import { invoke, VulpiError } from "@vulpi-apps/api";

export interface OpenerLaunchOptions {
	env?: Record<string, string>;
	cwd?: string;
	restoreHostEnv?: boolean;
}

export interface OpenUrlOptions extends OpenerLaunchOptions {
	openWith?: string;
}

export interface OpenPathOptions extends OpenerLaunchOptions {
	root?: string;
	openWith?: string;
	exact?: boolean;
}

export interface RevealItemOptions {
	root?: string;
	exact?: boolean;
}

function requireSafeString(value: unknown, label: string, caller: string): string {
	if (typeof value !== "string" || value.trim().length === 0) {
		throw new VulpiError("invalid_argument", `${caller}: ${label} must be a non-empty string`);
	}
	if (value.includes("\n") || value.includes("\r") || value.includes("\0")) {
		throw new VulpiError("invalid_argument", `${caller}: ${label} contains invalid characters`);
	}
	return value;
}

function serializeLaunchOptions(options?: OpenerLaunchOptions): Record<string, unknown> {
	if (!options) return {};
	const out: Record<string, unknown> = {};
	if (options.cwd !== undefined) {
		out.cwd = requireSafeString(options.cwd, "cwd", "opener");
	}
	if (options.env !== undefined) {
		if (!options.env || typeof options.env !== "object" || Array.isArray(options.env)) {
			throw new VulpiError("invalid_argument", "opener: env must be an object");
		}
		const cleanEnv: Record<string, string> = {};
		for (const [k, v] of Object.entries(options.env)) {
			if (k.includes("\0") || k.includes("\n") || k.includes("\r") || k.includes("=")) {
				throw new VulpiError("invalid_argument", `opener: invalid env key "${k}"`);
			}
			const strVal = String(v);
			if (strVal.includes("\0")) {
				throw new VulpiError("invalid_argument", `opener: env value for "${k}" contains NUL byte`);
			}
			cleanEnv[k] = strVal;
		}
		out.env = cleanEnv;
	}
	if (options.restoreHostEnv !== undefined) {
		out.restore_host_env = Boolean(options.restoreHostEnv);
	}
	return out;
}

export async function openUrl(url: string, options?: OpenUrlOptions): Promise<void> {
	const safeUrl = requireSafeString(url, "url", "opener.open_url");
	const launchFields = serializeLaunchOptions(options);
	const hasOptions = Boolean(options?.openWith) || Object.keys(launchFields).length > 0;
	const payload = hasOptions
		? JSON.stringify({
				url: safeUrl,
				...(options?.openWith ? { open_with: options.openWith } : {}),
				...launchFields,
			})
		: safeUrl;
	await invoke<unknown>("opener.open_url", payload);
}

export async function openPath(filePath: string, options?: OpenPathOptions): Promise<void> {
	const safePath = requireSafeString(filePath, "path", "opener.open_path");
	const launchFields = serializeLaunchOptions(options);
	const hasOptions =
		Boolean(options?.root || options?.openWith || options?.exact !== undefined) ||
		Object.keys(launchFields).length > 0;
	const payload = hasOptions
		? JSON.stringify({
				path: safePath,
				...(options?.root ? { root: options.root } : {}),
				...(options?.openWith ? { open_with: options.openWith } : {}),
				...(options?.exact !== undefined ? { exact: Boolean(options.exact) } : {}),
				...launchFields,
			})
		: safePath;
	await invoke<unknown>("opener.open_path", payload);
}

export async function revealItemInDir(
	filePath: string,
	options?: RevealItemOptions,
): Promise<void> {
	const safePath = requireSafeString(filePath, "path", "opener.reveal_in_dir");
	const hasOptions = Boolean(options?.root || options?.exact !== undefined);
	const payload = hasOptions
		? JSON.stringify({
				path: safePath,
				...(options?.root ? { root: options.root } : {}),
				...(options?.exact !== undefined ? { exact: Boolean(options.exact) } : {}),
			})
		: safePath;
	await invoke<unknown>("opener.reveal_in_dir", payload);
}

export const opener = {
	openUrl,
	openPath,
	revealItemInDir,
} as const;

export type OpenerClient = typeof opener;
