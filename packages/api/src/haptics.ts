import { invoke, VulpiError } from "./index.js";

export type ImpactStyle = "light" | "medium" | "heavy" | "soft" | "rigid";
export type NotificationType = "success" | "warning" | "error";

const VALID_IMPACT_STYLES = new Set<string>(["light", "medium", "heavy", "soft", "rigid"]);
const VALID_NOTIFICATION_TYPES = new Set<string>(["success", "warning", "error"]);

export async function hapticsImpact(style: ImpactStyle = "medium"): Promise<void> {
	const normalized = typeof style === "string" ? style.trim().toLowerCase() : "";
	if (!VALID_IMPACT_STYLES.has(normalized)) {
		throw new VulpiError("invalid_argument", `haptics.impact: unsupported impact style "${String(style)}"`);
	}
	await invoke("haptics.impact", JSON.stringify({ style: normalized }));
}

export async function hapticsNotification(type: NotificationType = "success"): Promise<void> {
	const normalized = typeof type === "string" ? type.trim().toLowerCase() : "";
	if (!VALID_NOTIFICATION_TYPES.has(normalized)) {
		throw new VulpiError(
			"invalid_argument",
			`haptics.notification: unsupported notification type "${String(type)}"`,
		);
	}
	await invoke("haptics.notification", JSON.stringify({ type: normalized }));
}

export async function hapticsSelection(): Promise<void> {
	await invoke("haptics.selection");
}

export async function hapticsVibrate(durationMs = 40): Promise<void> {
	if (typeof durationMs !== "number" || !Number.isInteger(durationMs) || durationMs <= 0 || durationMs > 5000) {
		throw new VulpiError(
			"invalid_argument",
			`haptics.vibrate: durationMs must be an integer between 1 and 5000, got ${String(durationMs)}`,
		);
	}
	await invoke("haptics.vibrate", JSON.stringify({ duration_ms: durationMs }));
}

export const haptics = {
	impact: hapticsImpact,
	notification: hapticsNotification,
	selection: hapticsSelection,
	vibrate: hapticsVibrate,
} as const;

export type HapticsClient = typeof haptics;
