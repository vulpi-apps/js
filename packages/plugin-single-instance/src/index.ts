import {
	decodeJsonResponse,
	invoke,
	listen,
	VulpiError,
	type Unsubscribe,
	type VulpiHandler,
} from "@vulpi-apps/api";

export interface SingleInstanceStatus {
	active: boolean;
	is_primary: boolean;
	forwarded: boolean;
	app_id: string;
}

export interface SecondInstanceEvent {
	args: string[];
	cwd: string;
	activation_token?: string;
	pid?: number;
}

export async function getStatus(): Promise<SingleInstanceStatus> {
	const raw = await invoke<unknown>("single_instance.status");
	return decodeJsonResponse<SingleInstanceStatus>(raw);
}

export function onSecondInstance(handler: VulpiHandler<SecondInstanceEvent>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError(
			"invalid_argument",
			"single_instance.onSecondInstance: handler must be a function",
		);
	}
	return listen<unknown>("single-instance", (raw) => {
		const decoded = decodeJsonResponse<SecondInstanceEvent>(raw);
		if (decoded && typeof decoded === "object") {
			handler({
				args: Array.isArray(decoded.args) ? decoded.args.map(String) : [],
				cwd: typeof decoded.cwd === "string" ? decoded.cwd : "",
				...(decoded.activation_token ? { activation_token: String(decoded.activation_token) } : {}),
				...(typeof decoded.pid === "number" ? { pid: decoded.pid } : {}),
			});
		}
	});
}

export const singleInstance = {
	getStatus,
	onSecondInstance,
} as const;

export type SingleInstanceClient = typeof singleInstance;
