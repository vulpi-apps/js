import { invoke, VulpiError } from "@vulpi-apps/api";

export type AutostartStateKind = "disabled" | "enabled" | "requires_approval";

export interface AutostartStatus {
	app_id: string;
	enabled: boolean;
	state: AutostartStateKind;
}

export interface AutostartOptions {
	appId?: string;
}

function parseJson<T>(raw: unknown, caller: string): T {
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as T;
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, {
				cause,
			});
		}
	}
	if (raw !== null && typeof raw === "object") {
		return raw as T;
	}
	throw new VulpiError("invalid_response", `${caller}: unexpected response`, { cause: raw });
}

function parseBool(raw: unknown, caller: string): boolean {
	if (typeof raw === "boolean") return raw;
	if (typeof raw === "string") {
		const n = raw.trim().toLowerCase();
		if (n === "true" || n === "1") return true;
		if (n === "false" || n === "0") return false;
	}
	throw new VulpiError("invalid_response", `${caller}: expected boolean`, { cause: raw });
}

function serializeOptions(options?: AutostartOptions): string {
	return JSON.stringify(options?.appId ? { app_id: options.appId } : {});
}

export async function isEnabled(options?: AutostartOptions): Promise<boolean> {
	const raw = await invoke<unknown>("autostart.is_enabled", serializeOptions(options));
	return parseBool(raw, "autostart.is_enabled");
}

export async function state(options?: AutostartOptions): Promise<AutostartStatus> {
	const raw = await invoke<unknown>("autostart.state", serializeOptions(options));
	return parseJson<AutostartStatus>(raw, "autostart.state");
}

export async function enable(options?: AutostartOptions): Promise<AutostartStatus> {
	const raw = await invoke<unknown>("autostart.enable", serializeOptions(options));
	return parseJson<AutostartStatus>(raw, "autostart.enable");
}

export async function disable(options?: AutostartOptions): Promise<AutostartStatus> {
	const raw = await invoke<unknown>("autostart.disable", serializeOptions(options));
	return parseJson<AutostartStatus>(raw, "autostart.disable");
}

export interface AutostartClient {
	isEnabled: typeof isEnabled;
	state: typeof state;
	enable: typeof enable;
	disable: typeof disable;
}

export const autostart: AutostartClient = Object.freeze({
	isEnabled,
	state,
	enable,
	disable,
});
