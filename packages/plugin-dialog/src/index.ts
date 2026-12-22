import { invoke, VulpiError } from "@vulpi-apps/api";

export interface DialogFilter {
	name: string;
	extensions: string[];
}

export interface OpenDialogOptions {
	title?: string;
	directory?: boolean;
	multiple?: boolean;
	defaultPath?: string;
	filters?: DialogFilter[];
	grant?: boolean;
	grantPersistent?: boolean;
	exact?: boolean;
	webviewId?: string;
}

export interface SaveDialogOptions {
	title?: string;
	defaultPath?: string;
	defaultName?: string;
	filters?: DialogFilter[];
	confirmOverwrite?: boolean;
	grant?: boolean;
	grantPersistent?: boolean;
	exact?: boolean;
	webviewId?: string;
}

export interface DialogResult {
	cancelled: boolean;
	path: string;
	paths: string[];
	grantedIds: string[];
	granted_ids: string[];
	token?: string;
	tokens?: string[];
}

export interface ExactDialogResult extends DialogResult {
	token: string;
	tokens: string[];
}

export type MessageDialogKind = "info" | "warning" | "error" | "confirm";
export type MessageDialogButtons = "ok" | "ok_cancel" | "yes_no";

export interface MessageDialogOptions {
	kind?: MessageDialogKind;
	buttons?: MessageDialogButtons;
	title?: string;
	message: string;
	okLabel?: string;
	cancelLabel?: string;
}

export interface MessageDialogResult {
	confirmed: boolean;
	button: string;
}

interface WireDialogPayload {
	cancelled?: boolean;
	path?: string;
	paths?: string[];
	granted_ids?: string[];
	token?: string;
	tokens?: string[];
}

function parseJson<T>(raw: unknown, caller: string): T {
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as T;
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, { cause });
		}
	}
	if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
		return raw as T;
	}
	throw new VulpiError("invalid_response", `${caller}: invalid response payload`, { cause: raw });
}

function normalizeDialogResult(raw: unknown, caller: string): DialogResult {
	const parsed = parseJson<WireDialogPayload>(raw, caller);
	const granted = Array.isArray(parsed.granted_ids) ? parsed.granted_ids.map(String) : [];
	const tokens = Array.isArray(parsed.tokens) ? parsed.tokens.map(String) : undefined;
	const token =
		typeof parsed.token === "string" && parsed.token.length > 0
			? parsed.token
			: tokens && tokens.length > 0
				? tokens[0]
				: undefined;
	return {
		cancelled: Boolean(parsed.cancelled),
		path: typeof parsed.path === "string" ? parsed.path : "",
		paths: Array.isArray(parsed.paths) ? parsed.paths.map(String) : [],
		grantedIds: granted,
		granted_ids: granted,
		...(token !== undefined ? { token } : {}),
		...(tokens !== undefined ? { tokens } : {}),
	};
}

export async function open(options: OpenDialogOptions = {}): Promise<DialogResult> {
	const raw = await invoke<unknown>(
		"dialog.open",
		JSON.stringify({
			...(options.title ? { title: options.title } : {}),
			...(options.directory !== undefined ? { directory: Boolean(options.directory) } : {}),
			...(options.multiple !== undefined ? { multiple: Boolean(options.multiple) } : {}),
			...(options.defaultPath ? { default_path: options.defaultPath } : {}),
			...(options.filters ? { filters: options.filters } : {}),
			...(options.grant !== undefined ? { grant: Boolean(options.grant) } : {}),
			...(options.grantPersistent !== undefined
				? { grant_persistent: Boolean(options.grantPersistent) }
				: {}),
			...(options.exact !== undefined ? { exact: Boolean(options.exact) } : {}),
			...(options.webviewId ? { webview_id: options.webviewId } : {}),
		}),
	);
	return normalizeDialogResult(raw, "dialog.open");
}

export async function save(options: SaveDialogOptions = {}): Promise<DialogResult> {
	const raw = await invoke<unknown>(
		"dialog.save",
		JSON.stringify({
			...(options.title ? { title: options.title } : {}),
			...(options.defaultPath ? { default_path: options.defaultPath } : {}),
			...(options.defaultName ? { default_name: options.defaultName } : {}),
			...(options.filters ? { filters: options.filters } : {}),
			...(options.confirmOverwrite !== undefined
				? { confirm_overwrite: Boolean(options.confirmOverwrite) }
				: {}),
			...(options.grant !== undefined ? { grant: Boolean(options.grant) } : {}),
			...(options.grantPersistent !== undefined
				? { grant_persistent: Boolean(options.grantPersistent) }
				: {}),
			...(options.exact !== undefined ? { exact: Boolean(options.exact) } : {}),
			...(options.webviewId ? { webview_id: options.webviewId } : {}),
		}),
	);
	return normalizeDialogResult(raw, "dialog.save");
}

export async function openExact(
	options: Omit<OpenDialogOptions, "exact"> = {},
): Promise<ExactDialogResult> {
	const res = await open({ ...options, exact: true });
	const tokens = res.tokens ?? (res.token ? [res.token] : []);
	return {
		...res,
		token: res.token ?? tokens[0] ?? "",
		tokens,
	};
}

export async function saveExact(
	options: Omit<SaveDialogOptions, "exact"> = {},
): Promise<ExactDialogResult> {
	const res = await save({ ...options, exact: true });
	const tokens = res.tokens ?? (res.token ? [res.token] : []);
	return {
		...res,
		token: res.token ?? tokens[0] ?? "",
		tokens,
	};
}

export async function message(
	messageOrOptions: string | MessageDialogOptions,
	options?: Omit<MessageDialogOptions, "message">,
): Promise<MessageDialogResult> {
	const resolved: MessageDialogOptions =
		typeof messageOrOptions === "string"
			? { ...(options ?? {}), message: messageOrOptions }
			: messageOrOptions;
	if (!resolved || typeof resolved.message !== "string" || resolved.message.length === 0) {
		throw new VulpiError("invalid_argument", "dialog.message: message must be a non-empty string");
	}
	const raw = await invoke<unknown>(
		"dialog.message",
		JSON.stringify({
			kind: resolved.kind ?? "info",
			buttons: resolved.buttons ?? "ok",
			...(resolved.title ? { title: resolved.title } : {}),
			message: resolved.message,
			...(resolved.okLabel ? { ok_label: resolved.okLabel } : {}),
			...(resolved.cancelLabel ? { cancel_label: resolved.cancelLabel } : {}),
		}),
	);
	const parsed = parseJson<Partial<MessageDialogResult>>(raw, "dialog.message");
	return {
		confirmed: Boolean(parsed.confirmed),
		button: typeof parsed.button === "string" ? parsed.button : "",
	};
}

export async function confirm(
	messageText: string,
	options: Omit<MessageDialogOptions, "message" | "kind" | "buttons"> = {},
): Promise<boolean> {
	const res = await message({
		...options,
		kind: "confirm",
		buttons: "ok_cancel",
		message: messageText,
	});
	return res.confirmed;
}

export async function ask(
	messageText: string,
	options: Omit<MessageDialogOptions, "message" | "kind" | "buttons"> = {},
): Promise<boolean> {
	const res = await message({
		...options,
		kind: "confirm",
		buttons: "yes_no",
		message: messageText,
	});
	return res.confirmed;
}

export const dialog = {
	open,
	save,
	openExact,
	saveExact,
	message,
	confirm,
	ask,
} as const;

export type DialogClient = typeof dialog;
