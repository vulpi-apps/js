import { invoke, VulpiError, type InvokeOptions } from "@vulpi-apps/api";

export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE" | "PATCH" | "HEAD";

export interface HttpRequestOptions extends InvokeOptions {
	method?: HttpMethod;
	url: string;
	headers?: Record<string, string>;
	body?: string;
	timeoutMs?: number;
	maxBytes?: number;
}

export interface HttpResponse {
	status_code: number;
	headers: Record<string, string>;
	body: string;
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

export async function httpGet(url: string, options?: InvokeOptions): Promise<string> {
	requireUrl(url, "http.get");
	return invoke<string>("http.get", url, options);
}

export async function httpRequest(options: HttpRequestOptions): Promise<HttpResponse> {
	if (!options || typeof options !== "object") {
		throw new VulpiError("invalid_argument", "http.request: options must be an object");
	}
	const url = requireUrl(options.url, "http.request");
	const payload = JSON.stringify({
		method: options.method ?? "GET",
		url,
		...(options.headers ? { headers: options.headers } : {}),
		...(options.body !== undefined ? { body: options.body } : {}),
		...(options.timeoutMs !== undefined ? { timeout_ms: options.timeoutMs } : {}),
		...(options.maxBytes !== undefined ? { max_bytes: options.maxBytes } : {}),
	});
	const raw = await invoke<unknown>("http.request", payload, {
		signal: options.signal,
		timeoutMs: options.timeoutMs,
	});
	if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
		return raw as HttpResponse;
	}
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as HttpResponse;
		} catch (cause) {
			throw new VulpiError("invalid_response", "http.request: bridge returned invalid JSON", {
				cause,
			});
		}
	}
	throw new VulpiError("invalid_response", "http.request: bridge returned an invalid result", {
		cause: raw,
	});
}

export const http = {
	get: httpGet,
	request: httpRequest,
} as const;

export type HttpClient = typeof http;
