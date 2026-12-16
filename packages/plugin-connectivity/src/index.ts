import { invoke, listen, VulpiError, type Unsubscribe } from "@vulpi-apps/api";

export interface ConnectivityInterface {
	name: string;
	kind?: string;
	addrs?: string[];
	up: boolean;
	is_loopback?: boolean;
}

export interface ConnectivityStatus {
	online: boolean;
	interfaces: ConnectivityInterface[];
}

export type OnlineStatus = "online" | "offline" | "unknown" | (string & {});
export type NetworkTransport = "wifi" | "cellular" | "ethernet" | "other" | "none" | "" | (string & {});

export interface ConnectivityInfo {
	status: OnlineStatus;
	online: boolean;
	has_default_route: boolean;
	interfaces: ConnectivityInterface[];
	transport?: NetworkTransport;
}

export async function connectivityStatus(): Promise<ConnectivityStatus> {
	const raw = await invoke<unknown>("connectivity.status");
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError(
				"invalid_response",
				"connectivity.status: bridge returned invalid JSON",
				{ cause },
			);
		}
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new VulpiError(
			"invalid_response",
			"connectivity.status: bridge returned a non-object result",
			{ cause: raw },
		);
	}
	return parsed as ConnectivityStatus;
}

export async function connectivityInfo(): Promise<ConnectivityInfo> {
	const raw = await invoke<unknown>("connectivity.info");
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError(
				"invalid_response",
				"connectivity.info: bridge returned invalid JSON",
				{ cause },
			);
		}
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new VulpiError(
			"invalid_response",
			"connectivity.info: bridge returned a non-object result",
			{ cause: raw },
		);
	}
	return parsed as ConnectivityInfo;
}

export function onConnectivityChange(
	handler: (status: ConnectivityStatus) => void,
): Unsubscribe {
	return listen<ConnectivityStatus>("connectivity:changed", handler);
}

export const connectivity = {
	status: connectivityStatus,
	info: connectivityInfo,
	onChange: onConnectivityChange,
} as const;

export type ConnectivityClient = typeof connectivity;
