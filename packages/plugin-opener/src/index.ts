import { invoke, VulpiError } from "@vulpi-apps/api";

export interface OpenUrlOptions {
	openWith?: string;
}

export interface OpenPathOptions {
	root?: string;
	openWith?: string;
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

export async function openUrl(url: string, options?: OpenUrlOptions): Promise<void> {
	const safeUrl = requireSafeString(url, "url", "opener.open_url");
	const payload = options?.openWith
		? JSON.stringify({ url: safeUrl, open_with: options.openWith })
		: safeUrl;
	await invoke<unknown>("opener.open_url", payload);
}

export async function openPath(filePath: string, options?: OpenPathOptions): Promise<void> {
	const safePath = requireSafeString(filePath, "path", "opener.open_path");
	const payload =
		options?.root || options?.openWith
			? JSON.stringify({
					path: safePath,
					...(options?.root ? { root: options.root } : {}),
					...(options?.openWith ? { open_with: options.openWith } : {}),
				})
			: safePath;
	await invoke<unknown>("opener.open_path", payload);
}

export async function revealItemInDir(
	filePath: string,
	options?: { root?: string },
): Promise<void> {
	const safePath = requireSafeString(filePath, "path", "opener.reveal_in_dir");
	const payload = options?.root
		? JSON.stringify({ path: safePath, root: options.root })
		: safePath;
	await invoke<unknown>("opener.reveal_in_dir", payload);
}

export const opener = {
	openUrl,
	openPath,
	revealItemInDir,
} as const;

export type OpenerClient = typeof opener;
