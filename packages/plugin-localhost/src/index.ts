import { invoke, VulpiError } from "@vulpi-apps/api";

export interface LocalhostStartOptions {
	port?: number;
	rootDir?: string;
	spaFallback?: boolean;
}

export interface LocalhostServerInfo {
	id: string;
	url: string;
	port: number;
}

function parseServerInfo(raw: unknown, caller: string): LocalhostServerInfo {
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, { cause });
		}
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", `${caller}: expected server info object`, { cause: raw });
	}
	return parsed as LocalhostServerInfo;
}

export async function localhostStart(
	options: LocalhostStartOptions = {},
): Promise<LocalhostServerInfo> {
	if (
		options.port !== undefined &&
		(!Number.isInteger(options.port) || options.port < 0 || options.port > 65535)
	) {
		throw new VulpiError("invalid_argument", "localhost.start: port must be 0..65535");
	}
	const raw = await invoke<unknown>("localhost.start", JSON.stringify(options));
	return parseServerInfo(raw, "localhost.start");
}

export async function localhostStop(id: string): Promise<string> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "localhost.stop: id must be a non-empty string");
	}
	return invoke<string>("localhost.stop", id);
}

export async function localhostUrl(id: string): Promise<string> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "localhost.url: id must be a non-empty string");
	}
	return invoke<string>("localhost.url", id);
}

export const localhost = {
	start: localhostStart,
	stop: localhostStop,
	url: localhostUrl,
} as const;

export type LocalhostClient = typeof localhost;
