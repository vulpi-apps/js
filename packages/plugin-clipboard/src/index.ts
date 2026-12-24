import { decodeBase64, encodeBase64, invoke, VulpiError } from "@vulpi-apps/api";

export interface ClipboardTextResult {
	has_text: boolean;
	text: string;
}

export interface ClipboardHtmlResult {
	has_html: boolean;
	html: string;
}

export interface ClipboardImageResult {
	has_image: boolean;
	width: number;
	height: number;
	png: Uint8Array;
	size: number;
}

export type ClipboardImageInput =
	| { png: Uint8Array | ArrayBuffer }
	| { rgba: Uint8Array | ArrayBuffer; width: number; height: number };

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

export async function readText(): Promise<ClipboardTextResult> {
	const raw = await invoke<unknown>("clipboard.read_text");
	return parseJsonObject<ClipboardTextResult>(raw, "clipboard.read_text");
}

export async function writeText(text: string): Promise<void> {
	if (typeof text !== "string") {
		throw new VulpiError("invalid_argument", "clipboard.write_text: text must be a string");
	}
	await invoke<unknown>("clipboard.write_text", JSON.stringify({ text }));
}

export async function readHtml(): Promise<ClipboardHtmlResult> {
	const raw = await invoke<unknown>("clipboard.read_html");
	return parseJsonObject<ClipboardHtmlResult>(raw, "clipboard.read_html");
}

export async function writeHtml(html: string, altText = ""): Promise<void> {
	if (typeof html !== "string") {
		throw new VulpiError("invalid_argument", "clipboard.write_html: html must be a string");
	}
	if (typeof altText !== "string") {
		throw new VulpiError("invalid_argument", "clipboard.write_html: altText must be a string");
	}
	await invoke<unknown>(
		"clipboard.write_html",
		JSON.stringify({ html, alt_text: altText }),
	);
}

export async function readImage(): Promise<ClipboardImageResult> {
	const raw = await invoke<unknown>("clipboard.read_image");
	const parsed = parseJsonObject<{
		has_image?: boolean;
		width?: number;
		height?: number;
		png_b64?: string;
		size?: number;
	}>(raw, "clipboard.read_image");
	const png =
		parsed.has_image && typeof parsed.png_b64 === "string" && parsed.png_b64.length > 0
			? decodeBase64(parsed.png_b64)
			: new Uint8Array(0);
	return {
		has_image: Boolean(parsed.has_image),
		width: Number(parsed.width ?? 0),
		height: Number(parsed.height ?? 0),
		png,
		size: Number(parsed.size ?? png.byteLength),
	};
}

export async function writeImage(image: ClipboardImageInput): Promise<void> {
	if (!image || typeof image !== "object") {
		throw new VulpiError("invalid_argument", "clipboard.write_image: image must be an object");
	}
	if ("png" in image) {
		const bytes = image.png instanceof Uint8Array ? image.png : new Uint8Array(image.png);
		await invoke<unknown>(
			"clipboard.write_image",
			JSON.stringify({ png_b64: encodeBase64(bytes) }),
		);
		return;
	}
	if ("rgba" in image) {
		if (!Number.isInteger(image.width) || image.width <= 0 || !Number.isInteger(image.height) || image.height <= 0) {
			throw new VulpiError(
				"invalid_argument",
				"clipboard.write_image: width and height must be positive integers",
			);
		}
		const bytes = image.rgba instanceof Uint8Array ? image.rgba : new Uint8Array(image.rgba);
		await invoke<unknown>(
			"clipboard.write_image",
			JSON.stringify({
				rgba_b64: encodeBase64(bytes),
				width: image.width,
				height: image.height,
			}),
		);
		return;
	}
	throw new VulpiError("invalid_argument", "clipboard.write_image: expected { png } or { rgba, width, height }");
}

export async function clearClipboard(): Promise<void> {
	await invoke<unknown>("clipboard.clear");
}

export const clipboard = {
	readText,
	writeText,
	readHtml,
	writeHtml,
	readImage,
	writeImage,
	clear: clearClipboard,
} as const;

export type ClipboardPluginClient = typeof clipboard;
