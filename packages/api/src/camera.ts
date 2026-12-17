import { invoke, VulpiError } from "./index.js";

export type CameraFacing = "front" | "back";

export interface CapturePhotoOptions {
	quality?: number;
	maxWidth?: number;
	max_width?: number;
	maxHeight?: number;
	max_height?: number;
	facing?: CameraFacing;
	allowEditing?: boolean;
	allow_editing?: boolean;
}

export interface PickImageOptions {
	quality?: number;
	maxWidth?: number;
	max_width?: number;
	maxHeight?: number;
	max_height?: number;
	allowMultiple?: boolean;
	allow_multiple?: boolean;
	limit?: number;
}

export interface ScanBarcodeOptions {
	formats?: string[];
	timeoutMs?: number;
	timeout_ms?: number;
	facing?: CameraFacing;
}

export interface CameraMediaAsset {
	path: string;
	mime_type: string;
	width: number;
	height: number;
	size_bytes: number;
	data_b64: string;
}

export interface CameraCaptureResult {
	cancelled: boolean;
	assets: CameraMediaAsset[];
}

export interface BarcodeResult {
	cancelled: boolean;
	value: string;
	format: string;
}

const VALID_FACING = new Set<string>(["front", "back"]);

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

function validateQuality(quality: number | undefined, caller: string): number {
	const q = quality ?? 85;
	if (typeof q !== "number" || !Number.isInteger(q) || q < 1 || q > 100) {
		throw new VulpiError("invalid_argument", `${caller}: quality must be an integer between 1 and 100`);
	}
	return q;
}

function validateDimension(val: number | undefined, name: string, caller: string): number {
	const v = val ?? 0;
	if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
		throw new VulpiError("invalid_argument", `${caller}: ${name} must be a non-negative integer`);
	}
	return v;
}

function validateFacing(facing: CameraFacing | undefined, caller: string): CameraFacing {
	const f = (facing ?? "back").trim().toLowerCase();
	if (!VALID_FACING.has(f)) {
		throw new VulpiError("invalid_argument", `${caller}: unsupported facing "${String(facing)}"`);
	}
	return f as CameraFacing;
}

function normalizeCaptureResult(raw: unknown, caller: string): CameraCaptureResult {
	const parsed = parseJsonObject<Partial<CameraCaptureResult>>(raw, caller);
	const rawAssets = Array.isArray(parsed.assets) ? parsed.assets : [];
	const assets: CameraMediaAsset[] = rawAssets.map((item) => {
		const a = (item ?? {}) as Partial<CameraMediaAsset>;
		return {
			path: typeof a.path === "string" ? a.path : "",
			mime_type: typeof a.mime_type === "string" ? a.mime_type : "",
			width: typeof a.width === "number" ? a.width : 0,
			height: typeof a.height === "number" ? a.height : 0,
			size_bytes: typeof a.size_bytes === "number" ? a.size_bytes : 0,
			data_b64: typeof a.data_b64 === "string" ? a.data_b64 : "",
		};
	});
	return {
		cancelled: Boolean(parsed.cancelled),
		assets,
	};
}

export async function cameraCapturePhoto(
	options: CapturePhotoOptions = {},
): Promise<CameraCaptureResult> {
	const payload = {
		quality: validateQuality(options.quality, "camera.capture_photo"),
		max_width: validateDimension(
			options.maxWidth ?? options.max_width,
			"maxWidth",
			"camera.capture_photo",
		),
		max_height: validateDimension(
			options.maxHeight ?? options.max_height,
			"maxHeight",
			"camera.capture_photo",
		),
		facing: validateFacing(options.facing, "camera.capture_photo"),
		allow_editing: Boolean(options.allowEditing ?? options.allow_editing ?? false),
	};
	const raw = await invoke<unknown>("camera.capture_photo", JSON.stringify(payload));
	return normalizeCaptureResult(raw, "camera.capture_photo");
}

export async function cameraPickImage(options: PickImageOptions = {}): Promise<CameraCaptureResult> {
	const limit = options.limit ?? 1;
	if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 20) {
		throw new VulpiError(
			"invalid_argument",
			"camera.pick_image: limit must be an integer between 1 and 20",
		);
	}
	const payload = {
		quality: validateQuality(options.quality, "camera.pick_image"),
		max_width: validateDimension(options.maxWidth ?? options.max_width, "maxWidth", "camera.pick_image"),
		max_height: validateDimension(
			options.maxHeight ?? options.max_height,
			"maxHeight",
			"camera.pick_image",
		),
		allow_multiple: Boolean(options.allowMultiple ?? options.allow_multiple ?? false),
		limit,
	};
	const raw = await invoke<unknown>("camera.pick_image", JSON.stringify(payload));
	return normalizeCaptureResult(raw, "camera.pick_image");
}

export async function cameraScanBarcode(options: ScanBarcodeOptions = {}): Promise<BarcodeResult> {
	const timeoutMs = options.timeoutMs ?? options.timeout_ms ?? 15000;
	if (
		typeof timeoutMs !== "number" ||
		!Number.isInteger(timeoutMs) ||
		timeoutMs < 1 ||
		timeoutMs > 120000
	) {
		throw new VulpiError(
			"invalid_argument",
			"camera.scan_barcode: timeoutMs must be an integer between 1 and 120000",
		);
	}
	const formats = options.formats ?? [];
	if (!Array.isArray(formats) || formats.some((f) => typeof f !== "string" || f.trim().length === 0)) {
		throw new VulpiError(
			"invalid_argument",
			"camera.scan_barcode: formats must be an array of non-empty strings",
		);
	}
	const payload = {
		formats: formats.map((f) => f.trim().toLowerCase()),
		timeout_ms: timeoutMs,
		facing: validateFacing(options.facing, "camera.scan_barcode"),
	};
	const raw = await invoke<unknown>("camera.scan_barcode", JSON.stringify(payload));
	const parsed = parseJsonObject<Partial<BarcodeResult>>(raw, "camera.scan_barcode");
	return {
		cancelled: Boolean(parsed.cancelled),
		value: typeof parsed.value === "string" ? parsed.value : "",
		format: typeof parsed.format === "string" ? parsed.format : "",
	};
}

export const camera = {
	capturePhoto: cameraCapturePhoto,
	pickImage: cameraPickImage,
	scanBarcode: cameraScanBarcode,
} as const;

export type CameraClient = typeof camera;
