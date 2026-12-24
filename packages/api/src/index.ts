export type VulpiErrorCode =
	| "bridge_unavailable"
	| "invalid_argument"
	| "invalid_response"
	| "unknown_command"
	| "unknown_event"
	| "capability_denied"
	| "payload_too_large"
	| "timeout"
	| "aborted"
	| "channel_closed"
	| "channel_error"
	| string;

export class VulpiError extends Error {
	readonly code: VulpiErrorCode;
	override readonly cause: unknown;

	constructor(code: VulpiErrorCode, message: string, options?: { cause?: unknown }) {
		super(message);
		this.name = "VulpiError";
		this.code = code;
		this.cause = options?.cause;
	}
}

export type VulpiHandler<TPayload = unknown> = (payload: TPayload) => void;
export type Unsubscribe = () => void;

export type InvokeResponseType = "json" | "bytes";

export interface InvokeOptions {
	timeoutMs?: number;
	signal?: AbortSignal;
	/** Optional explicit correlation id for cancellation tracking. */
	requestId?: string;
	/** Optional structured metadata forwarded with binary IPC requests (`invokeBinary`). */
	args?: Record<string, unknown>;
	/** Optional transport headers for fetch/HTTP-backed bridges. */
	headers?: Record<string, string>;
	/** Optional expected response representation (`"json"` default or `"bytes"` for `Uint8Array`). */
	responseType?: InvokeResponseType;
}

export type BinaryInvokeOptions = InvokeOptions & { mimeType?: string };

export interface NativeChannelHandlers<TPayload = unknown, TEnd = unknown> {
	onData?: (payload: TPayload) => void;
	onEnd?: (payload?: TEnd) => void;
	onError?: (error: unknown) => void;
}

export interface VulpiBridgeLimits {
	maxPayloadBytes?: number;
}

/** Bridge injected by the native Vulpi webview host as `window.__vulpi__`. */
export interface VulpiBridge {
	limits?: VulpiBridgeLimits;
	frameToken?: string;
	supportsProtocolBinary?: boolean;
	invoke(command: string, args?: unknown, options?: InvokeOptions): Promise<unknown>;
	invokeBinary?(
		command: string,
		bytes: Uint8Array,
		mimeType?: string,
		options?: InvokeOptions,
	): Promise<unknown>;
	cancel?(id: string): boolean | Promise<boolean>;
	closeChannel?(id: string): void;
	listen?(event: string, handler: VulpiHandler): Unsubscribe | Promise<Unsubscribe>;
	listenChannel?(id: string, handlers: NativeChannelHandlers): Unsubscribe;
	emit?(event: string, payload?: unknown): Promise<void> | void;
	/** Aliases accepted from hosts that use on/off naming. */
	on?(event: string, handler: VulpiHandler): Unsubscribe | Promise<Unsubscribe>;
}

/** Single-method Android `@JavascriptInterface` bridge exposed as `window.vulpiAndroid`. */
export interface VulpiAndroidBridge {
	postMessage(payload: string): void;
}

export interface VulpiWebkitGlobal {
	messageHandlers?: {
		vulpi?: {
			postMessage(message: string): unknown;
		};
	};
}

export type BridgeTransportKind = "webkit" | "android" | "custom" | "none";

export interface VulpiGlobal {
	__vulpi__?: VulpiBridge;
	__vulpi_frame_token__?: string;
	vulpiAndroid?: VulpiAndroidBridge;
	webkit?: VulpiWebkitGlobal;
}

type AnyGlobal = {
	window?: VulpiGlobal;
	__vulpi__?: VulpiBridge;
	__vulpi_frame_token__?: string;
	vulpiAndroid?: VulpiAndroidBridge;
	webkit?: VulpiWebkitGlobal;
};

let nextRequestCounter = 0;

function makeId(prefix: string): string {
	nextRequestCounter += 1;
	return `${prefix}-${Date.now().toString(36)}-${nextRequestCounter.toString(36)}`;
}

function resolveBridge(): VulpiBridge | undefined {
	const g = globalThis as unknown as AnyGlobal;
	return g.window?.__vulpi__ ?? g.__vulpi__;
}

/**
 * Returns `true` when the Android WebView `window.vulpiAndroid.postMessage`
 * fallback transport is present.
 */
export function hasAndroidBridge(): boolean {
	const g = globalThis as unknown as AnyGlobal;
	const iface = g.window?.vulpiAndroid ?? g.vulpiAndroid;
	return typeof iface?.postMessage === "function";
}

/**
 * Reports which underlying native JS-to-V bridge transport is active in the
 * current host (`"webkit"` for WebKitGTK/WKWebView, `"android"` for
 * `window.vulpiAndroid.postMessage`, `"custom"` when `window.__vulpi__` is
 * installed by WebView2 or `@vulpi-apps/test`, or `"none"`).
 */
export function getBridgeTransport(): BridgeTransportKind {
	const g = globalThis as unknown as AnyGlobal;
	const webkitHandler =
		g.window?.webkit?.messageHandlers?.vulpi ?? g.webkit?.messageHandlers?.vulpi;
	if (typeof webkitHandler?.postMessage === "function") {
		return "webkit";
	}
	if (hasAndroidBridge()) {
		return "android";
	}
	if (isBridgeAvailable()) {
		return "custom";
	}
	return "none";
}

export function getBridge(): VulpiBridge {
	const bridge = resolveBridge();
	if (!bridge || typeof bridge.invoke !== "function") {
		throw new VulpiError(
			"bridge_unavailable",
			"Vulpi bridge unavailable: window.__vulpi__ is not present. " +
				"Run inside a Vulpi webview or install createMockBridge() from @vulpi-apps/test.",
		);
	}
	return bridge;
}

export function isBridgeAvailable(): boolean {
	try {
		getBridge();
		return true;
	} catch {
		return false;
	}
}

function bestEffortCancel(bridge: VulpiBridge, id: string): void {
	try {
		if (typeof bridge.cancel === "function") {
			void Promise.resolve(bridge.cancel(id)).catch(() => false);
			return;
		}
		void bridge.invoke("ipc.cancel", id).catch(() => false);
	} catch {
		// Ignore cancellation transport failures during teardown/abort
	}
}

/**
 * Parses an IPC acknowledgment payload (`IPC-11`), accepting both uniform
 * JSON (`{"ok":true}` / `{ ok: true }`) and legacy plain-text (`"ok"`,
 * `"true"`, `true`).
 */
export function parseOkResponse(raw: unknown): boolean {
	if (raw === true || raw === "true" || raw === "ok") {
		return true;
	}
	if (raw === false || raw === "false") {
		return false;
	}
	let obj: unknown = raw;
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (trimmed === "true" || trimmed === "ok") {
			return true;
		}
		if (trimmed === "false") {
			return false;
		}
		if (trimmed.startsWith("{")) {
			try {
				obj = JSON.parse(trimmed);
			} catch {
				return false;
			}
		}
	}
	if (obj && typeof obj === "object" && !Array.isArray(obj)) {
		const rec = obj as { ok?: unknown };
		if (typeof rec.ok === "boolean") {
			return rec.ok;
		}
	}
	return false;
}

/**
 * Decodes an IPC response payload (`IPC-11`), normalizing uniform JSON
 * strings and objects while gracefully mapping legacy bare `"ok"` strings
 * to `{ ok: true }`.
 */
export function decodeJsonResponse<T = unknown>(raw: unknown): T {
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (trimmed === "ok") {
			return { ok: true } as T;
		}
		if (
			trimmed.startsWith("{") ||
			trimmed.startsWith("[") ||
			trimmed === "true" ||
			trimmed === "false" ||
			trimmed === "null"
		) {
			try {
				return JSON.parse(trimmed) as T;
			} catch {
				return raw as T;
			}
		}
		return raw as T;
	}
	return raw as T;
}

export async function cancel(id: string): Promise<boolean> {
	if (typeof id !== "string" || id.length === 0) {
		throw new VulpiError("invalid_argument", "cancel: id must be a non-empty string");
	}
	const bridge = getBridge();
	if (typeof bridge.cancel === "function") {
		return Boolean(await bridge.cancel(id));
	}
	const res = await bridge.invoke("ipc.cancel", id);
	return parseOkResponse(res);
}

const sharedTextEncoder = typeof TextEncoder === "function" ? new TextEncoder() : null;

function utf8ByteLength(text: string): number {
	if (sharedTextEncoder) {
		return sharedTextEncoder.encode(text).byteLength;
	}
	const buf = (globalThis as unknown as { Buffer?: { byteLength(s: string, enc?: string): number } }).Buffer;
	if (typeof buf?.byteLength === "function") {
		return buf.byteLength(text, "utf8");
	}
	return text.length;
}

function checkMaxPayloadBytes(bridge: VulpiBridge, command: string, payloadBytes: number): void {
	const limit = bridge.limits?.maxPayloadBytes;
	if (typeof limit === "number" && Number.isFinite(limit) && limit > 0 && payloadBytes > limit) {
		throw new VulpiError(
			"payload_too_large",
			`payload_too_large: "${command}" payload (${payloadBytes} bytes) exceeds maxPayloadBytes (${limit})`,
		);
	}
}

function resolveFrameToken(): string | undefined {
	const g = globalThis as unknown as AnyGlobal;
	const bridge = resolveBridge() as (VulpiBridge & { frameToken?: string }) | undefined;
	const tok =
		g.window?.__vulpi_frame_token__ ??
		g.__vulpi_frame_token__ ??
		bridge?.frameToken;
	if (typeof tok === "string" && tok.length > 0) {
		return tok;
	}
	return undefined;
}

function isIpcBinUrl(value: string): boolean {
	return (
		value.startsWith(IPC_BIN_PREFIX) ||
		/^https?:\/\/vulpi\.localhost\/ipc-bin\//i.test(value)
	);
}

function parseExpectedContentLength(headers?: Headers | null): number | null {
	if (!headers || typeof headers.get !== "function") {
		return null;
	}
	const encoding = headers.get("content-encoding")?.trim().toLowerCase() ?? "";
	if (encoding.length > 0 && encoding !== "identity") {
		return null;
	}
	const raw = headers.get("content-length")?.trim() ?? "";
	if (!/^\d+$/.test(raw)) {
		return null;
	}
	const parsed = Number(raw);
	if (!Number.isSafeInteger(parsed) || parsed < 0) {
		return null;
	}
	return parsed;
}

/**
 * Reads a `Response` body as a `Uint8Array` using `response.body.getReader()`
 * to avoid WebKitGTK's quadratic `response.arrayBuffer()` reallocation on large
 * custom-scheme responses. Preallocates a single buffer when `Content-Length`
 * is present, falls back to chunk aggregation when absent, and reports short
 * responses as `VulpiError("invalid_response")`.
 */
export async function readResponseBytes(
	response: Response,
	caller = "readResponseBytes",
): Promise<Uint8Array> {
	const expectedLength = parseExpectedContentLength(response.headers);
	const body = response.body;
	if (!body || typeof body.getReader !== "function") {
		const bytes = new Uint8Array(await response.arrayBuffer());
		if (expectedLength !== null && bytes.byteLength < expectedLength) {
			throw new VulpiError(
				"invalid_response",
				`${caller}: short binary response (expected ${expectedLength} bytes, got ${bytes.byteLength})`,
			);
		}
		return bytes;
	}

	const reader = body.getReader();
	try {
		if (expectedLength !== null) {
			let out = new Uint8Array(expectedLength);
			let offset = 0;
			while (true) {
				const { done, value } = await reader.read();
				if (done) break;
				if (!value || value.byteLength === 0) continue;
				const chunk =
					value instanceof Uint8Array
						? value
						: new Uint8Array(
								(value as ArrayBufferView).buffer,
								(value as ArrayBufferView).byteOffset,
								(value as ArrayBufferView).byteLength,
							);
				if (offset + chunk.byteLength > out.byteLength) {
					const nextCap = Math.max(out.byteLength * 2, offset + chunk.byteLength, 1);
					const grown = new Uint8Array(nextCap);
					grown.set(out.subarray(0, offset), 0);
					out = grown;
				}
				out.set(chunk, offset);
				offset += chunk.byteLength;
			}
			if (offset < expectedLength) {
				throw new VulpiError(
					"invalid_response",
					`${caller}: short binary response (expected ${expectedLength} bytes, got ${offset})`,
				);
			}
			return offset === out.byteLength ? out : out.subarray(0, offset);
		}

		const chunks: Uint8Array[] = [];
		let totalBytes = 0;
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value || value.byteLength === 0) continue;
			const chunk =
				value instanceof Uint8Array
					? value
					: new Uint8Array(
							(value as ArrayBufferView).buffer,
							(value as ArrayBufferView).byteOffset,
							(value as ArrayBufferView).byteLength,
						);
			chunks.push(chunk);
			totalBytes += chunk.byteLength;
		}
		if (chunks.length === 0) {
			return new Uint8Array(0);
		}
		if (chunks.length === 1) {
			return chunks[0]!;
		}
		const out = new Uint8Array(totalBytes);
		let offset = 0;
		for (const chunk of chunks) {
			out.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return out;
	} finally {
		try {
			reader.releaseLock();
		} catch {
			// Ignore lock release errors if stream errored or was already unlocked
		}
	}
}

async function fetchBinaryResource(url: string): Promise<Uint8Array> {
	const fetchFn = (globalThis as unknown as { fetch?: typeof fetch }).fetch;
	if (typeof fetchFn !== "function") {
		throw new VulpiError(
			"invalid_response",
			`fetch is unavailable to resolve binary IPC URL "${url}"`,
		);
	}
	const frameToken = resolveFrameToken();
	const res = frameToken
		? await fetchFn(url, { headers: { "X-Vulpi-Frame-Token": frameToken } })
		: await fetchFn(url);
	if (!res.ok) {
		throw new VulpiError(
			"invalid_response",
			`failed to fetch binary IPC URL "${url}": HTTP ${res.status}`,
		);
	}
	return readResponseBytes(res, `fetchBinaryResource("${url}")`);
}

function extractBinaryUri(obj: Record<string, unknown>, includeGenericUrl: boolean): string | undefined {
	if (typeof obj.__vulpi_bin_uri === "string") {
		return obj.__vulpi_bin_uri;
	}
	if (typeof obj.binary_url === "string") {
		return obj.binary_url;
	}
	if (includeGenericUrl && typeof obj.url === "string") {
		return obj.url;
	}
	return undefined;
}

async function normalizeBinaryResponse(raw: unknown, options?: InvokeOptions): Promise<unknown> {
	if (options?.responseType === "json") {
		return raw;
	}
	const forceBytes = options?.responseType === "bytes";
	if (raw instanceof Uint8Array) {
		return raw;
	}
	if (raw instanceof ArrayBuffer) {
		return new Uint8Array(raw);
	}
	if (ArrayBuffer.isView(raw)) {
		return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
	}
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (isIpcBinUrl(trimmed)) {
			return await fetchBinaryResource(trimmed);
		}
		if (trimmed.startsWith("{")) {
			try {
				const parsed = JSON.parse(trimmed) as Record<string, unknown>;
				if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
					const urlCandidate = extractBinaryUri(parsed, forceBytes);
					if (urlCandidate && isIpcBinUrl(urlCandidate)) {
						return await fetchBinaryResource(urlCandidate);
					}
					if (forceBytes && typeof parsed.data_b64 === "string") {
						return decodeBase64(parsed.data_b64);
					}
				}
			} catch (err) {
				if (err instanceof VulpiError) throw err;
				// Fall through if JSON parsing fails
			}
		}
		if (!forceBytes) {
			return raw;
		}
		if (raw.length === 0) {
			return new Uint8Array(0);
		}
		return sharedTextEncoder ? sharedTextEncoder.encode(raw) : new TextEncoder().encode(raw);
	}
	if (raw && typeof raw === "object" && !Array.isArray(raw)) {
		const obj = raw as Record<string, unknown>;
		const urlCandidate = extractBinaryUri(obj, forceBytes);
		if (urlCandidate && isIpcBinUrl(urlCandidate)) {
			return await fetchBinaryResource(urlCandidate);
		}
		if (forceBytes && typeof obj.data_b64 === "string") {
			return decodeBase64(obj.data_b64);
		}
	}
	if (!forceBytes) {
		return raw;
	}
	throw new VulpiError("invalid_response", "invoke: expected binary response payload", {
		cause: raw,
	});
}

export async function invoke<T = unknown>(
	command: string,
	args?: unknown,
	options?: InvokeOptions,
): Promise<T> {
	if (typeof command !== "string" || command.length === 0) {
		throw new VulpiError("invalid_argument", "invoke: command must be a non-empty string");
	}
	if (options?.signal?.aborted) {
		throw new VulpiError("aborted", `invoke("${command}"): request aborted`, {
			cause: options.signal.reason,
		});
	}
	const bridge = getBridge();
	if (args !== undefined) {
		const serialized = typeof args === "string" ? args : JSON.stringify(args);
		if (typeof serialized === "string") {
			checkMaxPayloadBytes(bridge, command, utf8ByteLength(serialized));
		}
	}
	const timeoutMs =
		typeof options?.timeoutMs === "number" && options.timeoutMs > 0
			? options.timeoutMs
			: undefined;
	const signal = options?.signal;

	if (timeoutMs === undefined && signal === undefined) {
		const raw = await (options
			? bridge.invoke(command, args, options)
			: bridge.invoke(command, args));
		return (await normalizeBinaryResponse(raw, options)) as T;
	}

	const requestId = options?.requestId ?? makeId("vulpi");

	const rawResult = await new Promise<unknown>((resolve, reject) => {
		let settled = false;
		let timer: ReturnType<typeof setTimeout> | undefined;

		const cleanup = () => {
			if (timer !== undefined) {
				clearTimeout(timer);
				timer = undefined;
			}
			if (signal && onAbort) {
				signal.removeEventListener("abort", onAbort);
			}
		};

		const onAbort = signal
			? () => {
					if (settled) return;
					settled = true;
					cleanup();
					bestEffortCancel(bridge, requestId);
					reject(
						new VulpiError("aborted", `invoke("${command}"): request aborted`, {
							cause: signal.reason,
						}),
					);
				}
			: undefined;

		if (signal && onAbort) {
			signal.addEventListener("abort", onAbort, { once: true });
		}

		if (timeoutMs !== undefined) {
			timer = setTimeout(() => {
				if (settled) return;
				settled = true;
				cleanup();
				bestEffortCancel(bridge, requestId);
				reject(
					new VulpiError(
						"timeout",
						`invoke("${command}"): request timed out after ${timeoutMs}ms`,
					),
				);
			}, timeoutMs);
		}

		Promise.resolve()
			.then(() => bridge.invoke(command, args, { ...options, requestId }))
			.then(
				(res) => {
					if (settled) return;
					settled = true;
					cleanup();
					resolve(res);
				},
				(err) => {
					if (settled) return;
					settled = true;
					cleanup();
					reject(err);
				},
			);
	});
	return (await normalizeBinaryResponse(rawResult, options)) as T;
}

export const IPC_BIN_PREFIX = "vulpi://ipc-bin/";
export const DEFAULT_MAX_BINARY_BYTES = 16 * 1024 * 1024;
export const DEFAULT_BINARY_CHUNK_BYTES = 64 * 1024;

export interface BinaryEnvelope {
	id: string;
	mime_type: string;
	total_bytes: number;
	data_b64: string;
}

export interface BinaryChunk {
	id: string;
	index: number;
	total_chunks: number;
	total_bytes: number;
	mime_type: string;
	data_b64: string;
	is_last: boolean;
}

function toUint8Array(data: Uint8Array | ArrayBuffer): Uint8Array {
	return data instanceof Uint8Array ? data : new Uint8Array(data);
}

type BufferLike = {
	from(
		input: ArrayBufferLike | string,
		byteOffsetOrEncoding?: number | string,
		length?: number,
	): Uint8Array & { toString(encoding: string): string };
};

export function encodeBase64(bytes: Uint8Array): string {
	const buf = (globalThis as unknown as { Buffer?: BufferLike }).Buffer;
	if (typeof buf?.from === "function") {
		return buf.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
	}
	let binary = "";
	const chunkSize = 0x8000;
	for (let i = 0; i < bytes.length; i += chunkSize) {
		const slice = bytes.subarray(i, i + chunkSize);
		binary += String.fromCharCode(...slice);
	}
	return btoa(binary);
}

export function decodeBase64(b64: string): Uint8Array {
	const buf = (globalThis as unknown as { Buffer?: BufferLike }).Buffer;
	if (typeof buf?.from === "function") {
		const raw = buf.from(b64, "base64");
		return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
	}
	const binary = atob(b64);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) {
		out[i] = binary.charCodeAt(i);
	}
	return out;
}

export function encodeBinaryEnvelope(
	data: Uint8Array | ArrayBuffer,
	mimeType = "application/octet-stream",
	id = makeId("bin"),
	extraArgs?: Record<string, unknown>,
): BinaryEnvelope & Record<string, unknown> {
	const bytes = toUint8Array(data);
	return {
		...(extraArgs ?? {}),
		id,
		mime_type: mimeType || "application/octet-stream",
		total_bytes: bytes.byteLength,
		data_b64: encodeBase64(bytes),
	};
}

export function decodeBinaryEnvelope(raw: string | BinaryEnvelope): {
	id: string;
	mimeType: string;
	totalBytes: number;
	data: Uint8Array;
} {
	let env: unknown = raw;
	if (typeof raw === "string") {
		try {
			env = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError("invalid_response", "decodeBinaryEnvelope: invalid JSON", { cause });
		}
	}
	if (!env || typeof env !== "object") {
		throw new VulpiError("invalid_response", "decodeBinaryEnvelope: expected envelope object");
	}
	const obj = env as Partial<BinaryEnvelope>;
	if (typeof obj.id !== "string" || obj.id.length === 0) {
		throw new VulpiError("invalid_response", "decodeBinaryEnvelope: missing id");
	}
	const data = obj.data_b64 ? decodeBase64(obj.data_b64) : new Uint8Array(0);
	return {
		id: obj.id,
		mimeType: obj.mime_type || "application/octet-stream",
		totalBytes: typeof obj.total_bytes === "number" ? obj.total_bytes : data.byteLength,
		data,
	};
}

export function chunkBinaryPayload(
	data: Uint8Array | ArrayBuffer,
	options: {
		id?: string;
		mimeType?: string;
		chunkSize?: number;
	} = {},
): BinaryChunk[] {
	const bytes = toUint8Array(data);
	const id = options.id && options.id.length > 0 ? options.id : makeId("bin");
	const mimeType = options.mimeType || "application/octet-stream";
	const chunkSize =
		typeof options.chunkSize === "number" && options.chunkSize > 0
			? options.chunkSize
			: DEFAULT_BINARY_CHUNK_BYTES;

	if (bytes.byteLength === 0) {
		return [
			{
				id,
				index: 0,
				total_chunks: 1,
				total_bytes: 0,
				mime_type: mimeType,
				data_b64: "",
				is_last: true,
			},
		];
	}

	const totalChunks = Math.ceil(bytes.byteLength / chunkSize);
	const chunks: BinaryChunk[] = [];
	for (let i = 0; i < totalChunks; i += 1) {
		const start = i * chunkSize;
		const end = Math.min(start + chunkSize, bytes.byteLength);
		chunks.push({
			id,
			index: i,
			total_chunks: totalChunks,
			total_bytes: bytes.byteLength,
			mime_type: mimeType,
			data_b64: encodeBase64(bytes.subarray(start, end)),
			is_last: i === totalChunks - 1,
		});
	}
	return chunks;
}

export function binaryResourceUrl(id: string): string {
	if (typeof id !== "string" || id.length === 0 || id.includes("/") || id.includes("..")) {
		throw new VulpiError("invalid_argument", `binaryResourceUrl: invalid id "${id}"`);
	}
	return `${IPC_BIN_PREFIX}${id}`;
}

export function appendBinaryIpcQuery(
	url: string,
	args?: Record<string, unknown>,
): string {
	if (!args) return url;
	const sep = url.includes("?") ? "&" : "?";
	return `${url}${sep}args=${encodeURIComponent(JSON.stringify(args))}`;
}

function escapeAsciiJsonText(jsonText: string): string {
	return jsonText.replace(/[\u0080-\uffff]/g, (ch) => {
		return "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0");
	});
}

function serializeAsciiJson(value: unknown): string {
	return escapeAsciiJsonText(JSON.stringify(value));
}

export function buildBinaryIpcHeaders(
	args?: Record<string, unknown>,
	extraHeaders?: Record<string, string>,
): Record<string, string> | undefined {
	if (!args && !extraHeaders) return undefined;
	const out: Record<string, string> = {};
	if (extraHeaders) {
		for (const [key, value] of Object.entries(extraHeaders)) {
			if (key.toLowerCase() === "x-vulpi-args") {
				out["X-Vulpi-Args"] = escapeAsciiJsonText(String(value));
			} else {
				out[key] = value;
			}
		}
	}
	if (args) {
		out["X-Vulpi-Args"] = serializeAsciiJson(args);
	}
	return out;
}

function isVulpiProtocolActive(): boolean {
	const g = globalThis as unknown as {
		location?: { protocol?: string };
		window?: { location?: { protocol?: string } };
	};
	const proto = g.window?.location?.protocol ?? g.location?.protocol;
	return proto === "vulpi:";
}

function shouldAttemptProtocolBinary(): boolean {
	if (isVulpiProtocolActive()) {
		return true;
	}
	if (resolveFrameToken() !== undefined) {
		return true;
	}
	const bridge = resolveBridge() as (VulpiBridge & { supportsProtocolBinary?: boolean }) | undefined;
	return Boolean(bridge?.supportsProtocolBinary);
}

function hasHeaderCaseInsensitive(headers: Record<string, string>, name: string): boolean {
	const target = name.toLowerCase();
	for (const key of Object.keys(headers)) {
		if (key.toLowerCase() === target) {
			return true;
		}
	}
	return false;
}

async function tryInvokeBinaryViaProtocol(
	command: string,
	bytes: Uint8Array,
	mimeType: string,
	options?: InvokeOptions,
): Promise<{ handled: true; value: unknown } | { handled: false }> {
	if (!shouldAttemptProtocolBinary()) {
		return { handled: false };
	}
	const fetchFn = (globalThis as unknown as { fetch?: typeof fetch }).fetch;
	if (typeof fetchFn !== "function") {
		return { handled: false };
	}

	const headers: Record<string, string> = { ...(options?.headers ?? {}) };
	if (!hasHeaderCaseInsensitive(headers, "content-type")) {
		headers["Content-Type"] = mimeType;
	}
	const frameToken = resolveFrameToken();
	if (frameToken && !hasHeaderCaseInsensitive(headers, "x-vulpi-frame-token")) {
		headers["X-Vulpi-Frame-Token"] = frameToken;
	}

	const timeoutMs =
		typeof options?.timeoutMs === "number" && options.timeoutMs > 0
			? options.timeoutMs
			: undefined;
	const externalSignal = options?.signal;
	const controller =
		typeof AbortController === "function" && (externalSignal || timeoutMs !== undefined)
			? new AbortController()
			: undefined;

	let timedOut = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const onExternalAbort = () => {
		controller?.abort(externalSignal?.reason);
	};

	if (controller && externalSignal) {
		if (externalSignal.aborted) {
			throw new VulpiError("aborted", `invokeBinary("${command}"): request aborted`, {
				cause: externalSignal.reason,
			});
		}
		externalSignal.addEventListener("abort", onExternalAbort, { once: true });
	}
	if (controller && timeoutMs !== undefined) {
		timer = setTimeout(() => {
			timedOut = true;
			controller.abort();
		}, timeoutMs);
	}

	const url = `${IPC_BIN_PREFIX}__invoke/${encodeURIComponent(command)}`;
	try {
		const res = await fetchFn(url, {
			method: "POST",
			headers,
			body: bytes as unknown as BodyInit,
			...(controller ? { signal: controller.signal } : {}),
		});
		if (res.status === 405 || res.status === 501) {
			return { handled: false };
		}
		if (res.status === 404) {
			const errCodeHeader =
				res.headers?.get?.("x-vulpi-error-code")?.trim().toLowerCase() ?? "";
			const errText = await res.text().catch(() => "");
			let bodyCode = "";
			let bodyMsg = "";
			if (errText.trim().startsWith("{")) {
				try {
					const parsed = JSON.parse(errText) as {
						code?: unknown;
						error?: unknown;
						message?: unknown;
					};
					if (typeof parsed.code === "string") {
						bodyCode = parsed.code.trim().toLowerCase();
					}
					if (typeof parsed.message === "string") {
						bodyMsg = parsed.message;
					} else if (typeof parsed.error === "string") {
						bodyMsg = parsed.error;
					}
				} catch {
					// Ignore JSON parse failures on plain-text transport 404 responses
				}
			}
			if (errCodeHeader === "unknown_command" || bodyCode === "unknown_command") {
				throw new VulpiError(
					"unknown_command",
					bodyMsg || errText || `invokeBinary("${command}"): unknown command`,
				);
			}
			return { handled: false };
		}
		if (!res.ok) {
			const errText = await res.text().catch(() => "");
			const msg = errText || `invokeBinary("${command}"): HTTP ${res.status}`;
			if (res.status === 413) {
				throw new VulpiError("payload_too_large", msg);
			}
			if (res.status === 403) {
				throw new VulpiError("capability_denied", msg);
			}
			throw new VulpiError("invalid_response", msg);
		}
		const contentType = res.headers?.get?.("content-type")?.toLowerCase() ?? "";
		if (options?.responseType === "json") {
			return { handled: true, value: await res.text() };
		}
		if (options?.responseType === "bytes") {
			if (contentType.includes("application/json")) {
				const rawText = await res.text();
				return { handled: true, value: await normalizeBinaryResponse(rawText, options) };
			}
			return {
				handled: true,
				value: await readResponseBytes(res, `invokeBinary("${command}")`),
			};
		}
		if (contentType.includes("application/octet-stream")) {
			return {
				handled: true,
				value: await readResponseBytes(res, `invokeBinary("${command}")`),
			};
		}
		const rawText = await res.text();
		return { handled: true, value: await normalizeBinaryResponse(rawText, options) };
	} catch (err) {
		if (err instanceof VulpiError) {
			throw err;
		}
		if (timedOut) {
			throw new VulpiError(
				"timeout",
				`invokeBinary("${command}"): timed out after ${timeoutMs}ms`,
			);
		}
		if (externalSignal?.aborted) {
			throw new VulpiError("aborted", `invokeBinary("${command}"): request aborted`, {
				cause: externalSignal.reason,
			});
		}
		return { handled: false };
	} finally {
		if (timer !== undefined) {
			clearTimeout(timer);
		}
		if (externalSignal) {
			externalSignal.removeEventListener("abort", onExternalAbort);
		}
	}
}

export function invokeBinary<T = unknown>(
	command: string,
	bytes: Uint8Array | ArrayBuffer,
	mimeType?: string,
	options?: InvokeOptions,
): Promise<T>;
export function invokeBinary<T = unknown>(
	command: string,
	bytes: Uint8Array | ArrayBuffer,
	options?: BinaryInvokeOptions,
): Promise<T>;
export async function invokeBinary<T = unknown>(
	command: string,
	bytes: Uint8Array | ArrayBuffer,
	mimeTypeOrOptions: string | BinaryInvokeOptions = "application/octet-stream",
	options?: InvokeOptions,
): Promise<T> {
	if (typeof command !== "string" || command.length === 0) {
		throw new VulpiError("invalid_argument", "invokeBinary: command must be a non-empty string");
	}
	let resolvedMime = "application/octet-stream";
	let resolvedOptions: InvokeOptions | undefined = options;
	if (typeof mimeTypeOrOptions === "string") {
		if (mimeTypeOrOptions.length > 0) {
			resolvedMime = mimeTypeOrOptions;
		}
	} else if (mimeTypeOrOptions && typeof mimeTypeOrOptions === "object") {
		if (typeof mimeTypeOrOptions.mimeType === "string" && mimeTypeOrOptions.mimeType.length > 0) {
			resolvedMime = mimeTypeOrOptions.mimeType;
		}
		resolvedOptions = options ? { ...mimeTypeOrOptions, ...options } : mimeTypeOrOptions;
	}
	if (resolvedOptions?.signal?.aborted) {
		throw new VulpiError("aborted", `invokeBinary("${command}"): request aborted`, {
			cause: resolvedOptions.signal.reason,
		});
	}
	const arr = toUint8Array(bytes);
	const existingBridge = resolveBridge();
	if (existingBridge) {
		checkMaxPayloadBytes(existingBridge, command, arr.byteLength);
	}
	const headers = buildBinaryIpcHeaders(resolvedOptions?.args, resolvedOptions?.headers);
	const effectiveOptions: InvokeOptions | undefined =
		resolvedOptions || headers
			? {
					...(resolvedOptions ?? {}),
					...(headers ? { headers } : {}),
				}
			: undefined;

	const rawProtocolResult = await tryInvokeBinaryViaProtocol(
		command,
		arr,
		resolvedMime,
		effectiveOptions,
	);
	if (rawProtocolResult.handled) {
		return rawProtocolResult.value as T;
	}

	const bridge = getBridge();
	checkMaxPayloadBytes(bridge, command, arr.byteLength);
	const supportsBinaryArgs =
		typeof bridge.invokeBinary === "function" &&
		(!resolvedOptions?.args ||
			bridge.invokeBinary.length >= 4 ||
			Boolean((bridge as VulpiBridge & { supportsBinaryArgs?: boolean }).supportsBinaryArgs));

	if (supportsBinaryArgs && !resolvedOptions?.signal && !resolvedOptions?.timeoutMs) {
		const raw = await bridge.invokeBinary!(command, arr, resolvedMime, effectiveOptions);
		return (await normalizeBinaryResponse(raw, effectiveOptions)) as T;
	}
	if (supportsBinaryArgs) {
		const rawResult = await new Promise<unknown>((resolve, reject) => {
			let settled = false;
			let timer: ReturnType<typeof setTimeout> | undefined;
			const requestId = resolvedOptions?.requestId ?? makeId("binreq");
			const cleanup = () => {
				if (timer !== undefined) clearTimeout(timer);
				if (resolvedOptions?.signal && onAbort) {
					resolvedOptions.signal.removeEventListener("abort", onAbort);
				}
			};
			const onAbort = resolvedOptions?.signal
				? () => {
						if (settled) return;
						settled = true;
						cleanup();
						bestEffortCancel(bridge, requestId);
						reject(new VulpiError("aborted", `invokeBinary("${command}"): request aborted`));
					}
				: undefined;
			if (resolvedOptions?.signal && onAbort) {
				resolvedOptions.signal.addEventListener("abort", onAbort, { once: true });
			}
			if (typeof resolvedOptions?.timeoutMs === "number" && resolvedOptions.timeoutMs > 0) {
				timer = setTimeout(() => {
					if (settled) return;
					settled = true;
					cleanup();
					bestEffortCancel(bridge, requestId);
					reject(
						new VulpiError(
							"timeout",
							`invokeBinary("${command}"): timed out after ${resolvedOptions.timeoutMs}ms`,
						),
					);
				}, resolvedOptions.timeoutMs);
			}
			Promise.resolve()
				.then(() =>
					bridge.invokeBinary!(command, arr, resolvedMime, {
						...(effectiveOptions ?? {}),
						requestId,
					}),
				)
				.then(
					(res) => {
						if (settled) return;
						settled = true;
						cleanup();
						resolve(res);
					},
					(err) => {
						if (settled) return;
						settled = true;
						cleanup();
						reject(err);
					},
				);
		});
		return (await normalizeBinaryResponse(rawResult, effectiveOptions)) as T;
	}
	const envelope = encodeBinaryEnvelope(arr, resolvedMime, undefined, resolvedOptions?.args);
	return invoke<T>(command, JSON.stringify(envelope), effectiveOptions);
}

export function listen<TPayload = unknown>(
	event: string,
	handler: VulpiHandler<TPayload>,
): Unsubscribe {
	if (typeof event !== "string" || event.length === 0) {
		throw new VulpiError("invalid_argument", "listen: event must be a non-empty string");
	}
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "listen: handler must be a function");
	}
	const bridge = getBridge();
	const subscribe = bridge.listen ?? bridge.on;
	if (typeof subscribe !== "function") {
		throw new VulpiError(
			"bridge_unavailable",
			"Vulpi bridge unavailable: bridge does not implement listen(event, handler)",
		);
	}
	let cleanup: Unsubscribe | undefined;
	let cancelled = false;
	const guarded = (payload: unknown) => {
		if (cancelled) return;
		(handler as VulpiHandler)(payload);
	};
	const result = subscribe.call(bridge, event, guarded);
	if (result instanceof Promise) {
		result.then(
			(fn) => {
				if (cancelled) fn();
				else cleanup = fn;
			},
			() => undefined,
		);
	} else {
		cleanup = result;
	}
	let active = true;
	return () => {
		if (!active) return;
		active = false;
		cancelled = true;
		cleanup?.();
	};
}

export async function emit(event: string, payload?: unknown): Promise<void> {
	if (typeof event !== "string" || event.length === 0) {
		throw new VulpiError("invalid_argument", "emit: event must be a non-empty string");
	}
	const bridge = getBridge();
	if (typeof bridge.emit !== "function") {
		throw new VulpiError(
			"bridge_unavailable",
			"Vulpi bridge unavailable: bridge does not implement emit(event, payload)",
		);
	}
	await bridge.emit(event, payload);
}

export interface NativeEmitResult {
	ok: boolean;
	delivered: number;
}

/**
 * Emits a capability-gated page event to native V listeners and optionally
 * to a target window (or all other windows when `targetWindow` is omitted).
 */
export async function emitNative(
	event: string,
	payload?: unknown,
	targetWindow?: string,
): Promise<NativeEmitResult> {
	if (typeof event !== "string" || event.length === 0) {
		throw new VulpiError("invalid_argument", "emitNative: event must be a non-empty string");
	}
	const raw = await invoke<unknown>(
		"event.emit",
		JSON.stringify({
			event,
			...(payload !== undefined ? { payload } : {}),
			...(targetWindow ? { target_window: targetWindow } : {}),
		}),
	);
	const parsed = parseJsonResponse<Partial<NativeEmitResult>>(raw, "event.emit");
	return {
		ok: Boolean(parsed.ok ?? true),
		delivered: typeof parsed.delivered === "number" ? parsed.delivered : 0,
	};
}

/**
 * Emits a capability-gated page event targeted at a specific window label
 * (and observed by native V listeners).
 */
export async function emitTo(
	targetWindow: string,
	event: string,
	payload?: unknown,
): Promise<NativeEmitResult> {
	if (typeof targetWindow !== "string" || targetWindow.length === 0) {
		throw new VulpiError("invalid_argument", "emitTo: targetWindow must be a non-empty string");
	}
	return emitNative(event, payload, targetWindow);
}

export const DEFAULT_CHANNEL_WINDOW = 64;

export type ChannelEventKind = "data" | "bytes" | "end" | "error" | "ack";

export interface ChannelFrame<TPayload = unknown> {
	channel_id: string;
	event: string;
	kind: ChannelEventKind;
	seq: number;
	payload: TPayload;
	credits?: number;
}

export interface ChannelOptions<TPayload = unknown, TEnd = unknown> {
	/** Enable `channel:<id>:{data,end,error}` stream protocol mode. */
	stream?: boolean;
	/** Initial backpressure credit window size (default 64). */
	windowSize?: number;
	/** Automatically send credit acks after consuming frames. */
	autoAck?: boolean;
	/** Stop and close the channel immediately if a listener throws (default `false`). */
	stopOnError?: boolean;
	/** Cancel stream and close channel when aborted. */
	signal?: AbortSignal;
	onData?: (payload: TPayload, frame?: ChannelFrame<TPayload>) => void;
	onEnd?: (payload?: TEnd, frame?: ChannelFrame<TEnd>) => void;
	onError?: (err: Error) => void;
}

function decodeBinaryChannelFrame(obj: Record<string, unknown>): Uint8Array {
	if (typeof obj.data_b64 === "string") {
		return decodeBase64(obj.data_b64);
	}
	if (typeof obj.payload === "string") {
		return decodeBase64(obj.payload);
	}
	if (typeof obj.data === "string") {
		return decodeBase64(obj.data);
	}
	if (obj.payload instanceof Uint8Array) {
		return obj.payload;
	}
	if (obj.data instanceof Uint8Array) {
		return obj.data;
	}
	if (Array.isArray(obj.data)) {
		return new Uint8Array(obj.data as number[]);
	}
	if (Array.isArray(obj.payload)) {
		return new Uint8Array(obj.payload as number[]);
	}
	if (Array.isArray(obj.bytes)) {
		return new Uint8Array(obj.bytes as number[]);
	}
	return new Uint8Array(0);
}

function unwrapChannelPayload<TPayload>(raw: unknown): {
	payload: TPayload;
	frame?: ChannelFrame<TPayload>;
} {
	if (raw instanceof Uint8Array) {
		return { payload: raw as unknown as TPayload };
	}
	if (raw instanceof ArrayBuffer) {
		return { payload: new Uint8Array(raw) as unknown as TPayload };
	}
	if (ArrayBuffer.isView(raw)) {
		return {
			payload: new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength) as unknown as TPayload,
		};
	}
	let value: unknown = raw;
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
			try {
				const parsed = JSON.parse(trimmed) as unknown;
				if (
					parsed !== null &&
					typeof parsed === "object" &&
					!Array.isArray(parsed) &&
					("kind" in parsed ||
						"channel_id" in parsed ||
						("seq" in parsed && ("payload" in parsed || "data" in parsed || "error" in parsed)))
				) {
					value = parsed;
				}
			} catch {
				return { payload: raw as TPayload };
			}
		}
	}
	if (
		value !== null &&
		typeof value === "object" &&
		!Array.isArray(value) &&
		("kind" in value || "channel_id" in value || "seq" in value)
	) {
		const obj = value as Record<string, unknown>;
		if (obj.kind === "bytes") {
			const bytes = decodeBinaryChannelFrame(obj);
			return {
				payload: bytes as unknown as TPayload,
				frame: value as ChannelFrame<TPayload>,
			};
		}
		if ("payload" in obj) {
			return {
				payload: obj.payload as TPayload,
				frame: value as ChannelFrame<TPayload>,
			};
		}
		if ("data" in obj) {
			return {
				payload: obj.data as TPayload,
				frame: value as ChannelFrame<TPayload>,
			};
		}
		if ("error" in obj) {
			return {
				payload: obj.error as TPayload,
				frame: value as ChannelFrame<TPayload>,
			};
		}
	}
	return { payload: value as TPayload };
}

function unwrapChannelEndPayload<TEnd>(raw: unknown): {
	payload: TEnd | undefined;
	frame?: ChannelFrame<TEnd>;
} {
	if (raw === undefined) {
		return { payload: undefined };
	}
	let value: unknown = raw;
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (trimmed.length === 0) {
			return { payload: undefined };
		}
		if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
			try {
				const parsed = JSON.parse(trimmed) as unknown;
				if (
					parsed !== null &&
					typeof parsed === "object" &&
					!Array.isArray(parsed) &&
					("kind" in parsed ||
						"channel_id" in parsed ||
						("seq" in parsed && ("payload" in parsed || "data" in parsed)))
				) {
					value = parsed;
				}
			} catch {
				return { payload: raw as TEnd };
			}
		}
	}
	if (
		value !== null &&
		typeof value === "object" &&
		!Array.isArray(value) &&
		("kind" in value || "channel_id" in value || "seq" in value)
	) {
		const obj = value as Record<string, unknown>;
		const frame = value as ChannelFrame<TEnd>;
		if ("payload" in obj) {
			return {
				payload:
					obj.payload === undefined || obj.payload === ""
						? undefined
						: (obj.payload as TEnd),
				frame,
			};
		}
		if ("data" in obj) {
			return {
				payload:
					obj.data === undefined || obj.data === "" ? undefined : (obj.data as TEnd),
				frame,
			};
		}
		return { payload: undefined, frame };
	}
	return { payload: value as TEnd };
}

function surfaceUnhandledChannelError(err: Error): void {
	queueMicrotask(() => {
		const report = (globalThis as unknown as { reportError?: (e: unknown) => void }).reportError;
		if (typeof report === "function") {
			report(err);
			return;
		}
		console.error("[vulpi] unhandled Channel listener error:", err);
	});
}

/**
 * Streaming channel over the Vulpi bridge.
 *
 * - Default mode (`new Channel(event)`): backward-compatible event subscription
 *   with `onmessage` and idempotent `close()`.
 * - Stream mode (`createStreamChannel(id, opts)` or `new Channel(id, { stream: true, ... })`):
 *   subscribes to `channel:<id>:{data,end,error}`, tracks credit window + `ack()`,
 *   preserves end-frame payloads, supports `AbortSignal` cancellation (`ipc.cancel`),
 *   and async iteration.
 */
export class Channel<TPayload = unknown, TEnd = unknown> {
	onmessage: VulpiHandler<TPayload> | null = null;
	onend: ((payload?: TEnd, frame?: ChannelFrame<TEnd>) => void) | null = null;
	onerror: ((error: Error) => void) | null = null;

	readonly event: string;
	readonly id: string;
	readonly streamMode: boolean;
	readonly windowSize: number;

	#unsubscribes: Unsubscribe[] = [];
	#closed = false;
	#aborted = false;
	#credits: number;
	#unacked = 0;
	#autoAck: boolean;
	#stopOnError: boolean;
	#hasAsyncConsumer = false;
	#signal?: AbortSignal;
	#abortListener?: () => void;
	#queue: TPayload[] = [];
	#waiters: Array<{
		resolve: (res: IteratorResult<TPayload, TEnd | undefined>) => void;
		reject: (err: unknown) => void;
	}> = [];
	#terminalError: Error | null = null;
	#endPayload: TEnd | undefined = undefined;
	#resultPromise: Promise<TEnd | undefined> | null = null;
	#resultResolve?: (value: TEnd | undefined) => void;
	#resultReject?: (err: unknown) => void;

	constructor(eventOrId: string, options: ChannelOptions<TPayload, TEnd> = {}) {
		if (typeof eventOrId !== "string" || eventOrId.length === 0) {
			throw new VulpiError("invalid_argument", "Channel: event must be a non-empty string");
		}
		this.event = eventOrId;
		this.id = eventOrId;
		this.streamMode = Boolean(
			options.stream ||
				options.onData ||
				options.onEnd ||
				options.onError ||
				options.windowSize !== undefined ||
				options.autoAck !== undefined,
		);
		this.windowSize =
			typeof options.windowSize === "number" && options.windowSize > 0
				? options.windowSize
				: DEFAULT_CHANNEL_WINDOW;
		this.#credits = this.windowSize;
		this.#autoAck = options.autoAck ?? false;
		this.#stopOnError = options.stopOnError ?? false;
		if (options.onData) {
			const cb = options.onData;
			this.onmessage = (payload) => cb(payload);
		}
		if (options.onEnd) this.onend = options.onEnd;
		if (options.onError) this.onerror = options.onError;

		if (options.signal?.aborted) {
			this.#aborted = true;
			this.#closed = true;
			this.#terminalError = new VulpiError("aborted", `Channel("${eventOrId}"): aborted`);
			return;
		}

		if (this.streamMode) {
			this.#unsubscribes.push(
				listen<unknown>(`channel:${this.id}:data`, (raw) => {
					if (this.#closed) return;
					const { payload, frame } = unwrapChannelPayload<TPayload>(raw);
					this.#credits = Math.max(0, this.#credits - 1);
					this.#unacked += 1;
					try {
						if (options.onData) {
							options.onData(payload, frame);
						} else {
							this.onmessage?.(payload);
						}
					} catch (err) {
						this.#handleListenerError(err);
						return;
					}
					if (this.#closed) return;
					this.#pushAsyncValue(payload);
					if (this.#autoAck && this.#unacked >= Math.max(1, Math.floor(this.windowSize / 2))) {
						void this.ack(this.#unacked).catch(() => undefined);
					}
				}),
			);
			this.#unsubscribes.push(
				listen<unknown>(`channel:${this.id}:end`, (raw) => {
					if (this.#closed) return;
					const { payload, frame } = unwrapChannelEndPayload<TEnd>(raw);
					this.#finish(null, payload, frame);
				}),
			);
			this.#unsubscribes.push(
				listen<unknown>(`channel:${this.id}:error`, (raw) => {
					if (this.#closed) return;
					const { payload } = unwrapChannelPayload<unknown>(raw);
					const msg =
						typeof payload === "string"
							? payload
							: payload instanceof Error
								? payload.message
								: JSON.stringify(payload);
					const err = new VulpiError("channel_error", msg || "Channel error");
					this.#finish(err);
				}),
			);
		} else {
			this.#unsubscribes.push(
				listen<unknown>(eventOrId, (raw) => {
					if (this.#closed) return;
					const payload =
						raw instanceof Uint8Array
							? (raw as unknown as TPayload)
							: raw instanceof ArrayBuffer
								? (new Uint8Array(raw) as unknown as TPayload)
								: ArrayBuffer.isView(raw)
									? (new Uint8Array(
											raw.buffer,
											raw.byteOffset,
											raw.byteLength,
										) as unknown as TPayload)
									: (raw as TPayload);
					try {
						this.onmessage?.(payload);
					} catch (err) {
						this.#handleListenerError(err);
						return;
					}
					if (this.#closed) return;
					this.#pushAsyncValue(payload);
				}),
			);
		}

		if (options.signal) {
			this.#signal = options.signal;
			this.#abortListener = () => {
				this.#aborted = true;
				const err = new VulpiError("aborted", `Channel("${this.id}"): aborted`, {
					cause: options.signal?.reason,
				});
				if (isBridgeAvailable()) {
					bestEffortCancel(getBridge(), this.id);
				}
				this.#finish(err);
			};
			options.signal.addEventListener("abort", this.#abortListener, { once: true });
		}
	}

	get closed(): boolean {
		return this.#closed;
	}

	get aborted(): boolean {
		return this.#aborted;
	}

	get terminalError(): Error | null {
		return this.#terminalError;
	}

	get endPayload(): TEnd | undefined {
		return this.#endPayload;
	}

	/**
	 * Lazily allocated promise resolving to the terminal end-frame payload
	 * when the channel ends cleanly, or rejecting on channel error/abort.
	 */
	get result(): Promise<TEnd | undefined> {
		if (!this.#resultPromise) {
			if (this.#closed) {
				this.#resultPromise = this.#terminalError
					? Promise.reject(this.#terminalError)
					: Promise.resolve(this.#endPayload);
			} else {
				this.#resultPromise = new Promise<TEnd | undefined>((resolve, reject) => {
					this.#resultResolve = resolve;
					this.#resultReject = reject;
				});
			}
		}
		return this.#resultPromise;
	}

	get availableCredits(): number {
		return this.#credits;
	}

	get bufferedCount(): number {
		return this.#queue.length;
	}

	#handleListenerError(err: unknown): void {
		const errObj = err instanceof Error ? err : new Error(String(err));
		const hasErrorConsumer =
			typeof this.onerror === "function" ||
			this.#waiters.length > 0 ||
			this.#hasAsyncConsumer;
		if (this.#stopOnError) {
			if (isBridgeAvailable()) {
				const bridge = getBridge();
				try {
					bridge.closeChannel?.(this.id);
				} catch {
					// Ignore closeChannel transport errors
				}
				bestEffortCancel(bridge, this.id);
			}
			this.#finish(errObj);
			if (!hasErrorConsumer) {
				surfaceUnhandledChannelError(errObj);
			}
			return;
		}
		if (this.onerror) {
			this.onerror(errObj);
		} else {
			surfaceUnhandledChannelError(errObj);
		}
	}

	#pushAsyncValue(payload: TPayload): void {
		const waiter = this.#waiters.shift();
		if (waiter) {
			waiter.resolve({ value: payload, done: false });
		} else if (this.#hasAsyncConsumer) {
			this.#queue.push(payload);
		}
	}

	#finish(err: Error | null, endPayload?: TEnd, endFrame?: ChannelFrame<TEnd>): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#terminalError = err;
		this.#endPayload = endPayload;
		this.#cleanupSubscriptions();
		if (err) {
			this.onerror?.(err);
			this.#resultReject?.(err);
			this.#resultResolve = undefined;
			this.#resultReject = undefined;
			while (this.#waiters.length > 0) {
				const waiter = this.#waiters.shift()!;
				waiter.reject(err);
			}
		} else {
			this.onend?.(endPayload, endFrame);
			this.#resultResolve?.(endPayload);
			this.#resultResolve = undefined;
			this.#resultReject = undefined;
			while (this.#waiters.length > 0) {
				const waiter = this.#waiters.shift()!;
				waiter.resolve({ value: endPayload, done: true });
			}
		}
	}

	#cleanupSubscriptions(): void {
		while (this.#unsubscribes.length > 0) {
			const unsub = this.#unsubscribes.pop()!;
			unsub();
		}
		if (this.#signal && this.#abortListener) {
			this.#signal.removeEventListener("abort", this.#abortListener);
			this.#abortListener = undefined;
		}
	}

	async ack(credits = this.#unacked || 1): Promise<void> {
		if (this.#closed) {
			throw new VulpiError("channel_closed", `Channel("${this.id}") is closed`);
		}
		if (typeof credits !== "number" || !Number.isInteger(credits) || credits <= 0) {
			throw new VulpiError("invalid_argument", "Channel.ack: credits must be a positive integer");
		}
		this.#credits = Math.min(this.windowSize, this.#credits + credits);
		this.#unacked = Math.max(0, this.#unacked - credits);
		const bridge = getBridge();
		const frame = {
			channel_id: this.id,
			event: `channel:${this.id}:ack`,
			kind: "ack",
			credits,
		};
		await bridge.invoke("ipc.channel_ack", JSON.stringify(frame));
	}

	close(): void {
		if (this.#closed) return;
		this.#closed = true;
		this.#cleanupSubscriptions();
		this.#resultResolve?.(this.#endPayload);
		this.#resultResolve = undefined;
		this.#resultReject = undefined;
		while (this.#waiters.length > 0) {
			const waiter = this.#waiters.shift()!;
			waiter.resolve({ value: this.#endPayload, done: true });
		}
	}

	async *[Symbol.asyncIterator](): AsyncGenerator<TPayload, TEnd | undefined, undefined> {
		this.#hasAsyncConsumer = true;
		try {
			while (true) {
				if (this.#queue.length > 0) {
					yield this.#queue.shift()!;
					continue;
				}
				if (this.#terminalError) {
					throw this.#terminalError;
				}
				if (this.#closed) {
					return this.#endPayload;
				}
				const next = await new Promise<IteratorResult<TPayload, TEnd | undefined>>(
					(resolve, reject) => {
						this.#waiters.push({ resolve, reject });
					},
				);
				if (next.done) return next.value;
				yield next.value;
			}
		} finally {
			this.close();
		}
	}
}

export function createChannel<TPayload = unknown, TEnd = unknown>(
	eventOrId: string,
	options?: ChannelOptions<TPayload, TEnd>,
): Channel<TPayload, TEnd> {
	return new Channel<TPayload, TEnd>(eventOrId, options);
}

export function createStreamChannel<TPayload = unknown, TEnd = unknown>(
	id: string,
	options: Omit<ChannelOptions<TPayload, TEnd>, "stream"> = {},
): Channel<TPayload, TEnd> {
	return new Channel<TPayload, TEnd>(id, { ...options, stream: true });
}

export * from "./window.js";
export * from "./mobile.js";
export * from "./permissions.js";
export * from "./haptics.js";
export * from "./share.js";
export * from "./biometrics.js";
export * from "./geolocation.js";
export * from "./keyboard.js";
export * from "./camera.js";
export * from "./push.js";
import { getCurrentWindow } from "./window.js";
import type { VulpiMobilePlatform } from "./mobile.js";

export type VulpiPlatform =
	| "linux"
	| "macos"
	| "windows"
	| "android"
	| "ios"
	| "unknown"
	| (string & {});

export type VulpiWebviewEngine =
	| "WebKitGTK"
	| "WebKitGTK 4.1"
	| "WKWebView"
	| "WebView2"
	| "Android WebView"
	| "MockRenderer"
	| (string & {});

export interface AppInfo {
	name: string;
	version: string;
	platform?: VulpiPlatform | VulpiMobilePlatform;
	arch?: string;
	webview_engine?: VulpiWebviewEngine;
}

export interface CapabilityDescriptor {
	window: string;
	command: string;
	scopes?: string[];
	expires?: number;
}

export interface CapabilityDiscovery {
	policy: "deny-by-default";
	allow: CapabilityDescriptor[];
	deny: CapabilityDescriptor[];
}

export interface RendererCapabilities {
	kind: "system_webview" | "cef" | "mock" | string;
	engine_name: string;
	engine_version: string;
	supports_custom_protocol: boolean;
	supports_per_frame_origin: boolean;
	supports_devtools: boolean;
	available: boolean;
}

function parseJsonResponse<T>(raw: unknown, caller: string): T {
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

export async function discoverCapabilities(): Promise<CapabilityDiscovery> {
	const raw = await invoke<unknown>("app.capabilities");
	const parsed = parseJsonResponse<Partial<CapabilityDiscovery>>(raw, "app.capabilities");
	return {
		policy: "deny-by-default",
		allow: Array.isArray(parsed.allow) ? parsed.allow : [],
		deny: Array.isArray(parsed.deny) ? parsed.deny : [],
	};
}

export async function hasCapability(command: string, windowLabel = "main"): Promise<boolean> {
	if (typeof command !== "string" || command.length === 0) {
		throw new VulpiError("invalid_argument", "hasCapability: command must be non-empty");
	}
	const caps = await discoverCapabilities();
	const nowSec = Math.floor(Date.now() / 1000);
	const matches = (entry: CapabilityDescriptor) =>
		(!entry.expires || nowSec < entry.expires) &&
		(entry.window === "*" || entry.window === windowLabel) &&
		(entry.command === "*" || entry.command === command);
	if (caps.deny.some(matches)) return false;
	return caps.allow.some(matches);
}

export async function getRendererCapabilities(): Promise<RendererCapabilities> {
	const raw = await invoke<unknown>("app.renderer_capabilities");
	return parseJsonResponse<RendererCapabilities>(raw, "app.renderer_capabilities");
}

export interface ConfinementCapabilities {
	os?: string;
	landlock_fs?: boolean;
	seccomp_net?: boolean;
	app_sandbox?: boolean;
	job_object?: boolean;
	rlimit_nproc?: boolean;
	rlimit_as?: boolean;
	[key: string]: unknown;
}

export interface ProcessInfo {
	pid: number;
	ppid?: number;
	uptime_ms?: number;
	executable?: string;
	rss_bytes?: number;
	[key: string]: unknown;
}

export interface ProcessExitResult {
	ok: boolean;
	code: number;
}

export interface ProcessRelaunchOptions {
	args?: string[];
}

export interface ProcessRelaunchResult {
	ok: boolean;
	executable: string;
	args: string[];
	argv: string[];
}

export interface CliArgMatch {
	value: string | boolean | string[] | null;
	occurrences: number;
}

export interface CliSubcommandMatch {
	name: string;
	matches: CliMatches;
}

export interface CliMatches {
	args: Record<string, CliArgMatch>;
	subcommand: CliSubcommandMatch | null;
}

export interface CliMatchesOptions {
	args?: string[];
}

export async function getConfinementCapabilities(): Promise<ConfinementCapabilities> {
	const raw = await invoke<unknown>("confinement.capabilities");
	return parseJsonResponse<ConfinementCapabilities>(raw, "confinement.capabilities");
}

export const confinement = {
	capabilities: getConfinementCapabilities,
} as const;

export type ConfinementClient = typeof confinement;

export async function getProcessInfo(): Promise<ProcessInfo> {
	const raw = await invoke<unknown>("process.info");
	return parseJsonResponse<ProcessInfo>(raw, "process.info");
}

export async function exitProcess(code = 0): Promise<ProcessExitResult> {
	if (typeof code !== "number" || !Number.isInteger(code)) {
		throw new VulpiError("invalid_argument", "exitProcess: code must be an integer");
	}
	const raw = await invoke<unknown>("process.exit", JSON.stringify({ code }));
	return parseJsonResponse<ProcessExitResult>(raw, "process.exit");
}

export async function relaunchProcess(
	options?: ProcessRelaunchOptions,
): Promise<ProcessRelaunchResult> {
	const args = options?.args;
	if (args !== undefined) {
		if (!Array.isArray(args) || !args.every((item) => typeof item === "string")) {
			throw new VulpiError("invalid_argument", "relaunchProcess: args must be a string array");
		}
	}
	const payload = args !== undefined ? JSON.stringify({ args }) : "{}";
	const raw = await invoke<unknown>("process.relaunch", payload);
	return parseJsonResponse<ProcessRelaunchResult>(raw, "process.relaunch");
}

export const process = {
	info: getProcessInfo,
	exit: exitProcess,
	relaunch: relaunchProcess,
} as const;

export type ProcessClient = typeof process;

export async function getCliMatches(options?: CliMatchesOptions): Promise<CliMatches> {
	const args = options?.args;
	if (args !== undefined) {
		if (!Array.isArray(args) || !args.every((item) => typeof item === "string")) {
			throw new VulpiError("invalid_argument", "getCliMatches: args must be a string array");
		}
	}
	const payload = args !== undefined ? JSON.stringify({ args }) : "";
	const raw = await invoke<unknown>("cli.matches", payload);
	return parseJsonResponse<CliMatches>(raw, "cli.matches");
}

export const cli = {
	getMatches: getCliMatches,
	matches: getCliMatches,
} as const;

export type CliClient = typeof cli;

export const app = {
	async info(): Promise<AppInfo> {
		const raw = await invoke<unknown>("app.info");
		return parseJsonResponse<AppInfo>(raw, "app.info");
	},
	capabilities: discoverCapabilities,
	hasCapability,
	rendererCapabilities: getRendererCapabilities,
	confinementCapabilities: getConfinementCapabilities,
	processInfo: getProcessInfo,
	exit: exitProcess,
	relaunch: relaunchProcess,
	cliMatches: getCliMatches,
	getCurrentWindow,
} as const;

export type AppHandle = typeof app;

/** Compatible invoker interface matching `vulpi/ipc/schema.v` generated code. */
export interface VulpiInvoker {
	invoke<T = string>(command: string, payload?: string): Promise<T>;
}

export function createInvoker(): VulpiInvoker {
	return {
		invoke<T = string>(command: string, payload?: string): Promise<T> {
			return invoke<T>(command, payload);
		},
	};
}

const FORBIDDEN_ASSET_PROTOCOLS = new Set([
	"http",
	"https",
	"file",
	"about",
	"javascript",
	"data",
	"vbscript",
	"blob",
	"ws",
	"wss",
	"ftp",
]);

function isWindowsRuntime(): boolean {
	const proc = (globalThis as unknown as { process?: { platform?: string } }).process;
	if (typeof proc?.platform === "string") {
		return proc.platform === "win32";
	}
	const nav = (globalThis as unknown as { navigator?: { platform?: string } }).navigator;
	if (typeof nav?.platform === "string") {
		return /^Win/i.test(nav.platform);
	}
	return false;
}

function isWindowsStylePath(filePath: string): boolean {
	if (/^[A-Za-z]:[\\/]/.test(filePath) || filePath.startsWith("\\\\")) {
		return true;
	}
	return !filePath.startsWith("/") && isWindowsRuntime();
}

/**
 * Converts a local filesystem path into a custom-scheme URL served by the Vulpi
 * WebView host (default `asset://localhost/...`).
 */
export function convertFileSrc(filePath: string, protocol = "asset"): string {
	if (typeof filePath !== "string" || filePath.trim().length === 0) {
		throw new VulpiError("invalid_argument", "convertFileSrc: filePath must be a non-empty string");
	}
	if (filePath.includes("\0")) {
		throw new VulpiError("invalid_argument", "convertFileSrc: filePath contains NUL byte");
	}
	const scheme = typeof protocol === "string" ? protocol.trim().toLowerCase() : "";
	if (!/^[a-z][a-z0-9+.-]*$/.test(scheme) || FORBIDDEN_ASSET_PROTOCOLS.has(scheme)) {
		throw new VulpiError("invalid_argument", `convertFileSrc: invalid protocol "${protocol}"`);
	}
	const normalized = isWindowsStylePath(filePath) ? filePath.replace(/\\/g, "/") : filePath;
	const segments = normalized.split("/").filter((seg) => seg.length > 0);
	const encodedPath = segments.map((seg) => encodeURIComponent(seg)).join("/");
	return `${scheme}://localhost/${encodedPath}`;
}

export interface RegisterAssetOptions {
	mimeType?: string;
	webviewId?: string;
	maxAgeSeconds?: number;
}

export async function registerAssetUrl(
	filePath: string,
	mimeTypeOrOptions?: string | RegisterAssetOptions,
): Promise<string> {
	if (typeof filePath !== "string" || filePath.trim().length === 0) {
		throw new VulpiError("invalid_argument", "registerAssetUrl: filePath must be a non-empty string");
	}
	const opts: RegisterAssetOptions =
		typeof mimeTypeOrOptions === "string"
			? { mimeType: mimeTypeOrOptions }
			: (mimeTypeOrOptions ?? {});
	const raw = await invoke<unknown>(
		"asset.register",
		JSON.stringify({
			path: filePath,
			...(opts.mimeType ? { mime_type: opts.mimeType } : {}),
			...(opts.webviewId ? { webview_id: opts.webviewId } : {}),
			...(opts.maxAgeSeconds !== undefined ? { max_age_seconds: opts.maxAgeSeconds } : {}),
		}),
	);
	if (typeof raw === "string") {
		if (raw.startsWith("{")) {
			const parsed = parseJsonResponse<{ url?: string }>(raw, "asset.register");
			if (typeof parsed.url === "string" && parsed.url.length > 0) {
				return parsed.url;
			}
		}
		return raw;
	}
	const parsed = parseJsonResponse<{ url?: string }>(raw, "asset.register");
	if (typeof parsed.url !== "string" || parsed.url.length === 0) {
		throw new VulpiError("invalid_response", "asset.register: missing url in response", {
			cause: raw,
		});
	}
	return parsed.url;
}

export async function revokeAssetUrl(urlOrPath: string): Promise<boolean> {
	if (typeof urlOrPath !== "string" || urlOrPath.trim().length === 0) {
		throw new VulpiError("invalid_argument", "revokeAssetUrl: urlOrPath must be a non-empty string");
	}
	const raw = await invoke<unknown>(
		"asset.revoke",
		JSON.stringify({ target: urlOrPath }),
	);
	return parseOkResponse(raw);
}

function requirePathArg(value: unknown, caller: string): string {
	if (typeof value !== "string" || value.length === 0) {
		throw new VulpiError("invalid_argument", `${caller}: path must be a non-empty string`);
	}
	if (value.includes("\n") || value.includes("\r") || value.includes("\0")) {
		throw new VulpiError("invalid_argument", `${caller}: path contains invalid characters`);
	}
	return value;
}

export const paths = {
	async resolveResource(resourcePath: string): Promise<string> {
		requirePathArg(resourcePath, "paths.resolve_resource");
		return invoke<string>("paths.resolve_resource", resourcePath);
	},
	async resourceDir(): Promise<string> {
		return invoke<string>("paths.resource_dir");
	},
	async executableDir(): Promise<string> {
		return invoke<string>("paths.executable_dir");
	},
	async appDataDir(): Promise<string> {
		return invoke<string>("paths.app_data_dir");
	},
	async appConfigDir(): Promise<string> {
		return invoke<string>("paths.app_config_dir");
	},
	async appCacheDir(): Promise<string> {
		return invoke<string>("paths.app_cache_dir");
	},
	async appLogDir(): Promise<string> {
		return invoke<string>("paths.app_log_dir");
	},
	async homeDir(): Promise<string> {
		return invoke<string>("paths.home_dir");
	},
	async tempDir(): Promise<string> {
		return invoke<string>("paths.temp_dir");
	},
} as const;

export type PathsClient = typeof paths;

export interface GrantCheckOptions {
	path: string;
	mode?: "read" | "write" | "read_write" | "dir";
	webviewId?: string;
}

export interface GrantEntry {
	id: string;
	path: string;
	mode: "read" | "write" | "read_write" | "dir" | string;
	persistent: boolean;
	webview_id?: string;
	expires_at?: number | null;
}

export async function checkGrant(
	pathOrOptions: string | GrantCheckOptions,
	mode: GrantCheckOptions["mode"] = "read",
): Promise<boolean> {
	const opts: GrantCheckOptions =
		typeof pathOrOptions === "string"
			? { path: pathOrOptions, mode }
			: pathOrOptions;
	if (!opts || typeof opts.path !== "string" || opts.path.length === 0) {
		throw new VulpiError("invalid_argument", "grant.check: path must be a non-empty string");
	}
	const raw = await invoke<unknown>(
		"grant.check",
		JSON.stringify({
			path: opts.path,
			mode: opts.mode ?? "read",
			...(opts.webviewId ? { webview_id: opts.webviewId } : {}),
		}),
	);
	if (typeof raw === "boolean") return raw;
	if (raw === "true") return true;
	if (raw === "false") return false;
	const parsed = parseJsonResponse<{ granted?: boolean }>(raw, "grant.check");
	return Boolean(parsed.granted);
}

export async function listGrants(): Promise<GrantEntry[]> {
	const raw = await invoke<unknown>("grant.list");
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError("invalid_response", "grant.list: bridge returned invalid JSON", { cause });
		}
	}
	if (Array.isArray(parsed)) {
		return parsed as GrantEntry[];
	}
	if (parsed && typeof parsed === "object" && Array.isArray((parsed as { grants?: unknown }).grants)) {
		return (parsed as { grants: GrantEntry[] }).grants;
	}
	throw new VulpiError("invalid_response", "grant.list: expected array of grants", { cause: raw });
}

export async function revokeGrant(grantIdOrPath: string): Promise<boolean> {
	if (typeof grantIdOrPath !== "string" || grantIdOrPath.length === 0) {
		throw new VulpiError("invalid_argument", "grant.revoke: grantIdOrPath must be a non-empty string");
	}
	const raw = await invoke<unknown>(
		"grant.revoke",
		JSON.stringify({ id: grantIdOrPath }),
	);
	return parseOkResponse(raw);
}

export const grants = {
	check: checkGrant,
	list: listGrants,
	revoke: revokeGrant,
} as const;

export type GrantsClient = typeof grants;

export interface ClipboardTextPayload {
	has_text: boolean;
	text: string;
}

export const clipboard = {
	async readText(): Promise<ClipboardTextPayload> {
		const raw = await invoke<unknown>("clipboard.read_text");
		return parseJsonResponse<ClipboardTextPayload>(raw, "clipboard.read_text");
	},
	async writeText(text: string): Promise<void> {
		if (typeof text !== "string") {
			throw new VulpiError("invalid_argument", "clipboard.writeText: text must be a string");
		}
		await invoke("clipboard.write_text", JSON.stringify({ text }));
	},
} as const;

export type ClipboardClient = typeof clipboard;

export interface SecureStorageValue {
	found: boolean;
	value: string;
}

export const secureStorage = {
	async get(key: string, appId = "vulpi"): Promise<SecureStorageValue> {
		if (typeof key !== "string" || key.length === 0) {
			throw new VulpiError("invalid_argument", "secureStorage.get: key must be a non-empty string");
		}
		const raw = await invoke<unknown>(
			"secure_storage.get",
			JSON.stringify({ app_id: appId, key }),
		);
		return parseJsonResponse<SecureStorageValue>(raw, "secure_storage.get");
	},
	async set(key: string, value: string, appId = "vulpi"): Promise<void> {
		if (typeof key !== "string" || key.length === 0) {
			throw new VulpiError("invalid_argument", "secureStorage.set: key must be a non-empty string");
		}
		if (typeof value !== "string") {
			throw new VulpiError("invalid_argument", "secureStorage.set: value must be a string");
		}
		await invoke("secure_storage.set", JSON.stringify({ app_id: appId, key, value }));
	},
	async delete(key: string, appId = "vulpi"): Promise<void> {
		if (typeof key !== "string" || key.length === 0) {
			throw new VulpiError("invalid_argument", "secureStorage.delete: key must be a non-empty string");
		}
		await invoke("secure_storage.delete", JSON.stringify({ app_id: appId, key }));
	},
} as const;

export type SecureStorageClient = typeof secureStorage;

export interface WindowBounds {
	x: number;
	y: number;
	width: number;
	height: number;
	has_position: boolean;
}

export interface WindowBoundsRestoreOptions {
	windowId?: number;
	x: number;
	y: number;
	width: number;
	height: number;
	hasPosition?: boolean;
}

export const windowBounds = {
	async capture(windowId = 0): Promise<WindowBounds> {
		const raw = await invoke<unknown>(
			"window_bounds.capture",
			JSON.stringify({ window_id: windowId }),
		);
		return parseJsonResponse<WindowBounds>(raw, "window_bounds.capture");
	},
	async restore(options: WindowBoundsRestoreOptions): Promise<void> {
		if (!options || typeof options !== "object") {
			throw new VulpiError("invalid_argument", "windowBounds.restore: options must be an object");
		}
		await invoke(
			"window_bounds.restore",
			JSON.stringify({
				window_id: options.windowId ?? 0,
				x: options.x,
				y: options.y,
				width: options.width,
				height: options.height,
				has_position: options.hasPosition ?? true,
			}),
		);
	},
} as const;

export type WindowBoundsClient = typeof windowBounds;

export const IPC_BIN_STREAM_PREFIX = "vulpi://ipc-bin-stream/";

export type BinaryStreamInput =
	| Uint8Array
	| ArrayBuffer
	| ReadableStream<Uint8Array>
	| AsyncIterable<Uint8Array>;

export interface BinaryStreamInvokeOptions extends BinaryInvokeOptions {
	/** Optional chunk size hint in bytes when reading or slicing streams. */
	chunkSize?: number;
	/** Optional custom fetch implementation (primarily for tests). */
	fetchImpl?: typeof fetch;
}

export interface BinaryStreamResult {
	readonly stream: ReadableStream<Uint8Array>;
	readonly mimeType: string;
	readonly headers: Record<string, string>;
	readonly totalBytes: number | null;
	cancel(reason?: unknown): Promise<void>;
	bytes(): Promise<Uint8Array>;
}

/**
 * Builds a `vulpi://ipc-bin-stream/<id>` URI for a streamed binary response.
 */
export function binaryStreamResourceUrl(id: string): string {
	if (!id || id.includes("/") || id.includes("\\") || id.includes("..")) {
		throw new VulpiError("invalid_argument", `binaryStreamResourceUrl: invalid id "${id}"`);
	}
	return `${IPC_BIN_STREAM_PREFIX}${id}`;
}

function isReadableStream(input: unknown): input is ReadableStream<Uint8Array> {
	return Boolean(
		input &&
			typeof input === "object" &&
			typeof (input as ReadableStream<Uint8Array>).getReader === "function",
	);
}

function isAsyncIterable(input: unknown): input is AsyncIterable<Uint8Array> {
	return Boolean(
		input &&
			typeof input === "object" &&
			Symbol.asyncIterator in (input as Record<PropertyKey, unknown>) &&
			typeof (input as AsyncIterable<Uint8Array>)[Symbol.asyncIterator] === "function",
	);
}

function asyncIterableToReadableStream(
	iterable: AsyncIterable<Uint8Array>,
): ReadableStream<Uint8Array> {
	const iterator = iterable[Symbol.asyncIterator]();
	return new ReadableStream<Uint8Array>({
		async pull(controller) {
			const step = await iterator.next();
			if (step.done) {
				controller.close();
				return;
			}
			controller.enqueue(
				step.value instanceof Uint8Array ? step.value : new Uint8Array(step.value),
			);
		},
		async cancel() {
			if (typeof iterator.return === "function") {
				await iterator.return();
			}
		},
	});
}

async function collectStreamToBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			if (value && value.byteLength > 0) {
				chunks.push(value);
				total += value.byteLength;
			}
		}
	} finally {
		try {
			reader.releaseLock();
		} catch {
			// Ignore lock release errors
		}
	}
	const out = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return out;
}

function bytesToReadableStream(bytes: Uint8Array, chunkSize = 65536): ReadableStream<Uint8Array> {
	const step = chunkSize > 0 ? chunkSize : 65536;
	let offset = 0;
	return new ReadableStream<Uint8Array>({
		pull(controller) {
			if (offset >= bytes.byteLength) {
				controller.close();
				return;
			}
			const end = Math.min(offset + step, bytes.byteLength);
			controller.enqueue(bytes.subarray(offset, end));
			offset = end;
		},
	});
}

function headersToRecord(headers: Headers | undefined): Record<string, string> {
	const out: Record<string, string> = {};
	if (!headers || typeof headers.forEach !== "function") {
		return out;
	}
	headers.forEach((value, key) => {
		out[key.toLowerCase()] = value;
	});
	return out;
}

function buildBinaryStreamResult(
	stream: ReadableStream<Uint8Array>,
	mimeType: string,
	headers: Record<string, string>,
	totalBytes: number | null,
	abortController?: AbortController,
): BinaryStreamResult {
	let cancelled = false;
	return {
		stream,
		mimeType,
		headers,
		totalBytes,
		async cancel(reason?: unknown): Promise<void> {
			if (cancelled) return;
			cancelled = true;
			abortController?.abort(reason);
			try {
				await stream.cancel(reason);
			} catch {
				// Stream may already be locked/closed
			}
		},
		async bytes(): Promise<Uint8Array> {
			return await collectStreamToBytes(stream);
		},
	};
}

/**
 * Invokes a streaming binary IPC command without holding the full request or
 * response payload in memory at once.
 *
 * When the `vulpi://ipc-bin` protocol transport (or a custom `fetchImpl`) is
 * available, streams request bodies (`ReadableStream` / `AsyncIterable` / bytes)
 * directly and exposes the response as a `ReadableStream<Uint8Array>`. Falls
 * back to `invokeBinary` when only a legacy whole-buffer bridge is present.
 */
export async function invokeBinaryStream(
	command: string,
	body: BinaryStreamInput,
	options?: BinaryStreamInvokeOptions,
): Promise<BinaryStreamResult> {
	if (typeof command !== "string" || command.length === 0) {
		throw new VulpiError(
			"invalid_argument",
			"invokeBinaryStream: command must be a non-empty string",
		);
	}
	const signal = options?.signal;
	if (signal?.aborted) {
		throw new VulpiError("aborted", `invokeBinaryStream("${command}"): request aborted`, {
			cause: signal.reason,
		});
	}
	const mimeType =
		typeof options?.mimeType === "string" && options.mimeType.length > 0
			? options.mimeType
			: "application/octet-stream";
	const fetchFn =
		options?.fetchImpl ?? (globalThis as unknown as { fetch?: typeof fetch }).fetch;
	const useProtocol = Boolean(options?.fetchImpl) || shouldAttemptProtocolBinary();

	if (useProtocol && typeof fetchFn === "function") {
		const headers = buildBinaryIpcHeaders(options?.args, options?.headers) ?? {};
		if (!hasHeaderCaseInsensitive(headers, "content-type")) {
			headers["Content-Type"] = mimeType;
		}
		const frameToken = resolveFrameToken();
		if (frameToken && !hasHeaderCaseInsensitive(headers, "x-vulpi-frame-token")) {
			headers["X-Vulpi-Frame-Token"] = frameToken;
		}
		headers["X-Vulpi-Stream"] = "1";

		const controller = typeof AbortController === "function" ? new AbortController() : undefined;
		let timedOut = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const onExternalAbort = () => controller?.abort(signal?.reason);
		if (controller && signal) {
			signal.addEventListener("abort", onExternalAbort, { once: true });
		}
		const timeoutMs =
			typeof options?.timeoutMs === "number" && options.timeoutMs > 0
				? options.timeoutMs
				: undefined;
		if (controller && timeoutMs !== undefined) {
			timer = setTimeout(() => {
				timedOut = true;
				controller.abort();
			}, timeoutMs);
		}

		let requestBody: BodyInit;
		let needsDuplex = false;
		if (isReadableStream(body)) {
			requestBody = body as unknown as BodyInit;
			needsDuplex = true;
		} else if (isAsyncIterable(body)) {
			requestBody = asyncIterableToReadableStream(body) as unknown as BodyInit;
			needsDuplex = true;
		} else {
			requestBody = toUint8Array(body) as unknown as BodyInit;
		}

		const url = `${IPC_BIN_PREFIX}__invoke/${encodeURIComponent(command)}`;
		try {
			const init: RequestInit & { duplex?: "half" } = {
				method: "POST",
				headers,
				body: requestBody,
				...(controller ? { signal: controller.signal } : {}),
				...(needsDuplex ? { duplex: "half" } : {}),
			};
			const res = await fetchFn(url, init);
			if (!res.ok) {
				const errText = await res.text().catch(() => "");
				const msg = errText || `invokeBinaryStream("${command}"): HTTP ${res.status}`;
				if (res.status === 413) {
					throw new VulpiError("payload_too_large", msg);
				}
				if (res.status === 403) {
					throw new VulpiError("capability_denied", msg);
				}
				if (res.status === 404) {
					throw new VulpiError("unknown_command", msg);
				}
				throw new VulpiError("invalid_response", msg);
			}
			const respHeaders = headersToRecord(res.headers);
			const respMime = respHeaders["content-type"] || "application/octet-stream";
			const clRaw = respHeaders["content-length"];
			const parsedLen = clRaw !== undefined && /^\d+$/.test(clRaw) ? Number(clRaw) : null;
			const respStream =
				res.body ??
				bytesToReadableStream(
					new Uint8Array(await res.arrayBuffer()),
					options?.chunkSize,
				);
			if (timer !== undefined) {
				clearTimeout(timer);
				timer = undefined;
			}
			return buildBinaryStreamResult(respStream, respMime, respHeaders, parsedLen, controller);
		} catch (err) {
			if (timer !== undefined) {
				clearTimeout(timer);
			}
			if (signal) {
				signal.removeEventListener("abort", onExternalAbort);
			}
			if (err instanceof VulpiError) {
				throw err;
			}
			if (timedOut) {
				throw new VulpiError(
					"timeout",
					`invokeBinaryStream("${command}"): timed out after ${timeoutMs}ms`,
				);
			}
			if (signal?.aborted) {
				throw new VulpiError("aborted", `invokeBinaryStream("${command}"): request aborted`, {
					cause: signal.reason,
				});
			}
			throw new VulpiError("invalid_response", `invokeBinaryStream("${command}"): ${String(err)}`, {
				cause: err,
			});
		}
	}

	// Fallback for bridges without streaming protocol transport.
	let fallbackBytes: Uint8Array;
	if (isReadableStream(body)) {
		fallbackBytes = await collectStreamToBytes(body);
	} else if (isAsyncIterable(body)) {
		fallbackBytes = await collectStreamToBytes(asyncIterableToReadableStream(body));
	} else {
		fallbackBytes = toUint8Array(body);
	}
	const outBytes = await invokeBinary<Uint8Array>(command, fallbackBytes, {
		...options,
		mimeType,
		responseType: "bytes",
	});
	return buildBinaryStreamResult(
		bytesToReadableStream(outBytes, options?.chunkSize),
		"application/octet-stream",
		{ "content-length": String(outBytes.byteLength) },
		outBytes.byteLength,
	);
}

/**
 * Opens a raw binary `ReadableStream<Uint8Array>` for a channel or binary
 * stream resource (`vulpi://ipc-bin-stream/<id>` or `vulpi://ipc-bin/<id>`)
 * without Base64 encoding or evaluated script injection.
 */
export async function openBinaryChannelStream(
	channelIdOrUrl: string,
	options?: {
		signal?: AbortSignal;
		headers?: Record<string, string>;
		fetchImpl?: typeof fetch;
		chunkSize?: number;
	},
): Promise<BinaryStreamResult> {
	if (typeof channelIdOrUrl !== "string" || channelIdOrUrl.trim().length === 0) {
		throw new VulpiError(
			"invalid_argument",
			"openBinaryChannelStream: channelIdOrUrl must be a non-empty string",
		);
	}
	const signal = options?.signal;
	if (signal?.aborted) {
		throw new VulpiError("aborted", "openBinaryChannelStream: request aborted", {
			cause: signal.reason,
		});
	}
	const url =
		channelIdOrUrl.startsWith(IPC_BIN_STREAM_PREFIX) ||
		channelIdOrUrl.startsWith(IPC_BIN_PREFIX) ||
		channelIdOrUrl.startsWith("http://") ||
		channelIdOrUrl.startsWith("https://")
			? channelIdOrUrl
			: binaryStreamResourceUrl(channelIdOrUrl);

	const fetchFn =
		options?.fetchImpl ?? (globalThis as unknown as { fetch?: typeof fetch }).fetch;
	if (typeof fetchFn !== "function") {
		throw new VulpiError(
			"bridge_unavailable",
			`openBinaryChannelStream: fetch is unavailable to stream "${url}"`,
		);
	}
	const headers: Record<string, string> = { ...(options?.headers ?? {}) };
	const frameToken = resolveFrameToken();
	if (frameToken && !hasHeaderCaseInsensitive(headers, "x-vulpi-frame-token")) {
		headers["X-Vulpi-Frame-Token"] = frameToken;
	}
	const controller = typeof AbortController === "function" ? new AbortController() : undefined;
	const onAbort = () => controller?.abort(signal?.reason);
	if (controller && signal) {
		signal.addEventListener("abort", onAbort, { once: true });
	}
	const res = await fetchFn(url, {
		method: "GET",
		headers,
		...(controller ? { signal: controller.signal } : {}),
	});
	if (!res.ok) {
		if (signal) {
			signal.removeEventListener("abort", onAbort);
		}
		throw new VulpiError(
			"invalid_response",
			`openBinaryChannelStream("${url}"): HTTP ${res.status}`,
		);
	}
	const respHeaders = headersToRecord(res.headers);
	const respMime = respHeaders["content-type"] || "application/octet-stream";
	const clRaw = respHeaders["content-length"];
	const parsedLen = clRaw !== undefined && /^\d+$/.test(clRaw) ? Number(clRaw) : null;
	const stream =
		res.body ??
		bytesToReadableStream(new Uint8Array(await res.arrayBuffer()), options?.chunkSize);
	return buildBinaryStreamResult(stream, respMime, respHeaders, parsedLen, controller);
}

export {
	addWebviewInitScript,
	ChildWebview,
	clearWebviewBrowsingData,
	closeChildWebview,
	createChildWebview,
	deleteWebviewCookie,
	focusChildWebview,
	getWebviewCookies,
	getWebviewCookiesForUrl,
	getWebviewZoom,
	listChildWebviews,
	navigateChildWebview,
	onDownloadFinished,
	onDownloadProgress,
	onDownloadRequested,
	onNewWindowRequested,
	respondWebviewDownload,
	respondWebviewNewWindow,
	setChildWebviewAutoResize,
	setChildWebviewBounds,
	setChildWebviewVisible,
	setWebviewBackgroundColor,
	setWebviewCookie,
	setWebviewDownloadHandler,
	setWebviewNewWindowHandler,
	setWebviewUserAgent,
	setWebviewZoom,
	webview,
	type ChildWebviewSummary,
	type CreateChildWebviewOptions,
	type DownloadFinishedEvent,
	type DownloadProgressEvent,
	type DownloadRequestedEvent,
	type DownloadResponseOptions,
	type NewWindowAction,
	type NewWindowRequestedEvent,
	type NewWindowResponseOptions,
	type WebviewAutoResize,
	type WebviewBoundsRect,
	type WebviewClient,
	type WebviewCookie,
	type WebviewTargetOptions,
} from "./webview.js";

declare global {
	interface Window {
		__vulpi__?: VulpiBridge;
		__vulpi_frame_token__?: string;
		vulpiAndroid?: VulpiAndroidBridge;
		webkit?: VulpiWebkitGlobal;
	}
}
