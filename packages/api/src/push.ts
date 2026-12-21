import { invoke, listen, VulpiError, type Unsubscribe, type VulpiHandler } from "./index.js";

export type PushTransport = "auto" | "unifiedpush" | "apns" | "fcm" | "webpush";

export type PushPermissionState = "granted" | "denied" | "prompt" | "unsupported";

export interface PushRegisterOptions {
	transport?: PushTransport;
	distributor?: string;
	applicationServerKey?: string;
	application_server_key?: string;
	topics?: string[];
}

export interface PushRegistration {
	endpoint: string;
	token: string;
	transport: Exclude<PushTransport, "auto">;
	distributor: string;
	p256dh: string;
	auth_secret: string;
	registered_at_ms: number;
}

export interface PushEncryptedEnvelope {
	content_encoding: "aes128gcm" | "aesgcm";
	ciphertext: string;
	salt?: string;
	dh?: string;
	key_id?: string;
}

export interface PushMessage {
	id: string;
	title: string;
	body: string;
	data: Record<string, string>;
	transport: string;
	encrypted: boolean;
	envelope?: PushEncryptedEnvelope;
	received_at_ms: number;
}

export interface PushTokenRefresh {
	endpoint: string;
	token: string;
	transport: string;
	distributor: string;
}

export interface PushPermissionResult {
	state: PushPermissionState;
	granted: boolean;
	can_ask_again: boolean;
	reason: string;
}

const VALID_TRANSPORTS = new Set<string>(["auto", "unifiedpush", "apns", "fcm", "webpush"]);

function parseJsonObject<T>(raw: unknown, caller: string): T {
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
	return parsed as T;
}

function normalizeRegistration(raw: unknown, caller: string): PushRegistration {
	const obj = parseJsonObject<Partial<PushRegistration>>(raw, caller);
	return {
		endpoint: typeof obj.endpoint === "string" ? obj.endpoint : "",
		token: typeof obj.token === "string" ? obj.token : "",
		transport:
			obj.transport === "unifiedpush" ||
			obj.transport === "apns" ||
			obj.transport === "fcm" ||
			obj.transport === "webpush"
				? obj.transport
				: "unifiedpush",
		distributor: typeof obj.distributor === "string" ? obj.distributor : "",
		p256dh: typeof obj.p256dh === "string" ? obj.p256dh : "",
		auth_secret: typeof obj.auth_secret === "string" ? obj.auth_secret : "",
		registered_at_ms: typeof obj.registered_at_ms === "number" ? obj.registered_at_ms : 0,
	};
}

function normalizePermissionResult(raw: unknown, caller: string): PushPermissionResult {
	const obj = parseJsonObject<Partial<PushPermissionResult>>(raw, caller);
	const state: PushPermissionState =
		obj.state === "granted" ||
		obj.state === "denied" ||
		obj.state === "prompt" ||
		obj.state === "unsupported"
			? obj.state
			: "unsupported";
	return {
		state,
		granted: Boolean(obj.granted ?? state === "granted"),
		can_ask_again: Boolean(obj.can_ask_again ?? false),
		reason: typeof obj.reason === "string" ? obj.reason : "",
	};
}

function normalizePushMessage(raw: unknown, caller: string): PushMessage {
	const obj = parseJsonObject<Partial<PushMessage>>(raw, caller);
	const data: Record<string, string> = {};
	if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) {
		for (const [k, v] of Object.entries(obj.data)) {
			if (typeof v === "string") {
				data[k] = v;
			}
		}
	}
	return {
		id: typeof obj.id === "string" ? obj.id : "",
		title: typeof obj.title === "string" ? obj.title : "",
		body: typeof obj.body === "string" ? obj.body : "",
		data,
		transport: typeof obj.transport === "string" ? obj.transport : "unifiedpush",
		encrypted: Boolean(obj.encrypted),
		...(obj.envelope && typeof obj.envelope === "object" ? { envelope: obj.envelope } : {}),
		received_at_ms: typeof obj.received_at_ms === "number" ? obj.received_at_ms : 0,
	};
}

function normalizeTokenRefresh(raw: unknown): PushTokenRefresh {
	const obj = parseJsonObject<Partial<PushTokenRefresh>>(raw, "push:token_refreshed");
	return {
		endpoint: typeof obj.endpoint === "string" ? obj.endpoint : "",
		token: typeof obj.token === "string" ? obj.token : "",
		transport: typeof obj.transport === "string" ? obj.transport : "unifiedpush",
		distributor: typeof obj.distributor === "string" ? obj.distributor : "",
	};
}

export async function pushRegister(options: PushRegisterOptions = {}): Promise<PushRegistration> {
	const transport = (options.transport ?? "auto").trim().toLowerCase();
	if (!VALID_TRANSPORTS.has(transport)) {
		throw new VulpiError("invalid_argument", `push.register: unsupported transport "${transport}"`);
	}
	const payload = {
		transport,
		...(options.distributor ? { distributor: options.distributor } : {}),
		...(options.applicationServerKey || options.application_server_key
			? {
					application_server_key:
						options.applicationServerKey ?? options.application_server_key,
				}
			: {}),
		...(options.topics ? { topics: options.topics } : {}),
	};
	const raw = await invoke<unknown>("push.register", JSON.stringify(payload));
	return normalizeRegistration(raw, "push.register");
}

export async function pushUnregister(): Promise<boolean> {
	const raw = await invoke<unknown>("push.unregister");
	const obj = parseJsonObject<{ unregistered?: unknown }>(raw, "push.unregister");
	return Boolean(obj.unregistered);
}

export async function pushGetPermissionState(): Promise<PushPermissionResult> {
	const raw = await invoke<unknown>("push.get_permission_state");
	return normalizePermissionResult(raw, "push.get_permission_state");
}

export async function pushRequestPermission(): Promise<PushPermissionResult> {
	const raw = await invoke<unknown>("push.request_permission");
	return normalizePermissionResult(raw, "push.request_permission");
}

export async function pushGetEndpoint(): Promise<PushRegistration> {
	const raw = await invoke<unknown>("push.get_endpoint");
	return normalizeRegistration(raw, "push.get_endpoint");
}

export async function pushDeliverIncoming(
	message: Partial<PushMessage> & { opened?: boolean },
): Promise<PushMessage> {
	if (!message || typeof message !== "object") {
		throw new VulpiError("invalid_argument", "push.deliver_incoming: message must be an object");
	}
	const raw = await invoke<unknown>("push.deliver_incoming", JSON.stringify(message));
	return normalizePushMessage(raw, "push.deliver_incoming");
}

export function onPushReceived(handler: VulpiHandler<PushMessage>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "onPushReceived: handler must be a function");
	}
	return listen<unknown>("push:received", (raw) => {
		handler(normalizePushMessage(raw, "push:received"));
	});
}

export function onPushOpened(handler: VulpiHandler<PushMessage>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "onPushOpened: handler must be a function");
	}
	return listen<unknown>("push:opened", (raw) => {
		handler(normalizePushMessage(raw, "push:opened"));
	});
}

export function onPushTokenRefreshed(handler: VulpiHandler<PushTokenRefresh>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "onPushTokenRefreshed: handler must be a function");
	}
	return listen<unknown>("push:token_refreshed", (raw) => {
		handler(normalizeTokenRefresh(raw));
	});
}

export const push = {
	register: pushRegister,
	unregister: pushUnregister,
	getPermissionState: pushGetPermissionState,
	requestPermission: pushRequestPermission,
	getEndpoint: pushGetEndpoint,
	deliverIncoming: pushDeliverIncoming,
	onReceived: onPushReceived,
	onOpened: onPushOpened,
	onTokenRefreshed: onPushTokenRefreshed,
} as const;

export type PushClient = typeof push;
