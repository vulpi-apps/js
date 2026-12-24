import {
	Channel,
	encodeBase64,
	invoke,
	parseOkResponse,
	VulpiError,
	type InvokeOptions,
} from "@vulpi-apps/api";

export const HTTP_NO_TIMEOUT_MS = -1;

export type HttpMethod =
	| "GET"
	| "POST"
	| "PUT"
	| "DELETE"
	| "PATCH"
	| "HEAD"
	| "OPTIONS"
	| (string & {});

export type HttpHeaderTuple = [string, string];

export type HttpHeadersInput = Record<string, string> | HttpHeaderTuple[];

export type HttpBody =
	| string
	| { type: "text"; data: string }
	| { type: "base64"; data: string }
	| Uint8Array;

export type HttpRedirectPolicy = number | boolean | "follow" | "manual" | "error";

export type CrossOriginBodyRedirectPolicy = "allow" | "strip_body_to_get" | "refuse";

export interface HttpErrorDetails {
	message: string;
	code?: string;
	stage?: string;
	url?: string;
	os_error?: string;
	osError?: string;
	status_code?: number;
	statusCode?: number;
}

export interface HttpRequestOptions extends Omit<InvokeOptions, "headers"> {
	method?: HttpMethod;
	url: string;
	headers?: HttpHeadersInput;
	rawHeaders?: HttpHeaderTuple[];
	body?: HttpBody;
	redirect?: HttpRedirectPolicy;
	redirects?: HttpRedirectPolicy;
	maxRedirects?: number;
	noCrossOriginBodyRedirect?: boolean;
	crossOriginBodyRedirectPolicy?: CrossOriginBodyRedirectPolicy;
	noTimeout?: boolean;
	connectTimeoutMs?: number;
	idleTimeoutMs?: number;
	totalTimeoutMs?: number;
	timeoutMs?: number;
	maxBytes?: number;
	autoDecompress?: boolean;
	decompress?: boolean;
	proxyUrl?: string;
	/** Enable HTTP/2 (`h2`) ALPN negotiation with automatic HTTP/1.1 fallback. */
	http2?: boolean;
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

export type HttpStreamErrorEvent = {
	kind: "error";
	message: string;
	code?: string;
	stage?: string;
	url?: string;
	os_error?: string;
	osError?: string;
	status_code?: number;
	statusCode?: number;
};

export type HttpStreamEvent =
	| HttpStreamHeadersEvent
	| { kind: "chunk"; data_b64?: string; text?: string; bytes?: number }
	| { kind: "done"; total_bytes?: number; status_code?: number }
	| HttpStreamErrorEvent;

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
	noCrossOriginBodyRedirect?: boolean;
	crossOriginBodyRedirectPolicy?: CrossOriginBodyRedirectPolicy;
	maxBytes?: number;
	contentTypes?: string[];
	noTimeout?: boolean;
	connectTimeoutMs?: number;
	idleTimeoutMs?: number;
	totalTimeoutMs?: number;
	timeoutMs?: number;
	autoDecompress?: boolean;
	decompress?: boolean;
	proxyUrl?: string;
	/** Enable HTTP/2 (`h2`) ALPN negotiation with automatic HTTP/1.1 fallback. */
	http2?: boolean;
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

function validateTimeoutOpt(value: unknown, field: string, caller: string): number | undefined {
	if (value === undefined) return undefined;
	if (
		typeof value !== "number" ||
		!Number.isFinite(value) ||
		(value < 0 && value !== HTTP_NO_TIMEOUT_MS)
	) {
		throw new VulpiError(
			"invalid_argument",
			`${caller}: ${field} must be a non-negative number or ${HTTP_NO_TIMEOUT_MS} (no timeout)`,
		);
	}
	return value;
}

function validateCrossOriginRedirectPolicy(
	policy: unknown,
	caller: string,
): CrossOriginBodyRedirectPolicy | undefined {
	if (policy === undefined) return undefined;
	if (policy !== "allow" && policy !== "strip_body_to_get" && policy !== "refuse") {
		throw new VulpiError(
			"invalid_argument",
			`${caller}: crossOriginBodyRedirectPolicy must be "allow", "strip_body_to_get", or "refuse"`,
		);
	}
	return policy;
}

function resolveInvokeTimeoutMs(
	noTimeout: boolean | undefined,
	timeoutMs: number | undefined,
	totalTimeoutMs: number | undefined,
): number | undefined {
	if (noTimeout || timeoutMs === HTTP_NO_TIMEOUT_MS || totalTimeoutMs === HTTP_NO_TIMEOUT_MS) {
		return undefined;
	}
	if (typeof timeoutMs === "number" && timeoutMs > 0) {
		return timeoutMs;
	}
	if (typeof totalTimeoutMs === "number" && totalTimeoutMs > 0) {
		return totalTimeoutMs;
	}
	return undefined;
}

function normalizeHttpErrorFields(obj: Record<string, unknown>): HttpErrorDetails {
	const stage = typeof obj.stage === "string" && obj.stage.length > 0 ? obj.stage : undefined;
	const url = typeof obj.url === "string" && obj.url.length > 0 ? obj.url : undefined;
	const osError =
		typeof obj.osError === "string" && obj.osError.length > 0
			? obj.osError
			: typeof obj.os_error === "string" && obj.os_error.length > 0
				? obj.os_error
				: undefined;
	const statusCodeRaw = obj.statusCode ?? obj.status_code;
	const statusCode =
		typeof statusCodeRaw === "number" && Number.isFinite(statusCodeRaw)
			? statusCodeRaw
			: undefined;
	const code = typeof obj.code === "string" && obj.code.length > 0 ? obj.code : undefined;
	const message =
		typeof obj.message === "string"
			? obj.message
			: typeof obj.error === "string"
				? obj.error
				: "";
	return {
		message,
		...(code !== undefined ? { code } : {}),
		...(stage !== undefined ? { stage } : {}),
		...(url !== undefined ? { url } : {}),
		...(osError !== undefined ? { os_error: osError, osError } : {}),
		...(statusCode !== undefined ? { status_code: statusCode, statusCode } : {}),
	};
}

function isAsciiWhitespace(ch: number): boolean {
	return ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d || ch === 0x0b || ch === 0x0c;
}

function isStageChar(ch: number): boolean {
	return (ch >= 0x61 && ch <= 0x7a) || (ch >= 0x41 && ch <= 0x5a) || ch === 0x5f;
}

function parseBracketHttpError(
	trimmed: string,
): { stage: string; url: string; osError: string } | null {
	if (!trimmed.startsWith("[")) {
		return null;
	}
	const closeIdx = trimmed.indexOf("]", 1);
	if (closeIdx <= 1) {
		return null;
	}
	const stage = trimmed.slice(1, closeIdx);
	for (let i = 0; i < stage.length; i += 1) {
		if (!isStageChar(stage.charCodeAt(i))) {
			return null;
		}
	}
	let pos = closeIdx + 1;
	const afterBracket = pos;
	while (pos < trimmed.length && isAsciiWhitespace(trimmed.charCodeAt(pos))) {
		pos += 1;
	}
	if (pos === afterBracket || pos >= trimmed.length) {
		return null;
	}
	const urlStart = pos;
	while (pos < trimmed.length && !isAsciiWhitespace(trimmed.charCodeAt(pos))) {
		pos += 1;
	}
	const urlToken = trimmed.slice(urlStart, pos);
	if (urlToken.length < 2 || !urlToken.endsWith(":")) {
		return null;
	}
	const url = urlToken.slice(0, -1);
	while (pos < trimmed.length && isAsciiWhitespace(trimmed.charCodeAt(pos))) {
		pos += 1;
	}
	if (pos >= trimmed.length) {
		return null;
	}
	const osError = trimmed.slice(pos);
	return { stage, url, osError };
}

export function parseHttpError(err: unknown): HttpErrorDetails | null {
	if (err && typeof err === "object") {
		const rec = err as Record<string, unknown>;
		if (
			typeof rec.stage === "string" ||
			typeof rec.os_error === "string" ||
			typeof rec.osError === "string" ||
			typeof rec.url === "string"
		) {
			return normalizeHttpErrorFields(rec);
		}
		if ("cause" in rec && rec.cause && typeof rec.cause === "object") {
			const nested = normalizeHttpErrorFields(rec.cause as Record<string, unknown>);
			if (nested.stage || nested.url || nested.os_error) {
				return nested;
			}
		}
		if (typeof rec.message === "string") {
			const trimmed = rec.message.trim();
			if (trimmed.startsWith("{")) {
				try {
					const parsed = JSON.parse(trimmed) as Record<string, unknown>;
					if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
						return normalizeHttpErrorFields(parsed);
					}
				} catch {
					// fall through
				}
			}
			const bracketMatch = parseBracketHttpError(trimmed);
			if (bracketMatch) {
				return {
					stage: bracketMatch.stage,
					url: bracketMatch.url,
					os_error: bracketMatch.osError,
					osError: bracketMatch.osError,
					message: trimmed,
					...(typeof rec.code === "string" ? { code: rec.code } : {}),
				};
			}
		}
	}
	if (typeof err === "string") {
		const trimmed = err.trim();
		if (trimmed.startsWith("{")) {
			try {
				const parsed = JSON.parse(trimmed) as Record<string, unknown>;
				if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
					return normalizeHttpErrorFields(parsed);
				}
			} catch {
				return null;
			}
		}
	}
	return null;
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
	if (kindRaw === "error") {
		return {
			kind: "error",
			...normalizeHttpErrorFields(obj),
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
	const crossOriginPolicy = validateCrossOriginRedirectPolicy(
		options.crossOriginBodyRedirectPolicy,
		"http.request",
	);
	const connectTimeoutMs = validateTimeoutOpt(
		options.connectTimeoutMs,
		"connectTimeoutMs",
		"http.request",
	);
	const idleTimeoutMs = validateTimeoutOpt(options.idleTimeoutMs, "idleTimeoutMs", "http.request");
	const totalTimeoutMs = validateTimeoutOpt(
		options.totalTimeoutMs,
		"totalTimeoutMs",
		"http.request",
	);
	const timeoutMs = validateTimeoutOpt(options.timeoutMs, "timeoutMs", "http.request");
	const effectiveTimeoutMs =
		options.noTimeout === true && timeoutMs === undefined ? HTTP_NO_TIMEOUT_MS : timeoutMs;
	const effectiveDecompress = options.autoDecompress ?? options.decompress;
	const proxyUrl = validateProxyUrl(options.proxyUrl, "http.request");

	const payload = JSON.stringify({
		method: options.method ?? "GET",
		url,
		...serializedHeaders,
		...(serializedBody !== undefined ? { body: serializedBody } : {}),
		...(effectiveRedirect !== undefined ? { redirects: effectiveRedirect } : {}),
		...(options.maxRedirects !== undefined ? { max_redirects: options.maxRedirects } : {}),
		...(options.noCrossOriginBodyRedirect !== undefined
			? { no_cross_origin_body_redirect: Boolean(options.noCrossOriginBodyRedirect) }
			: {}),
		...(crossOriginPolicy !== undefined
			? { cross_origin_body_redirect_policy: crossOriginPolicy }
			: {}),
		...(options.noTimeout !== undefined ? { no_timeout: Boolean(options.noTimeout) } : {}),
		...(connectTimeoutMs !== undefined ? { connect_timeout_ms: connectTimeoutMs } : {}),
		...(idleTimeoutMs !== undefined ? { idle_timeout_ms: idleTimeoutMs } : {}),
		...(totalTimeoutMs !== undefined ? { total_timeout_ms: totalTimeoutMs } : {}),
		...(effectiveTimeoutMs !== undefined ? { timeout_ms: effectiveTimeoutMs } : {}),
		...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
		...(effectiveDecompress !== undefined ? { auto_decompress: effectiveDecompress } : {}),
		...(proxyUrl !== undefined ? { proxy_url: proxyUrl } : {}),
		...(options.http2 !== undefined ? { http2: Boolean(options.http2) } : {}),
	});
	const raw = await invoke<unknown>("http.request", payload, {
		signal: options.signal,
		timeoutMs: resolveInvokeTimeoutMs(options.noTimeout, timeoutMs, totalTimeoutMs),
		...(options.requestId ? { requestId: options.requestId } : {}),
	});
	return normalizeHttpResponse(raw, "http.request");
}

export async function httpRequestV2(options: HttpRequestOptions): Promise<HttpResponse> {
	if (!options || typeof options !== "object") {
		throw new VulpiError("invalid_argument", "http.request_v2: options must be an object");
	}
	const url = requireUrl(options.url, "http.request_v2");
	const serializedBody = serializeBody(options.body);
	const serializedHeaders = serializeRequestHeaders(options.headers, options.rawHeaders);
	const effectiveRedirect = options.redirect ?? options.redirects;
	const crossOriginPolicy = validateCrossOriginRedirectPolicy(
		options.crossOriginBodyRedirectPolicy,
		"http.request_v2",
	);
	const connectTimeoutMs = validateTimeoutOpt(
		options.connectTimeoutMs,
		"connectTimeoutMs",
		"http.request_v2",
	);
	const idleTimeoutMs = validateTimeoutOpt(options.idleTimeoutMs, "idleTimeoutMs", "http.request_v2");
	const totalTimeoutMs = validateTimeoutOpt(
		options.totalTimeoutMs,
		"totalTimeoutMs",
		"http.request_v2",
	);
	const timeoutMs = validateTimeoutOpt(options.timeoutMs, "timeoutMs", "http.request_v2");
	const effectiveTimeoutMs =
		options.noTimeout === true && timeoutMs === undefined ? HTTP_NO_TIMEOUT_MS : timeoutMs;
	const effectiveDecompress = options.autoDecompress ?? options.decompress;
	const proxyUrl = validateProxyUrl(options.proxyUrl, "http.request_v2");

	const payload = JSON.stringify({
		method: options.method ?? "GET",
		url,
		...serializedHeaders,
		...(serializedBody !== undefined ? { body: serializedBody } : {}),
		...(effectiveRedirect !== undefined ? { redirects: effectiveRedirect } : {}),
		...(options.maxRedirects !== undefined ? { max_redirects: options.maxRedirects } : {}),
		...(options.noCrossOriginBodyRedirect !== undefined
			? { no_cross_origin_body_redirect: Boolean(options.noCrossOriginBodyRedirect) }
			: {}),
		...(crossOriginPolicy !== undefined
			? { cross_origin_body_redirect_policy: crossOriginPolicy }
			: {}),
		...(options.noTimeout !== undefined ? { no_timeout: Boolean(options.noTimeout) } : {}),
		...(connectTimeoutMs !== undefined ? { connect_timeout_ms: connectTimeoutMs } : {}),
		...(idleTimeoutMs !== undefined ? { idle_timeout_ms: idleTimeoutMs } : {}),
		...(totalTimeoutMs !== undefined ? { total_timeout_ms: totalTimeoutMs } : {}),
		...(effectiveTimeoutMs !== undefined ? { timeout_ms: effectiveTimeoutMs } : {}),
		...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
		...(effectiveDecompress !== undefined ? { auto_decompress: effectiveDecompress } : {}),
		...(proxyUrl !== undefined ? { proxy_url: proxyUrl } : {}),
		...(options.http2 !== undefined ? { http2: Boolean(options.http2) } : {}),
	});
	const raw = await invoke<unknown>("http.request_v2", payload, {
		signal: options.signal,
		timeoutMs: resolveInvokeTimeoutMs(options.noTimeout, timeoutMs, totalTimeoutMs),
		...(options.requestId ? { requestId: options.requestId } : {}),
	});
	return normalizeHttpResponse(raw, "http.request_v2");
}

export async function cancelHttpStream(streamId: string): Promise<boolean> {
	if (typeof streamId !== "string" || streamId.length === 0) {
		throw new VulpiError("invalid_argument", "http.cancel: streamId must be a non-empty string");
	}
	const raw = await invoke<unknown>("http.cancel", JSON.stringify({ stream_id: streamId }));
	return parseOkResponse(raw);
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
	const crossOriginPolicy = validateCrossOriginRedirectPolicy(
		options.crossOriginBodyRedirectPolicy,
		"http.stream",
	);
	const connectTimeoutMs = validateTimeoutOpt(
		options.connectTimeoutMs,
		"connectTimeoutMs",
		"http.stream",
	);
	const idleTimeoutMs = validateTimeoutOpt(options.idleTimeoutMs, "idleTimeoutMs", "http.stream");
	const totalTimeoutMs = validateTimeoutOpt(
		options.totalTimeoutMs,
		"totalTimeoutMs",
		"http.stream",
	);
	const timeoutMs = validateTimeoutOpt(options.timeoutMs, "timeoutMs", "http.stream");
	const effectiveTimeoutMs =
		options.noTimeout === true && timeoutMs === undefined ? HTTP_NO_TIMEOUT_MS : timeoutMs;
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
				...(options.noCrossOriginBodyRedirect !== undefined
					? { no_cross_origin_body_redirect: Boolean(options.noCrossOriginBodyRedirect) }
					: {}),
				...(crossOriginPolicy !== undefined
					? { cross_origin_body_redirect_policy: crossOriginPolicy }
					: {}),
				...(options.noTimeout !== undefined ? { no_timeout: Boolean(options.noTimeout) } : {}),
				...(connectTimeoutMs !== undefined ? { connect_timeout_ms: connectTimeoutMs } : {}),
				...(idleTimeoutMs !== undefined ? { idle_timeout_ms: idleTimeoutMs } : {}),
				...(totalTimeoutMs !== undefined ? { total_timeout_ms: totalTimeoutMs } : {}),
				...(effectiveTimeoutMs !== undefined ? { timeout_ms: effectiveTimeoutMs } : {}),
				...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
				...(effectiveDecompress !== undefined ? { auto_decompress: effectiveDecompress } : {}),
				...(proxyUrl !== undefined ? { proxy_url: proxyUrl } : {}),
				...(options.http2 !== undefined ? { http2: Boolean(options.http2) } : {}),
			}),
			{
				signal,
				timeoutMs: resolveInvokeTimeoutMs(options.noTimeout, timeoutMs, totalTimeoutMs),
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
	const crossOriginPolicy = validateCrossOriginRedirectPolicy(
		options.crossOriginBodyRedirectPolicy,
		"http.download",
	);
	const connectTimeoutMs = validateTimeoutOpt(
		options.connectTimeoutMs,
		"connectTimeoutMs",
		"http.download",
	);
	const idleTimeoutMs = validateTimeoutOpt(
		options.idleTimeoutMs,
		"idleTimeoutMs",
		"http.download",
	);
	const totalTimeoutMs = validateTimeoutOpt(
		options.totalTimeoutMs,
		"totalTimeoutMs",
		"http.download",
	);
	const timeoutMs = validateTimeoutOpt(options.timeoutMs, "timeoutMs", "http.download");
	const effectiveTimeoutMs =
		options.noTimeout === true && timeoutMs === undefined ? HTTP_NO_TIMEOUT_MS : timeoutMs;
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
		...(options.noCrossOriginBodyRedirect !== undefined
			? { no_cross_origin_body_redirect: Boolean(options.noCrossOriginBodyRedirect) }
			: {}),
		...(crossOriginPolicy !== undefined
			? { cross_origin_body_redirect_policy: crossOriginPolicy }
			: {}),
		...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
		...(options.contentTypes ? { content_types: options.contentTypes } : {}),
		...(options.noTimeout !== undefined ? { no_timeout: Boolean(options.noTimeout) } : {}),
		...(connectTimeoutMs !== undefined ? { connect_timeout_ms: connectTimeoutMs } : {}),
		...(idleTimeoutMs !== undefined ? { idle_timeout_ms: idleTimeoutMs } : {}),
		...(totalTimeoutMs !== undefined ? { total_timeout_ms: totalTimeoutMs } : {}),
		...(effectiveTimeoutMs !== undefined ? { timeout_ms: effectiveTimeoutMs } : {}),
		...(effectiveDecompress !== undefined ? { auto_decompress: effectiveDecompress } : {}),
		...(proxyUrl !== undefined ? { proxy_url: proxyUrl } : {}),
		...(options.http2 !== undefined ? { http2: Boolean(options.http2) } : {}),
	});
	const raw = await invoke<unknown>("http.download", payload, {
		signal: options.signal,
		timeoutMs: resolveInvokeTimeoutMs(options.noTimeout, timeoutMs, totalTimeoutMs),
		requestId: options.requestId,
	});
	const parsed = parseJsonObject<HttpDownloadResult>(raw, "http.download");
	const finalUrl = parsed.finalUrl ?? parsed.final_url;
	return {
		...parsed,
		...(finalUrl !== undefined ? { final_url: finalUrl, finalUrl } : {}),
	};
}

export interface HttpUploadProgressEvent {
	kind: "progress" | "done";
	sent?: number;
	total?: number;
	percent?: number;
	status_code?: number;
	bytes_sent?: number;
	total_bytes?: number;
}

export interface HttpUploadOptions extends Omit<InvokeOptions, "headers"> {
	url: string;
	path?: string;
	token?: string;
	root?: string;
	method?: HttpMethod;
	headers?: HttpHeadersInput;
	rawHeaders?: HttpHeaderTuple[];
	contentType?: string;
	multipart?: boolean;
	fieldName?: string;
	filename?: string;
	formFields?: Record<string, string>;
	chunkSize?: number;
	maxBytes?: number;
	noTimeout?: boolean;
	connectTimeoutMs?: number;
	idleTimeoutMs?: number;
	totalTimeoutMs?: number;
	timeoutMs?: number;
	proxyUrl?: string;
	http2?: boolean;
	streamId?: string;
	onProgress?: (event: HttpUploadProgressEvent) => void;
}

export interface HttpUploadResult {
	status_code: number;
	headers: Record<string, string>;
	body: string;
	bytes_sent: number;
	total_bytes: number;
	final_url?: string;
	finalUrl?: string;
}

export async function uploadFile(
	options: HttpUploadOptions,
	channel?: Channel<HttpUploadProgressEvent>,
): Promise<HttpUploadResult> {
	if (!options || typeof options !== "object") {
		throw new VulpiError("invalid_argument", "http.upload: options must be an object");
	}
	const url = requireUrl(options.url, "http.upload");
	if (
		(typeof options.path !== "string" || options.path.length === 0) &&
		(typeof options.token !== "string" || options.token.length === 0)
	) {
		throw new VulpiError("invalid_argument", "http.upload: path or token is required");
	}
	const serializedHeaders = serializeRequestHeaders(options.headers, options.rawHeaders);
	const connectTimeoutMs = validateTimeoutOpt(
		options.connectTimeoutMs,
		"connectTimeoutMs",
		"http.upload",
	);
	const idleTimeoutMs = validateTimeoutOpt(options.idleTimeoutMs, "idleTimeoutMs", "http.upload");
	const totalTimeoutMs = validateTimeoutOpt(
		options.totalTimeoutMs,
		"totalTimeoutMs",
		"http.upload",
	);
	const timeoutMs = validateTimeoutOpt(options.timeoutMs, "timeoutMs", "http.upload");
	const proxyUrl = validateProxyUrl(options.proxyUrl, "http.upload");

	const streamId = options.streamId && options.streamId.length > 0 ? options.streamId : nextStreamId();
	const ownedChannel = !channel && typeof options.onProgress === "function"
		? new Channel<HttpUploadProgressEvent>(`${streamId}-prog`, {
				stream: true,
				onData: (raw) => {
					options.onProgress?.(parseJsonObject<HttpUploadProgressEvent>(raw, "http.upload.progress"));
				},
				onEnd: (raw) => {
					if (raw !== undefined) {
						options.onProgress?.(parseJsonObject<HttpUploadProgressEvent>(raw, "http.upload.progress"));
					}
				},
			})
		: undefined;
	const activeChannel = channel ?? ownedChannel;
	const onAbort = () => {
		void cancelHttpStream(streamId).catch(() => false);
	};
	options.signal?.addEventListener("abort", onAbort, { once: true });

	try {
		const raw = await invoke<unknown>(
			"http.upload",
			JSON.stringify({
				url,
				...(options.root ? { root: options.root } : {}),
				...(options.path ? { path: options.path } : {}),
				...(options.token ? { token: options.token } : {}),
				...(options.method ? { method: options.method } : {}),
				...serializedHeaders,
				...(options.contentType ? { content_type: options.contentType } : {}),
				...(options.multipart !== undefined ? { multipart: Boolean(options.multipart) } : {}),
				...(options.fieldName ? { field_name: options.fieldName } : {}),
				...(options.filename ? { filename: options.filename } : {}),
				...(options.formFields ? { form_fields: options.formFields } : {}),
				...(options.chunkSize !== undefined ? { chunk_size: options.chunkSize } : {}),
				...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
				...(connectTimeoutMs !== undefined ? { connect_timeout_ms: connectTimeoutMs } : {}),
				...(idleTimeoutMs !== undefined ? { idle_timeout_ms: idleTimeoutMs } : {}),
				...(totalTimeoutMs !== undefined ? { total_timeout_ms: totalTimeoutMs } : {}),
				...(timeoutMs !== undefined ? { timeout_ms: timeoutMs } : {}),
				...(proxyUrl !== undefined ? { proxy_url: proxyUrl } : {}),
				...(options.http2 !== undefined ? { http2: Boolean(options.http2) } : {}),
				stream_id: streamId,
				...(activeChannel ? { channel_id: activeChannel.id } : {}),
			}),
			{
				signal: options.signal,
				timeoutMs: resolveInvokeTimeoutMs(options.noTimeout, timeoutMs, totalTimeoutMs),
				requestId: options.requestId ?? streamId,
			},
		);
		const parsed = parseJsonObject<HttpUploadResult>(raw, "http.upload");
		const finalUrl = parsed.finalUrl ?? parsed.final_url;
		return {
			...parsed,
			...(finalUrl !== undefined ? { final_url: finalUrl, finalUrl } : {}),
		};
	} finally {
		options.signal?.removeEventListener("abort", onAbort);
		ownedChannel?.close();
	}
}

export const http = {
	get: httpGet,
	request: httpRequest,
	requestV2: httpRequestV2,
	stream: streamHttp,
	cancel: cancelHttpStream,
	download: downloadFile,
	upload: uploadFile,
} as const;

export type HttpClient = typeof http;
