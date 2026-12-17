import { invoke, listen, VulpiError, type Unsubscribe, type VulpiHandler } from "@vulpi-apps/api";

export interface NotificationOptions {
	id?: string;
	title: string;
	body?: string;
	actionLabel?: string;
	action_label?: string;
}

export interface NotificationResult {
	id: string;
	state: "pending" | "submitted" | "failed" | string;
}

export interface NotificationActivatedEvent {
	id: string;
	action: string;
	activation_token?: string;
}

function parseJson<T>(raw: unknown, caller: string): T {
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as T;
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, { cause });
		}
	}
	if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
		return raw as T;
	}
	throw new VulpiError("invalid_response", `${caller}: invalid response payload`, { cause: raw });
}

export async function showNotification(options: NotificationOptions): Promise<NotificationResult> {
	if (!options || typeof options !== "object") {
		throw new VulpiError("invalid_argument", "notification.show: options must be an object");
	}
	if (typeof options.title !== "string" || options.title.length === 0) {
		throw new VulpiError("invalid_argument", "notification.show: title must be a non-empty string");
	}
	if (options.title.includes("\0")) {
		throw new VulpiError("invalid_argument", "notification.show: title contains NUL byte");
	}
	const body = options.body === undefined ? "" : options.body;
	if (typeof body !== "string") {
		throw new VulpiError("invalid_argument", "notification.show: body must be a string");
	}
	if (body.includes("\0")) {
		throw new VulpiError("invalid_argument", "notification.show: body contains NUL byte");
	}
	const actionLabel = options.action_label ?? options.actionLabel;
	const raw = await invoke<unknown>(
		"notification.show",
		JSON.stringify({
			...(options.id ? { id: options.id } : {}),
			title: options.title,
			body,
			...(actionLabel ? { action_label: actionLabel } : {}),
		}),
	);
	const parsed = parseJson<Partial<NotificationResult>>(raw, "notification.show");
	return {
		id: typeof parsed.id === "string" ? parsed.id : "",
		state: typeof parsed.state === "string" ? parsed.state : "submitted",
	};
}

export function onNotificationActivated(
	handler: VulpiHandler<NotificationActivatedEvent>,
): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError(
			"invalid_argument",
			"notification.onActivated: handler must be a function",
		);
	}
	return listen<unknown>("notification:activated", (raw) => {
		const parsed = parseJson<Partial<NotificationActivatedEvent>>(raw, "notification:activated");
		handler({
			id: typeof parsed.id === "string" ? parsed.id : "",
			action: typeof parsed.action === "string" ? parsed.action : "default",
			...(typeof parsed.activation_token === "string" && parsed.activation_token.length > 0
				? { activation_token: parsed.activation_token }
				: {}),
		});
	});
}

export const notification = {
	show: showNotification,
	onActivated: onNotificationActivated,
} as const;

export type NotificationClient = typeof notification;
