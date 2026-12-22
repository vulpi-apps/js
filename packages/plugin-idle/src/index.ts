import { invoke, VulpiError } from "@vulpi-apps/api";

export async function start(): Promise<void> {
	await invoke<unknown>("idle.start");
}

export async function userIdleMs(): Promise<number | null> {
	const raw = await invoke<unknown>("idle.user_idle_ms");
	if (raw === null || raw === undefined || raw === "" || raw === "null") {
		return null;
	}
	if (typeof raw === "number") {
		if (!Number.isFinite(raw) || raw < 0) {
			throw new VulpiError("invalid_response", "idle.user_idle_ms: expected non-negative number", {
				cause: raw,
			});
		}
		return raw;
	}
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (trimmed.startsWith("{")) {
			try {
				const parsed = JSON.parse(trimmed) as { idle_ms?: unknown };
				if (parsed.idle_ms === null || parsed.idle_ms === undefined) return null;
				if (typeof parsed.idle_ms === "number" && Number.isFinite(parsed.idle_ms) && parsed.idle_ms >= 0) {
					return parsed.idle_ms;
				}
			} catch (cause) {
				throw new VulpiError("invalid_response", "idle.user_idle_ms: invalid JSON", { cause });
			}
		} else {
			const n = Number(trimmed);
			if (Number.isFinite(n) && n >= 0) {
				return n;
			}
		}
	}
	if (typeof raw === "object") {
		const obj = raw as { idle_ms?: unknown };
		if (obj.idle_ms === null || obj.idle_ms === undefined) return null;
		if (typeof obj.idle_ms === "number" && Number.isFinite(obj.idle_ms) && obj.idle_ms >= 0) {
			return obj.idle_ms;
		}
	}
	throw new VulpiError("invalid_response", "idle.user_idle_ms: invalid idle time value", {
		cause: raw,
	});
}

export const idle = {
	start,
	userIdleMs,
} as const;

export type IdleClient = typeof idle;
