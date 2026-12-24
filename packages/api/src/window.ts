import {
	emit,
	emitTo,
	invoke,
	listen,
	VulpiError,
	type NativeEmitResult,
	type Unsubscribe,
	type VulpiHandler,
} from "./index.js";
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

export interface WindowSummary {
	windowId: number;
	label: string;
	title: string;
	url: string;
	visible: boolean;
	parentId: number;
	parentLabel: string;
}

export interface WindowIconInput {
	path?: string;
	rgba?: Uint8Array | number[];
	rgbaBase64?: string;
	width?: number;
	height?: number;
}

export type ResizeDirection =
	| "East"
	| "North"
	| "NorthEast"
	| "NorthWest"
	| "South"
	| "SouthEast"
	| "SouthWest"
	| "West";

export type TitleBarStyle = "visible" | "transparent" | "overlay";

export type WindowTheme = "light" | "dark";

export type SetThemeInput = WindowTheme | "system" | null;

export type ProgressBarStatus = "none" | "normal" | "indeterminate" | "paused" | "error";

export interface ProgressBarState {
	status: ProgressBarStatus;
	progress?: number;
}

export type UserAttentionType = "none" | "critical" | "informational" | null;

export type WindowEffect =
	| "none"
	| "mica"
	| "mica_dark"
	| "mica_light"
	| "tabbed"
	| "acrylic"
	| "blur"
	| "vibrancy_sidebar"
	| "vibrancy_hud"
	| "vibrancy_popover"
	| "vibrancy_sheet"
	| "vibrancy_under_window"
	| "vibrancy_header"
	| "vibrancy_menu"
	| "vibrancy_titlebar";

export interface WindowEffectsConfig {
	effect: WindowEffect;
	radius?: number;
	state?: "active" | "inactive" | "follows_window_active_state";
}

export type RgbaColor = string | { r: number; g: number; b: number; a?: number };

export type CursorIcon =
	| "default"
	| "crosshair"
	| "hand"
	| "pointer"
	| "arrow"
	| "move"
	| "text"
	| "wait"
	| "help"
	| "progress"
	| "not_allowed"
	| "context_menu"
	| "cell"
	| "vertical_text"
	| "alias"
	| "copy"
	| "no_drop"
	| "grab"
	| "grabbing"
	| "all_scroll"
	| "zoom_in"
	| "zoom_out"
	| "e_resize"
	| "n_resize"
	| "ne_resize"
	| "nw_resize"
	| "s_resize"
	| "se_resize"
	| "sw_resize"
	| "w_resize"
	| "ew_resize"
	| "ns_resize"
	| "nesw_resize"
	| "nwse_resize"
	| "col_resize"
	| "row_resize";

export interface ScaleFactorChangedEvent {
	scaleFactor: number;
	scale_factor: number;
	size: WindowSize;
}

export interface WindowDestroyedEvent {
	windowId: number;
	label: string;
}

export interface CloseRequestedEvent {
	readonly requestId: string;
	readonly windowId: number;
	readonly label: string;
	preventDefault(): void;
	isDefaultPrevented(): boolean;
}

export interface CloseRequestedOptions {
	timeoutMs?: number;
}

export interface CreateWindowOptions {
	label: string;
	title?: string;
	url?: string;
	width?: number;
	height?: number;
	x?: number;
	y?: number;
	center?: boolean;
	minWidth?: number;
	minHeight?: number;
	maxWidth?: number;
	maxHeight?: number;
	resizable?: boolean;
	visible?: boolean;
	decorations?: boolean;
	frameless?: boolean;
	transparent?: boolean;
	alwaysOnTop?: boolean;
	alwaysOnBottom?: boolean;
	maximized?: boolean;
	fullscreen?: boolean;
	focused?: boolean;
	closable?: boolean;
	minimizable?: boolean;
	maximizable?: boolean;
	customTitlebar?: boolean;
	parent?: string;
	parentId?: number;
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
	setDecorations(decorations: boolean): Promise<void>;
	setAlwaysOnTop(alwaysOnTop: boolean): Promise<void>;
	setAlwaysOnBottom(alwaysOnBottom: boolean): Promise<void>;
	setResizable(resizable: boolean): Promise<void>;
	setClosable(closable: boolean): Promise<void>;
	setMinimizable(minimizable: boolean): Promise<void>;
	setMaximizable(maximizable: boolean): Promise<void>;
	setMinSize(size: WindowSize | null): Promise<void>;
	setMinSize(width: number, height: number): Promise<void>;
	setMaxSize(size: WindowSize | null): Promise<void>;
	setMaxSize(width: number, height: number): Promise<void>;
	setIcon(icon: WindowIconInput): Promise<void>;
	center(): Promise<void>;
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
	onFocusChanged(handler: VulpiHandler<boolean>): Unsubscribe;
	onCloseRequested(
		handler: (event: CloseRequestedEvent) => void | Promise<void>,
		options?: CloseRequestedOptions,
	): Unsubscribe;
	onDestroyed(handler: VulpiHandler<WindowDestroyedEvent>): Unsubscribe;
	onScaleChanged(handler: VulpiHandler<ScaleFactorChangedEvent>): Unsubscribe;
	onThemeChanged(handler: VulpiHandler<WindowTheme>): Unsubscribe;
	onDragDropEvent(handler: VulpiHandler<DragDropEvent>): Unsubscribe;
	startDragging(): Promise<void>;
	startResizeDragging(direction: ResizeDirection): Promise<void>;
	setTitleBarStyle(style: TitleBarStyle): Promise<void>;
	setHiddenTitle(hidden: boolean): Promise<void>;
	setTrafficLightPosition(position: WindowPosition): Promise<void>;
	theme(): Promise<WindowTheme>;
	setTheme(theme: SetThemeInput): Promise<void>;
	setProgressBar(state: ProgressBarState): Promise<void>;
	setBadgeCount(count: number | null): Promise<void>;
	setBadgeLabel(label: string | null): Promise<void>;
	setOverlayIcon(icon: WindowIconInput | null): Promise<void>;
	requestUserAttention(type: UserAttentionType): Promise<void>;
	setSkipTaskbar(skip: boolean): Promise<void>;
	setEffects(config: WindowEffectsConfig): Promise<void>;
	setContentProtected(protectedFlag: boolean): Promise<void>;
	setBackgroundColor(color: RgbaColor): Promise<void>;
	setCursorIcon(icon: CursorIcon): Promise<void>;
	setCursorVisible(visible: boolean): Promise<void>;
	setCursorPosition(position: WindowPosition, logical?: boolean): Promise<void>;
	setCursorGrab(grab: boolean): Promise<void>;
	setIgnoreCursorEvents(ignore: boolean): Promise<void>;
	setVisibleOnAllWorkspaces(visible: boolean): Promise<void>;
	setShadow(shadow: boolean): Promise<void>;
	setSimpleFullscreen(fullscreen: boolean): Promise<void>;
	emit(event: string, payload?: unknown): Promise<void>;
	emitTo(event: string, payload?: unknown): Promise<NativeEmitResult>;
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

function bytesToBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 1) {
		binary += String.fromCharCode(bytes[i] ?? 0);
	}
	return btoa(binary);
}

function normalizeWindowSummary(raw: unknown, caller: string): WindowSummary {
	const obj = parseJson<Record<string, unknown>>(raw, caller);
	const windowId =
		typeof obj.window_id === "number"
			? obj.window_id
			: typeof obj.windowId === "number"
				? obj.windowId
				: Number(obj.window_id ?? obj.windowId ?? 0);
	const parentId =
		typeof obj.parent_id === "number"
			? obj.parent_id
			: typeof obj.parentId === "number"
				? obj.parentId
				: Number(obj.parent_id ?? obj.parentId ?? 0);
	return {
		windowId,
		label: typeof obj.label === "string" ? obj.label : String(obj.label ?? "main"),
		title: typeof obj.title === "string" ? obj.title : String(obj.title ?? ""),
		url: typeof obj.url === "string" ? obj.url : String(obj.url ?? ""),
		visible: Boolean(obj.visible),
		parentId,
		parentLabel:
			typeof obj.parent_label === "string"
				? obj.parent_label
				: typeof obj.parentLabel === "string"
					? obj.parentLabel
					: "",
	};
}

function parseConstraintDims(
	caller: string,
	sizeOrWidth: WindowSize | number | null,
	maybeHeight?: number,
): { width: number; height: number } {
	if (sizeOrWidth === null) {
		return { width: 0, height: 0 };
	}
	let width: number;
	let height: number;
	if (typeof sizeOrWidth === "number") {
		width = sizeOrWidth;
		height = Number(maybeHeight);
	} else if (sizeOrWidth && typeof sizeOrWidth === "object") {
		width = sizeOrWidth.width;
		height = sizeOrWidth.height;
	} else {
		throw new VulpiError("invalid_argument", `${caller}: expected size object, numbers, or null`);
	}
	if (!Number.isFinite(width) || width < 0 || !Number.isFinite(height) || height < 0) {
		throw new VulpiError(
			"invalid_argument",
			`${caller}: width and height must be non-negative finite numbers`,
		);
	}
	return { width: Math.trunc(width), height: Math.trunc(height) };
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

	async function setMinSizeImpl(
		sizeOrWidth: WindowSize | number | null,
		maybeHeight?: number,
	): Promise<void> {
		const { width, height } = parseConstraintDims("window.setMinSize", sizeOrWidth, maybeHeight);
		await invoke(
			"window.set_min_size",
			JSON.stringify({ window_id: windowId, width, height }),
		);
	}

	async function setMaxSizeImpl(
		sizeOrWidth: WindowSize | number | null,
		maybeHeight?: number,
	): Promise<void> {
		const { width, height } = parseConstraintDims("window.setMaxSize", sizeOrWidth, maybeHeight);
		await invoke(
			"window.set_max_size",
			JSON.stringify({ window_id: windowId, width, height }),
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
		async setDecorations(decorations: boolean) {
			await invoke(
				"window.set_decorations",
				JSON.stringify({ window_id: windowId, decorations: Boolean(decorations) }),
			);
		},
		async setAlwaysOnTop(alwaysOnTop: boolean) {
			await invoke(
				"window.set_always_on_top",
				JSON.stringify({ window_id: windowId, always_on_top: Boolean(alwaysOnTop) }),
			);
		},
		async setAlwaysOnBottom(alwaysOnBottom: boolean) {
			await invoke(
				"window.set_always_on_bottom",
				JSON.stringify({ window_id: windowId, always_on_bottom: Boolean(alwaysOnBottom) }),
			);
		},
		async setResizable(resizable: boolean) {
			await invoke(
				"window.set_resizable",
				JSON.stringify({ window_id: windowId, resizable: Boolean(resizable) }),
			);
		},
		async setClosable(closable: boolean) {
			await invoke(
				"window.set_closable",
				JSON.stringify({ window_id: windowId, closable: Boolean(closable) }),
			);
		},
		async setMinimizable(minimizable: boolean) {
			await invoke(
				"window.set_minimizable",
				JSON.stringify({ window_id: windowId, minimizable: Boolean(minimizable) }),
			);
		},
		async setMaximizable(maximizable: boolean) {
			await invoke(
				"window.set_maximizable",
				JSON.stringify({ window_id: windowId, maximizable: Boolean(maximizable) }),
			);
		},
		setMinSize: setMinSizeImpl as WindowHandle["setMinSize"],
		setMaxSize: setMaxSizeImpl as WindowHandle["setMaxSize"],
		async setIcon(icon: WindowIconInput) {
			if (!icon || typeof icon !== "object") {
				throw new VulpiError("invalid_argument", "window.setIcon: icon must be an object");
			}
			const pathVal = typeof icon.path === "string" ? icon.path.trim() : "";
			let rgbaB64 = typeof icon.rgbaBase64 === "string" ? icon.rgbaBase64.trim() : "";
			if (!rgbaB64 && icon.rgba !== undefined) {
				const arr = icon.rgba instanceof Uint8Array ? icon.rgba : new Uint8Array(icon.rgba);
				rgbaB64 = bytesToBase64(arr);
			}
			if (!pathVal && !rgbaB64) {
				throw new VulpiError(
					"invalid_argument",
					"window.setIcon: icon requires path, rgba, or rgbaBase64",
				);
			}
			await invoke(
				"window.set_icon",
				JSON.stringify({
					window_id: windowId,
					...(pathVal ? { path: pathVal } : {}),
					...(rgbaB64 ? { rgba_b64: rgbaB64, width: icon.width ?? 0, height: icon.height ?? 0 } : {}),
				}),
			);
		},
		async center() {
			await invoke("window.center", windowIdPayload(windowId));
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
		onFocusChanged(handler: VulpiHandler<boolean>): Unsubscribe {
			if (typeof handler !== "function") {
				throw new VulpiError(
					"invalid_argument",
					"window.onFocusChanged: handler must be a function",
				);
			}
			return listen<unknown>("window:focus_changed", (raw) => {
				const parsed =
					typeof raw === "boolean"
						? raw
						: Boolean(
								parseJson<{ focused?: boolean }>(raw, "window:focus_changed").focused,
							);
				handler(parsed);
			});
		},
		onCloseRequested(
			handler: (event: CloseRequestedEvent) => void | Promise<void>,
			options?: CloseRequestedOptions,
		): Unsubscribe {
			if (typeof handler !== "function") {
				throw new VulpiError(
					"invalid_argument",
					"window.onCloseRequested: handler must be a function",
				);
			}
			const timeoutMs = options?.timeoutMs ?? 2000;
			void invoke(
				"window.set_close_handler",
				JSON.stringify({ window_id: windowId, enabled: true, timeout_ms: timeoutMs }),
			).catch(() => {});
			const off = listen<unknown>("window:close_requested", (raw) => {
				const parsed = parseJson<{
					request_id?: string;
					window_id?: number;
					label?: string;
				}>(raw, "window:close_requested");
				const reqId = String(parsed.request_id ?? "");
				const targetWid = typeof parsed.window_id === "number" ? parsed.window_id : windowId;
				const targetLbl = typeof parsed.label === "string" ? parsed.label : label;
				let prevented = false;
				const ev: CloseRequestedEvent = {
					requestId: reqId,
					windowId: targetWid,
					label: targetLbl,
					preventDefault() {
						prevented = true;
					},
					isDefaultPrevented() {
						return prevented;
					},
				};
				void Promise.resolve()
					.then(() => handler(ev))
					.catch(() => {})
					.finally(() => {
						if (reqId) {
							void invoke(
								"window.respond_close_request",
								JSON.stringify({
									window_id: targetWid,
									request_id: reqId,
									prevent_default: prevented,
								}),
							).catch(() => {});
						}
					});
			});
			let active = true;
			return () => {
				if (!active) return;
				active = false;
				off();
				void invoke(
					"window.set_close_handler",
					JSON.stringify({ window_id: windowId, enabled: false }),
				).catch(() => {});
			};
		},
		onDestroyed(handler: VulpiHandler<WindowDestroyedEvent>): Unsubscribe {
			if (typeof handler !== "function") {
				throw new VulpiError(
					"invalid_argument",
					"window.onDestroyed: handler must be a function",
				);
			}
			return listen<unknown>("window:destroyed", (raw) => {
				const parsed = parseJson<{ window_id?: number; windowId?: number; label?: string }>(
					raw,
					"window:destroyed",
				);
				handler({
					windowId: Number(parsed.window_id ?? parsed.windowId ?? 0),
					label: String(parsed.label ?? ""),
				});
			});
		},
		onScaleChanged(handler: VulpiHandler<ScaleFactorChangedEvent>): Unsubscribe {
			if (typeof handler !== "function") {
				throw new VulpiError(
					"invalid_argument",
					"window.onScaleChanged: handler must be a function",
				);
			}
			return listen<unknown>("window:scale_changed", (raw) => {
				const parsed = parseJson<{
					scale_factor?: number;
					scaleFactor?: number;
					width?: number;
					height?: number;
				}>(raw, "window:scale_changed");
				const sf = Number(parsed.scale_factor ?? parsed.scaleFactor ?? 1);
				handler({
					scaleFactor: sf,
					scale_factor: sf,
					size: {
						width: Number(parsed.width ?? 0),
						height: Number(parsed.height ?? 0),
					},
				});
			});
		},
		onThemeChanged(handler: VulpiHandler<WindowTheme>): Unsubscribe {
			if (typeof handler !== "function") {
				throw new VulpiError(
					"invalid_argument",
					"window.onThemeChanged: handler must be a function",
				);
			}
			return listen<unknown>("window:theme_changed", (raw) => {
				const t =
					typeof raw === "string" && (raw === "light" || raw === "dark")
						? raw
						: parseJson<{ theme?: string }>(raw, "window:theme_changed").theme;
				handler(t === "dark" ? "dark" : "light");
			});
		},
		async startDragging() {
			await invoke("window.start_dragging", windowIdPayload(windowId));
		},
		async startResizeDragging(direction: ResizeDirection) {
			if (typeof direction !== "string" || direction.trim().length === 0) {
				throw new VulpiError(
					"invalid_argument",
					"window.startResizeDragging: direction is required",
				);
			}
			await invoke(
				"window.start_resize_dragging",
				JSON.stringify({ window_id: windowId, direction }),
			);
		},
		async setTitleBarStyle(style: TitleBarStyle) {
			await invoke(
				"window.set_title_bar_style",
				JSON.stringify({ window_id: windowId, style }),
			);
		},
		async setHiddenTitle(hidden: boolean) {
			await invoke(
				"window.set_hidden_title",
				JSON.stringify({ window_id: windowId, hidden: Boolean(hidden) }),
			);
		},
		async setTrafficLightPosition(position: WindowPosition) {
			await invoke(
				"window.set_traffic_light_position",
				JSON.stringify({ window_id: windowId, x: position.x, y: position.y }),
			);
		},
		async theme(): Promise<WindowTheme> {
			const raw = await invoke<unknown>("window.theme", windowIdPayload(windowId));
			if (raw === "dark" || raw === "light") return raw;
			const parsed = parseJson<{ theme?: string }>(raw, "window.theme");
			return parsed.theme === "dark" ? "dark" : "light";
		},
		async setTheme(theme: SetThemeInput) {
			await invoke(
				"window.set_theme",
				JSON.stringify({ window_id: windowId, theme: theme ?? "system" }),
			);
		},
		async setProgressBar(state: ProgressBarState) {
			await invoke(
				"window.set_progress_bar",
				JSON.stringify({
					window_id: windowId,
					status: state.status,
					...(state.progress !== undefined ? { progress: state.progress } : {}),
				}),
			);
		},
		async setBadgeCount(count: number | null) {
			await invoke(
				"window.set_badge_count",
				JSON.stringify({ window_id: windowId, count }),
			);
		},
		async setBadgeLabel(badge: string | null) {
			await invoke(
				"window.set_badge_label",
				JSON.stringify({ window_id: windowId, badge }),
			);
		},
		async setOverlayIcon(icon: WindowIconInput | null) {
			if (icon === null) {
				await invoke("window.set_overlay_icon", JSON.stringify({ window_id: windowId }));
				return;
			}
			const pathVal = typeof icon.path === "string" ? icon.path.trim() : "";
			let rgbaB64 = typeof icon.rgbaBase64 === "string" ? icon.rgbaBase64.trim() : "";
			if (!rgbaB64 && icon.rgba !== undefined) {
				const arr = icon.rgba instanceof Uint8Array ? icon.rgba : new Uint8Array(icon.rgba);
				rgbaB64 = bytesToBase64(arr);
			}
			await invoke(
				"window.set_overlay_icon",
				JSON.stringify({
					window_id: windowId,
					...(pathVal ? { path: pathVal } : {}),
					...(rgbaB64 ? { rgba_b64: rgbaB64, width: icon.width ?? 0, height: icon.height ?? 0 } : {}),
				}),
			);
		},
		async requestUserAttention(type: UserAttentionType) {
			await invoke(
				"window.request_user_attention",
				JSON.stringify({ window_id: windowId, type: type ?? "none" }),
			);
		},
		async setSkipTaskbar(skip: boolean) {
			await invoke(
				"window.set_skip_taskbar",
				JSON.stringify({ window_id: windowId, skip: Boolean(skip) }),
			);
		},
		async setEffects(config: WindowEffectsConfig) {
			await invoke(
				"window.set_effects",
				JSON.stringify({
					window_id: windowId,
					effect: config.effect,
					...(config.radius !== undefined ? { radius: config.radius } : {}),
					...(config.state !== undefined ? { state: config.state } : {}),
				}),
			);
		},
		async setContentProtected(protectedFlag: boolean) {
			await invoke(
				"window.set_content_protected",
				JSON.stringify({ window_id: windowId, protected: Boolean(protectedFlag) }),
			);
		},
		async setBackgroundColor(color: RgbaColor) {
			const payload =
				typeof color === "string"
					? { window_id: windowId, color }
					: { window_id: windowId, r: color.r, g: color.g, b: color.b, a: color.a ?? 255 };
			await invoke("window.set_background_color", JSON.stringify(payload));
		},
		async setCursorIcon(icon: CursorIcon) {
			await invoke(
				"window.set_cursor_icon",
				JSON.stringify({ window_id: windowId, icon }),
			);
		},
		async setCursorVisible(visible: boolean) {
			await invoke(
				"window.set_cursor_visible",
				JSON.stringify({ window_id: windowId, visible: Boolean(visible) }),
			);
		},
		async setCursorPosition(position: WindowPosition, logical = true) {
			await invoke(
				"window.set_cursor_position",
				JSON.stringify({
					window_id: windowId,
					x: position.x,
					y: position.y,
					logical: Boolean(logical),
				}),
			);
		},
		async setCursorGrab(grab: boolean) {
			await invoke(
				"window.set_cursor_grab",
				JSON.stringify({ window_id: windowId, grab: Boolean(grab) }),
			);
		},
		async setIgnoreCursorEvents(ignore: boolean) {
			await invoke(
				"window.set_ignore_cursor_events",
				JSON.stringify({ window_id: windowId, ignore: Boolean(ignore) }),
			);
		},
		async setVisibleOnAllWorkspaces(visible: boolean) {
			await invoke(
				"window.set_visible_on_all_workspaces",
				JSON.stringify({ window_id: windowId, visible: Boolean(visible) }),
			);
		},
		async setShadow(shadow: boolean) {
			await invoke(
				"window.set_shadow",
				JSON.stringify({ window_id: windowId, shadow: Boolean(shadow) }),
			);
		},
		async setSimpleFullscreen(fullscreen: boolean) {
			await invoke(
				"window.set_simple_fullscreen",
				JSON.stringify({ window_id: windowId, fullscreen: Boolean(fullscreen) }),
			);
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
		async emitTo(event: string, payload?: unknown) {
			return emitTo(label, event, payload);
		},
	};
}

function serializeCreateWindowOptions(options: CreateWindowOptions): Record<string, unknown> {
	if (!options || typeof options !== "object" || typeof options.label !== "string" || options.label.trim().length === 0) {
		throw new VulpiError("invalid_argument", "window.create: label must be a non-empty string");
	}
	const out: Record<string, unknown> = { label: options.label.trim() };
	if (options.title !== undefined) out.title = options.title;
	if (options.url !== undefined) out.url = options.url;
	if (options.width !== undefined) out.width = options.width;
	if (options.height !== undefined) out.height = options.height;
	if (options.x !== undefined) out.x = options.x;
	if (options.y !== undefined) out.y = options.y;
	if (options.center !== undefined) out.center = Boolean(options.center);
	if (options.minWidth !== undefined) out.min_width = options.minWidth;
	if (options.minHeight !== undefined) out.min_height = options.minHeight;
	if (options.maxWidth !== undefined) out.max_width = options.maxWidth;
	if (options.maxHeight !== undefined) out.max_height = options.maxHeight;
	if (options.resizable !== undefined) out.resizable = Boolean(options.resizable);
	if (options.visible !== undefined) out.visible = Boolean(options.visible);
	if (options.decorations !== undefined) out.decorations = Boolean(options.decorations);
	if (options.frameless !== undefined) out.frameless = Boolean(options.frameless);
	if (options.transparent !== undefined) out.transparent = Boolean(options.transparent);
	if (options.alwaysOnTop !== undefined) out.always_on_top = Boolean(options.alwaysOnTop);
	if (options.alwaysOnBottom !== undefined) out.always_on_bottom = Boolean(options.alwaysOnBottom);
	if (options.maximized !== undefined) out.maximized = Boolean(options.maximized);
	if (options.fullscreen !== undefined) out.fullscreen = Boolean(options.fullscreen);
	if (options.focused !== undefined) out.focused = Boolean(options.focused);
	if (options.closable !== undefined) out.closable = Boolean(options.closable);
	if (options.minimizable !== undefined) out.minimizable = Boolean(options.minimizable);
	if (options.maximizable !== undefined) out.maximizable = Boolean(options.maximizable);
	if (options.customTitlebar !== undefined) out.custom_titlebar = Boolean(options.customTitlebar);
	if (options.parent !== undefined) out.parent = options.parent;
	if (options.parentId !== undefined) out.parent_id = options.parentId;
	return out;
}

export async function createWindow(options: CreateWindowOptions): Promise<WindowHandle> {
	const payload = serializeCreateWindowOptions(options);
	const raw = await invoke<unknown>("window.create", JSON.stringify(payload));
	const summary = normalizeWindowSummary(raw, "window.create");
	return getCurrentWindow({ label: summary.label, windowId: summary.windowId });
}

export async function getAllWindows(): Promise<WindowHandle[]> {
	const raw = await invoke<unknown>("window.list");
	const parsed = parseJson<unknown>(raw, "window.list");
	if (!Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "window.list: expected array", { cause: raw });
	}
	return parsed.map((entry) => {
		const summary = normalizeWindowSummary(entry, "window.list");
		return getCurrentWindow({ label: summary.label, windowId: summary.windowId });
	});
}

export async function getByLabel(label: string): Promise<WindowHandle | null> {
	if (typeof label !== "string" || label.trim().length === 0) {
		throw new VulpiError("invalid_argument", "getByLabel: label must be a non-empty string");
	}
	const raw = await invoke<unknown>(
		"window.get_by_label",
		JSON.stringify({ label: label.trim() }),
	);
	if (raw === null || raw === "null" || raw === "") {
		return null;
	}
	const summary = normalizeWindowSummary(raw, "window.get_by_label");
	return getCurrentWindow({ label: summary.label, windowId: summary.windowId });
}

export class WebviewWindow {
	readonly label: string;
	readonly ready: Promise<WindowHandle>;

	constructor(label: string, options: Omit<CreateWindowOptions, "label"> = {}) {
		if (typeof label !== "string" || label.trim().length === 0) {
			throw new VulpiError("invalid_argument", "WebviewWindow: label must be a non-empty string");
		}
		this.label = label.trim();
		this.ready = createWindow({ ...options, label: this.label });
	}

	static async create(
		label: string,
		options: Omit<CreateWindowOptions, "label"> = {},
	): Promise<WindowHandle> {
		return createWindow({ ...options, label });
	}

	static async getAll(): Promise<WindowHandle[]> {
		return getAllWindows();
	}

	static async getByLabel(label: string): Promise<WindowHandle | null> {
		return getByLabel(label);
	}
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
