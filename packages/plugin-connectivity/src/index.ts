import { invoke, listen, VulpiError, type Unsubscribe } from "@vulpi-apps/api";

export interface ConnectivityInterface {
	name: string;
	kind: string;
	up: boolean;
}

export interface ConnectivityStatus {
	online: boolean;
	interfaces: ConnectivityInterface[];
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

export function onConnectivityChange(
	handler: (status: ConnectivityStatus) => void,
): Unsubscribe {
	return listen<ConnectivityStatus>("connectivity:changed", handler);
}

export const connectivity = {
	status: connectivityStatus,
	onChange: onConnectivityChange,
} as const;

export type ConnectivityClient = typeof connectivity;
