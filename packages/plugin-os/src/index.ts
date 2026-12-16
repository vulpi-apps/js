import { invoke, VulpiError, type VulpiPlatform } from "@vulpi-apps/api";

export interface OsInfo {
	os_name: VulpiPlatform;
	arch: string;
	hostname: string;
	home_dir: string;
	temp_dir: string;
	cpu_count?: number;
	cpu_cores?: number;
	total_memory_bytes?: number;
	available_memory_bytes?: number;
	config_dir?: string;
	data_dir?: string;
	cache_dir?: string;
	os_version?: string;
	device_model?: string;
	manufacturer?: string;
}

export async function osInfo(): Promise<OsInfo> {
	const raw = await invoke<unknown>("os.info");
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError("invalid_response", "os.info: bridge returned invalid JSON", { cause });
		}
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "os.info: bridge returned a non-object result", {
			cause: raw,
		});
	}
	return parsed as OsInfo;
}

export const os = {
	info: osInfo,
} as const;

export type OsClient = typeof os;
