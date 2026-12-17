import {
	encodeBase64,
	invoke,
	VulpiError,
	type Channel,
	type InvokeOptions,
} from "@vulpi-apps/api";

export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE" | "PATCH" | "HEAD" | "OPTIONS";

export type HttpHeaderTuple = [string, string];

export type HttpHeadersInput = Record<string, string> | HttpHeaderTuple[];

export type HttpBody =
	| string
	| { type: "text"; data: string }
	| { type: "base64"; data: string }
	| Uint8Array;

export type HttpRedirectPolicy = number | boolean | "follow" | "manual" | "error";

export interface HttpRequestOptions extends Omit<InvokeOptions, "headers"> {
	method?: HttpMethod;
	url: string;
	headers?: HttpHeadersInput;
	rawHeaders?: HttpHeaderTuple[];
	body?: HttpBody;
	redirect?: HttpRedirectPolicy;
	redirects?: HttpRedirectPolicy;
	maxRedirects?: number;
	connectTimeoutMs?: number;
	timeoutMs?: number;
	maxBytes?: number;
	autoDecompress?: boolean;
	decompress?: boolean;
	proxyUrl?: string;
}

export interface HttpResponse {
	status_code: number;
	headers: Record<string, string>;
	raw_headers?: HttpHeaderTuple[];
	rawHeaders?: HttpHeaderTuple[];
	body: string;
	final_url?: string;
	finalUrl?: string;
}

export type HttpStreamHeadersEvent = {
	kind: "headers";
	status_code: number;
	headers: Record<string, string>;
	raw_headers?: HttpHeaderTuple[];
	rawHeaders?: HttpHeaderTuple[];
	final_url?: string;
	finalUrl?: string;
	url?: string;
};

export type HttpStreamEvent =
	| HttpStreamHeadersEvent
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

export interface HttpDownloadOptions extends Omit<InvokeOptions, "headers"> {
	url: string;
	root?: string;
	path?: string;
	method?: HttpMethod;
	headers?: HttpHeadersInput;
	rawHeaders?: HttpHeaderTuple[];
	redirect?: HttpRedirectPolicy;
	redirects?: HttpRedirectPolicy;
	maxRedirects?: number;
	maxBytes?: number;
	contentTypes?: string[];
	connectTimeoutMs?: number;
	timeoutMs?: number;
	autoDecompress?: boolean;
	decompress?: boolean;
	proxyUrl?: string;
}

export interface HttpDownloadResult {
	path?: string;
	size: number;
	content_type?: string;
	status_code?: number;
	final_url?: string;
	finalUrl?: string;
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

function headerTuplesToRecord(tuples: readonly HttpHeaderTuple[]): Record<string, string> {
	const out: Record<string, string> = {};
	for (const entry of tuples) {
		if (!Array.isArray(entry) || entry.length < 2) continue;
		const key = String(entry[0]).toLowerCase();
		const value = String(entry[1]);
		if (key in out) {
			out[key] = `${out[key]}, ${value}`;
		} else {
			out[key] = value;
		}
	}
	return out;
}

function recordToHeaderTuples(headers: Record<string, string>): HttpHeaderTuple[] {
	return Object.entries(headers).map(([k, v]) => [k, String(v)]);
}

function serializeRequestHeaders(
	headers?: HttpHeadersInput,
	rawHeaders?: HttpHeaderTuple[],
): { headers?: Record<string, string>; raw_headers?: HttpHeaderTuple[] } {
	let mapOut: Record<string, string> | undefined;
	let tuplesOut: HttpHeaderTuple[] | undefined;

	if (Array.isArray(headers)) {
		tuplesOut = headers.map(([k, v]) => [String(k), String(v)]);
		mapOut = headerTuplesToRecord(tuplesOut);
	} else if (headers && typeof headers === "object") {
		mapOut = headers;
	}

	if (Array.isArray(rawHeaders)) {
		tuplesOut = rawHeaders.map(([k, v]) => [String(k), String(v)]);
		if (!mapOut) {
			mapOut = headerTuplesToRecord(tuplesOut);
		}
	}

	return {
		...(mapOut ? { headers: mapOut } : {}),
		...(tuplesOut ? { raw_headers: tuplesOut } : {}),
	};
}

function validatePositiveIntOpt(value: unknown, field: string, caller: string): number | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
		throw new VulpiError("invalid_argument", `${caller}: ${field} must be a non-negative number`);
	}
	return value;
}

function validateProxyUrl(proxyUrl: unknown, caller: string): string | undefined {
	if (proxyUrl === undefined) return undefined;
	if (typeof proxyUrl !== "string" || proxyUrl.length === 0) {
		throw new VulpiError("invalid_argument", `${caller}: proxyUrl must be a non-empty string`);
	}
	if (proxyUrl.includes("\n") || proxyUrl.includes("\r") || proxyUrl.includes("\0")) {
		throw new VulpiError("invalid_argument", `${caller}: proxyUrl contains invalid characters`);
	}
	return proxyUrl;
}

function normalizeHttpResponse(raw: unknown, caller: string): HttpResponse {
	const parsed = parseJsonObject<
		Partial<HttpResponse> & {
			headers?: HttpHeadersInput;
			raw_headers?: HttpHeaderTuple[];
			rawHeaders?: HttpHeaderTuple[];
			final_url?: string;
			finalUrl?: string;
		}
	>(raw, caller);

	const rawTuples = Array.isArray(parsed.rawHeaders)
		? parsed.rawHeaders.map(([k, v]): HttpHeaderTuple => [String(k), String(v)])
		: Array.isArray(parsed.raw_headers)
			? parsed.raw_headers.map(([k, v]): HttpHeaderTuple => [String(k), String(v)])
			: Array.isArray(parsed.headers)
				? parsed.headers.map(([k, v]): HttpHeaderTuple => [String(k), String(v)])
				: undefined;

	const headerRecord: Record<string, string> =
		parsed.headers && !Array.isArray(parsed.headers) && typeof parsed.headers === "object"
			? parsed.headers
			: rawTuples
				? headerTuplesToRecord(rawTuples)
				: {};

	const effectiveTuples = rawTuples ?? recordToHeaderTuples(headerRecord);
	const finalUrl = parsed.finalUrl ?? parsed.final_url;

	return {
		status_code: typeof parsed.status_code === "number" ? parsed.status_code : Number(parsed.status_code ?? 0),
		headers: headerRecord,
		raw_headers: effectiveTuples,
		rawHeaders: effectiveTuples,
		body: typeof parsed.body === "string" ? parsed.body : String(parsed.body ?? ""),
		...(finalUrl !== undefined ? { final_url: finalUrl, finalUrl } : {}),
	};
}

export function normalizeHttpStreamEvent(raw: unknown): HttpStreamEvent {
	const obj = parseJsonObject<Record<string, unknown>>(raw, "http.stream");
	const kindRaw = String(obj.kind ?? "");
	if (kindRaw === "headers" || kindRaw === "head") {
		const rawTuples = Array.isArray(obj.rawHeaders)
			? (obj.rawHeaders as HttpHeaderTuple[]).map(([k, v]): HttpHeaderTuple => [String(k), String(v)])
			: Array.isArray(obj.raw_headers)
				? (obj.raw_headers as HttpHeaderTuple[]).map(([k, v]): HttpHeaderTuple => [String(k), String(v)])
				: Array.isArray(obj.headers)
					? (obj.headers as HttpHeaderTuple[]).map(([k, v]): HttpHeaderTuple => [String(k), String(v)])
					: undefined;
		const headersRecord =
			obj.headers && !Array.isArray(obj.headers) && typeof obj.headers === "object"
				? (obj.headers as Record<string, string>)
				: rawTuples
					? headerTuplesToRecord(rawTuples)
					: {};
		const effectiveTuples = rawTuples ?? recordToHeaderTuples(headersRecord);
		const finalUrl =
			typeof obj.finalUrl === "string"
				? obj.finalUrl
				: typeof obj.final_url === "string"
					? obj.final_url
					: typeof obj.url === "string"
						? obj.url
						: undefined;
		return {
			kind: "headers",
			status_code: typeof obj.status_code === "number" ? obj.status_code : Number(obj.status_code ?? 0),
			headers: headersRecord,
			raw_headers: effectiveTuples,
			rawHeaders: effectiveTuples,
			...(finalUrl !== undefined ? { final_url: finalUrl, finalUrl, url: finalUrl } : {}),
		};
	}
	return obj as unknown as HttpStreamEvent;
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
	const serializedHeaders = serializeRequestHeaders(options.headers, options.rawHeaders);
	const effectiveRedirect = options.redirect ?? options.redirects;
	const connectTimeoutMs = validatePositiveIntOpt(
		options.connectTimeoutMs,
		"connectTimeoutMs",
		"http.request",
	);
	const timeoutMs = validatePositiveIntOpt(options.timeoutMs, "timeoutMs", "http.request");
	const effectiveDecompress = options.autoDecompress ?? options.decompress;
	const proxyUrl = validateProxyUrl(options.proxyUrl, "http.request");

	const payload = JSON.stringify({
		method: options.method ?? "GET",
		url,
		...serializedHeaders,
		...(serializedBody !== undefined ? { body: serializedBody } : {}),
		...(effectiveRedirect !== undefined ? { redirects: effectiveRedirect } : {}),
		...(options.maxRedirects !== undefined ? { max_redirects: options.maxRedirects } : {}),
		...(connectTimeoutMs !== undefined ? { connect_timeout_ms: connectTimeoutMs } : {}),
		...(timeoutMs !== undefined ? { timeout_ms: timeoutMs } : {}),
		...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
		...(effectiveDecompress !== undefined ? { auto_decompress: effectiveDecompress } : {}),
		...(proxyUrl !== undefined ? { proxy_url: proxyUrl } : {}),
	});
	const raw = await invoke<unknown>("http.request", payload, {
		signal: options.signal,
		timeoutMs,
		...(options.requestId ? { requestId: options.requestId } : {}),
	});
	return normalizeHttpResponse(raw, "http.request");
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
	const serializedHeaders = serializeRequestHeaders(options.headers, options.rawHeaders);
	const effectiveRedirect = options.redirect ?? options.redirects;
	const connectTimeoutMs = validatePositiveIntOpt(
		options.connectTimeoutMs,
		"connectTimeoutMs",
		"http.stream",
	);
	const timeoutMs = validatePositiveIntOpt(options.timeoutMs, "timeoutMs", "http.stream");
	const effectiveDecompress = options.autoDecompress ?? options.decompress;
	const proxyUrl = validateProxyUrl(options.proxyUrl, "http.stream");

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
				...serializedHeaders,
				...(serializedBody !== undefined ? { body: serializedBody } : {}),
				...(effectiveRedirect !== undefined ? { redirects: effectiveRedirect } : {}),
				...(options.maxRedirects !== undefined ? { max_redirects: options.maxRedirects } : {}),
				...(connectTimeoutMs !== undefined ? { connect_timeout_ms: connectTimeoutMs } : {}),
				...(timeoutMs !== undefined ? { timeout_ms: timeoutMs } : {}),
				...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
				...(effectiveDecompress !== undefined ? { auto_decompress: effectiveDecompress } : {}),
				...(proxyUrl !== undefined ? { proxy_url: proxyUrl } : {}),
			}),
			{
				signal,
				timeoutMs,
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
	const serializedHeaders = serializeRequestHeaders(options.headers, options.rawHeaders);
	const effectiveRedirect = options.redirect ?? options.redirects;
	const connectTimeoutMs = validatePositiveIntOpt(
		options.connectTimeoutMs,
		"connectTimeoutMs",
		"http.download",
	);
	const timeoutMs = validatePositiveIntOpt(options.timeoutMs, "timeoutMs", "http.download");
	const effectiveDecompress = options.autoDecompress ?? options.decompress;
	const proxyUrl = validateProxyUrl(options.proxyUrl, "http.download");

	const payload = JSON.stringify({
		url,
		...(options.root ? { root: options.root } : {}),
		...(options.path ? { path: options.path } : {}),
		...(options.method ? { method: options.method } : {}),
		...serializedHeaders,
		...(effectiveRedirect !== undefined ? { redirects: effectiveRedirect } : {}),
		...(options.maxRedirects !== undefined ? { max_redirects: options.maxRedirects } : {}),
		...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
		...(options.contentTypes ? { content_types: options.contentTypes } : {}),
		...(connectTimeoutMs !== undefined ? { connect_timeout_ms: connectTimeoutMs } : {}),
		...(timeoutMs !== undefined ? { timeout_ms: timeoutMs } : {}),
		...(effectiveDecompress !== undefined ? { auto_decompress: effectiveDecompress } : {}),
		...(proxyUrl !== undefined ? { proxy_url: proxyUrl } : {}),
	});
	const raw = await invoke<unknown>("http.download", payload, {
		signal: options.signal,
		timeoutMs,
		requestId: options.requestId,
	});
	const parsed = parseJsonObject<HttpDownloadResult>(raw, "http.download");
	const finalUrl = parsed.finalUrl ?? parsed.final_url;
	return {
		...parsed,
		...(finalUrl !== undefined ? { final_url: finalUrl, finalUrl } : {}),
	};
}

export const http = {
	get: httpGet,
	request: httpRequest,
	stream: streamHttp,
	cancel: cancelHttpStream,
	download: downloadFile,
} as const;

export type HttpClient = typeof http;
