import { invoke, listen, VulpiError, type Unsubscribe, type VulpiHandler } from "./index.js";

export type KeyboardResizeMode = "native" | "body" | "ionic" | "none";

export interface KeyboardEvent {
	visible: boolean;
	height_px: number;
	duration_ms: number;
}

const VALID_RESIZE_MODES = new Set<string>(["native", "body", "ionic", "none"]);

function normalizeKeyboardEvent(raw: unknown, defaultVisible: boolean): KeyboardEvent {
	let obj: Record<string, unknown> | null = null;
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (trimmed.startsWith("{")) {
			try {
				const parsed = JSON.parse(trimmed);
				if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
					obj = parsed as Record<string, unknown>;
				}
			} catch {
				// Fall through to defaults
			}
		}
	} else if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
		obj = raw as Record<string, unknown>;
	}
	return {
		visible: typeof obj?.visible === "boolean" ? obj.visible : defaultVisible,
		height_px: typeof obj?.height_px === "number" ? obj.height_px : 0,
		duration_ms: typeof obj?.duration_ms === "number" ? obj.duration_ms : 0,
	};
}

export async function keyboardShow(): Promise<void> {
	await invoke("keyboard.show");
}

export async function keyboardHide(): Promise<void> {
	await invoke("keyboard.hide");
}

export async function keyboardSetResizeMode(mode: KeyboardResizeMode): Promise<KeyboardResizeMode> {
	const normalized = typeof mode === "string" ? mode.trim().toLowerCase() : "";
	if (!VALID_RESIZE_MODES.has(normalized)) {
		throw new VulpiError(
			"invalid_argument",
			`keyboard.set_resize_mode: unsupported resize mode "${String(mode)}"`,
		);
	}
	const raw = await invoke<unknown>(
		"keyboard.set_resize_mode",
		JSON.stringify({ mode: normalized }),
	);
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch {
			// Leave as string if bridge returned scalar
		}
	}
	if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
		const m = (parsed as { mode?: unknown }).mode;
		if (typeof m === "string" && VALID_RESIZE_MODES.has(m)) {
			return m as KeyboardResizeMode;
		}
	}
	return normalized as KeyboardResizeMode;
}

export function onKeyboardWillShow(handler: VulpiHandler<KeyboardEvent>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "onKeyboardWillShow: handler must be a function");
	}
	return listen<unknown>("keyboard:will_show", (raw) => {
		handler(normalizeKeyboardEvent(raw, true));
	});
}

export function onKeyboardWillHide(handler: VulpiHandler<KeyboardEvent>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "onKeyboardWillHide: handler must be a function");
	}
	return listen<unknown>("keyboard:will_hide", (raw) => {
		handler(normalizeKeyboardEvent(raw, false));
	});
}

export const keyboard = {
	show: keyboardShow,
	hide: keyboardHide,
	setResizeMode: keyboardSetResizeMode,
	onWillShow: onKeyboardWillShow,
	onWillHide: onKeyboardWillHide,
} as const;

export type KeyboardClient = typeof keyboard;
