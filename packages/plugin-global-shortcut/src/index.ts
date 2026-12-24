import {
	invoke,
	listen,
	VulpiError,
	type Unsubscribe,
	type VulpiHandler,
} from "@vulpi-apps/api";

export type ShortcutTriggerState = "pressed" | "released";

export interface ShortcutEvent {
	id: string;
	shortcut: string;
	state: ShortcutTriggerState;
}

export interface ShortcutRecord {
	id: string;
	shortcut: string;
	description: string;
	status: "pending" | "registered" | "failed" | (string & {});
}

export interface RegisterShortcutOptions {
	id?: string;
	description?: string;
}

export interface UnregisterResult {
	ok: boolean;
	removed: boolean;
}

export interface UnregisterAllResult {
	ok: boolean;
	removed: number;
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

export function onShortcutTriggered(handler: VulpiHandler<ShortcutEvent>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError(
			"invalid_argument",
			"globalShortcut.onShortcutTriggered: handler must be a function",
		);
	}
	return listen<unknown>("global_shortcut:triggered", (raw) => {
		const parsed = parseJson<Partial<ShortcutEvent>>(raw, "global_shortcut:triggered");
		handler({
			id: String(parsed.id ?? ""),
			shortcut: String(parsed.shortcut ?? ""),
			state: parsed.state === "released" ? "released" : "pressed",
		});
	});
}

export async function register(
	shortcut: string,
	handler?: VulpiHandler<ShortcutEvent>,
	options?: RegisterShortcutOptions,
): Promise<{ record: ShortcutRecord; unlisten?: Unsubscribe }> {
	if (typeof shortcut !== "string" || shortcut.trim().length === 0) {
		throw new VulpiError(
			"invalid_argument",
			"globalShortcut.register: shortcut must be a non-empty string",
		);
	}
	const raw = await invoke<unknown>(
		"global_shortcut.register",
		JSON.stringify({
			shortcut: shortcut.trim(),
			...(options?.id ? { id: options.id } : {}),
			...(options?.description ? { description: options.description } : {}),
		}),
	);
	const record = parseJson<ShortcutRecord>(raw, "global_shortcut.register");
	if (typeof handler === "function") {
		const unlisten = onShortcutTriggered((ev) => {
			if (ev.id === record.id || ev.shortcut === record.shortcut) {
				handler(ev);
			}
		});
		return { record, unlisten };
	}
	return { record };
}

export async function unregister(shortcutOrId: string): Promise<UnregisterResult> {
	if (typeof shortcutOrId !== "string" || shortcutOrId.trim().length === 0) {
		throw new VulpiError(
			"invalid_argument",
			"globalShortcut.unregister: shortcutOrId must be a non-empty string",
		);
	}
	const raw = await invoke<unknown>(
		"global_shortcut.unregister",
		JSON.stringify({ shortcut: shortcutOrId.trim() }),
	);
	return parseJson<UnregisterResult>(raw, "global_shortcut.unregister");
}

export async function unregisterAll(): Promise<UnregisterAllResult> {
	const raw = await invoke<unknown>("global_shortcut.unregister_all", "{}");
	return parseJson<UnregisterAllResult>(raw, "global_shortcut.unregister_all");
}

export async function isRegistered(shortcutOrId: string): Promise<boolean> {
	if (typeof shortcutOrId !== "string" || shortcutOrId.trim().length === 0) {
		throw new VulpiError(
			"invalid_argument",
			"globalShortcut.isRegistered: shortcutOrId must be a non-empty string",
		);
	}
	const raw = await invoke<unknown>(
		"global_shortcut.is_registered",
		JSON.stringify({ shortcut: shortcutOrId.trim() }),
	);
	return parseBool(raw, "global_shortcut.is_registered");
}

export async function list(): Promise<ShortcutRecord[]> {
	const raw = await invoke<unknown>("global_shortcut.list", "{}");
	const parsed = parseJson<unknown>(raw, "global_shortcut.list");
	if (!Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "global_shortcut.list: expected array", {
			cause: raw,
		});
	}
	return parsed as ShortcutRecord[];
}

export interface GlobalShortcutClient {
	register: typeof register;
	unregister: typeof unregister;
	unregisterAll: typeof unregisterAll;
	isRegistered: typeof isRegistered;
	list: typeof list;
	onShortcutTriggered: typeof onShortcutTriggered;
}

export const globalShortcut: GlobalShortcutClient = Object.freeze({
	register,
	unregister,
	unregisterAll,
	isRegistered,
	list,
	onShortcutTriggered,
});
