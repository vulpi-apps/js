import { Channel, invoke, VulpiError } from "./index.js";

export interface GeolocationPositionOptions {
	enableHighAccuracy?: boolean;
	enable_high_accuracy?: boolean;
	timeoutMs?: number;
	timeout_ms?: number;
	maximumAgeMs?: number;
	maximum_age_ms?: number;
}

export interface GeolocationWatchOptions extends GeolocationPositionOptions {
	channelId?: string;
	channel_id?: string;
	minDistanceM?: number;
	min_distance_m?: number;
	signal?: AbortSignal;
	onUpdate?: (update: GeolocationWatchUpdate) => void;
	onError?: (error: unknown) => void;
}

export interface GeolocationPosition {
	latitude: number;
	longitude: number;
	accuracy: number;
	altitude: number;
	altitude_accuracy: number;
	heading: number;
	speed: number;
	timestamp_ms: number;
}

export interface GeolocationWatchUpdate {
	watch_id: string;
	position: GeolocationPosition;
	error: string;
}

export interface GeolocationWatchSubscription {
	readonly watchId: string;
	readonly channelId: string;
	readonly channel: Channel<unknown>;
	stop(): Promise<boolean>;
	[Symbol.asyncIterator](): AsyncIterator<GeolocationWatchUpdate>;
}

let watchCounter = 0;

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

function normalizePosition(raw: unknown, caller: string): GeolocationPosition {
	const obj = parseJsonObject<Partial<GeolocationPosition>>(raw, caller);
	return {
		latitude: typeof obj.latitude === "number" ? obj.latitude : 0,
		longitude: typeof obj.longitude === "number" ? obj.longitude : 0,
		accuracy: typeof obj.accuracy === "number" ? obj.accuracy : 0,
		altitude: typeof obj.altitude === "number" ? obj.altitude : 0,
		altitude_accuracy: typeof obj.altitude_accuracy === "number" ? obj.altitude_accuracy : 0,
		heading: typeof obj.heading === "number" ? obj.heading : 0,
		speed: typeof obj.speed === "number" ? obj.speed : 0,
		timestamp_ms: typeof obj.timestamp_ms === "number" ? obj.timestamp_ms : 0,
	};
}

function normalizeWatchUpdate(raw: unknown): GeolocationWatchUpdate {
	const obj = parseJsonObject<Partial<GeolocationWatchUpdate>>(raw, "geolocation.watch_position");
	return {
		watch_id: typeof obj.watch_id === "string" ? obj.watch_id : "",
		position:
			obj.position && typeof obj.position === "object"
				? normalizePosition(obj.position, "geolocation.watch_position")
				: {
						latitude: 0,
						longitude: 0,
						accuracy: 0,
						altitude: 0,
						altitude_accuracy: 0,
						heading: 0,
						speed: 0,
						timestamp_ms: 0,
					},
		error: typeof obj.error === "string" ? obj.error : "",
	};
}

function validatePositionArgs(
	opts: GeolocationPositionOptions | undefined,
	caller: string,
): { enable_high_accuracy: boolean; timeout_ms: number; maximum_age_ms: number } {
	const enableHighAccuracy = Boolean(opts?.enableHighAccuracy ?? opts?.enable_high_accuracy ?? false);
	const timeoutMs = opts?.timeoutMs ?? opts?.timeout_ms ?? 10000;
	if (typeof timeoutMs !== "number" || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000) {
		throw new VulpiError(
			"invalid_argument",
			`${caller}: timeoutMs must be an integer between 1 and 300000`,
		);
	}
	const maximumAgeMs = opts?.maximumAgeMs ?? opts?.maximum_age_ms ?? 0;
	if (typeof maximumAgeMs !== "number" || !Number.isInteger(maximumAgeMs) || maximumAgeMs < 0) {
		throw new VulpiError("invalid_argument", `${caller}: maximumAgeMs must be a non-negative integer`);
	}
	return {
		enable_high_accuracy: enableHighAccuracy,
		timeout_ms: timeoutMs,
		maximum_age_ms: maximumAgeMs,
	};
}

export async function geolocationGetCurrentPosition(
	options: GeolocationPositionOptions = {},
): Promise<GeolocationPosition> {
	const args = validatePositionArgs(options, "geolocation.get_current_position");
	const raw = await invoke<unknown>("geolocation.get_current_position", JSON.stringify(args));
	return normalizePosition(raw, "geolocation.get_current_position");
}

export async function geolocationWatchPosition(
	onUpdateOrOptions?: ((update: GeolocationWatchUpdate) => void) | GeolocationWatchOptions,
	maybeOptions?: GeolocationWatchOptions,
): Promise<GeolocationWatchSubscription> {
	const opts: GeolocationWatchOptions =
		typeof onUpdateOrOptions === "function"
			? { ...(maybeOptions ?? {}), onUpdate: onUpdateOrOptions }
			: (onUpdateOrOptions ?? {});
	const baseArgs = validatePositionArgs(opts, "geolocation.watch_position");
	const minDistanceM = opts.minDistanceM ?? opts.min_distance_m ?? 0;
	if (typeof minDistanceM !== "number" || !Number.isFinite(minDistanceM) || minDistanceM < 0) {
		throw new VulpiError(
			"invalid_argument",
			"geolocation.watch_position: minDistanceM must be a non-negative finite number",
		);
	}
	watchCounter += 1;
	const channelId =
		(opts.channelId ?? opts.channel_id ?? "").trim() ||
		`geo-watch-${Date.now().toString(36)}-${watchCounter.toString(36)}`;

	const channel = new Channel<unknown>(channelId, {
		stream: true,
		autoAck: true,
		signal: opts.signal,
		onData: opts.onUpdate
			? (raw) => {
					opts.onUpdate?.(normalizeWatchUpdate(raw));
				}
			: undefined,
		onError: opts.onError,
	});

	let watchId: string;
	try {
		const raw = await invoke<unknown>(
			"geolocation.watch_position",
			JSON.stringify({
				channel_id: channelId,
				...baseArgs,
				min_distance_m: minDistanceM,
			}),
		);
		const parsed = parseJsonObject<{ watch_id?: unknown }>(raw, "geolocation.watch_position");
		if (typeof parsed.watch_id !== "string" || parsed.watch_id.length === 0) {
			throw new VulpiError(
				"invalid_response",
				"geolocation.watch_position: missing watch_id in response",
				{ cause: raw },
			);
		}
		watchId = parsed.watch_id;
	} catch (err) {
		channel.close();
		throw err;
	}

	return {
		watchId,
		channelId,
		channel,
		async stop(): Promise<boolean> {
			try {
				return await geolocationClearWatch(watchId);
			} finally {
				channel.close();
			}
		},
		async *[Symbol.asyncIterator](): AsyncIterator<GeolocationWatchUpdate> {
			for await (const frame of channel) {
				yield normalizeWatchUpdate(frame);
			}
		},
	};
}

export async function geolocationClearWatch(watchId: string): Promise<boolean> {
	if (typeof watchId !== "string" || watchId.trim().length === 0) {
		throw new VulpiError("invalid_argument", "geolocation.clear_watch: watchId must not be empty");
	}
	const raw = await invoke<unknown>(
		"geolocation.clear_watch",
		JSON.stringify({ watch_id: watchId.trim() }),
	);
	const parsed = parseJsonObject<{ cleared?: unknown }>(raw, "geolocation.clear_watch");
	return Boolean(parsed.cleared);
}

export const geolocation = {
	getCurrentPosition: geolocationGetCurrentPosition,
	watchPosition: geolocationWatchPosition,
	clearWatch: geolocationClearWatch,
} as const;

export type GeolocationClient = typeof geolocation;
