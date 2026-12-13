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
	| "hide"
	| "hide_others"
	| "show_all"
	| "services"
	| "quit";

export interface AboutOptions {
	appName?: string;
	app_name?: string;
	version?: string;
	copyright?: string;
	website?: string;
	iconPath?: string;
	icon_path?: string;
}

export interface MenuItem {
	kind?: MenuItemKind;
	id?: string;
	label?: string;
	enabled?: boolean;
	children?: MenuItem[];
	accelerator?: string;
	role?: MenuItemRole;
	checked?: boolean;
	isCheck?: boolean;
	is_check?: boolean;
	visible?: boolean;
	iconPath?: string;
	icon_path?: string;
	aboutOptions?: AboutOptions;
	about_options?: AboutOptions;
}

export interface MenuActionEvent {
	id: string;
	label?: string;
	checked?: boolean;
}

interface WireAboutOptions {
	app_name: string;
	version: string;
	copyright: string;
	website: string;
	icon_path: string;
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

function serializeAboutOptions(opts?: AboutOptions): WireAboutOptions | undefined {
	if (!opts) return undefined;
	return {
		app_name: opts.app_name ?? opts.appName ?? "",
		version: opts.version ?? "",
		copyright: opts.copyright ?? "",
		website: opts.website ?? "",
		icon_path: opts.icon_path ?? opts.iconPath ?? "",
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
		role: item.role ?? "none",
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

export async function popupMenu(items: MenuItem[]): Promise<void> {
	if (!Array.isArray(items)) {
		throw new VulpiError("invalid_argument", "menu.popup: items must be an array");
	}
	await invoke("menu.popup", JSON.stringify({ items: items.map(serializeMenuItem) }));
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

	async popup(): Promise<void> {
		await popupMenu(this.items);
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
} as const;

export type MenuClient = typeof menu;
