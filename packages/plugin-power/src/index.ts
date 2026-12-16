import { invoke, listen, VulpiError, type Unsubscribe } from "@vulpi-apps/api";

export interface PowerStatus {
	on_ac: boolean;
	on_battery: boolean;
	battery_percent: number | null;
	charging: boolean;
}

export type PowerSource = "unknown" | "ac" | "battery" | (string & {});
export type ThermalState = "unknown" | "nominal" | "fair" | "serious" | "critical" | (string & {});

export interface PowerInfo {
	source: PowerSource;
	on_battery: boolean;
	has_battery: boolean;
	battery_percent: number;
	thermal: ThermalState;
	platform_supported: boolean;
}

export async function powerStatus(): Promise<PowerStatus> {
	const raw = await invoke<unknown>("power.status");
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError("invalid_response", "power.status: bridge returned invalid JSON", {
				cause,
			});
		}
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "power.status: bridge returned a non-object result", {
			cause: raw,
		});
	}
	return parsed as PowerStatus;
}

export async function powerInfo(): Promise<PowerInfo> {
	const raw = await invoke<unknown>("power.info");
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError("invalid_response", "power.info: bridge returned invalid JSON", {
				cause,
			});
		}
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "power.info: bridge returned a non-object result", {
			cause: raw,
		});
	}
	return parsed as PowerInfo;
}

export function onPowerStatusChange(handler: (status: PowerStatus) => void): Unsubscribe {
	return listen<PowerStatus>("power:status_changed", handler);
}

export const power = {
	status: powerStatus,
	info: powerInfo,
	onStatusChange: onPowerStatusChange,
} as const;

export type PowerClient = typeof power;
