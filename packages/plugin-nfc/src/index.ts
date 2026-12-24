import { invoke, VulpiError } from "@vulpi-apps/api";

export type NfcAvailabilityStatus = "available" | "disabled" | "unavailable" | string;
export type NfcScanKind = "ndef" | "iso_dep";

export interface NfcAvailability {
	available: boolean;
	enabled: boolean;
	status: NfcAvailabilityStatus;
	supports_read: boolean;
	supports_write: boolean;
	reason: string;
}

export interface NdefRecord {
	tnf?: number;
	record_type?: string;
	recordType?: string;
	id?: string;
	payload_b64?: string;
	payloadB64?: string;
	text?: string;
	language?: string;
	uri?: string;
	mime_type?: string;
	mimeType?: string;
}

export interface NfcScanOptions {
	timeoutMs?: number;
	timeout_ms?: number;
	alertMessage?: string;
	alert_message?: string;
	keepSessionOpen?: boolean;
	keep_session_open?: boolean;
	kind?: NfcScanKind;
}

export interface NfcTag {
	id: string;
	tech_list: string[];
	writable: boolean;
	max_size: number;
	records: NdefRecord[];
}

export interface NfcWriteOptions {
	records: NdefRecord[];
	timeoutMs?: number;
	timeout_ms?: number;
	alertMessage?: string;
	alert_message?: string;
	makeReadOnly?: boolean;
	make_read_only?: boolean;
}

export interface NfcWriteResult {
	written: boolean;
	bytes_written: number;
	tag_id: string;
}

function parseJson<T>(raw: unknown, caller: string): T {
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as T;
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, { cause });
		}
	}
	if (raw !== null && typeof raw === "object") {
		return raw as T;
	}
	throw new VulpiError("invalid_response", `${caller}: invalid response payload`, { cause: raw });
}

export function textRecord(text: string, language = "en"): NdefRecord {
	if (typeof text !== "string" || text.includes("\0")) {
		throw new VulpiError("invalid_argument", "nfc.textRecord: text must be a NUL-free string");
	}
	return {
		tnf: 1,
		record_type: "T",
		text,
		language,
	};
}

export function uriRecord(uri: string): NdefRecord {
	if (typeof uri !== "string" || uri.trim().length === 0 || uri.includes("\0")) {
		throw new VulpiError("invalid_argument", "nfc.uriRecord: uri must be a non-empty NUL-free string");
	}
	return {
		tnf: 1,
		record_type: "U",
		uri,
	};
}

export function mimeRecord(mimeType: string, payloadBase64: string): NdefRecord {
	if (typeof mimeType !== "string" || mimeType.trim().length === 0) {
		throw new VulpiError("invalid_argument", "nfc.mimeRecord: mimeType must be non-empty");
	}
	return {
		tnf: 2,
		record_type: mimeType,
		mime_type: mimeType,
		payload_b64: payloadBase64,
	};
}

export async function isAvailable(): Promise<NfcAvailability> {
	const raw = await invoke<unknown>("nfc.is_available", "");
	const parsed = parseJson<Partial<NfcAvailability>>(raw, "nfc.is_available");
	return {
		available: Boolean(parsed.available),
		enabled: Boolean(parsed.enabled),
		status: typeof parsed.status === "string" ? parsed.status : "unavailable",
		supports_read: Boolean(parsed.supports_read),
		supports_write: Boolean(parsed.supports_write),
		reason: typeof parsed.reason === "string" ? parsed.reason : "",
	};
}

export async function scan(options: NfcScanOptions = {}): Promise<NfcTag> {
	const timeoutMs = options.timeout_ms ?? options.timeoutMs;
	const alertMessage = options.alert_message ?? options.alertMessage;
	const keepSessionOpen = options.keep_session_open ?? options.keepSessionOpen;
	const payload: Record<string, unknown> = {};
	if (timeoutMs !== undefined) payload.timeout_ms = timeoutMs;
	if (alertMessage !== undefined) payload.alert_message = alertMessage;
	if (keepSessionOpen !== undefined) payload.keep_session_open = keepSessionOpen;
	if (options.kind !== undefined) payload.kind = options.kind;
	const raw = await invoke<unknown>("nfc.scan", JSON.stringify(payload));
	const parsed = parseJson<Partial<NfcTag>>(raw, "nfc.scan");
	return {
		id: typeof parsed.id === "string" ? parsed.id : "",
		tech_list: Array.isArray(parsed.tech_list) ? parsed.tech_list : [],
		writable: Boolean(parsed.writable),
		max_size: typeof parsed.max_size === "number" ? parsed.max_size : 0,
		records: Array.isArray(parsed.records) ? parsed.records : [],
	};
}

export async function write(options: NfcWriteOptions): Promise<NfcWriteResult> {
	if (!options || !Array.isArray(options.records) || options.records.length === 0) {
		throw new VulpiError("invalid_argument", "nfc.write: records must be a non-empty array");
	}
	const timeoutMs = options.timeout_ms ?? options.timeoutMs;
	const alertMessage = options.alert_message ?? options.alertMessage;
	const makeReadOnly = options.make_read_only ?? options.makeReadOnly;
	const payload: Record<string, unknown> = {
		records: options.records.map((rec) => ({
			...(rec.tnf !== undefined ? { tnf: rec.tnf } : {}),
			...(rec.record_type ?? rec.recordType ? { record_type: rec.record_type ?? rec.recordType } : {}),
			...(rec.id !== undefined ? { id: rec.id } : {}),
			...(rec.payload_b64 ?? rec.payloadB64 ? { payload_b64: rec.payload_b64 ?? rec.payloadB64 } : {}),
			...(rec.text !== undefined ? { text: rec.text } : {}),
			...(rec.language !== undefined ? { language: rec.language } : {}),
			...(rec.uri !== undefined ? { uri: rec.uri } : {}),
			...(rec.mime_type ?? rec.mimeType ? { mime_type: rec.mime_type ?? rec.mimeType } : {}),
		})),
	};
	if (timeoutMs !== undefined) payload.timeout_ms = timeoutMs;
	if (alertMessage !== undefined) payload.alert_message = alertMessage;
	if (makeReadOnly !== undefined) payload.make_read_only = makeReadOnly;
	const raw = await invoke<unknown>("nfc.write", JSON.stringify(payload));
	const parsed = parseJson<Partial<NfcWriteResult>>(raw, "nfc.write");
	return {
		written: Boolean(parsed.written),
		bytes_written: typeof parsed.bytes_written === "number" ? parsed.bytes_written : 0,
		tag_id: typeof parsed.tag_id === "string" ? parsed.tag_id : "",
	};
}

export async function cancel(): Promise<boolean> {
	const raw = await invoke<unknown>("nfc.cancel", "");
	const parsed = parseJson<{ cancelled?: boolean }>(raw, "nfc.cancel");
	return Boolean(parsed.cancelled);
}

export const nfc = {
	isAvailable,
	scan,
	write,
	cancel,
	textRecord,
	uriRecord,
	mimeRecord,
} as const;

export type NfcClient = typeof nfc;
