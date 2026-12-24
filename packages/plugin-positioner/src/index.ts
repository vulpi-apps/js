import { invoke, VulpiError } from "@vulpi-apps/api";

export const Position = Object.freeze({
	TopLeft: "TopLeft",
	TopRight: "TopRight",
	BottomLeft: "BottomLeft",
	BottomRight: "BottomRight",
	TopCenter: "TopCenter",
	BottomCenter: "BottomCenter",
	LeftCenter: "LeftCenter",
	RightCenter: "RightCenter",
	Center: "Center",
	TrayLeft: "TrayLeft",
	TrayBottomLeft: "TrayBottomLeft",
	TrayRight: "TrayRight",
	TrayBottomRight: "TrayBottomRight",
	TrayCenter: "TrayCenter",
	TrayBottomCenter: "TrayBottomCenter",
} as const);

export type PositionPreset = (typeof Position)[keyof typeof Position];

export interface TrayAnchorRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface MoveWindowOptions {
	windowId?: number;
	label?: string;
	trayRect?: TrayAnchorRect;
}

export interface MovedWindowPosition {
	x: number;
	y: number;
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

export async function moveWindow(
	position: PositionPreset,
	options?: MoveWindowOptions,
): Promise<MovedWindowPosition> {
	if (typeof position !== "string" || position.trim().length === 0) {
		throw new VulpiError("invalid_argument", "positioner.moveWindow: position is required");
	}
	const raw = await invoke<unknown>(
		"positioner.move_window",
		JSON.stringify({
			position,
			...(options?.windowId !== undefined ? { window_id: options.windowId } : {}),
			...(options?.label ? { label: options.label } : {}),
			...(options?.trayRect ? { tray_rect: options.trayRect } : {}),
		}),
	);
	return parseJson<MovedWindowPosition>(raw, "positioner.move_window");
}

export interface PositionerClient {
	Position: typeof Position;
	moveWindow: typeof moveWindow;
}

export const positioner: PositionerClient = Object.freeze({
	Position,
	moveWindow,
});
