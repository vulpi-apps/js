import {
	Channel,
	decodeBase64,
	encodeBase64,
	invoke,
	VulpiError,
} from "@vulpi-apps/api";

export type WebSocketEvent =
	| { kind: "text"; text: string }
	| { kind: "binary"; data: Uint8Array }
	| { kind: "ping"; data: Uint8Array }
	| { kind: "pong"; data: Uint8Array }
	| { kind: "close"; code: number; reason: string }
	| { kind: "error"; message: string };

export interface WebSocketConnectOptions {
	headers?: Record<string, string> | [string, string][];
	protocols?: string[];
	proxyUrl?: string;
	connectTimeoutMs?: number;
	maxMessageBytes?: number;
	channel?: Channel<unknown>;
}

export interface WebSocketConnectResult {
	id: string;
	url: string;
	protocol: string;
	headers: Record<string, string>;
	channel_id: string;
}

export type WebSocketListener = (event: WebSocketEvent) => void;

function parseJsonObject<T>(raw: unknown, caller: string): T {
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as T;
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: invalid JSON response`, { cause });
		}
	}
	if (raw !== null && typeof raw === "object") {
		return raw as T;
	}
	throw new VulpiError("invalid_response", `${caller}: unexpected response`, { cause: raw });
}

function normalizeWsEvent(raw: unknown): WebSocketEvent {
	const obj = parseJsonObject<Record<string, unknown>>(raw, "websocket.event");
	const kind = String(obj.kind ?? "");
	switch (kind) {
		case "text":
			return { kind: "text", text: String(obj.text ?? "") };
		case "binary":
			return {
				kind: "binary",
				data: typeof obj.data_b64 === "string" && obj.data_b64.length > 0
					? decodeBase64(obj.data_b64)
					: new Uint8Array(0),
			};
		case "ping":
			return {
				kind: "ping",
				data: typeof obj.data_b64 === "string" && obj.data_b64.length > 0
					? decodeBase64(obj.data_b64)
					: new Uint8Array(0),
			};
		case "pong":
			return {
				kind: "pong",
				data: typeof obj.data_b64 === "string" && obj.data_b64.length > 0
					? decodeBase64(obj.data_b64)
					: new Uint8Array(0),
			};
		case "close":
			return {
				kind: "close",
				code: Number(obj.code ?? 1000),
				reason: String(obj.reason ?? ""),
			};
		default:
			return { kind: "error", message: String(obj.message ?? "websocket error") };
	}
}

export class WebSocketConnection {
	public readonly id: string;
	public readonly url: string;
	public readonly protocol: string;
	public readonly headers: Record<string, string>;
	public readonly channelId: string;
	private readonly channel: Channel<unknown>;
	private readonly listeners = new Set<WebSocketListener>();

	public constructor(meta: WebSocketConnectResult, channel: Channel<unknown>) {
		this.id = meta.id;
		this.url = meta.url;
		this.protocol = meta.protocol;
		this.headers = meta.headers ?? {};
		this.channelId = meta.channel_id;
		this.channel = channel;

		this.channel.onmessage = (raw) => {
			const ev = normalizeWsEvent(raw);
			for (const cb of this.listeners) {
				cb(ev);
			}
		};
		this.channel.onend = (raw) => {
			const ev = raw !== undefined ? normalizeWsEvent(raw) : { kind: "close" as const, code: 1000, reason: "" };
			for (const cb of this.listeners) {
				cb(ev);
			}
		};
		this.channel.onerror = (err) => {
			const ev: WebSocketEvent = { kind: "error", message: err.message };
			for (const cb of this.listeners) {
				cb(ev);
			}
		};
	}

	public addListener(cb: WebSocketListener): () => void {
		this.listeners.add(cb);
		return () => {
			this.listeners.delete(cb);
		};
	}

	public async send(data: string | Uint8Array | ArrayBuffer): Promise<void> {
		if (typeof data === "string") {
			await this.sendText(data);
			return;
		}
		await this.sendBinary(data instanceof Uint8Array ? data : new Uint8Array(data));
	}

	public async sendText(text: string): Promise<void> {
		if (typeof text !== "string") {
			throw new VulpiError("invalid_argument", "websocket.send: text must be a string");
		}
		await invoke<unknown>(
			"websocket.send",
			JSON.stringify({ id: this.id, kind: "text", text }),
		);
	}

	public async sendBinary(data: Uint8Array | ArrayBuffer): Promise<void> {
		const arr = data instanceof Uint8Array ? data : new Uint8Array(data);
		await invoke<unknown>(
			"websocket.send",
			JSON.stringify({ id: this.id, kind: "binary", data_b64: encodeBase64(arr) }),
		);
	}

	public async ping(data?: Uint8Array | string): Promise<void> {
		const payload: Record<string, unknown> = { id: this.id, kind: "ping" };
		if (data instanceof Uint8Array) {
			payload.data_b64 = encodeBase64(data);
		} else if (typeof data === "string") {
			payload.text = data;
		}
		await invoke<unknown>("websocket.send", JSON.stringify(payload));
	}

	public async pong(data?: Uint8Array | string): Promise<void> {
		const payload: Record<string, unknown> = { id: this.id, kind: "pong" };
		if (data instanceof Uint8Array) {
			payload.data_b64 = encodeBase64(data);
		} else if (typeof data === "string") {
			payload.text = data;
		}
		await invoke<unknown>("websocket.send", JSON.stringify(payload));
	}

	public async close(code = 1000, reason = ""): Promise<void> {
		await invoke<unknown>(
			"websocket.close",
			JSON.stringify({ id: this.id, code, reason }),
		);
		this.channel.close();
	}
}

let wsChannelCounter = 0;
function nextWsChannelId(): string {
	wsChannelCounter += 1;
	return `ws-${Date.now().toString(36)}-${wsChannelCounter.toString(36)}`;
}

export async function connectWebSocket(
	url: string,
	options: WebSocketConnectOptions = {},
): Promise<WebSocketConnection> {
	if (typeof url !== "string" || (!url.startsWith("ws://") && !url.startsWith("wss://"))) {
		throw new VulpiError(
			"invalid_argument",
			"websocket.connect: url must start with ws:// or wss://",
		);
	}
	const channel = options.channel ?? new Channel<unknown>(nextWsChannelId(), { stream: true });
	const raw = await invoke<unknown>(
		"websocket.connect",
		JSON.stringify({
			url,
			channel_id: channel.id,
			...(options.headers ? { headers: options.headers } : {}),
			...(options.protocols ? { protocols: options.protocols } : {}),
			...(options.proxyUrl ? { proxy_url: options.proxyUrl } : {}),
			...(options.connectTimeoutMs !== undefined
				? { connect_timeout_ms: options.connectTimeoutMs }
				: {}),
			...(options.maxMessageBytes !== undefined
				? { max_message_bytes: options.maxMessageBytes }
				: {}),
		}),
	);
	const meta = parseJsonObject<WebSocketConnectResult>(raw, "websocket.connect");
	return new WebSocketConnection(meta, channel);
}

export const websocket = {
	connect: connectWebSocket,
} as const;

export type WebSocketClient = typeof websocket;
