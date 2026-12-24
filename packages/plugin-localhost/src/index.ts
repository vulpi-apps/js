import { invoke, VulpiError } from "@vulpi-apps/api";

export interface LocalhostStartOptions {
	port?: number;
	rootDir?: string;
	root_dir?: string;
	indexFile?: string;
	index_file?: string;
	callbackPath?: string;
	callback_path?: string;
	spaFallback?: boolean;
}

export interface LocalhostServerInfo {
	id: string;
	url: string;
	base_url: string;
	port: number;
	running: boolean;
}

export type LocalhostStatus = LocalhostServerInfo;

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
	const rec = parsed as Record<string, unknown>;
	const port = typeof rec.port === "number" ? rec.port : 0;
	const baseUrl =
		typeof rec.base_url === "string"
			? rec.base_url
			: typeof rec.url === "string"
				? rec.url
				: "";
	const url = typeof rec.url === "string" && rec.url.length > 0 ? rec.url : baseUrl;
	const running =
		typeof rec.running === "boolean" ? rec.running : port > 0 || url.length > 0;
	const id =
		typeof rec.id === "string" && rec.id.length > 0
			? rec.id
			: running
				? "default"
				: "";
	return {
		id,
		url,
		base_url: baseUrl,
		port,
		running,
	};
}

export async function localhostStatus(): Promise<LocalhostStatus> {
	const raw = await invoke<unknown>("localhost.status");
	return parseServerInfo(raw, "localhost.status");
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
	const rootDir = options.root_dir ?? options.rootDir;
	const indexFile = options.index_file ?? options.indexFile;
	const callbackPath = options.callback_path ?? options.callbackPath;
	const payload: Record<string, unknown> = {
		...(options.port !== undefined ? { port: options.port } : {}),
		...(rootDir !== undefined ? { root_dir: rootDir } : {}),
		...(indexFile !== undefined ? { index_file: indexFile } : {}),
		...(callbackPath !== undefined ? { callback_path: callbackPath } : {}),
		...(options.spaFallback !== undefined ? { spaFallback: options.spaFallback } : {}),
	};
	const raw = await invoke<unknown>("localhost.start", JSON.stringify(payload));
	return parseServerInfo(raw, "localhost.start");
}

export async function localhostStop(id = "default"): Promise<string> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "localhost.stop: id must be a non-empty string");
	}
	return invoke<string>("localhost.stop", id);
}

export async function localhostUrl(id = "default"): Promise<string> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "localhost.url: id must be a non-empty string");
	}
	return invoke<string>("localhost.url", id);
}

export const localhost = {
	status: localhostStatus,
	start: localhostStart,
	stop: localhostStop,
	url: localhostUrl,
} as const;

export type LocalhostClient = typeof localhost;
