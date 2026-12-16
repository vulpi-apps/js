import { invoke, VulpiError } from "./index.js";

export type MobilePermissionKind =
	| "camera"
	| "microphone"
	| "geolocation"
	| "notifications"
	| "photos"
	| "biometrics"
	| (string & {});

export type MobilePermissionState =
	| "granted"
	| "denied"
	| "prompt"
	| "restricted"
	| "unsupported"
	| (string & {});

export interface MobilePermissionStatus {
	permission: string;
	state: MobilePermissionState;
	granted: boolean;
	can_ask_again: boolean;
	reason: string;
}

const PERMISSION_ALIASES: Record<string, string> = {
	camera: "camera",
	microphone: "microphone",
	audio: "microphone",
	geolocation: "geolocation",
	location: "geolocation",
	notifications: "notifications",
	notification: "notifications",
	photos: "photos",
	photo_library: "photos",
	media_library: "photos",
	biometrics: "biometrics",
	biometric: "biometrics",
};

function normalizePermissionArg(
	permissionOrOptions: MobilePermissionKind | { permission?: string; kind?: string },
	caller: string,
): string {
	const raw =
		typeof permissionOrOptions === "string"
			? permissionOrOptions
			: (permissionOrOptions?.permission ?? permissionOrOptions?.kind ?? "");
	if (typeof raw !== "string" || raw.trim().length === 0) {
		throw new VulpiError("invalid_argument", `${caller}: permission name must not be empty`);
	}
	const canonical = PERMISSION_ALIASES[raw.trim().toLowerCase()];
	if (!canonical) {
		throw new VulpiError("invalid_argument", `${caller}: unknown mobile permission "${raw}"`);
	}
	return canonical;
}

function parsePermissionStatus(raw: unknown, caller: string, fallbackPermission: string): MobilePermissionStatus {
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, { cause });
		}
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", `${caller}: bridge returned a non-object result`, {
			cause: raw,
		});
	}
	const obj = parsed as Partial<MobilePermissionStatus>;
	const state = typeof obj.state === "string" ? obj.state : "unsupported";
	return {
		permission: typeof obj.permission === "string" && obj.permission.length > 0 ? obj.permission : fallbackPermission,
		state,
		granted: obj.granted !== undefined ? Boolean(obj.granted) : state === "granted",
		can_ask_again: obj.can_ask_again !== undefined ? Boolean(obj.can_ask_again) : state === "prompt",
		reason: typeof obj.reason === "string" ? obj.reason : "",
	};
}

export async function checkPermission(
	permission: MobilePermissionKind | { permission?: string; kind?: string },
): Promise<MobilePermissionStatus> {
	const canonical = normalizePermissionArg(permission, "permissions.check");
	const raw = await invoke<unknown>("permissions.check", JSON.stringify({ permission: canonical }));
	return parsePermissionStatus(raw, "permissions.check", canonical);
}

export async function queryPermission(
	permission: MobilePermissionKind | { permission?: string; kind?: string },
): Promise<MobilePermissionStatus> {
	const canonical = normalizePermissionArg(permission, "permissions.query");
	const raw = await invoke<unknown>("permissions.query", JSON.stringify({ permission: canonical }));
	return parsePermissionStatus(raw, "permissions.query", canonical);
}

export async function requestPermission(
	permission: MobilePermissionKind | { permission?: string; kind?: string },
): Promise<MobilePermissionStatus> {
	const canonical = normalizePermissionArg(permission, "permissions.request");
	const raw = await invoke<unknown>("permissions.request", JSON.stringify({ permission: canonical }));
	return parsePermissionStatus(raw, "permissions.request", canonical);
}

export const permissions = {
	check: checkPermission,
	query: queryPermission,
	request: requestPermission,
} as const;

export type PermissionsClient = typeof permissions;
