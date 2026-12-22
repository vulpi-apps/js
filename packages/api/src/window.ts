import { emit, invoke, listen, VulpiError, type Unsubscribe, type VulpiHandler } from "./index.js";
import { setStatusBar, type StatusBarOptions } from "./mobile.js";

export interface WindowSize {
	width: number;
	height: number;
	frameKnown?: boolean;
}

export interface WindowPosition {
	x: number;
	y: number;
}

export interface MonitorWorkArea {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface MonitorInfo {
	name: string;
	x: number;
	y: number;
	width: number;
	height: number;
	scale_factor: number;
	is_primary: boolean;
	workArea: MonitorWorkArea;
	work_area?: MonitorWorkArea;
}

export type GdkBackend = "x11" | "wayland" | "macos" | "windows" | "android" | "ios" | (string & {});

export type DragDropEventKind = "enter" | "over" | "drop" | "leave";

export interface DragDropEvent {
	kind: DragDropEventKind;
	paths: string[];
	x: number;
	y: number;
}

export interface GrantEntryLike {
	id: string;
	path: string;
	mode: string;
	persistent: boolean;
	webview_id?: string;
	expires_at?: number | null;
}

export type SnapshotFormat = "png" | "jpeg" | "jpg";

export interface CaptureSnapshotOptions {
	windowId?: number;
	format?: SnapshotFormat;
	quality?: number;
	width?: number;
	height?: number;
}

export interface SnapshotResult {
	format: "png" | "jpeg";
	mime_type: string;
	bytes_len: number;
	data_b64: string;
}

export interface WebviewHandle {
	readonly label: string;
	readonly windowId: number;
	captureSnapshot(options?: Omit<CaptureSnapshotOptions, "windowId">): Promise<SnapshotResult>;
	onDragDropEvent(handler: VulpiHandler<DragDropEvent>): Unsubscribe;
}

export interface WindowOptions {
	label?: string;
	windowId?: number;
}

export interface WindowHandle {
	readonly label: string;
	readonly windowId: number;
	setTitle(title: string): Promise<void>;
	show(): Promise<void>;
	hide(): Promise<void>;
	setFocus(): Promise<void>;
	focus(): Promise<void>;
	isFocused(): Promise<boolean>;
	setSize(size: WindowSize, logical?: boolean): Promise<void>;
	setSize(width: number, height: number, logical?: boolean): Promise<void>;
	resize(width: number, height: number, logical?: boolean): Promise<void>;
	setPosition(position: WindowPosition, logical?: boolean): Promise<void>;
	setPosition(x: number, y: number, logical?: boolean): Promise<void>;
	maximize(): Promise<void>;
	unmaximize(): Promise<void>;
	minimize(): Promise<void>;
	unminimize(): Promise<void>;
	isMaximized(): Promise<boolean>;
	/**
	 * Returns whether the window is currently minimized.
	 *
	 * Note: On Linux Wayland (`xdg-shell`), the compositor does not expose
	 * minimized state to clients, so this method always resolves to `false`
	 * on Wayland. X11, macOS, and Windows report the actual minimized state.
	 */
	isMinimized(): Promise<boolean>;
	/** Returns whether the window is currently visible. */
	isVisible(): Promise<boolean>;
	isFullscreen(): Promise<boolean>;
	setFullscreen(fullscreen: boolean): Promise<void>;
	innerSize(): Promise<WindowSize>;
	outerSize(): Promise<WindowSize>;
	minSize(): Promise<WindowSize>;
	outerPosition(): Promise<WindowPosition>;
	scaleFactor(): Promise<number>;
	availableMonitors(): Promise<MonitorInfo[]>;
	primaryMonitor(): Promise<MonitorInfo | null>;
	openDevtools(): Promise<void>;
	gdkBackend(): Promise<GdkBackend>;
	setStatusBar(options?: Omit<StatusBarOptions, "windowId">): Promise<void>;
	captureSnapshot(options?: Omit<CaptureSnapshotOptions, "windowId">): Promise<SnapshotResult>;
	close(): Promise<void>;
	onMoved(handler: VulpiHandler<WindowPosition>): Unsubscribe;
	onResized(handler: VulpiHandler<WindowSize>): Unsubscribe;
	onDragDropEvent(handler: VulpiHandler<DragDropEvent>): Unsubscribe;
	emit(event: string, payload?: unknown): Promise<void>;
}

function parseBool(raw: unknown, caller: string): boolean {
	if (typeof raw === "boolean") return raw;
	if (typeof raw === "string") {
		const normalized = raw.trim().toLowerCase();
		if (normalized === "true" || normalized === "1") return true;
		if (normalized === "false" || normalized === "0") return false;
	}
	throw new VulpiError("invalid_response", `${caller}: expected boolean result`, { cause: raw });
}

function parseNumber(raw: unknown, caller: string): number {
	if (typeof raw === "number" && Number.isFinite(raw)) return raw;
	if (typeof raw === "string" && raw.trim().length > 0) {
		const n = Number(raw.trim());
		if (Number.isFinite(n)) return n;
	}
	throw new VulpiError("invalid_response", `${caller}: expected numeric result`, { cause: raw });
}

function parseJson<T>(raw: unknown, caller: string): T {
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as T;
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, { cause });
		}
	}
	if (raw !== null && typeof raw === "object") {
		return raw as T;
	}
	throw new VulpiError("invalid_response", `${caller}: unexpected non-JSON response`, { cause: raw });
}

function windowIdPayload(windowId: number): string {
	return JSON.stringify({ window_id: windowId });
}

function normalizePositionPayload(raw: unknown): WindowPosition {
	const obj = parseJson<Partial<WindowPosition>>(raw, "window:moved");
	return {
		x: typeof obj.x === "number" ? obj.x : Number(obj.x ?? 0),
		y: typeof obj.y === "number" ? obj.y : Number(obj.y ?? 0),
	};
}

function normalizeSizePayload(raw: unknown): WindowSize {
	const obj = parseJson<Partial<WindowSize>>(raw, "window:resized");
	return {
		width: typeof obj.width === "number" ? obj.width : Number(obj.width ?? 0),
		height: typeof obj.height === "number" ? obj.height : Number(obj.height ?? 0),
	};
}

function normalizeMonitorInfo(raw: unknown): MonitorInfo {
	const obj = (raw && typeof raw === "object" ? raw : {}) as Partial<MonitorInfo> & {
		work_area?: Partial<MonitorWorkArea>;
		workArea?: Partial<MonitorWorkArea>;
	};
	const x = typeof obj.x === "number" ? obj.x : Number(obj.x ?? 0);
	const y = typeof obj.y === "number" ? obj.y : Number(obj.y ?? 0);
	const width = typeof obj.width === "number" ? obj.width : Number(obj.width ?? 0);
	const height = typeof obj.height === "number" ? obj.height : Number(obj.height ?? 0);
	const rawWa = obj.workArea ?? obj.work_area;
	const workArea: MonitorWorkArea =
		rawWa && typeof rawWa === "object"
			? {
					x: typeof rawWa.x === "number" ? rawWa.x : Number(rawWa.x ?? x),
					y: typeof rawWa.y === "number" ? rawWa.y : Number(rawWa.y ?? y),
					width: typeof rawWa.width === "number" ? rawWa.width : Number(rawWa.width ?? width),
					height: typeof rawWa.height === "number" ? rawWa.height : Number(rawWa.height ?? height),
				}
			: { x, y, width, height };
	return {
		name: typeof obj.name === "string" ? obj.name : String(obj.name ?? ""),
		x,
		y,
		width,
		height,
		scale_factor:
			typeof obj.scale_factor === "number" ? obj.scale_factor : Number(obj.scale_factor ?? 1),
		is_primary: Boolean(obj.is_primary),
		workArea,
		work_area: workArea,
	};
}

function normalizeDragDropPayload(raw: unknown): DragDropEvent {
	const obj = parseJson<Partial<DragDropEvent>>(raw, "file_drop:event");
	const kindRaw = String(obj.kind ?? "leave").toLowerCase();
	const kind: DragDropEventKind =
		kindRaw === "enter" || kindRaw === "over" || kindRaw === "drop" || kindRaw === "leave"
			? kindRaw
			: "leave";
	return {
		kind,
		paths: Array.isArray(obj.paths) ? obj.paths.map(String) : [],
		x: typeof obj.x === "number" ? obj.x : Number(obj.x ?? 0),
		y: typeof obj.y === "number" ? obj.y : Number(obj.y ?? 0),
	};
}

export function getCurrentWindow(labelOrOptions: string | WindowOptions = "main"): WindowHandle {
	let label = "main";
	let windowId = 0;

	if (typeof labelOrOptions === "string") {
		if (labelOrOptions.length === 0) {
			throw new VulpiError("invalid_argument", "getCurrentWindow: label must be a non-empty string");
		}
		label = labelOrOptions;
	} else if (labelOrOptions && typeof labelOrOptions === "object") {
		label = labelOrOptions.label ?? "main";
		if (typeof label !== "string" || label.length === 0) {
			throw new VulpiError("invalid_argument", "getCurrentWindow: label must be a non-empty string");
		}
		if (labelOrOptions.windowId !== undefined) {
			if (!Number.isInteger(labelOrOptions.windowId) || labelOrOptions.windowId < 0) {
				throw new VulpiError(
					"invalid_argument",
					"getCurrentWindow: windowId must be a non-negative integer",
				);
			}
			windowId = labelOrOptions.windowId;
		}
	}

	async function setSizeImpl(
		sizeOrWidth: WindowSize | number,
		logicalOrHeight?: boolean | number,
		maybeLogical?: boolean,
	): Promise<void> {
		let width: number;
		let height: number;
		let logical = true;
		if (typeof sizeOrWidth === "number") {
			width = sizeOrWidth;
			height = Number(logicalOrHeight);
			logical = maybeLogical ?? true;
		} else {
			if (!sizeOrWidth || typeof sizeOrWidth !== "object") {
				throw new VulpiError("invalid_argument", "window.setSize: size must be an object or numbers");
			}
			width = sizeOrWidth.width;
			height = sizeOrWidth.height;
			logical = typeof logicalOrHeight === "boolean" ? logicalOrHeight : true;
		}
		if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
			throw new VulpiError(
				"invalid_argument",
				"window.setSize: width and height must be positive numbers",
			);
		}
		await invoke(
			"window.set_size",
			JSON.stringify({ window_id: windowId, width, height, logical }),
		);
	}

	async function setPositionImpl(
		posOrX: WindowPosition | number,
		logicalOrY?: boolean | number,
		maybeLogical?: boolean,
	): Promise<void> {
		let x: number;
		let y: number;
		let logical = true;
		if (typeof posOrX === "number") {
			x = posOrX;
			y = Number(logicalOrY);
			logical = maybeLogical ?? true;
		} else {
			if (!posOrX || typeof posOrX !== "object") {
				throw new VulpiError(
					"invalid_argument",
					"window.setPosition: position must be an object or numbers",
				);
			}
			x = posOrX.x;
			y = posOrX.y;
			logical = typeof logicalOrY === "boolean" ? logicalOrY : true;
		}
		if (!Number.isFinite(x) || !Number.isFinite(y)) {
			throw new VulpiError("invalid_argument", "window.setPosition: x and y must be finite numbers");
		}
		await invoke(
			"window.set_position",
			JSON.stringify({ window_id: windowId, x, y, logical }),
		);
	}

	return {
		label,
		windowId,
		async setTitle(title: string) {
			if (typeof title !== "string" || title.length === 0) {
				throw new VulpiError("invalid_argument", "window.setTitle: title must be non-empty");
			}
			await invoke("window.set_title", JSON.stringify({ window_id: windowId, title }));
		},
		async show() {
			await invoke("window.show", windowIdPayload(windowId));
		},
		async hide() {
			await invoke("window.hide", windowIdPayload(windowId));
		},
		async setFocus() {
			await invoke("window.focus", windowIdPayload(windowId));
		},
		async focus() {
			await invoke("window.focus", windowIdPayload(windowId));
		},
		async isFocused() {
			const raw = await invoke<unknown>("window.is_focused", windowIdPayload(windowId));
			return parseBool(raw, "window.is_focused");
		},
		setSize: setSizeImpl as WindowHandle["setSize"],
		async resize(width: number, height: number, logical = true) {
			await setSizeImpl(width, height, logical);
		},
		setPosition: setPositionImpl as WindowHandle["setPosition"],
		async maximize() {
			await invoke("window.maximize", windowIdPayload(windowId));
		},
		async unmaximize() {
			await invoke("window.unmaximize", windowIdPayload(windowId));
		},
		async minimize() {
			await invoke("window.minimize", windowIdPayload(windowId));
		},
		async unminimize() {
			await invoke("window.unminimize", windowIdPayload(windowId));
		},
		async isMaximized() {
			const raw = await invoke<unknown>("window.is_maximized", windowIdPayload(windowId));
			return parseBool(raw, "window.is_maximized");
		},
		async isMinimized() {
			const raw = await invoke<unknown>("window.is_minimized", windowIdPayload(windowId));
			return parseBool(raw, "window.is_minimized");
		},
		async isVisible() {
			const raw = await invoke<unknown>("window.is_visible", windowIdPayload(windowId));
			return parseBool(raw, "window.is_visible");
		},
		async isFullscreen() {
			const raw = await invoke<unknown>("window.is_fullscreen", windowIdPayload(windowId));
			return parseBool(raw, "window.is_fullscreen");
		},
		async setFullscreen(fullscreen: boolean) {
			await invoke(
				"window.set_fullscreen",
				JSON.stringify({ window_id: windowId, fullscreen: Boolean(fullscreen) }),
			);
		},
		async innerSize() {
			const raw = await invoke<unknown>("window.inner_size", windowIdPayload(windowId));
			return parseJson<WindowSize>(raw, "window.inner_size");
		},
		async outerSize() {
			const raw = await invoke<unknown>("window.outer_size", windowIdPayload(windowId));
			const parsed = parseJson<Partial<WindowSize> & { frame_known?: boolean }>(
				raw,
				"window.outer_size",
			);
			const width = typeof parsed.width === "number" ? parsed.width : Number(parsed.width ?? 0);
			const height = typeof parsed.height === "number" ? parsed.height : Number(parsed.height ?? 0);
			const fk = parsed.frameKnown ?? parsed.frame_known;
			return fk !== undefined ? { width, height, frameKnown: Boolean(fk) } : { width, height };
		},
		async minSize() {
			const raw = await invoke<unknown>("window.min_size", windowIdPayload(windowId));
			const parsed = parseJson<Partial<WindowSize>>(raw, "window.min_size");
			return {
				width: typeof parsed.width === "number" ? parsed.width : Number(parsed.width ?? 0),
				height: typeof parsed.height === "number" ? parsed.height : Number(parsed.height ?? 0),
			};
		},
		async outerPosition() {
			const raw = await invoke<unknown>("window.outer_position", windowIdPayload(windowId));
			return parseJson<WindowPosition>(raw, "window.outer_position");
		},
		async scaleFactor() {
			const raw = await invoke<unknown>("window.scale_factor", windowIdPayload(windowId));
			return parseNumber(raw, "window.scale_factor");
		},
		async availableMonitors() {
			const raw = await invoke<unknown>("window.available_monitors", windowIdPayload(windowId));
			const parsed = parseJson<unknown>(raw, "window.available_monitors");
			if (!Array.isArray(parsed)) {
				throw new VulpiError("invalid_response", "window.available_monitors: expected array", {
					cause: raw,
				});
			}
			return parsed.map(normalizeMonitorInfo);
		},
		async primaryMonitor() {
			const raw = await invoke<unknown>("window.primary_monitor", windowIdPayload(windowId));
			if (raw === null || raw === "null" || raw === "") {
				return null;
			}
			return normalizeMonitorInfo(parseJson<unknown>(raw, "window.primary_monitor"));
		},
		async openDevtools() {
			await invoke("window.open_devtools", windowIdPayload(windowId));
		},
		async gdkBackend() {
			const raw = await invoke<unknown>("window.gdk_backend", windowIdPayload(windowId));
			return String(raw ?? "");
		},
		async setStatusBar(options: Omit<StatusBarOptions, "windowId"> = {}) {
			await setStatusBar({ ...options, windowId });
		},
		async captureSnapshot(options: Omit<CaptureSnapshotOptions, "windowId"> = {}) {
			return captureSnapshot({ ...options, windowId });
		},
		async close() {
			await invoke("window.close", windowIdPayload(windowId));
		},
		onMoved(handler: VulpiHandler<WindowPosition>): Unsubscribe {
			if (typeof handler !== "function") {
				throw new VulpiError("invalid_argument", "window.onMoved: handler must be a function");
			}
			return listen<unknown>("window:moved", (raw) => {
				handler(normalizePositionPayload(raw));
			});
		},
		onResized(handler: VulpiHandler<WindowSize>): Unsubscribe {
			if (typeof handler !== "function") {
				throw new VulpiError("invalid_argument", "window.onResized: handler must be a function");
			}
			return listen<unknown>("window:resized", (raw) => {
				handler(normalizeSizePayload(raw));
			});
		},
		onDragDropEvent(handler: VulpiHandler<DragDropEvent>): Unsubscribe {
			if (typeof handler !== "function") {
				throw new VulpiError(
					"invalid_argument",
					"window.onDragDropEvent: handler must be a function",
				);
			}
			return listen<unknown>("file_drop:event", (raw) => {
				handler(normalizeDragDropPayload(raw));
			});
		},
		async emit(event: string, payload?: unknown) {
			await emit(event, payload);
		},
	};
}

export async function captureSnapshot(options: CaptureSnapshotOptions = {}): Promise<SnapshotResult> {
	const format = (options.format ?? "png").trim().toLowerCase();
	if (format !== "png" && format !== "jpeg" && format !== "jpg") {
		throw new VulpiError(
			"invalid_argument",
			`webview.capture_snapshot: unsupported snapshot format "${String(options.format)}"`,
		);
	}
	const quality = options.quality ?? 90;
	if (typeof quality !== "number" || !Number.isInteger(quality) || quality < 1 || quality > 100) {
		throw new VulpiError(
			"invalid_argument",
			"webview.capture_snapshot: quality must be an integer between 1 and 100",
		);
	}
	const width = options.width ?? 0;
	const height = options.height ?? 0;
	if (
		typeof width !== "number" ||
		!Number.isInteger(width) ||
		width < 0 ||
		typeof height !== "number" ||
		!Number.isInteger(height) ||
		height < 0
	) {
		throw new VulpiError(
			"invalid_argument",
			"webview.capture_snapshot: width and height must be non-negative integers",
		);
	}
	const raw = await invoke<unknown>(
		"webview.capture_snapshot",
		JSON.stringify({
			window_id: options.windowId ?? 0,
			format: format === "jpg" ? "jpeg" : format,
			quality,
			width,
			height,
		}),
	);
	const parsed = parseJson<Partial<SnapshotResult>>(raw, "webview.capture_snapshot");
	const normFmt = parsed.format === "jpeg" ? "jpeg" : "png";
	return {
		format: normFmt,
		mime_type:
			typeof parsed.mime_type === "string" && parsed.mime_type.length > 0
				? parsed.mime_type
				: normFmt === "jpeg"
					? "image/jpeg"
					: "image/png",
		bytes_len: typeof parsed.bytes_len === "number" ? parsed.bytes_len : 0,
		data_b64: typeof parsed.data_b64 === "string" ? parsed.data_b64 : "",
	};
}

export function getWindow(windowId: number): WindowHandle {
	return getCurrentWindow({ windowId });
}

export function getCurrentWebview(labelOrOptions: string | WindowOptions = "main"): WebviewHandle {
	const win = getCurrentWindow(labelOrOptions);
	return {
		label: win.label,
		windowId: win.windowId,
		captureSnapshot: win.captureSnapshot,
		onDragDropEvent: win.onDragDropEvent,
	};
}

export async function draggedFilePaths(): Promise<string[]> {
	const raw = await invoke<unknown>("file_drop.dragged_paths");
	if (Array.isArray(raw)) return raw.map(String);
	const parsed = parseJson<unknown>(raw, "file_drop.dragged_paths");
	if (!Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "file_drop.dragged_paths: expected array", {
			cause: raw,
		});
	}
	return parsed.map(String);
}

export async function grantDroppedPaths(
	paths: string[],
	options?: { persistent?: boolean; webviewId?: string },
): Promise<GrantEntryLike[]> {
	if (!Array.isArray(paths) || paths.length === 0) {
		throw new VulpiError(
			"invalid_argument",
			"file_drop.grant_paths: paths must be a non-empty array",
		);
	}
	const raw = await invoke<unknown>(
		"file_drop.grant_paths",
		JSON.stringify({
			paths,
			persistent: Boolean(options?.persistent ?? false),
			...(options?.webviewId ? { webview_id: options.webviewId } : {}),
		}),
	);
	const parsed = parseJson<unknown>(raw, "file_drop.grant_paths");
	if (!Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "file_drop.grant_paths: expected array", {
			cause: raw,
		});
	}
	return parsed as GrantEntryLike[];
}
