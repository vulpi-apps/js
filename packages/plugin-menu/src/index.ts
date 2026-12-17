import { invoke, listen, VulpiError, type Unsubscribe, type VulpiHandler } from "@vulpi-apps/api";

export type MenuItemKind = "action" | "submenu" | "separator";

export type MenuItemRole =
	| "none"
	| "separator"
	| "about"
	| "cut"
	| "copy"
	| "paste"
	| "select_all"
	| "undo"
	| "redo"
	| "minimize"
	| "maximize"
	| "hide"
	| "hide_others"
	| "show_all"
	| "services"
	| "window_menu"
	| "help_menu"
	| "quit";

export type MenuItemRoleInput =
	| MenuItemRole
	| "windowMenu"
	| "window"
	| "helpMenu"
	| "help";

export interface AboutIconRgba {
	data: Uint8Array | number[];
	width: number;
	height: number;
}

export interface AboutOptions {
	appName?: string;
	app_name?: string;
	version?: string;
	copyright?: string;
	website?: string;
	websiteLabel?: string;
	website_label?: string;
	iconPath?: string;
	icon_path?: string;
	iconRgba?: AboutIconRgba;
	icon_rgba?: Uint8Array | number[];
	iconWidth?: number;
	icon_width?: number;
	iconHeight?: number;
	icon_height?: number;
}

export type AboutMetadata = AboutOptions;

export interface MenuItem {
	kind?: MenuItemKind;
	id?: string;
	label?: string;
	enabled?: boolean;
	children?: MenuItem[];
	accelerator?: string;
	role?: MenuItemRoleInput;
	checked?: boolean;
	isCheck?: boolean;
	is_check?: boolean;
	visible?: boolean;
	iconPath?: string;
	icon_path?: string;
	aboutOptions?: AboutOptions;
	about_options?: AboutOptions;
}

export interface MenuPopupOptions {
	x?: number;
	y?: number;
}

export interface MenuActionEvent {
	id: string;
	label?: string;
	checked?: boolean;
}

export interface MenuClosedEvent {
	id?: string;
	reason?: string;
}

interface WireAboutOptions {
	app_name: string;
	version: string;
	copyright: string;
	website: string;
	website_label: string;
	icon_path: string;
	icon_rgba?: number[];
	icon_width?: number;
	icon_height?: number;
}

interface WireMenuItem {
	kind: MenuItemKind;
	id: string;
	label: string;
	enabled: boolean;
	children: WireMenuItem[];
	accelerator: string;
	role: MenuItemRole;
	checked: boolean;
	is_check: boolean;
	visible: boolean;
	icon_path: string;
	about_options?: WireAboutOptions;
}

function normalizeMenuRole(role?: MenuItemRoleInput): MenuItemRole {
	if (!role) return "none";
	switch (role) {
		case "windowMenu":
		case "window":
			return "window_menu";
		case "helpMenu":
		case "help":
			return "help_menu";
		default:
			return role;
	}
}

function serializeAboutOptions(opts?: AboutOptions): WireAboutOptions | undefined {
	if (!opts) return undefined;
	const iconRgbaRaw = opts.iconRgba?.data ?? opts.icon_rgba;
	const iconWidth = opts.iconRgba?.width ?? opts.icon_width ?? opts.iconWidth;
	const iconHeight = opts.iconRgba?.height ?? opts.icon_height ?? opts.iconHeight;
	if (iconRgbaRaw !== undefined) {
		const isValidBytes =
			iconRgbaRaw instanceof Uint8Array || Array.isArray(iconRgbaRaw);
		if (!isValidBytes) {
			throw new VulpiError(
				"invalid_argument",
				"menu: aboutOptions.iconRgba data must be a Uint8Array or number[]",
			);
		}
		if (
			iconWidth !== undefined &&
			(typeof iconWidth !== "number" || !Number.isInteger(iconWidth) || iconWidth <= 0)
		) {
			throw new VulpiError(
				"invalid_argument",
				"menu: aboutOptions.iconRgba width must be a positive integer",
			);
		}
		if (
			iconHeight !== undefined &&
			(typeof iconHeight !== "number" || !Number.isInteger(iconHeight) || iconHeight <= 0)
		) {
			throw new VulpiError(
				"invalid_argument",
				"menu: aboutOptions.iconRgba height must be a positive integer",
			);
		}
	}
	return {
		app_name: opts.app_name ?? opts.appName ?? "",
		version: opts.version ?? "",
		copyright: opts.copyright ?? "",
		website: opts.website ?? "",
		website_label: opts.website_label ?? opts.websiteLabel ?? "",
		icon_path: opts.icon_path ?? opts.iconPath ?? "",
		...(iconRgbaRaw !== undefined ? { icon_rgba: Array.from(iconRgbaRaw) } : {}),
		...(iconWidth !== undefined ? { icon_width: iconWidth } : {}),
		...(iconHeight !== undefined ? { icon_height: iconHeight } : {}),
	};
}

function serializeMenuItem(item: MenuItem): WireMenuItem {
	if (!item || typeof item !== "object") {
		throw new VulpiError("invalid_argument", "menu: item must be an object");
	}
	const kind: MenuItemKind =
		item.kind ?? (item.children && item.children.length > 0 ? "submenu" : "action");
	const about = serializeAboutOptions(item.about_options ?? item.aboutOptions);
	return {
		kind,
		id: item.id ?? "",
		label: item.label ?? "",
		enabled: item.enabled ?? true,
		children: Array.isArray(item.children) ? item.children.map(serializeMenuItem) : [],
		accelerator: item.accelerator ?? "",
		role: normalizeMenuRole(item.role),
		checked: Boolean(item.checked ?? false),
		is_check: Boolean(item.is_check ?? item.isCheck ?? item.checked !== undefined),
		visible: item.visible ?? true,
		icon_path: item.icon_path ?? item.iconPath ?? "",
		...(about ? { about_options: about } : {}),
	};
}

export const PredefinedMenuItem = {
	Separator(): MenuItem {
		return { kind: "separator", role: "separator", id: "", label: "" };
	},
	About(options: AboutOptions & { label?: string; id?: string } = {}): MenuItem {
		return {
			kind: "action",
			role: "about",
			id: options.id ?? "about",
			label: options.label ?? "About",
			aboutOptions: options,
		};
	},
	Undo(label = "Undo"): MenuItem {
		return { kind: "action", role: "undo", id: "undo", label };
	},
	Redo(label = "Redo"): MenuItem {
		return { kind: "action", role: "redo", id: "redo", label };
	},
	Cut(label = "Cut"): MenuItem {
		return { kind: "action", role: "cut", id: "cut", label };
	},
	Copy(label = "Copy"): MenuItem {
		return { kind: "action", role: "copy", id: "copy", label };
	},
	Paste(label = "Paste"): MenuItem {
		return { kind: "action", role: "paste", id: "paste", label };
	},
	SelectAll(label = "Select All"): MenuItem {
		return { kind: "action", role: "select_all", id: "select_all", label };
	},
	Minimize(label = "Minimize"): MenuItem {
		return { kind: "action", role: "minimize", id: "minimize", label };
	},
	Maximize(label = "Zoom"): MenuItem {
		return { kind: "action", role: "maximize", id: "maximize", label };
	},
	Hide(label = "Hide"): MenuItem {
		return { kind: "action", role: "hide", id: "hide", label };
	},
	HideOthers(label = "Hide Others"): MenuItem {
		return { kind: "action", role: "hide_others", id: "hide_others", label };
	},
	ShowAll(label = "Show All"): MenuItem {
		return { kind: "action", role: "show_all", id: "show_all", label };
	},
	Services(label = "Services"): MenuItem {
		return { kind: "submenu", role: "services", id: "services", label, children: [] };
	},
	WindowMenu(label = "Window", children: MenuItem[] = []): MenuItem {
		return { kind: "submenu", role: "window_menu", id: "window_menu", label, children };
	},
	HelpMenu(label = "Help", children: MenuItem[] = []): MenuItem {
		return { kind: "submenu", role: "help_menu", id: "help_menu", label, children };
	},
	Quit(label = "Quit"): MenuItem {
		return { kind: "action", role: "quit", id: "quit", label };
	},
} as const;

export async function setAsAppMenu(items: MenuItem[]): Promise<void> {
	if (!Array.isArray(items)) {
		throw new VulpiError("invalid_argument", "menu.set: items must be an array");
	}
	await invoke("menu.set", JSON.stringify({ items: items.map(serializeMenuItem) }));
}

export async function popupMenu(items: MenuItem[], options?: MenuPopupOptions): Promise<void> {
	if (!Array.isArray(items)) {
		throw new VulpiError("invalid_argument", "menu.popup: items must be an array");
	}
	const payload: Record<string, unknown> = { items: items.map(serializeMenuItem) };
	if (options !== undefined) {
		if (options === null || typeof options !== "object") {
			throw new VulpiError("invalid_argument", "menu.popup: options must be an object");
		}
		if (options.x !== undefined) {
			if (typeof options.x !== "number" || !Number.isFinite(options.x)) {
				throw new VulpiError("invalid_argument", "menu.popup: x must be a finite number");
			}
			payload.x = options.x;
		}
		if (options.y !== undefined) {
			if (typeof options.y !== "number" || !Number.isFinite(options.y)) {
				throw new VulpiError("invalid_argument", "menu.popup: y must be a finite number");
			}
			payload.y = options.y;
		}
	}
	await invoke("menu.popup", JSON.stringify(payload));
}

export async function setAccelerator(id: string, accelerator: string): Promise<void> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "menu.set_accelerator: id must be a non-empty string");
	}
	await invoke(
		"menu.set_accelerator",
		JSON.stringify({ id, accelerator: String(accelerator ?? "") }),
	);
}

export async function setChecked(id: string, checked: boolean): Promise<void> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "menu.set_checked: id must be a non-empty string");
	}
	await invoke("menu.set_checked", JSON.stringify({ id, checked: Boolean(checked) }));
}

export async function setEnabled(id: string, enabled: boolean): Promise<void> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "menu.set_enabled: id must be a non-empty string");
	}
	await invoke("menu.set_enabled", JSON.stringify({ id, enabled: Boolean(enabled) }));
}

export function onMenuAction(handler: VulpiHandler<MenuActionEvent>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "menu.onAction: handler must be a function");
	}
	return listen<unknown>("menu:action", (raw) => {
		if (typeof raw === "string") {
			const trimmed = raw.trim();
			if (trimmed.startsWith("{")) {
				try {
					handler(JSON.parse(trimmed) as MenuActionEvent);
					return;
				} catch {
					// fall through
				}
			}
			handler({ id: raw });
			return;
		}
		if (raw && typeof raw === "object") {
			handler(raw as MenuActionEvent);
			return;
		}
		handler({ id: String(raw ?? "") });
	});
}

export function onMenuClosed(handler: VulpiHandler<MenuClosedEvent>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "menu.onClosed: handler must be a function");
	}
	return listen<unknown>("menu:closed", (raw) => {
		if (typeof raw === "string") {
			const trimmed = raw.trim();
			if (trimmed.startsWith("{")) {
				try {
					handler(JSON.parse(trimmed) as MenuClosedEvent);
					return;
				} catch {
					// fall through
				}
			}
			handler(trimmed.length > 0 ? { id: trimmed } : {});
			return;
		}
		if (raw && typeof raw === "object") {
			handler(raw as MenuClosedEvent);
			return;
		}
		handler({});
	});
}

export class Menu {
	readonly items: MenuItem[];

	constructor(items: MenuItem[] = []) {
		this.items = items;
	}

	static async new(items: MenuItem[] = []): Promise<Menu> {
		return new Menu(items);
	}

	async setAsAppMenu(): Promise<void> {
		await setAsAppMenu(this.items);
	}

	async popup(options?: MenuPopupOptions): Promise<void> {
		await popupMenu(this.items, options);
	}
}

export const menu = {
	Menu,
	PredefinedMenuItem,
	setAsAppMenu,
	popup: popupMenu,
	setAccelerator,
	setChecked,
	setEnabled,
	onAction: onMenuAction,
	onClosed: onMenuClosed,
} as const;

export type MenuClient = typeof menu;
