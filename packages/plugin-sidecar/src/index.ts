import {
	createStreamChannel,
	encodeBase64,
	invoke,
	VulpiError,
	type Channel,
	type InvokeOptions,
} from "@vulpi-apps/api";

export type SidecarEndReason =
	| "exited"
	| "timed_out"
	| "output_exceeded"
	| "cancelled"
	| "spawn_failed";

export type SidecarStreamEvent =
	| {
			kind: "stdout" | "stderr";
			run_id: string;
			command: string;
			data_b64: string;
			text: string;
			bytes: number;
	  }
	| {
			kind: "exit";
			run_id: string;
			command: string;
			exit_code: number;
			signal: number;
			end_reason?: SidecarEndReason;
			timed_out?: boolean;
			output_exceeded?: boolean;
			cancelled?: boolean;
	  }
	| {
			kind: "error";
			run_id: string;
			command: string;
			message: string;
			code: string;
			end_reason?: SidecarEndReason;
	  };

export interface SidecarRunOptions extends Omit<InvokeOptions, "args"> {
	args?: string[];
	runId?: string;
	channelId?: string;
	workingDir?: string;
	timeoutMs?: number;
	maxOutputBytes?: number;
	stream?: boolean;
	wait?: boolean;
	channel?: Channel<SidecarStreamEvent>;
	onEvent?: (event: SidecarStreamEvent) => void;
}

export interface SidecarStreamRunResult {
	run_id: string;
	runId: string;
	channel_id: string;
	channelId: string;
	command: string;
	streaming: true;
	channel: Channel<SidecarStreamEvent>;
	writeStdin(
		dataOrOptions?: string | Uint8Array | Omit<SidecarWriteStdinOptions, "runId">,
		close?: boolean,
	): Promise<SidecarWriteStdinResult>;
	cancel(): Promise<boolean>;
}

export interface SidecarSyncRunResult {
	run_id: string;
	command: string;
	exit_code: number;
	signal: number;
	end_reason?: SidecarEndReason;
	stdout_b64: string;
	stderr_b64: string;
	stdout_text: string;
	stderr_text: string;
	cancelled: boolean;
	timed_out: boolean;
	output_exceeded: boolean;
}

export interface SidecarWriteStdinOptions {
	runId?: string;
	data?: string;
	dataB64?: string;
	bytes?: Uint8Array;
	close?: boolean;
}

export interface SidecarWriteStdinResult {
	written: number;
	closed: boolean;
}

export interface SidecarListResult {
	commands: Array<Record<string, unknown>>;
	active_runs: Array<Record<string, unknown>>;
}

let sidecarCounter = 0;

function nextSidecarChannelId(name: string): string {
	sidecarCounter += 1;
	const safe = name.replace(/[^a-zA-Z0-9_-]/g, "-");
	return `sidecar-${safe}-${Date.now().toString(36)}-${sidecarCounter.toString(36)}`;
}

function parseJson<T>(raw: unknown, caller: string): T {
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as T;
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, { cause });
		}
	}
	if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
		return raw as T;
	}
	throw new VulpiError("invalid_response", `${caller}: invalid response payload`, { cause: raw });
}

export async function cancelSidecar(runId: string): Promise<boolean> {
	if (typeof runId !== "string" || runId.length === 0) {
		throw new VulpiError("invalid_argument", "sidecar.cancel: runId must be a non-empty string");
	}
	const raw = await invoke<unknown>("sidecar.cancel", JSON.stringify({ run_id: runId }));
	return raw === true || raw === "true" || raw === "ok";
}

export async function writeSidecarStdin(
	runId: string,
	dataOrOptions?: string | Uint8Array | Omit<SidecarWriteStdinOptions, "runId">,
	close = false,
): Promise<SidecarWriteStdinResult> {
	if (typeof runId !== "string" || runId.length === 0) {
		throw new VulpiError(
			"invalid_argument",
			"sidecar.write_stdin: runId must be a non-empty string",
		);
	}
	let data: string | undefined;
	let dataB64: string | undefined;
	let shouldClose = close;

	if (typeof dataOrOptions === "string") {
		data = dataOrOptions;
	} else if (dataOrOptions instanceof Uint8Array) {
		dataB64 = encodeBase64(dataOrOptions);
	} else if (dataOrOptions && typeof dataOrOptions === "object") {
		data = dataOrOptions.data;
		dataB64 = dataOrOptions.bytes
			? encodeBase64(dataOrOptions.bytes)
			: dataOrOptions.dataB64;
		if (dataOrOptions.close !== undefined) {
			shouldClose = Boolean(dataOrOptions.close);
		}
	}

	const raw = await invoke<unknown>(
		"sidecar.write_stdin",
		JSON.stringify({
			run_id: runId,
			...(data !== undefined ? { data } : {}),
			...(dataB64 !== undefined ? { data_b64: dataB64 } : {}),
			close: shouldClose,
		}),
	);
	const parsed = parseJson<Partial<SidecarWriteStdinResult>>(raw, "sidecar.write_stdin");
	return {
		written: typeof parsed.written === "number" ? parsed.written : 0,
		closed: Boolean(parsed.closed),
	};
}

export async function listSidecars(): Promise<SidecarListResult> {
	const raw = await invoke<unknown>("sidecar.list");
	const parsed = parseJson<Partial<SidecarListResult>>(raw, "sidecar.list");
	return {
		commands: Array.isArray(parsed.commands) ? parsed.commands : [],
		active_runs: Array.isArray(parsed.active_runs) ? parsed.active_runs : [],
	};
}

export async function runSidecar(
	name: string,
	options: SidecarRunOptions & { wait: true },
): Promise<SidecarSyncRunResult>;
export async function runSidecar(
	name: string,
	options: SidecarRunOptions &
		(
			| { stream: true }
			| { channel: Channel<SidecarStreamEvent> }
			| { onEvent: (event: SidecarStreamEvent) => void }
		),
): Promise<SidecarStreamRunResult>;
export async function runSidecar(
	name: string,
	options?: SidecarRunOptions,
): Promise<SidecarStreamRunResult | SidecarSyncRunResult>;
export async function runSidecar(
	name: string,
	options: SidecarRunOptions = {},
): Promise<SidecarStreamRunResult | SidecarSyncRunResult> {
	if (typeof name !== "string" || name.trim().length === 0) {
		throw new VulpiError("invalid_argument", "sidecar.run: name must be a non-empty string");
	}
	if (options.signal?.aborted) {
		throw new VulpiError("aborted", `sidecar.run("${name}"): aborted`, {
			cause: options.signal.reason,
		});
	}

	const wantsStreaming =
		!options.wait &&
		Boolean(options.stream || options.channel || options.onEvent || options.channelId);

	let channel = options.channel;
	let channelId = options.channelId ?? channel?.id;
	if (wantsStreaming && !channel) {
		channelId = channelId ?? nextSidecarChannelId(name);
		channel = createStreamChannel<SidecarStreamEvent>(channelId, {
			signal: options.signal,
			onData: options.onEvent,
		});
	}

	const raw = await invoke<unknown>(
		"sidecar.run",
		JSON.stringify({
			name,
			...(options.args ? { args: options.args } : {}),
			...(options.runId ? { run_id: options.runId } : {}),
			...(channelId ? { channel_id: channelId } : {}),
			...(options.workingDir ? { working_dir: options.workingDir } : {}),
			...(options.timeoutMs !== undefined ? { timeout_ms: options.timeoutMs } : {}),
			...(options.maxOutputBytes !== undefined ? { max_output_bytes: options.maxOutputBytes } : {}),
			...(wantsStreaming ? { stream: true } : {}),
			...(options.wait ? { wait: true } : {}),
		}),
		{
			signal: options.signal,
			timeoutMs: options.timeoutMs,
			requestId: options.requestId,
		},
	);

	if (wantsStreaming && channel) {
		const parsed = parseJson<{
			run_id?: string;
			channel_id?: string;
			command?: string;
			streaming?: boolean;
		}>(raw, "sidecar.run");
		const resolvedRunId = parsed.run_id ?? options.runId ?? "";
		const resolvedChannelId = parsed.channel_id ?? channel.id;
		if (options.signal && resolvedRunId) {
			options.signal.addEventListener(
				"abort",
				() => {
					void cancelSidecar(resolvedRunId).catch(() => false);
				},
				{ once: true },
			);
		}
		return {
			run_id: resolvedRunId,
			runId: resolvedRunId,
			channel_id: resolvedChannelId,
			channelId: resolvedChannelId,
			command: parsed.command ?? name,
			streaming: true,
			channel,
			writeStdin: (dataOrOpts, close) => writeSidecarStdin(resolvedRunId, dataOrOpts, close),
			cancel: () => cancelSidecar(resolvedRunId),
		};
	}

	return parseJson<SidecarSyncRunResult>(raw, "sidecar.run");
}

export const sidecar = {
	run: runSidecar,
	writeStdin: writeSidecarStdin,
	cancel: cancelSidecar,
	list: listSidecars,
} as const;

export type SidecarClient = typeof sidecar;
