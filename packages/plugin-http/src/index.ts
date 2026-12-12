import {
	encodeBase64,
	invoke,
	VulpiError,
	type Channel,
	type InvokeOptions,
} from "@vulpi-apps/api";

export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE" | "PATCH" | "HEAD";

export type HttpBody =
	| string
	| { type: "text"; data: string }
	| { type: "base64"; data: string }
	| Uint8Array;

export type HttpRedirectPolicy = number | boolean | "follow" | "manual" | "error";

export interface HttpRequestOptions extends InvokeOptions {
	method?: HttpMethod;
	url: string;
	headers?: Record<string, string>;
	body?: HttpBody;
	redirects?: HttpRedirectPolicy;
	maxRedirects?: number;
	timeoutMs?: number;
	maxBytes?: number;
}

export interface HttpResponse {
	status_code: number;
	headers: Record<string, string>;
	body: string;
	final_url?: string;
}

export type HttpStreamEvent =
	| { kind: "headers"; status_code: number; headers: Record<string, string>; url?: string }
	| { kind: "chunk"; data_b64?: string; text?: string; bytes?: number }
	| { kind: "done"; total_bytes?: number; status_code?: number }
	| { kind: "error"; message: string; code?: string };

export interface HttpStreamOptions extends HttpRequestOptions {
	streamId?: string;
}

export interface HttpStreamHandle {
	streamId: string;
	channelId: string;
	cancel(): Promise<boolean>;
}

export interface HttpDownloadOptions extends InvokeOptions {
	url: string;
	root?: string;
	path?: string;
	method?: HttpMethod;
	headers?: Record<string, string>;
	redirects?: HttpRedirectPolicy;
	maxBytes?: number;
	contentTypes?: string[];
	timeoutMs?: number;
}

export interface HttpDownloadResult {
	path?: string;
	size: number;
	content_type?: string;
	status_code?: number;
	data_b64?: string;
}

let streamCounter = 0;

function nextStreamId(): string {
	streamCounter += 1;
	return `http-${Date.now().toString(36)}-${streamCounter.toString(36)}`;
}

function requireUrl(url: unknown, caller: string): string {
	if (typeof url !== "string" || url.length === 0) {
		throw new VulpiError("invalid_argument", `${caller}: url must be a non-empty string`);
	}
	if (url.includes("\n") || url.includes("\r")) {
		throw new VulpiError("invalid_argument", `${caller}: url must contain no newline`);
	}
	return url;
}

function serializeBody(body: HttpBody | undefined): string | { type: "text" | "base64"; data: string } | undefined {
	if (body === undefined) return undefined;
	if (typeof body === "string") return body;
	if (body instanceof Uint8Array) {
		return { type: "base64", data: encodeBase64(body) };
	}
	if (
		body &&
		typeof body === "object" &&
		(body.type === "text" || body.type === "base64") &&
		typeof body.data === "string"
	) {
		return { type: body.type, data: body.data };
	}
	throw new VulpiError(
		"invalid_argument",
		"http: body must be a string, Uint8Array, or { type: 'text' | 'base64', data: string }",
	);
}

function parseJsonObject<T>(raw: unknown, caller: string): T {
	if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
		return raw as T;
	}
	if (typeof raw === "string") {
		try {
			const parsed = JSON.parse(raw) as unknown;
			if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
				return parsed as T;
			}
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, { cause });
		}
	}
	throw new VulpiError("invalid_response", `${caller}: bridge returned an invalid result`, {
		cause: raw,
	});
}

export async function httpGet(url: string, options?: InvokeOptions): Promise<string> {
	requireUrl(url, "http.get");
	return invoke<string>("http.get", url, options);
}

export async function httpRequest(options: HttpRequestOptions): Promise<HttpResponse> {
	if (!options || typeof options !== "object") {
		throw new VulpiError("invalid_argument", "http.request: options must be an object");
	}
	const url = requireUrl(options.url, "http.request");
	const serializedBody = serializeBody(options.body);
	const payload = JSON.stringify({
		method: options.method ?? "GET",
		url,
		...(options.headers ? { headers: options.headers } : {}),
		...(serializedBody !== undefined ? { body: serializedBody } : {}),
		...(options.redirects !== undefined ? { redirects: options.redirects } : {}),
		...(options.maxRedirects !== undefined ? { max_redirects: options.maxRedirects } : {}),
		...(options.timeoutMs !== undefined ? { timeout_ms: options.timeoutMs } : {}),
		...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
	});
	const raw = await invoke<unknown>("http.request", payload, {
		signal: options.signal,
		timeoutMs: options.timeoutMs,
	});
	return parseJsonObject<HttpResponse>(raw, "http.request");
}

export async function cancelHttpStream(streamId: string): Promise<boolean> {
	if (typeof streamId !== "string" || streamId.length === 0) {
		throw new VulpiError("invalid_argument", "http.cancel: streamId must be a non-empty string");
	}
	const raw = await invoke<unknown>("http.cancel", JSON.stringify({ stream_id: streamId }));
	return raw === true || raw === "true" || raw === "ok";
}

export async function streamHttp(
	options: HttpStreamOptions,
	channel: Channel<HttpStreamEvent>,
	abortSignal?: AbortSignal,
): Promise<HttpStreamHandle> {
	if (!options || typeof options !== "object") {
		throw new VulpiError("invalid_argument", "http.stream: options must be an object");
	}
	if (!channel || typeof channel.id !== "string" || channel.id.length === 0) {
		throw new VulpiError("invalid_argument", "http.stream: channel must be a valid Channel");
	}
	const signal = abortSignal ?? options.signal;
	const streamId = options.streamId && options.streamId.length > 0 ? options.streamId : nextStreamId();
	if (signal?.aborted) {
		throw new VulpiError("aborted", `http.stream("${streamId}"): request aborted`, {
			cause: signal.reason,
		});
	}
	const url = requireUrl(options.url, "http.stream");
	const serializedBody = serializeBody(options.body);

	const onAbort = () => {
		void cancelHttpStream(streamId).catch(() => false);
		channel.close();
	};
	signal?.addEventListener("abort", onAbort, { once: true });

	try {
		await invoke<unknown>(
			"http.stream",
			JSON.stringify({
				channel_id: channel.id,
				stream_id: streamId,
				method: options.method ?? "GET",
				url,
				...(options.headers ? { headers: options.headers } : {}),
				...(serializedBody !== undefined ? { body: serializedBody } : {}),
				...(options.redirects !== undefined ? { redirects: options.redirects } : {}),
				...(options.maxRedirects !== undefined ? { max_redirects: options.maxRedirects } : {}),
				...(options.timeoutMs !== undefined ? { timeout_ms: options.timeoutMs } : {}),
				...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
			}),
			{
				signal,
				timeoutMs: options.timeoutMs,
				requestId: options.requestId ?? streamId,
			},
		);
	} finally {
		signal?.removeEventListener("abort", onAbort);
	}

	return {
		streamId,
		channelId: channel.id,
		cancel: () => cancelHttpStream(streamId),
	};
}

export async function downloadFile(options: HttpDownloadOptions): Promise<HttpDownloadResult> {
	if (!options || typeof options !== "object") {
		throw new VulpiError("invalid_argument", "http.download: options must be an object");
	}
	const url = requireUrl(options.url, "http.download");
	const payload = JSON.stringify({
		url,
		...(options.root ? { root: options.root } : {}),
		...(options.path ? { path: options.path } : {}),
		...(options.method ? { method: options.method } : {}),
		...(options.headers ? { headers: options.headers } : {}),
		...(options.redirects !== undefined ? { redirects: options.redirects } : {}),
		...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
		...(options.contentTypes ? { content_types: options.contentTypes } : {}),
		...(options.timeoutMs !== undefined ? { timeout_ms: options.timeoutMs } : {}),
	});
	const raw = await invoke<unknown>("http.download", payload, {
		signal: options.signal,
		timeoutMs: options.timeoutMs,
		requestId: options.requestId,
	});
	return parseJsonObject<HttpDownloadResult>(raw, "http.download");
}

export const http = {
	get: httpGet,
	request: httpRequest,
	stream: streamHttp,
	cancel: cancelHttpStream,
	download: downloadFile,
} as const;

export type HttpClient = typeof http;
