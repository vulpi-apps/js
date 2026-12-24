import {
	decodeJsonResponse,
	invoke,
	listen,
	parseOkResponse,
	VulpiError,
	type Unsubscribe,
	type VulpiHandler,
} from "@vulpi-apps/api";

export type InstallFormatKind =
	| "standalone_binary"
	| "macos_app_bundle"
	| "linux_appimage"
	| "linux_deb"
	| "linux_rpm"
	| "linux_flatpak"
	| "linux_snap"
	| "windows_nsis"
	| "windows_msi"
	| "portable";

export interface InstallFormatInfo {
	format: InstallFormatKind;
	strategy: string;
	self_updatable: boolean;
	managed_by_package_manager: boolean;
	package_manager: string;
	install_root: string;
	reason: string;
}

export interface UpdaterCheckOptions {
	headers?: Record<string, string>;
	proxy?: string;
	proxyUrl?: string;
	timeoutMs?: number;
}

export interface UpdaterCheckResponse {
	available: boolean;
	current_version: string;
	version: string;
	channel: string;
	notes: string;
	pub_date: string;
	platform: string;
	arch: string;
	format: InstallFormatInfo;
}

export interface UpdaterDownloadEvent {
	event: "started" | "progress" | "finished" | "cancelled";
	downloaded: number;
	total: number;
	version: string;
}

export interface UpdaterDownloadResult {
	staged: boolean;
	version: string;
	sha256: string;
	is_bundle: boolean;
}

export interface UpdaterInstallResult {
	installed: boolean;
	version: string;
	previous_version: string;
	strategy: string;
	requires_relaunch: boolean;
	managed_by_package_manager: boolean;
	detail: string;
}

export interface UpdaterCancelResult {
	ok: boolean;
	cancelled: boolean;
}

export interface UpdaterRelaunchResult {
	ok: boolean;
	command: string[];
}

const FORBIDDEN_CHECK_KEYS = [
	"pubkey",
	"public_key",
	"publicKey",
	"trusted_keys",
	"trustedKeys",
	"endpoints",
	"target",
	"arch",
];

function validateCheckOptions(options?: UpdaterCheckOptions): Record<string, unknown> {
	if (!options) return {};
	if (typeof options !== "object" || Array.isArray(options)) {
		throw new VulpiError("invalid_argument", "updater.check: options must be an object");
	}
	const rec = options as Record<string, unknown>;
	for (const key of FORBIDDEN_CHECK_KEYS) {
		if (key in rec) {
			throw new VulpiError(
				"invalid_argument",
				`updater.check: "${key}" cannot be supplied by web content; keys and policy must be embedded at build time`,
			);
		}
	}
	const payload: Record<string, unknown> = {};
	if (options.headers !== undefined) {
		if (!options.headers || typeof options.headers !== "object" || Array.isArray(options.headers)) {
			throw new VulpiError("invalid_argument", "updater.check: headers must be a string map");
		}
		payload.headers = options.headers;
	}
	const proxyUrl = options.proxyUrl ?? options.proxy;
	if (proxyUrl !== undefined) {
		if (typeof proxyUrl !== "string") {
			throw new VulpiError("invalid_argument", "updater.check: proxyUrl must be a string");
		}
		payload.proxy_url = proxyUrl;
	}
	if (options.timeoutMs !== undefined) {
		if (typeof options.timeoutMs !== "number" || !Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
			throw new VulpiError("invalid_argument", "updater.check: timeoutMs must be a positive number");
		}
		payload.timeout_ms = Math.floor(options.timeoutMs);
	}
	return payload;
}

export function onUpdateProgress(handler: VulpiHandler<UpdaterDownloadEvent>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "updater.onProgress: handler must be a function");
	}
	return listen<unknown>("updater:progress", (raw) => {
		const decoded = decodeJsonResponse<UpdaterDownloadEvent>(raw);
		if (decoded && typeof decoded === "object") {
			handler(decoded);
		}
	});
}

export async function downloadUpdate(
	onProgress?: VulpiHandler<UpdaterDownloadEvent>,
	options?: { channelId?: string },
): Promise<UpdaterDownloadResult> {
	const unsub = onProgress ? onUpdateProgress(onProgress) : undefined;
	try {
		const payload = options?.channelId ? JSON.stringify({ channel_id: options.channelId }) : "{}";
		const raw = await invoke<unknown>("updater.download", payload);
		return decodeJsonResponse<UpdaterDownloadResult>(raw);
	} finally {
		unsub?.();
	}
}

export async function installUpdate(): Promise<UpdaterInstallResult> {
	const raw = await invoke<unknown>("updater.install");
	return decodeJsonResponse<UpdaterInstallResult>(raw);
}

export async function cancelUpdate(): Promise<UpdaterCancelResult> {
	const raw = await invoke<unknown>("updater.cancel");
	return decodeJsonResponse<UpdaterCancelResult>(raw);
}

export async function confirmUpdateHealthy(): Promise<boolean> {
	const raw = await invoke<unknown>("updater.confirm_healthy");
	return parseOkResponse(raw);
}

export async function relaunchApp(): Promise<UpdaterRelaunchResult> {
	const raw = await invoke<unknown>("updater.relaunch");
	return decodeJsonResponse<UpdaterRelaunchResult>(raw);
}

export class Update {
	readonly available: boolean;
	readonly currentVersion: string;
	readonly version: string;
	readonly channel: string;
	readonly notes: string;
	readonly pubDate: string;
	readonly platform: string;
	readonly arch: string;
	readonly format: InstallFormatInfo;

	constructor(data: UpdaterCheckResponse) {
		this.available = Boolean(data.available);
		this.currentVersion = data.current_version;
		this.version = data.version;
		this.channel = data.channel;
		this.notes = data.notes;
		this.pubDate = data.pub_date;
		this.platform = data.platform;
		this.arch = data.arch;
		this.format = data.format;
	}

	async download(onProgress?: VulpiHandler<UpdaterDownloadEvent>): Promise<UpdaterDownloadResult> {
		return downloadUpdate(onProgress);
	}

	async install(): Promise<UpdaterInstallResult> {
		return installUpdate();
	}

	async downloadAndInstall(
		onProgress?: VulpiHandler<UpdaterDownloadEvent>,
	): Promise<UpdaterInstallResult> {
		await this.download(onProgress);
		return this.install();
	}

	async cancel(): Promise<UpdaterCancelResult> {
		return cancelUpdate();
	}
}

export async function check(options?: UpdaterCheckOptions): Promise<Update | null> {
	const payload = validateCheckOptions(options);
	const raw = await invoke<unknown>("updater.check", JSON.stringify(payload));
	const parsed = decodeJsonResponse<UpdaterCheckResponse>(raw);
	if (!parsed || !parsed.available) {
		return null;
	}
	return new Update(parsed);
}

export async function downloadAndInstall(
	onProgress?: VulpiHandler<UpdaterDownloadEvent>,
	options?: UpdaterCheckOptions,
): Promise<UpdaterInstallResult | null> {
	const update = await check(options);
	if (!update) return null;
	return update.downloadAndInstall(onProgress);
}

export const updater = {
	Update,
	check,
	download: downloadUpdate,
	install: installUpdate,
	downloadAndInstall,
	cancel: cancelUpdate,
	confirmHealthy: confirmUpdateHealthy,
	relaunch: relaunchApp,
	onProgress: onUpdateProgress,
} as const;

export type UpdaterClient = typeof updater;
