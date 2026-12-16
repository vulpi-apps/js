import { invoke, listen, VulpiError, type Unsubscribe, type VulpiHandler } from "./index.js";

export type VulpiMobilePlatform = "android" | "ios";

export function isMobilePlatform(platform?: string | null): platform is VulpiMobilePlatform {
	return platform === "android" || platform === "ios";
}

export const MOBILE_LIFECYCLE_EVENTS = Object.freeze({
	CREATE: "mobile:create",
	START: "mobile:start",
	RESUME: "mobile:resume",
	PAUSE: "mobile:pause",
	STOP: "mobile:stop",
	DESTROY: "mobile:destroy",
	LOW_MEMORY: "mobile:low_memory",
} as const);

export const MOBILE_UI_EVENTS = Object.freeze({
	DEEP_LINK_NEW_URL: "deep-link://new-url",
	BACK_PRESSED: "mobile:back_pressed",
} as const);

export type MobileLifecycleEventName =
	(typeof MOBILE_LIFECYCLE_EVENTS)[keyof typeof MOBILE_LIFECYCLE_EVENTS];

export type MobileLifecyclePhase =
	| "on_create"
	| "on_start"
	| "on_resume"
	| "on_pause"
	| "on_stop"
	| "on_destroy"
	| "on_low_memory"
	| (string & {});

export interface MobileLifecycleEvent {
	name: MobileLifecycleEventName;
	event: MobileLifecyclePhase;
}

const DEFAULT_PHASE_BY_EVENT: Record<MobileLifecycleEventName, MobileLifecyclePhase> = {
	"mobile:create": "on_create",
	"mobile:start": "on_start",
	"mobile:resume": "on_resume",
	"mobile:pause": "on_pause",
	"mobile:stop": "on_stop",
	"mobile:destroy": "on_destroy",
	"mobile:low_memory": "on_low_memory",
};

const VALID_MOBILE_LIFECYCLE_EVENTS = new Set<string>(Object.values(MOBILE_LIFECYCLE_EVENTS));

function normalizeMobileLifecyclePayload(
	name: MobileLifecycleEventName,
	raw: unknown,
): MobileLifecycleEvent {
	const fallback = DEFAULT_PHASE_BY_EVENT[name];
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (trimmed.startsWith("{")) {
			try {
				const parsed = JSON.parse(trimmed) as { event?: unknown };
				if (typeof parsed.event === "string" && parsed.event.length > 0) {
					return { name, event: parsed.event as MobileLifecyclePhase };
				}
			} catch {
				// Fall through to raw string / default handling
			}
		} else if (trimmed.length > 0) {
			return { name, event: trimmed as MobileLifecyclePhase };
		}
	} else if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
		const obj = raw as { event?: unknown };
		if (typeof obj.event === "string" && obj.event.length > 0) {
			return { name, event: obj.event as MobileLifecyclePhase };
		}
	}
	return { name, event: fallback };
}

/**
 * Subscribes to a canonical mobile Activity / UIApplication lifecycle event
 * emitted by `vulpi.runtime.WebviewBackend` (`mobile:create`, `mobile:start`,
 * `mobile:resume`, `mobile:pause`, `mobile:stop`, `mobile:destroy`,
 * `mobile:low_memory`).
 */
export function onMobileLifecycle(
	event: MobileLifecycleEventName,
	handler: VulpiHandler<MobileLifecycleEvent>,
): Unsubscribe {
	if (!VALID_MOBILE_LIFECYCLE_EVENTS.has(event)) {
		throw new VulpiError(
			"invalid_argument",
			`onMobileLifecycle: unsupported mobile event "${String(event)}"`,
		);
	}
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "onMobileLifecycle: handler must be a function");
	}
	return listen<unknown>(event, (raw) => {
		handler(normalizeMobileLifecyclePayload(event, raw));
	});
}

export function onMobileCreate(handler: VulpiHandler<MobileLifecycleEvent>): Unsubscribe {
	return onMobileLifecycle(MOBILE_LIFECYCLE_EVENTS.CREATE, handler);
}

export function onMobileStart(handler: VulpiHandler<MobileLifecycleEvent>): Unsubscribe {
	return onMobileLifecycle(MOBILE_LIFECYCLE_EVENTS.START, handler);
}

export function onMobileResume(handler: VulpiHandler<MobileLifecycleEvent>): Unsubscribe {
	return onMobileLifecycle(MOBILE_LIFECYCLE_EVENTS.RESUME, handler);
}

export function onMobilePause(handler: VulpiHandler<MobileLifecycleEvent>): Unsubscribe {
	return onMobileLifecycle(MOBILE_LIFECYCLE_EVENTS.PAUSE, handler);
}

export function onMobileStop(handler: VulpiHandler<MobileLifecycleEvent>): Unsubscribe {
	return onMobileLifecycle(MOBILE_LIFECYCLE_EVENTS.STOP, handler);
}

export function onMobileDestroy(handler: VulpiHandler<MobileLifecycleEvent>): Unsubscribe {
	return onMobileLifecycle(MOBILE_LIFECYCLE_EVENTS.DESTROY, handler);
}

export function onMobileLowMemory(handler: VulpiHandler<MobileLifecycleEvent>): Unsubscribe {
	return onMobileLifecycle(MOBILE_LIFECYCLE_EVENTS.LOW_MEMORY, handler);
}

export type StatusBarStyle = "auto" | "light" | "dark";

export interface StatusBarOptions {
	windowId?: number;
	style?: StatusBarStyle;
	background?: string;
	overlay?: boolean;
	visible?: boolean;
}

export interface SafeAreaInsets {
	top: number;
	right: number;
	bottom: number;
	left: number;
}

export interface DeepLinkEvent {
	url: string;
}

export interface BackPressedEvent {
	source?: string;
	[key: string]: unknown;
}

const VALID_STATUS_BAR_STYLES = new Set<string>(["auto", "light", "dark"]);
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export async function setStatusBar(options: StatusBarOptions = {}): Promise<void> {
	if (!options || typeof options !== "object" || Array.isArray(options)) {
		throw new VulpiError("invalid_argument", "window.set_status_bar: options must be an object");
	}
	if (options.windowId !== undefined && (!Number.isInteger(options.windowId) || options.windowId < 0)) {
		throw new VulpiError(
			"invalid_argument",
			"window.set_status_bar: windowId must be a non-negative integer",
		);
	}
	let style: StatusBarStyle | undefined;
	if (options.style !== undefined) {
		const norm = typeof options.style === "string" ? options.style.trim().toLowerCase() : "";
		if (!VALID_STATUS_BAR_STYLES.has(norm)) {
			throw new VulpiError(
				"invalid_argument",
				`window.set_status_bar: unsupported style "${String(options.style)}"`,
			);
		}
		style = norm as StatusBarStyle;
	}
	let background: string | undefined;
	if (options.background !== undefined) {
		if (typeof options.background !== "string") {
			throw new VulpiError("invalid_argument", "window.set_status_bar: background must be a string");
		}
		const trimmed = options.background.trim();
		if (trimmed.length > 0 && !HEX_COLOR_RE.test(trimmed)) {
			throw new VulpiError(
				"invalid_argument",
				`window.set_status_bar: invalid hex color "${options.background}" (expected #RGB, #RRGGBB, or #AARRGGBB)`,
			);
		}
		background = trimmed;
	}
	await invoke(
		"window.set_status_bar",
		JSON.stringify({
			...(options.windowId !== undefined ? { window_id: options.windowId } : {}),
			...(style !== undefined ? { style } : {}),
			...(background !== undefined ? { background } : {}),
			...(options.overlay !== undefined ? { overlay: Boolean(options.overlay) } : {}),
			...(options.visible !== undefined ? { visible: Boolean(options.visible) } : {}),
		}),
	);
}

function parseInsetPx(value: string | undefined | null): number {
	if (typeof value !== "string" || value.trim().length === 0) return 0;
	const n = Number.parseFloat(value.trim());
	return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function getSafeAreaInsets(): SafeAreaInsets {
	const g = globalThis as unknown as {
		document?: {
			documentElement?: {
				style?: { getPropertyValue?(name: string): string };
			};
		};
		getComputedStyle?: (el: unknown) => { getPropertyValue(name: string): string };
	};
	const rootEl = g.document?.documentElement;
	if (!rootEl) {
		return { top: 0, right: 0, bottom: 0, left: 0 };
	}
	const computed =
		typeof g.getComputedStyle === "function" ? g.getComputedStyle(rootEl) : undefined;
	const readProp = (prop: string): string => {
		const inline = rootEl.style?.getPropertyValue?.(prop);
		if (inline && inline.trim().length > 0) return inline;
		return computed?.getPropertyValue(prop) ?? "";
	};
	return {
		top: parseInsetPx(readProp("--vulpi-safe-area-top")),
		right: parseInsetPx(readProp("--vulpi-safe-area-right")),
		bottom: parseInsetPx(readProp("--vulpi-safe-area-bottom")),
		left: parseInsetPx(readProp("--vulpi-safe-area-left")),
	};
}

function normalizeDeepLinkPayload(raw: unknown): DeepLinkEvent {
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (trimmed.startsWith("{")) {
			try {
				const parsed = JSON.parse(trimmed) as { url?: unknown };
				return { url: typeof parsed.url === "string" ? parsed.url : "" };
			} catch {
				return { url: trimmed };
			}
		}
		return { url: trimmed };
	}
	if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
		const obj = raw as { url?: unknown };
		return { url: typeof obj.url === "string" ? obj.url : "" };
	}
	return { url: "" };
}

function normalizeBackPressedPayload(raw: unknown): BackPressedEvent {
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (trimmed.startsWith("{")) {
			try {
				const parsed = JSON.parse(trimmed) as Record<string, unknown>;
				if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
					return parsed;
				}
			} catch {
				// Fall through to object wrapper
			}
		}
		return trimmed.length > 0 ? { source: trimmed } : {};
	}
	if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
		return raw as BackPressedEvent;
	}
	return {};
}

export function onDeepLink(handler: VulpiHandler<DeepLinkEvent>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "onDeepLink: handler must be a function");
	}
	return listen<unknown>(MOBILE_UI_EVENTS.DEEP_LINK_NEW_URL, (raw) => {
		handler(normalizeDeepLinkPayload(raw));
	});
}

export function onBackPressed(handler: VulpiHandler<BackPressedEvent>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "onBackPressed: handler must be a function");
	}
	return listen<unknown>(MOBILE_UI_EVENTS.BACK_PRESSED, (raw) => {
		handler(normalizeBackPressedPayload(raw));
	});
}

export const mobile = {
	setStatusBar,
	getSafeAreaInsets,
	onDeepLink,
	onBackPressed,
	onLifecycle: onMobileLifecycle,
	onCreate: onMobileCreate,
	onStart: onMobileStart,
	onResume: onMobileResume,
	onPause: onMobilePause,
	onStop: onMobileStop,
	onDestroy: onMobileDestroy,
	onLowMemory: onMobileLowMemory,
	isMobilePlatform,
	events: MOBILE_LIFECYCLE_EVENTS,
	uiEvents: MOBILE_UI_EVENTS,
} as const;

export type MobileClient = typeof mobile;
