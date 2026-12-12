import { invoke, listen, VulpiError, type Unsubscribe } from "@vulpi-apps/api";

export interface PowerStatus {
	on_ac: boolean;
	on_battery: boolean;
	battery_percent: number | null;
	charging: boolean;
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

export function onPowerStatusChange(handler: (status: PowerStatus) => void): Unsubscribe {
	return listen<PowerStatus>("power:status_changed", handler);
}

export const power = {
	status: powerStatus,
	onStatusChange: onPowerStatusChange,
} as const;

export type PowerClient = typeof power;
