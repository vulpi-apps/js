import {
	decodeJsonResponse,
	encodeBase64,
	invoke,
	listen,
	VulpiError,
	type Unsubscribe,
	type VulpiHandler,
} from "@vulpi-apps/api";

export type TrayMouseButton = "left" | "right" | "middle";

export type TrayEventKind =
	| "click"
	| "double_click"
	| "enter"
	| "move"
	| "leave"
	| "menu_action";

export interface TrayPosition {
	x: number;
	y: number;
}

export interface TrayRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface TrayEvent {
	tray_id: string;
	kind: TrayEventKind;
	button: TrayMouseButton;
	position: TrayPosition;
	rect: TrayRect;
	menu_item_id: string;
	checked: boolean;
}

export interface TrayMenuActionEvent {
	tray_id: string;
	id: string;
	checked: boolean;
}

export interface TrayMenuItem {
	kind?: "action" | "submenu" | "separator";
	id?: string;
	label?: string;
	enabled?: boolean;
	children?: TrayMenuItem[];
	accelerator?: string;
	role?: string;
	checked?: boolean;
	isCheck?: boolean;
	is_check?: boolean;
	visible?: boolean;
	iconPath?: string;
	icon_path?: string;
}

export interface TrayIconSource {
	name?: string;
	path?: string;
	png?: Uint8Array | number[] | string;
	pngB64?: string;
	png_b64?: string;
	rgba?: Uint8Array | number[];
	width?: number;
	height?: number;
	isTemplate?: boolean;
	is_template?: boolean;
}

export interface TrayHostStatus {
	available: boolean;
	backend: string;
	reason: string;
}

export interface TrayOptions {
	id?: string;
	icon?: TrayIconSource;
	title?: string;
	tooltip?: string;
	menu?: TrayMenuItem[];
	visible?: boolean;
	showMenuOnLeftClick?: boolean;
	startHidden?: boolean;
	requireHost?: boolean;
}

export interface TrayCreateResult {
	id: string;
	visible: boolean;
	host_status: TrayHostStatus;
}

function serializeTrayIcon(icon: TrayIconSource): Record<string, unknown> {
	if (!icon || typeof icon !== "object") {
		throw new VulpiError("invalid_argument", "tray: icon must be an object");
	}
	const out: Record<string, unknown> = {};
	if (icon.name !== undefined) out.name = icon.name;
	if (icon.path !== undefined) out.path = icon.path;
	if (icon.png !== undefined) {
		if (icon.png instanceof Uint8Array) {
			out.png_b64 = encodeBase64(icon.png);
		} else if (Array.isArray(icon.png)) {
			out.png_bytes = icon.png;
		} else if (typeof icon.png === "string") {
			out.png_b64 = icon.png;
		} else {
			throw new VulpiError(
				"invalid_argument",
				"tray: icon.png must be a Uint8Array, number[], or base64 string",
			);
		}
	}
	const pngB64 = icon.png_b64 ?? icon.pngB64;
	if (pngB64 !== undefined) out.png_b64 = pngB64;
	if (icon.rgba !== undefined) {
		out.rgba = Array.from(icon.rgba);
		if (icon.width !== undefined) out.width = icon.width;
		if (icon.height !== undefined) out.height = icon.height;
	}
	const isTemplate = icon.is_template ?? icon.isTemplate;
	if (isTemplate !== undefined) out.is_template = Boolean(isTemplate);
	return out;
}

function serializeTrayMenuItem(item: TrayMenuItem): Record<string, unknown> {
	if (!item || typeof item !== "object") {
		throw new VulpiError("invalid_argument", "tray: menu item must be an object");
	}
	const kind =
		item.kind ?? (item.children && item.children.length > 0 ? "submenu" : "action");
	return {
		kind,
		id: item.id ?? "",
		label: item.label ?? "",
		enabled: item.enabled ?? true,
		children: Array.isArray(item.children) ? item.children.map(serializeTrayMenuItem) : [],
		accelerator: item.accelerator ?? "",
		role: item.role ?? "none",
		checked: Boolean(item.checked ?? false),
		is_check: Boolean(item.is_check ?? item.isCheck ?? item.checked !== undefined),
		visible: item.visible ?? true,
		icon_path: item.icon_path ?? item.iconPath ?? "",
	};
}

export async function createTray(options: TrayOptions = {}): Promise<TrayCreateResult> {
	const payload: Record<string, unknown> = {
		id: options.id ?? "main",
	};
	if (options.icon !== undefined) payload.icon = serializeTrayIcon(options.icon);
	if (options.title !== undefined) payload.title = options.title;
	if (options.tooltip !== undefined) payload.tooltip = options.tooltip;
	if (options.menu !== undefined) payload.menu = options.menu.map(serializeTrayMenuItem);
	if (options.visible !== undefined) payload.visible = Boolean(options.visible);
	if (options.showMenuOnLeftClick !== undefined) {
		payload.show_menu_on_left_click = Boolean(options.showMenuOnLeftClick);
	}
	if (options.startHidden !== undefined) payload.start_hidden = Boolean(options.startHidden);
	if (options.requireHost !== undefined) payload.require_host = Boolean(options.requireHost);
	const raw = await invoke<unknown>("tray.create", JSON.stringify(payload));
	return decodeJsonResponse<TrayCreateResult>(raw);
}

export async function setTrayIcon(id: string, icon: TrayIconSource): Promise<void> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "tray.set_icon: id must be a non-empty string");
	}
	await invoke("tray.set_icon", JSON.stringify({ id, icon: serializeTrayIcon(icon) }));
}

export async function setTrayTitle(id: string, title: string): Promise<void> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "tray.set_title: id must be a non-empty string");
	}
	await invoke("tray.set_title", JSON.stringify({ id, title: String(title ?? "") }));
}

export async function setTrayTooltip(id: string, tooltip: string): Promise<void> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "tray.set_tooltip: id must be a non-empty string");
	}
	await invoke("tray.set_tooltip", JSON.stringify({ id, tooltip: String(tooltip ?? "") }));
}

export async function setTrayMenu(id: string, items: TrayMenuItem[]): Promise<void> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "tray.set_menu: id must be a non-empty string");
	}
	if (!Array.isArray(items)) {
		throw new VulpiError("invalid_argument", "tray.set_menu: items must be an array");
	}
	await invoke(
		"tray.set_menu",
		JSON.stringify({ id, items: items.map(serializeTrayMenuItem) }),
	);
}

export async function setTrayVisible(id: string, visible: boolean): Promise<void> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "tray.set_visible: id must be a non-empty string");
	}
	await invoke("tray.set_visible", JSON.stringify({ id, visible: Boolean(visible) }));
}

export async function removeTray(id: string): Promise<void> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "tray.remove: id must be a non-empty string");
	}
	await invoke("tray.remove", JSON.stringify({ id }));
}

export async function getTrayHostStatus(): Promise<TrayHostStatus> {
	const raw = await invoke<unknown>("tray.host_status");
	return decodeJsonResponse<TrayHostStatus>(raw);
}

export function onTrayEvent(handler: VulpiHandler<TrayEvent>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "tray.onEvent: handler must be a function");
	}
	return listen<unknown>("tray:event", (raw) => {
		const decoded = decodeJsonResponse<TrayEvent>(raw);
		if (decoded && typeof decoded === "object") {
			handler(decoded);
		}
	});
}

export function onTrayMenuAction(handler: VulpiHandler<TrayMenuActionEvent>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "tray.onMenuAction: handler must be a function");
	}
	return listen<unknown>("tray:menu_action", (raw) => {
		const decoded = decodeJsonResponse<Record<string, unknown>>(raw);
		if (decoded && typeof decoded === "object") {
			handler({
				tray_id: String(decoded.tray_id ?? "main"),
				id: String(decoded.id ?? ""),
				checked: decoded.checked === true || decoded.checked === "true",
			});
		}
	});
}

export class TrayIcon {
	readonly id: string;
	readonly hostStatus: TrayHostStatus;

	constructor(id: string, hostStatus: TrayHostStatus) {
		this.id = id;
		this.hostStatus = hostStatus;
	}

	static async new(options: TrayOptions = {}): Promise<TrayIcon> {
		const res = await createTray(options);
		return new TrayIcon(res.id, res.host_status);
	}

	async setIcon(icon: TrayIconSource): Promise<void> {
		await setTrayIcon(this.id, icon);
	}

	async setTitle(title: string): Promise<void> {
		await setTrayTitle(this.id, title);
	}

	async setTooltip(tooltip: string): Promise<void> {
		await setTrayTooltip(this.id, tooltip);
	}

	async setMenu(items: TrayMenuItem[]): Promise<void> {
		await setTrayMenu(this.id, items);
	}

	async setVisible(visible: boolean): Promise<void> {
		await setTrayVisible(this.id, visible);
	}

	async remove(): Promise<void> {
		await removeTray(this.id);
	}
}

export const tray = {
	TrayIcon,
	create: createTray,
	setIcon: setTrayIcon,
	setTitle: setTrayTitle,
	setTooltip: setTrayTooltip,
	setMenu: setTrayMenu,
	setVisible: setTrayVisible,
	remove: removeTray,
	hostStatus: getTrayHostStatus,
	onEvent: onTrayEvent,
	onMenuAction: onTrayMenuAction,
} as const;

export type TrayClient = typeof tray;
