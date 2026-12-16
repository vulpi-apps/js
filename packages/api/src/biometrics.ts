import { invoke, VulpiError } from "./index.js";

export type BiometryType =
	| "none"
	| "fingerprint"
	| "face_id"
	| "touch_id"
	| "optic_id"
	| "biometric"
	| (string & {});

export interface BiometricAvailability {
	available: boolean;
	enrolled: boolean;
	biometry_type: BiometryType;
	reason: string;
}

export interface BiometricAuthOptions {
	reason: string;
	allowDeviceCredential?: boolean;
	allow_device_credential?: boolean;
}

export interface BiometricAuthResult {
	authenticated: boolean;
	cancelled: boolean;
	error_code: string;
	message: string;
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

export async function biometricsIsAvailable(): Promise<BiometricAvailability> {
	const raw = await invoke<unknown>("biometrics.is_available");
	const parsed = parseJsonObject<Partial<BiometricAvailability>>(raw, "biometrics.is_available");
	return {
		available: Boolean(parsed.available),
		enrolled: Boolean(parsed.enrolled),
		biometry_type: typeof parsed.biometry_type === "string" ? parsed.biometry_type : "none",
		reason: typeof parsed.reason === "string" ? parsed.reason : "",
	};
}

export async function biometricsAuthenticate(
	optionsOrReason: BiometricAuthOptions | string,
): Promise<BiometricAuthResult> {
	const opts: BiometricAuthOptions =
		typeof optionsOrReason === "string" ? { reason: optionsOrReason } : optionsOrReason;
	if (!opts || typeof opts.reason !== "string") {
		throw new VulpiError("invalid_argument", "biometrics.authenticate: reason must be a string");
	}
	const reason = opts.reason.trim();
	if (reason.length === 0) {
		throw new VulpiError("invalid_argument", "biometrics.authenticate: reason must not be empty");
	}
	if (reason.length > 256 || reason.includes("\0") || reason.includes("\r") || reason.includes("\n")) {
		throw new VulpiError(
			"invalid_argument",
			"biometrics.authenticate: reason contains invalid characters or exceeds 256 bytes",
		);
	}
	const allowDeviceCredential = Boolean(opts.allowDeviceCredential ?? opts.allow_device_credential ?? false);
	const raw = await invoke<unknown>(
		"biometrics.authenticate",
		JSON.stringify({
			reason,
			allow_device_credential: allowDeviceCredential,
		}),
	);
	const parsed = parseJsonObject<Partial<BiometricAuthResult>>(raw, "biometrics.authenticate");
	return {
		authenticated: Boolean(parsed.authenticated),
		cancelled: Boolean(parsed.cancelled),
		error_code: typeof parsed.error_code === "string" ? parsed.error_code : "",
		message: typeof parsed.message === "string" ? parsed.message : "",
	};
}

export const biometrics = {
	isAvailable: biometricsIsAvailable,
	authenticate: biometricsAuthenticate,
} as const;

export type BiometricsClient = typeof biometrics;
