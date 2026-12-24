import {
	decodeJsonResponse,
	invoke,
	listen,
	VulpiError,
	type Unsubscribe,
	type VulpiHandler,
} from "@vulpi-apps/api";

export interface DeepLinkRoute {
	scheme: string;
	authority: string;
}

export interface DeepLinkCurrentPayload {
	urls: string[];
}

export interface DeepLinkSchemesPayload {
	routes: DeepLinkRoute[];
}

export async function getCurrent(): Promise<string[]> {
	const raw = await invoke<unknown>("deep_link.get_current");
	const parsed = decodeJsonResponse<DeepLinkCurrentPayload | string[]>(raw);
	if (Array.isArray(parsed)) {
		return parsed.map(String);
	}
	if (parsed && typeof parsed === "object" && Array.isArray(parsed.urls)) {
		return parsed.urls.map(String);
	}
	return [];
}

export async function getSchemes(): Promise<DeepLinkRoute[]> {
	const raw = await invoke<unknown>("deep_link.schemes");
	const parsed = decodeJsonResponse<DeepLinkSchemesPayload | DeepLinkRoute[]>(raw);
	if (Array.isArray(parsed)) {
		return parsed;
	}
	if (parsed && typeof parsed === "object" && Array.isArray(parsed.routes)) {
		return parsed.routes;
	}
	return [];
}

export function onOpenUrl(handler: VulpiHandler<string[]>): Unsubscribe {
	if (typeof handler !== "function") {
		throw new VulpiError("invalid_argument", "deep_link.onOpenUrl: handler must be a function");
	}
	return listen<unknown>("deep-link", (raw) => {
		const decoded = decodeJsonResponse<unknown>(raw);
		if (Array.isArray(decoded)) {
			handler(decoded.map(String));
			return;
		}
		if (typeof decoded === "string" && decoded.length > 0) {
			handler([decoded]);
			return;
		}
		if (decoded && typeof decoded === "object") {
			const rec = decoded as { urls?: unknown; url?: unknown };
			if (Array.isArray(rec.urls)) {
				handler(rec.urls.map(String));
				return;
			}
			if (typeof rec.url === "string" && rec.url.length > 0) {
				handler([rec.url]);
			}
		}
	});
}

export const deepLink = {
	getCurrent,
	getSchemes,
	onOpenUrl,
} as const;

export type DeepLinkClient = typeof deepLink;
