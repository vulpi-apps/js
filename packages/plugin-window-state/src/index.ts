import { invoke, VulpiError } from "@vulpi-apps/api";

export interface SavedWindowState {
	label: string;
	x: number;
	y: number;
	width: number;
	height: number;
	has_position: boolean;
	maximized: boolean;
	fullscreen: boolean;
	visible: boolean;
	decorations: boolean;
}

export interface WindowStateTarget {
	windowId?: number;
	label?: string;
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

function serializeTarget(target?: WindowStateTarget): string {
	return JSON.stringify({
		...(target?.windowId !== undefined ? { window_id: target.windowId } : {}),
		...(target?.label ? { label: target.label } : {}),
	});
}

export async function saveWindowState(target?: WindowStateTarget): Promise<SavedWindowState> {
	const raw = await invoke<unknown>("window_state.save", serializeTarget(target));
	return parseJson<SavedWindowState>(raw, "window_state.save");
}

export async function restoreWindowState(target?: WindowStateTarget): Promise<SavedWindowState> {
	const raw = await invoke<unknown>("window_state.restore", serializeTarget(target));
	return parseJson<SavedWindowState>(raw, "window_state.restore");
}

export async function getWindowState(
	target?: WindowStateTarget,
): Promise<SavedWindowState | null> {
	const raw = await invoke<unknown>("window_state.get", serializeTarget(target));
	if (raw === null || raw === "null" || raw === "") {
		return null;
	}
	return parseJson<SavedWindowState>(raw, "window_state.get");
}

export async function clearWindowState(target?: WindowStateTarget): Promise<void> {
	await invoke("window_state.clear", serializeTarget(target));
}

export interface WindowStateClient {
	saveWindowState: typeof saveWindowState;
	restoreWindowState: typeof restoreWindowState;
	getWindowState: typeof getWindowState;
	clearWindowState: typeof clearWindowState;
}

export const windowState: WindowStateClient = Object.freeze({
	saveWindowState,
	restoreWindowState,
	getWindowState,
	clearWindowState,
});
