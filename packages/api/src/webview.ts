import {
	invoke,
	listen,
	VulpiError,
	type Unsubscribe,
	type VulpiHandler,
} from "./index.js";
import type { RgbaColor } from "./window.js";

export interface WebviewTargetOptions {
	windowId?: number;
	label?: string;
}

export interface WebviewCookie {
	name: string;
	value: string;
	domain: string;
	path?: string;
	http_only?: boolean;
	httpOnly?: boolean;
	secure?: boolean;
	same_site?: "strict" | "lax" | "none" | string;
	sameSite?: "strict" | "lax" | "none" | string;
	expires?: number;
}

export interface DownloadRequestedEvent {
	request_id: string;
	window_id: number;
	url: string;
	suggested_filename: string;
	source_origin: string;
	is_trusted_origin: boolean;
}

export interface DownloadProgressEvent {
	id: string;
	kind: "progress";
	url: string;
	destination: string;
	received_bytes: number;
	total_bytes: number;
}

export interface DownloadFinishedEvent {
	id: string;
	kind: "finished";
	url: string;
	destination: string;
	success: boolean;
	error_message: string;
}

export type NewWindowAction = "deny" | "allow_in_current" | "open_managed_window";

export interface NewWindowRequestedEvent {
	request_id: string;
	window_id: number;
	source_label: string;
	url: string;
	source_origin: string;
	features: string;
}

export interface NewWindowResponseOptions extends WebviewTargetOptions {
	requestId: string;
	action: NewWindowAction;
	label?: string;
	title?: string;
	width?: number;
	height?: number;
}

export interface DownloadResponseOptions extends WebviewTargetOptions {
	requestId: string;
	allow: boolean;
	destination?: string;
}

export interface WebviewBoundsRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface WebviewAutoResize {
	proportional?: boolean;
	pinLeft?: boolean;
	pinTop?: boolean;
	pinRight?: boolean;
	pinBottom?: boolean;
	pin_left?: boolean;
	pin_top?: boolean;
	pin_right?: boolean;
	pin_bottom?: boolean;
}

export interface CreateChildWebviewOptions {
	label: string;
	url?: string;
	bounds: WebviewBoundsRect;
	autoResize?: WebviewAutoResize;
	hostWindowId?: number;
	hostLabel?: string;
	visible?: boolean;
	focused?: boolean;
	transparent?: boolean;
	backgroundColor?: RgbaColor;
	userAgent?: string;
	zoom?: number;
	zoomHotkeysEnabled?: boolean;
	incognito?: boolean;
	dataDirectory?: string;
	dataStoreIdentifier?: string;
	proxyUrl?: string;
}

export interface ChildWebviewSummary {
	label: string;
	host_window_id: number;
	host_label: string;
	url: string;
	bounds: WebviewBoundsRect;
	auto_resize: {
		proportional: boolean;
		pin_left: boolean;
		pin_top: boolean;
		pin_right: boolean;
		pin_bottom: boolean;
	};
	visible: boolean;
	focused: boolean;
}

function parseJson<T>(raw: unknown, caller: string): T {
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as T;
		} catch (err) {
			throw new VulpiError("invalid_response", `${caller}: invalid JSON response`, {
				cause: err,
			});
		}
	}
	return raw as T;
}

function targetFields(opts?: WebviewTargetOptions): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	if (opts?.windowId !== undefined) out.window_id = opts.windowId;
	if (opts?.label !== undefined) out.label = opts.label;
	return out;
}

function encodeColor(color: RgbaColor): Record<string, unknown> {
	if (typeof color === "string") {
		return { color };
	}
	return {
		r: color.r,
		g: color.g,
		b: color.b,
		a: color.a ?? 255,
	};
}

function encodeCookie(cookie: WebviewCookie): Record<string, unknown> {
	return {
		name: cookie.name,
		value: cookie.value,
		domain: cookie.domain,
		path: cookie.path ?? "/",
		http_only: Boolean(cookie.http_only ?? cookie.httpOnly ?? false),
		secure: Boolean(cookie.secure ?? false),
		same_site: cookie.same_site ?? cookie.sameSite ?? "lax",
		expires: cookie.expires ?? 0,
	};
}

function encodeAutoResize(ar?: WebviewAutoResize): Record<string, unknown> {
	return {
		proportional: Boolean(ar?.proportional ?? false),
		pin_left: ar?.pin_left ?? ar?.pinLeft ?? true,
		pin_top: ar?.pin_top ?? ar?.pinTop ?? true,
		pin_right: Boolean(ar?.pin_right ?? ar?.pinRight ?? false),
		pin_bottom: Boolean(ar?.pin_bottom ?? ar?.pinBottom ?? false),
	};
}

// --- #266: Zoom, Background Color, User-Agent, Initialization Scripts ---

export async function setWebviewZoom(factor: number, options?: WebviewTargetOptions): Promise<number> {
	if (typeof factor !== "number" || !Number.isFinite(factor) || factor < 0.1 || factor > 10.0) {
		throw new VulpiError("invalid_argument", "webview.set_zoom: factor must be in 0.1..10.0");
	}
	const raw = await invoke<unknown>(
		"webview.set_zoom",
		JSON.stringify({ ...targetFields(options), factor }),
	);
	const parsed = parseJson<{ factor?: number }>(raw, "webview.set_zoom");
	return parsed.factor ?? factor;
}

export async function getWebviewZoom(options?: WebviewTargetOptions): Promise<number> {
	const raw = await invoke<unknown>(
		"webview.get_zoom",
		JSON.stringify(targetFields(options)),
	);
	const parsed = parseJson<{ factor?: number }>(raw, "webview.get_zoom");
	return parsed.factor ?? 1.0;
}

export async function setWebviewBackgroundColor(
	color: RgbaColor,
	options?: WebviewTargetOptions,
): Promise<void> {
	await invoke(
		"webview.set_background_color",
		JSON.stringify({ ...targetFields(options), ...encodeColor(color) }),
	);
}

export async function setWebviewUserAgent(
	userAgent: string,
	options?: WebviewTargetOptions,
): Promise<void> {
	await invoke(
		"webview.set_user_agent",
		JSON.stringify({ ...targetFields(options), user_agent: userAgent }),
	);
}

export async function addWebviewInitScript(
	script: string,
	options?: WebviewTargetOptions & { forAllFrames?: boolean },
): Promise<void> {
	if (typeof script !== "string" || script.trim().length === 0) {
		throw new VulpiError("invalid_argument", "webview.add_init_script: script must be non-empty");
	}
	await invoke(
		"webview.add_init_script",
		JSON.stringify({
			...targetFields(options),
			script,
			for_all_frames: Boolean(options?.forAllFrames ?? false),
		}),
	);
}

// --- #267: Cookie Access & Clearing Browsing Data (explicit capability required) ---

export async function getWebviewCookies(options?: WebviewTargetOptions): Promise<WebviewCookie[]> {
	const raw = await invoke<unknown>(
		"webview.cookies",
		JSON.stringify(targetFields(options)),
	);
	const parsed = parseJson<unknown>(raw, "webview.cookies");
	if (!Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "webview.cookies: expected array");
	}
	return parsed as WebviewCookie[];
}

export async function getWebviewCookiesForUrl(
	url: string,
	options?: WebviewTargetOptions,
): Promise<WebviewCookie[]> {
	if (typeof url !== "string" || url.trim().length === 0) {
		throw new VulpiError("invalid_argument", "webview.cookies_for_url: url must be non-empty");
	}
	const raw = await invoke<unknown>(
		"webview.cookies_for_url",
		JSON.stringify({ ...targetFields(options), url }),
	);
	const parsed = parseJson<unknown>(raw, "webview.cookies_for_url");
	if (!Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "webview.cookies_for_url: expected array");
	}
	return parsed as WebviewCookie[];
}

export async function setWebviewCookie(
	cookie: WebviewCookie,
	options?: WebviewTargetOptions,
): Promise<void> {
	await invoke(
		"webview.set_cookie",
		JSON.stringify({ ...targetFields(options), cookie: encodeCookie(cookie) }),
	);
}

export async function deleteWebviewCookie(
	cookie: Pick<WebviewCookie, "name" | "domain" | "path">,
	options?: WebviewTargetOptions,
): Promise<void> {
	await invoke(
		"webview.delete_cookie",
		JSON.stringify({
			...targetFields(options),
			cookie: {
				name: cookie.name,
				domain: cookie.domain,
				path: cookie.path ?? "/",
			},
		}),
	);
}

export async function clearWebviewBrowsingData(options?: WebviewTargetOptions): Promise<void> {
	await invoke("webview.clear_browsing_data", JSON.stringify(targetFields(options)));
}

// --- #268: Downloads & Host-Answered window.open ---

export async function setWebviewDownloadHandler(
	enabled: boolean,
	options?: WebviewTargetOptions & { timeoutMs?: number },
): Promise<void> {
	await invoke(
		"webview.set_download_handler",
		JSON.stringify({
			...targetFields(options),
			enabled,
			...(options?.timeoutMs !== undefined ? { timeout_ms: options.timeoutMs } : {}),
		}),
	);
}

export async function respondWebviewDownload(options: DownloadResponseOptions): Promise<void> {
	await invoke(
		"webview.respond_download",
		JSON.stringify({
			...targetFields(options),
			request_id: options.requestId,
			allow: options.allow,
			...(options.destination !== undefined ? { destination: options.destination } : {}),
		}),
	);
}

export async function setWebviewNewWindowHandler(
	enabled: boolean,
	options?: WebviewTargetOptions & { timeoutMs?: number },
): Promise<void> {
	await invoke(
		"webview.set_new_window_handler",
		JSON.stringify({
			...targetFields(options),
			enabled,
			...(options?.timeoutMs !== undefined ? { timeout_ms: options.timeoutMs } : {}),
		}),
	);
}

export async function respondWebviewNewWindow(options: NewWindowResponseOptions): Promise<void> {
	await invoke(
		"webview.respond_new_window",
		JSON.stringify({
			...targetFields(options),
			request_id: options.requestId,
			action: options.action,
			...(options.label !== undefined ? { label: options.label } : {}),
			...(options.title !== undefined ? { title: options.title } : {}),
			...(options.width !== undefined ? { width: options.width } : {}),
			...(options.height !== undefined ? { height: options.height } : {}),
		}),
	);
}

export function onDownloadRequested(handler: VulpiHandler<DownloadRequestedEvent>): Unsubscribe {
	return listen<DownloadRequestedEvent>("webview:download_requested", handler);
}

export function onDownloadProgress(handler: VulpiHandler<DownloadProgressEvent>): Unsubscribe {
	return listen<DownloadProgressEvent>("webview:download_progress", handler);
}

export function onDownloadFinished(handler: VulpiHandler<DownloadFinishedEvent>): Unsubscribe {
	return listen<DownloadFinishedEvent>("webview:download_finished", handler);
}

export function onNewWindowRequested(handler: VulpiHandler<NewWindowRequestedEvent>): Unsubscribe {
	return listen<NewWindowRequestedEvent>("webview:new_window_requested", handler);
}

// --- #269: Multiple Positioned Child Webviews in One Window ---

export async function createChildWebview(
	options: CreateChildWebviewOptions,
): Promise<ChildWebview> {
	const payload: Record<string, unknown> = {
		label: options.label,
		url: options.url ?? "",
		bounds: options.bounds,
		auto_resize: encodeAutoResize(options.autoResize),
		visible: options.visible ?? true,
		focused: Boolean(options.focused ?? false),
		transparent: Boolean(options.transparent ?? false),
		zoom_hotkeys_enabled: options.zoomHotkeysEnabled ?? true,
		incognito: Boolean(options.incognito ?? false),
	};
	if (options.hostWindowId !== undefined) payload.host_window_id = options.hostWindowId;
	if (options.hostLabel !== undefined) payload.host_label = options.hostLabel;
	if (options.backgroundColor !== undefined) {
		payload.background_color = encodeColor(options.backgroundColor);
	}
	if (options.userAgent !== undefined) payload.user_agent = options.userAgent;
	if (options.zoom !== undefined) payload.zoom = options.zoom;
	if (options.dataDirectory !== undefined) payload.data_directory = options.dataDirectory;
	if (options.dataStoreIdentifier !== undefined) {
		payload.data_store_identifier = options.dataStoreIdentifier;
	}
	if (options.proxyUrl !== undefined) payload.proxy_url = options.proxyUrl;
	const raw = await invoke<unknown>("webview.create_child", JSON.stringify(payload));
	const summary = parseJson<ChildWebviewSummary>(raw, "webview.create_child");
	return new ChildWebview(summary);
}

export async function listChildWebviews(hostWindowId?: number): Promise<ChildWebviewSummary[]> {
	const raw = await invoke<unknown>(
		"webview.list_children",
		JSON.stringify(hostWindowId !== undefined ? { host_window_id: hostWindowId } : {}),
	);
	const parsed = parseJson<unknown>(raw, "webview.list_children");
	if (!Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "webview.list_children: expected array");
	}
	return parsed as ChildWebviewSummary[];
}

export async function setChildWebviewBounds(
	label: string,
	bounds: WebviewBoundsRect,
): Promise<void> {
	await invoke("webview.set_child_bounds", JSON.stringify({ label, bounds }));
}

export async function setChildWebviewAutoResize(
	label: string,
	autoResize: WebviewAutoResize,
): Promise<void> {
	await invoke(
		"webview.set_child_auto_resize",
		JSON.stringify({ label, auto_resize: encodeAutoResize(autoResize) }),
	);
}

export async function focusChildWebview(label: string, hostWindowId?: number): Promise<void> {
	await invoke(
		"webview.focus_child",
		JSON.stringify({
			label,
			...(hostWindowId !== undefined ? { host_window_id: hostWindowId } : {}),
		}),
	);
}

export async function setChildWebviewVisible(label: string, visible: boolean): Promise<void> {
	await invoke("webview.set_child_visible", JSON.stringify({ label, visible }));
}

export async function navigateChildWebview(label: string, url: string): Promise<void> {
	await invoke("webview.navigate_child", JSON.stringify({ label, url }));
}

export async function closeChildWebview(label: string): Promise<void> {
	await invoke("webview.close_child", JSON.stringify({ label }));
}

export class ChildWebview {
	readonly label: string;
	readonly hostWindowId: number;
	readonly hostLabel: string;
	url: string;
	bounds: WebviewBoundsRect;
	visible: boolean;
	focused: boolean;

	constructor(summary: ChildWebviewSummary) {
		this.label = summary.label;
		this.hostWindowId = summary.host_window_id;
		this.hostLabel = summary.host_label;
		this.url = summary.url;
		this.bounds = summary.bounds;
		this.visible = summary.visible;
		this.focused = summary.focused;
	}

	async setBounds(bounds: WebviewBoundsRect): Promise<void> {
		await setChildWebviewBounds(this.label, bounds);
		this.bounds = bounds;
	}

	async setAutoResize(autoResize: WebviewAutoResize): Promise<void> {
		await setChildWebviewAutoResize(this.label, autoResize);
	}

	async focus(): Promise<void> {
		await focusChildWebview(this.label, this.hostWindowId);
		this.focused = true;
	}

	async setVisible(visible: boolean): Promise<void> {
		await setChildWebviewVisible(this.label, visible);
		this.visible = visible;
	}

	async navigate(url: string): Promise<void> {
		await navigateChildWebview(this.label, url);
		this.url = url;
	}

	async close(): Promise<void> {
		await closeChildWebview(this.label);
	}
}

export const webview = {
	setZoom: setWebviewZoom,
	getZoom: getWebviewZoom,
	setBackgroundColor: setWebviewBackgroundColor,
	setUserAgent: setWebviewUserAgent,
	addInitScript: addWebviewInitScript,
	cookies: getWebviewCookies,
	cookiesForUrl: getWebviewCookiesForUrl,
	setCookie: setWebviewCookie,
	deleteCookie: deleteWebviewCookie,
	clearBrowsingData: clearWebviewBrowsingData,
	setDownloadHandler: setWebviewDownloadHandler,
	respondDownload: respondWebviewDownload,
	setNewWindowHandler: setWebviewNewWindowHandler,
	respondNewWindow: respondWebviewNewWindow,
	onDownloadRequested,
	onDownloadProgress,
	onDownloadFinished,
	onNewWindowRequested,
	createChild: createChildWebview,
	listChildren: listChildWebviews,
	setChildBounds: setChildWebviewBounds,
	setChildAutoResize: setChildWebviewAutoResize,
	focusChild: focusChildWebview,
	setChildVisible: setChildWebviewVisible,
	navigateChild: navigateChildWebview,
	closeChild: closeChildWebview,
} as const;

export type WebviewClient = typeof webview;
