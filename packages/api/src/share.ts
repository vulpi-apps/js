import { invoke, VulpiError } from "./index.js";

export interface ShareRequest {
	title?: string;
	text?: string;
	url?: string;
	files?: string[];
}

export interface ShareResult {
	shared: boolean;
	platform: string;
}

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

function validateShareRequest(request: ShareRequest): ShareRequest {
	if (!request || typeof request !== "object" || Array.isArray(request)) {
		throw new VulpiError("invalid_argument", "share.share: request must be an object");
	}
	const title = typeof request.title === "string" ? request.title.trim() : "";
	const text = typeof request.text === "string" ? request.text.trim() : "";
	const url = typeof request.url === "string" ? request.url.trim() : "";
	const files: string[] = [];

	if (request.files !== undefined) {
		if (!Array.isArray(request.files)) {
			throw new VulpiError("invalid_argument", "share.share: files must be an array of strings");
		}
		for (const rawFile of request.files) {
			if (typeof rawFile !== "string" || rawFile.trim().length === 0) {
				throw new VulpiError("invalid_argument", "share.share: file path must not be empty");
			}
			const fp = rawFile.trim();
			if (fp.includes("\0") || fp.includes("\r") || fp.includes("\n")) {
				throw new VulpiError("invalid_argument", "share.share: file path contains invalid control characters");
			}
			const segments = fp.replace(/\\/g, "/").split("/");
			if (segments.includes("..")) {
				throw new VulpiError("invalid_argument", `share.share: path traversal denied in "${rawFile}"`);
			}
			files.push(fp);
		}
	}

	if (url.length > 0) {
		if (url.includes("\0") || url.includes("\r") || url.includes("\n")) {
			throw new VulpiError("invalid_argument", "share.share: url contains invalid control characters");
		}
		const lower = url.toLowerCase();
		if (!lower.startsWith("https://") && !lower.startsWith("http://") && !lower.startsWith("mailto:")) {
			throw new VulpiError("invalid_argument", "share.share: url must use http://, https://, or mailto: scheme");
		}
	}

	if (title.length === 0 && text.length === 0 && url.length === 0 && files.length === 0) {
		throw new VulpiError(
			"invalid_argument",
			"share.share: request must specify at least one of title, text, url, or files",
		);
	}

	return {
		...(title.length > 0 ? { title } : {}),
		...(text.length > 0 ? { text } : {}),
		...(url.length > 0 ? { url } : {}),
		...(files.length > 0 ? { files } : {}),
	};
}

export async function canShare(): Promise<boolean> {
	const raw = await invoke<unknown>("share.can_share");
	if (typeof raw === "boolean") return raw;
	if (raw === "true") return true;
	if (raw === "false") return false;
	const parsed = parseJsonObject<{ supported?: unknown }>(raw, "share.can_share");
	return Boolean(parsed.supported);
}

export async function shareContent(request: ShareRequest): Promise<ShareResult> {
	const clean = validateShareRequest(request);
	const raw = await invoke<unknown>("share.share", JSON.stringify(clean));
	const parsed = parseJsonObject<Partial<ShareResult>>(raw, "share.share");
	return {
		shared: Boolean(parsed.shared),
		platform: typeof parsed.platform === "string" ? parsed.platform : "unknown",
	};
}

export interface ShareClient {
	(request: ShareRequest): Promise<ShareResult>;
	readonly share: typeof shareContent;
	readonly canShare: typeof canShare;
}

export const share: ShareClient = Object.assign(
	(request: ShareRequest): Promise<ShareResult> => shareContent(request),
	{
		share: shareContent,
		canShare,
	} as const,
);
