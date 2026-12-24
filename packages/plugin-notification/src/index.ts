import { invoke, listen, VulpiError, type Unsubscribe, type VulpiHandler } from "@vulpi-apps/api";

export type NotificationScheduleEvery = "minute" | "hour" | "day" | "week" | "month" | "year";
export type NotificationChannelImportance = "none" | "min" | "low" | "default" | "high" | "max";

export interface NotificationSchedule {
	at?: number;
	intervalMs?: number;
	interval_ms?: number;
	every?: NotificationScheduleEvery;
	repeats?: boolean;
	allowWhileIdle?: boolean;
	allow_while_idle?: boolean;
}

export interface NotificationAction {
	id: string;
	title: string;
	input?: boolean;
	inputButtonTitle?: string;
	input_button_title?: string;
	inputPlaceholder?: string;
	input_placeholder?: string;
	foreground?: boolean;
	destructive?: boolean;
}

export interface ActionType {
	id: string;
	actions: NotificationAction[];
}

export interface NotificationChannel {
	id: string;
	name: string;
	description?: string;
	importance?: NotificationChannelImportance;
	sound?: string;
	vibration?: boolean;
	lights?: boolean;
	lightColor?: string;
	light_color?: string;
	visibility?: number;
}

export interface NotificationOptions {
	id?: string;
	title: string;
	body?: string;
	subtitle?: string;
	actionLabel?: string;
	action_label?: string;
	appName?: string;
	app_name?: string;
	channelId?: string;
	channel_id?: string;
	sound?: string;
	image?: string;
	attachments?: string[];
	group?: string;
	silent?: boolean;
	ongoing?: boolean;
	autoCancel?: boolean;
	auto_cancel?: boolean;
	actionTypeId?: string;
	action_type_id?: string;
	schedule?: NotificationSchedule;
	extra?: Record<string, string>;
}

export interface NotificationResult {
	id: string;
	state: "pending" | "submitted" | "scheduled" | "failed" | string;
	scheduled?: boolean;
	trigger_at?: number;
	os_scheduled?: boolean;
	unsupported_fields?: string[];
	warnings?: string[];
	error?: string;
}

export interface PendingNotification {
	id: string;
	title: string;
	body: string;
	channel_id: string;
	group: string;
	schedule: NotificationSchedule;
	trigger_at: number;
	os_scheduled: boolean;
}

export interface DeliveredNotification {
	id: string;
	title: string;
	body: string;
	channel_id: string;
	group: string;
	delivered_at: number;
}

export interface NotificationActivatedEvent {
	id: string;
	action: string;
	activation_token?: string;
}

export interface NotificationClosedEvent {
	id: string;
	reason?: string;
	code?: number;
	error?: string;
}

export interface NotificationReplyEvent {
	id: string;
	action: string;
	input_value: string;
}

function parseJson<T>(raw: unknown, caller: string): T {
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as T;
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, { cause });
		}
	}
	if (raw !== null && typeof raw === "object") {
		return raw as T;
	}
	throw new VulpiError("invalid_response", `${caller}: invalid response payload`, { cause: raw });
}

function serializeRichOptions(options: NotificationOptions, caller: string): Record<string, unknown> {
	if (!options || typeof options !== "object") {
		throw new VulpiError("invalid_argument", `${caller}: options must be an object`);
	}
	if (typeof options.title !== "string" || options.title.trim().length === 0) {
		throw new VulpiError("invalid_argument", `${caller}: title must be a non-empty string`);
	}
	if (options.title.includes("\0")) {
		throw new VulpiError("invalid_argument", `${caller}: title contains NUL byte`);
	}
	const body = options.body === undefined ? "" : options.body;
	if (typeof body !== "string" || body.includes("\0")) {
		throw new VulpiError("invalid_argument", `${caller}: body must be a NUL-free string`);
	}
	const actionLabel = options.action_label ?? options.actionLabel;
	const appName = options.app_name ?? options.appName;
	const channelId = options.channel_id ?? options.channelId;
	const autoCancel = options.auto_cancel ?? options.autoCancel;
	const actionTypeId = options.action_type_id ?? options.actionTypeId;

	const payload: Record<string, unknown> = {
		title: options.title,
		body,
	};
	if (options.id) payload.id = options.id;
	if (options.subtitle) payload.subtitle = options.subtitle;
	if (actionLabel) payload.action_label = actionLabel;
	if (appName) payload.app_name = appName;
	if (channelId) payload.channel_id = channelId;
	if (options.sound) payload.sound = options.sound;
	if (options.image) payload.image = options.image;
	if (Array.isArray(options.attachments) && options.attachments.length > 0) {
		payload.attachments = options.attachments;
	}
	if (options.group) payload.group = options.group;
	if (options.silent !== undefined) payload.silent = options.silent;
	if (options.ongoing !== undefined) payload.ongoing = options.ongoing;
	if (autoCancel !== undefined) payload.auto_cancel = autoCancel;
	if (actionTypeId) payload.action_type_id = actionTypeId;
	if (options.extra) payload.extra = options.extra;
	if (options.schedule) {
		const s = options.schedule;
		const schedObj: Record<string, unknown> = {};
		if (s.at !== undefined) schedObj.at = s.at;
		const intervalMs = s.interval_ms ?? s.intervalMs;
		if (intervalMs !== undefined) schedObj.interval_ms = intervalMs;
		if (s.every !== undefined) schedObj.every = s.every;
		if (s.repeats !== undefined) schedObj.repeats = s.repeats;
		const allowIdle = s.allow_while_idle ?? s.allowWhileIdle;
		if (allowIdle !== undefined) schedObj.allow_while_idle = allowIdle;
		payload.schedule = schedObj;
	}
	return payload;
}

function normalizeResult(raw: unknown, caller: string): NotificationResult {
	const parsed = parseJson<Partial<NotificationResult>>(raw, caller);
	const errorText =
		typeof parsed.error === "string" && parsed.error.length > 0 ? parsed.error : undefined;
	return {
		id: typeof parsed.id === "string" ? parsed.id : "",
		state: typeof parsed.state === "string" ? parsed.state : "submitted",
		...(typeof parsed.scheduled === "boolean" ? { scheduled: parsed.scheduled } : {}),
		...(typeof parsed.trigger_at === "number" ? { trigger_at: parsed.trigger_at } : {}),
		...(typeof parsed.os_scheduled === "boolean" ? { os_scheduled: parsed.os_scheduled } : {}),
		...(Array.isArray(parsed.unsupported_fields)
			? { unsupported_fields: parsed.unsupported_fields }
			: {}),
		...(Array.isArray(parsed.warnings) ? { warnings: parsed.warnings } : {}),
		...(errorText !== undefined ? { error: errorText } : {}),
	};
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
	return normalizeResult(raw, "notification.show");
}

export async function sendNotification(options: NotificationOptions): Promise<NotificationResult> {
	const payload = serializeRichOptions(options, "notification.send");
	const raw = await invoke<unknown>("notification.send", JSON.stringify(payload));
	return normalizeResult(raw, "notification.send");
}

export async function scheduleNotification(
	options: NotificationOptions,
): Promise<NotificationResult> {
	if (!options?.schedule) {
		throw new VulpiError("invalid_argument", "notification.schedule: schedule is required");
	}
	const payload = serializeRichOptions(options, "notification.schedule");
	const raw = await invoke<unknown>("notification.schedule", JSON.stringify(payload));
	return normalizeResult(raw, "notification.schedule");
}

export async function pendingNotifications(): Promise<PendingNotification[]> {
	const raw = await invoke<unknown>("notification.pending", "");
	const parsed = parseJson<PendingNotification[]>(raw, "notification.pending");
	return Array.isArray(parsed) ? parsed : [];
}

export async function cancelNotifications(ids: string[]): Promise<number> {
	if (!Array.isArray(ids)) {
		throw new VulpiError("invalid_argument", "notification.cancel: ids must be an array");
	}
	const raw = await invoke<unknown>("notification.cancel", JSON.stringify({ ids }));
	const parsed = parseJson<{ cancelled?: number }>(raw, "notification.cancel");
	return typeof parsed.cancelled === "number" ? parsed.cancelled : 0;
}

export async function cancelAllNotifications(): Promise<number> {
	const raw = await invoke<unknown>("notification.cancel_all", "");
	const parsed = parseJson<{ cancelled?: number }>(raw, "notification.cancel_all");
	return typeof parsed.cancelled === "number" ? parsed.cancelled : 0;
}

export async function activeNotifications(): Promise<DeliveredNotification[]> {
	const raw = await invoke<unknown>("notification.active", "");
	const parsed = parseJson<DeliveredNotification[]>(raw, "notification.active");
	return Array.isArray(parsed) ? parsed : [];
}

export async function removeActiveNotifications(ids: string[]): Promise<number> {
	if (!Array.isArray(ids)) {
		throw new VulpiError("invalid_argument", "notification.remove_active: ids must be an array");
	}
	const raw = await invoke<unknown>("notification.remove_active", JSON.stringify({ ids }));
	const parsed = parseJson<{ removed?: number }>(raw, "notification.remove_active");
	return typeof parsed.removed === "number" ? parsed.removed : 0;
}

export async function removeAllActiveNotifications(): Promise<number> {
	const raw = await invoke<unknown>("notification.remove_all_active", "");
	const parsed = parseJson<{ removed?: number }>(raw, "notification.remove_all_active");
	return typeof parsed.removed === "number" ? parsed.removed : 0;
}

export async function createChannel(channel: NotificationChannel): Promise<NotificationChannel> {
	if (!channel || typeof channel.id !== "string" || channel.id.trim().length === 0) {
		throw new VulpiError("invalid_argument", "notification.create_channel: id is required");
	}
	if (typeof channel.name !== "string" || channel.name.trim().length === 0) {
		throw new VulpiError("invalid_argument", "notification.create_channel: name is required");
	}
	const lightColor = channel.light_color ?? channel.lightColor;
	const raw = await invoke<unknown>(
		"notification.create_channel",
		JSON.stringify({
			id: channel.id,
			name: channel.name,
			...(channel.description !== undefined ? { description: channel.description } : {}),
			...(channel.importance !== undefined ? { importance: channel.importance } : {}),
			...(channel.sound !== undefined ? { sound: channel.sound } : {}),
			...(channel.vibration !== undefined ? { vibration: channel.vibration } : {}),
			...(channel.lights !== undefined ? { lights: channel.lights } : {}),
			...(lightColor !== undefined ? { light_color: lightColor } : {}),
			...(channel.visibility !== undefined ? { visibility: channel.visibility } : {}),
		}),
	);
	return parseJson<NotificationChannel>(raw, "notification.create_channel");
}

export async function listChannels(): Promise<NotificationChannel[]> {
	const raw = await invoke<unknown>("notification.list_channels", "");
	const parsed = parseJson<NotificationChannel[]>(raw, "notification.list_channels");
	return Array.isArray(parsed) ? parsed : [];
}

export async function removeChannel(id: string): Promise<boolean> {
	if (typeof id !== "string" || id.trim().length === 0) {
		throw new VulpiError("invalid_argument", "notification.remove_channel: id is required");
	}
	const raw = await invoke<unknown>("notification.remove_channel", JSON.stringify({ id }));
	const parsed = parseJson<{ removed?: boolean }>(raw, "notification.remove_channel");
	return Boolean(parsed.removed);
}

export async function registerActionTypes(types: ActionType[]): Promise<ActionType[]> {
	if (!Array.isArray(types) || types.length === 0) {
		throw new VulpiError(
			"invalid_argument",
			"notification.register_action_types: types must be a non-empty array",
		);
	}
	const payload = {
		types: types.map((t) => ({
			id: t.id,
			actions: t.actions.map((a) => ({
				id: a.id,
				title: a.title,
				...(a.input !== undefined ? { input: a.input } : {}),
				...(a.input_button_title ?? a.inputButtonTitle
					? { input_button_title: a.input_button_title ?? a.inputButtonTitle }
					: {}),
				...(a.input_placeholder ?? a.inputPlaceholder
					? { input_placeholder: a.input_placeholder ?? a.inputPlaceholder }
					: {}),
				...(a.foreground !== undefined ? { foreground: a.foreground } : {}),
				...(a.destructive !== undefined ? { destructive: a.destructive } : {}),
			})),
		})),
	};
	const raw = await invoke<unknown>(
		"notification.register_action_types",
		JSON.stringify(payload),
	);
	const parsed = parseJson<ActionType[]>(raw, "notification.register_action_types");
	return Array.isArray(parsed) ? parsed : [];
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

export function onNotificationClosed(
	handler: VulpiHandler<NotificationClosedEvent>,
): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError(
			"invalid_argument",
			"notification.onClosed: handler must be a function",
		);
	}
	return listen<unknown>("notification:closed", (raw) => {
		const parsed = parseJson<Partial<NotificationClosedEvent>>(raw, "notification:closed");
		handler({
			id: typeof parsed.id === "string" ? parsed.id : "",
			...(typeof parsed.reason === "string" && parsed.reason.length > 0
				? { reason: parsed.reason }
				: {}),
			...(typeof parsed.code === "number" && Number.isFinite(parsed.code)
				? { code: parsed.code }
				: {}),
			...(typeof parsed.error === "string" && parsed.error.length > 0
				? { error: parsed.error }
				: {}),
		});
	});
}

export function onNotificationReply(
	handler: VulpiHandler<NotificationReplyEvent>,
): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "notification.onReply: handler must be a function");
	}
	return listen<unknown>("notification:reply", (raw) => {
		const parsed = parseJson<Partial<NotificationReplyEvent>>(raw, "notification:reply");
		handler({
			id: typeof parsed.id === "string" ? parsed.id : "",
			action: typeof parsed.action === "string" ? parsed.action : "reply",
			input_value: typeof parsed.input_value === "string" ? parsed.input_value : "",
		});
	});
}

export const notification = {
	show: showNotification,
	send: sendNotification,
	schedule: scheduleNotification,
	pending: pendingNotifications,
	cancel: cancelNotifications,
	cancelAll: cancelAllNotifications,
	active: activeNotifications,
	removeActive: removeActiveNotifications,
	removeAllActive: removeAllActiveNotifications,
	createChannel,
	listChannels,
	removeChannel,
	registerActionTypes,
	onActivated: onNotificationActivated,
	onClosed: onNotificationClosed,
	onReply: onNotificationReply,
} as const;

export type NotificationClient = typeof notification;
