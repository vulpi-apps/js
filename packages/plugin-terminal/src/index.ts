import {
	Channel,
	decodeBase64,
	encodeBase64,
	invoke,
	listen,
	VulpiError,
	type Unsubscribe,
} from "@vulpi-apps/api";

declare global {
	interface SymbolConstructor {
		readonly dispose: unique symbol;
		readonly asyncDispose: unique symbol;
	}
}

const DISPOSE_SYMBOL: typeof Symbol.dispose = (
	typeof Symbol.dispose === "symbol" ? Symbol.dispose : Symbol.for("Symbol.dispose")
) as typeof Symbol.dispose;

const ASYNC_DISPOSE_SYMBOL: typeof Symbol.asyncDispose = (
	typeof Symbol.asyncDispose === "symbol"
		? Symbol.asyncDispose
		: Symbol.for("Symbol.asyncDispose")
) as typeof Symbol.asyncDispose;

export type TerminalColorKind = "default" | "palette" | "rgb" | (string & {});

export interface TerminalColor {
	kind: TerminalColorKind;
	index: number;
	r: number;
	g: number;
	b: number;
}

export interface TerminalCell {
	ch: string;
	width: number;
	fg: TerminalColor;
	bg: TerminalColor;
	bold: boolean;
	faint: boolean;
	italic: boolean;
	underline: number;
	blink: boolean;
	inverse: boolean;
	invisible: boolean;
	strikethrough: boolean;
	overline: boolean;
}

export interface TerminalSnapshot {
	session_id: string;
	cols: number;
	rows: number;
	cursor_row: number;
	cursor_col: number;
	cursor_visible: boolean;
	title: string;
	cwd: string;
	alt_screen: boolean;
	bracketed_paste: boolean;
	app_cursor_keys: boolean;
	scrollback_len: number;
	dirty_rows: number[];
	lines: string[];
	scrollback_lines: string[];
	cells: TerminalCell[][];
}

export type TerminalBackend = "libwitty-vt" | "builtin-v" | (string & {});

export interface TerminalEngineInfo {
	backend: TerminalBackend;
	abi_version: string;
	witty_vt_available: boolean;
	library_path: string;
	capabilities: string[];
	max_cols: number;
	max_rows: number;
	max_scrollback: number;
}

export interface TerminalSessionInfo {
	session_id: string;
	channel_id: string;
	window: string;
	command: string;
	cwd: string;
	pid: number;
	cols: number;
	rows: number;
	running: boolean;
	exited: boolean;
	exit_code: number;
	signal: number;
	title: string;
	backend: TerminalBackend;
	created_at_ms: number;
	dropped_chunks: number;
}

export interface TerminalSpawnOptions {
	sessionId?: string;
	channelId?: string;
	command?: string;
	args?: string[];
	cwd?: string;
	env?: Record<string, string>;
	cols?: number;
	rows?: number;
	maxScrollback?: number;
	term?: string;
	channel?: Channel<unknown>;
	onOutput?: (event: TerminalOutputEvent) => void;
	onTitle?: (event: TerminalTitleEvent) => void;
	onExit?: (event: TerminalExitEvent) => void;
}

export interface TerminalWriteOptions {
	data?: string;
	bytes?: Uint8Array | ArrayBuffer;
	dataB64?: string;
}

export interface TerminalWriteResult {
	session_id: string;
	written: number;
}

export interface TerminalResizeResult {
	session_id: string;
	cols: number;
	rows: number;
	ok: boolean;
}

export interface TerminalSnapshotOptions {
	includeCells?: boolean;
	scrollbackOffset?: number;
	scrollbackLimit?: number;
	clearDirty?: boolean;
}

export type TerminalSignal =
	| "SIGTERM"
	| "SIGINT"
	| "SIGKILL"
	| "SIGHUP"
	| "SIGQUIT"
	| "SIGSTOP"
	| "SIGCONT"
	| (string & {});

export interface TerminalKillOptions {
	signal?: TerminalSignal;
	close?: boolean;
}

export interface TerminalKillResult {
	session_id: string;
	killed: boolean;
	closed: boolean;
}

export interface TerminalOutputEvent {
	kind: "output";
	session_id: string;
	data_b64: string;
	data: Uint8Array;
	text: string;
	bytes: number;
	seq: number;
	dropped_chunks: number;
}

export interface TerminalTitleEvent {
	kind: "title";
	session_id: string;
	title: string;
}

export interface TerminalExitEvent {
	kind: "exit";
	session_id: string;
	exit_code: number;
	signal: number;
}

export type TerminalStreamEvent = TerminalOutputEvent | TerminalTitleEvent | TerminalExitEvent;
export type TerminalEventListener = (event: TerminalStreamEvent) => void;

function parseJsonValue<T>(raw: unknown, caller: string): T {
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
	throw new VulpiError("invalid_response", `${caller}: unexpected response payload`, { cause: raw });
}

function normalizeOutputEvent(raw: unknown): TerminalOutputEvent {
	const obj = parseJsonValue<Record<string, unknown>>(raw, "terminal:output");
	const dataB64 = typeof obj.data_b64 === "string" ? obj.data_b64 : "";
	const bytes = dataB64.length > 0 ? decodeBase64(dataB64) : new Uint8Array(0);
	return {
		kind: "output",
		session_id: String(obj.session_id ?? ""),
		data_b64: dataB64,
		data: bytes,
		text: typeof obj.text === "string" ? obj.text : "",
		bytes: typeof obj.bytes === "number" ? obj.bytes : bytes.length,
		seq: typeof obj.seq === "number" ? obj.seq : 0,
		dropped_chunks: typeof obj.dropped_chunks === "number" ? obj.dropped_chunks : 0,
	};
}

function normalizeTitleEvent(raw: unknown): TerminalTitleEvent {
	const obj = parseJsonValue<Record<string, unknown>>(raw, "terminal:title");
	return {
		kind: "title",
		session_id: String(obj.session_id ?? ""),
		title: String(obj.title ?? ""),
	};
}

function normalizeExitEvent(raw: unknown): TerminalExitEvent {
	const obj = parseJsonValue<Record<string, unknown>>(raw, "terminal:exit");
	return {
		kind: "exit",
		session_id: String(obj.session_id ?? ""),
		exit_code: typeof obj.exit_code === "number" ? obj.exit_code : 0,
		signal: typeof obj.signal === "number" ? obj.signal : 0,
	};
}

function normalizeStreamEvent(raw: unknown): TerminalStreamEvent | null {
	const obj = parseJsonValue<Record<string, unknown>>(raw, "terminal.event");
	const kind = String(obj.kind ?? "");
	if (kind === "output") return normalizeOutputEvent(obj);
	if (kind === "title") return normalizeTitleEvent(obj);
	if (kind === "exit") return normalizeExitEvent(obj);
	return null;
}

function assertSessionId(sessionId: string, caller: string): void {
	if (typeof sessionId !== "string" || sessionId.trim().length === 0) {
		throw new VulpiError("invalid_argument", `${caller}: sessionId must be a non-empty string`);
	}
}

export async function writeTerminal(
	sessionId: string,
	dataOrOptions: string | Uint8Array | ArrayBuffer | TerminalWriteOptions,
): Promise<TerminalWriteResult> {
	assertSessionId(sessionId, "terminal.write");
	let data: string | undefined;
	let dataB64: string | undefined;

	if (typeof dataOrOptions === "string") {
		data = dataOrOptions;
	} else if (dataOrOptions instanceof Uint8Array) {
		dataB64 = encodeBase64(dataOrOptions);
	} else if (dataOrOptions instanceof ArrayBuffer) {
		dataB64 = encodeBase64(new Uint8Array(dataOrOptions));
	} else if (dataOrOptions && typeof dataOrOptions === "object") {
		data = dataOrOptions.data;
		if (dataOrOptions.bytes instanceof Uint8Array) {
			dataB64 = encodeBase64(dataOrOptions.bytes);
		} else if (dataOrOptions.bytes instanceof ArrayBuffer) {
			dataB64 = encodeBase64(new Uint8Array(dataOrOptions.bytes));
		} else if (typeof dataOrOptions.dataB64 === "string") {
			dataB64 = dataOrOptions.dataB64;
		}
	} else {
		throw new VulpiError("invalid_argument", "terminal.write: data payload is required");
	}

	const raw = await invoke<unknown>(
		"terminal.write",
		JSON.stringify({
			session_id: sessionId,
			...(data !== undefined ? { data } : {}),
			...(dataB64 !== undefined ? { data_b64: dataB64 } : {}),
		}),
	);
	const parsed = parseJsonValue<Partial<TerminalWriteResult>>(raw, "terminal.write");
	return {
		session_id: String(parsed.session_id ?? sessionId),
		written: typeof parsed.written === "number" ? parsed.written : 0,
	};
}

export async function resizeTerminal(
	sessionId: string,
	cols: number,
	rows: number,
): Promise<TerminalResizeResult> {
	assertSessionId(sessionId, "terminal.resize");
	if (!Number.isInteger(cols) || cols < 2 || cols > 512) {
		throw new VulpiError("invalid_argument", "terminal.resize: cols must be an integer in [2, 512]");
	}
	if (!Number.isInteger(rows) || rows < 1 || rows > 256) {
		throw new VulpiError("invalid_argument", "terminal.resize: rows must be an integer in [1, 256]");
	}
	const raw = await invoke<unknown>(
		"terminal.resize",
		JSON.stringify({ session_id: sessionId, cols, rows }),
	);
	const parsed = parseJsonValue<Partial<TerminalResizeResult>>(raw, "terminal.resize");
	return {
		session_id: String(parsed.session_id ?? sessionId),
		cols: typeof parsed.cols === "number" ? parsed.cols : cols,
		rows: typeof parsed.rows === "number" ? parsed.rows : rows,
		ok: Boolean(parsed.ok ?? true),
	};
}

export async function getTerminalSnapshot(
	sessionId: string,
	options: TerminalSnapshotOptions = {},
): Promise<TerminalSnapshot> {
	assertSessionId(sessionId, "terminal.snapshot");
	const raw = await invoke<unknown>(
		"terminal.snapshot",
		JSON.stringify({
			session_id: sessionId,
			...(options.includeCells !== undefined ? { include_cells: options.includeCells } : {}),
			...(options.scrollbackOffset !== undefined
				? { scrollback_offset: options.scrollbackOffset }
				: {}),
			...(options.scrollbackLimit !== undefined
				? { scrollback_limit: options.scrollbackLimit }
				: {}),
			...(options.clearDirty !== undefined ? { clear_dirty: options.clearDirty } : {}),
		}),
	);
	return parseJsonValue<TerminalSnapshot>(raw, "terminal.snapshot");
}

export async function killTerminal(
	sessionId: string,
	options: TerminalKillOptions = {},
): Promise<TerminalKillResult> {
	assertSessionId(sessionId, "terminal.kill");
	const close = options.close ?? true;
	const raw = await invoke<unknown>(
		"terminal.kill",
		JSON.stringify({
			session_id: sessionId,
			...(options.signal !== undefined ? { signal: options.signal } : {}),
			close,
		}),
	);
	const parsed = parseJsonValue<Partial<TerminalKillResult>>(raw, "terminal.kill");
	return {
		session_id: String(parsed.session_id ?? sessionId),
		killed: Boolean(parsed.killed ?? true),
		closed: Boolean(parsed.closed ?? close),
	};
}

export async function listTerminals(): Promise<TerminalSessionInfo[]> {
	const raw = await invoke<unknown>("terminal.list");
	const parsed = parseJsonValue<unknown>(raw, "terminal.list");
	if (!Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "terminal.list: expected JSON array", { cause: raw });
	}
	return parsed as TerminalSessionInfo[];
}

export async function getTerminalEngineInfo(): Promise<TerminalEngineInfo> {
	const raw = await invoke<unknown>("terminal.engine_info");
	return parseJsonValue<TerminalEngineInfo>(raw, "terminal.engine_info");
}

export function onTerminalOutput(
	handler: (event: TerminalOutputEvent) => void,
	sessionId?: string,
): Unsubscribe {
	return listen<unknown>("terminal:output", (raw) => {
		const ev = normalizeOutputEvent(raw);
		if (!sessionId || ev.session_id === sessionId) {
			handler(ev);
		}
	});
}

export function onTerminalTitle(
	handler: (event: TerminalTitleEvent) => void,
	sessionId?: string,
): Unsubscribe {
	return listen<unknown>("terminal:title", (raw) => {
		const ev = normalizeTitleEvent(raw);
		if (!sessionId || ev.session_id === sessionId) {
			handler(ev);
		}
	});
}

export function onTerminalExit(
	handler: (event: TerminalExitEvent) => void,
	sessionId?: string,
): Unsubscribe {
	return listen<unknown>("terminal:exit", (raw) => {
		const ev = normalizeExitEvent(raw);
		if (!sessionId || ev.session_id === sessionId) {
			handler(ev);
		}
	});
}

export class TerminalSession {
	public readonly sessionId: string;
	public readonly channelId: string;
	public readonly pid: number;
	public readonly command: string;
	public readonly cwd: string;
	public readonly backend: TerminalBackend;
	public cols: number;
	public rows: number;
	private readonly channel: Channel<unknown>;
	private readonly outputListeners = new Set<(ev: TerminalOutputEvent) => void>();
	private readonly titleListeners = new Set<(ev: TerminalTitleEvent) => void>();
	private readonly exitListeners = new Set<(ev: TerminalExitEvent) => void>();
	private readonly anyListeners = new Set<TerminalEventListener>();
	private exitEmitted = false;
	private closed = false;

	public constructor(info: TerminalSessionInfo, channel: Channel<unknown>) {
		this.sessionId = info.session_id;
		this.channelId = info.channel_id || channel.id;
		this.pid = info.pid;
		this.command = info.command;
		this.cwd = info.cwd;
		this.backend = info.backend;
		this.cols = info.cols;
		this.rows = info.rows;
		this.channel = channel;

		const dispatch = (raw: unknown) => {
			const ev = normalizeStreamEvent(raw);
			if (!ev) return;
			if (ev.kind === "exit") {
				if (this.exitEmitted) return;
				this.exitEmitted = true;
			}
			for (const cb of this.anyListeners) cb(ev);
			if (ev.kind === "output") {
				for (const cb of this.outputListeners) cb(ev);
			} else if (ev.kind === "title") {
				for (const cb of this.titleListeners) cb(ev);
			} else if (ev.kind === "exit") {
				for (const cb of this.exitListeners) cb(ev);
			}
		};

		this.channel.onmessage = dispatch;
		this.channel.onend = (raw) => {
			if (raw !== undefined) {
				dispatch(raw);
			}
		};
	}

	public get isClosed(): boolean {
		return this.closed;
	}

	public addListener(cb: TerminalEventListener): Unsubscribe {
		this.anyListeners.add(cb);
		return () => {
			this.anyListeners.delete(cb);
		};
	}

	public onOutput(cb: (ev: TerminalOutputEvent) => void): Unsubscribe {
		this.outputListeners.add(cb);
		return () => {
			this.outputListeners.delete(cb);
		};
	}

	public onTitle(cb: (ev: TerminalTitleEvent) => void): Unsubscribe {
		this.titleListeners.add(cb);
		return () => {
			this.titleListeners.delete(cb);
		};
	}

	public onExit(cb: (ev: TerminalExitEvent) => void): Unsubscribe {
		this.exitListeners.add(cb);
		return () => {
			this.exitListeners.delete(cb);
		};
	}

	public async write(
		data: string | Uint8Array | ArrayBuffer | TerminalWriteOptions,
	): Promise<TerminalWriteResult> {
		return writeTerminal(this.sessionId, data);
	}

	public async resize(cols: number, rows: number): Promise<TerminalResizeResult> {
		const res = await resizeTerminal(this.sessionId, cols, rows);
		this.cols = res.cols;
		this.rows = res.rows;
		return res;
	}

	public async snapshot(options: TerminalSnapshotOptions = {}): Promise<TerminalSnapshot> {
		return getTerminalSnapshot(this.sessionId, options);
	}

	public async signal(signal: TerminalSignal): Promise<TerminalKillResult> {
		return killTerminal(this.sessionId, { signal, close: false });
	}

	public async kill(options: TerminalKillOptions = {}): Promise<TerminalKillResult> {
		const res = await killTerminal(this.sessionId, options);
		if (res.closed) {
			this.closed = true;
			this.channel.close();
		}
		return res;
	}

	public async close(): Promise<void> {
		if (this.closed) {
			return;
		}
		this.closed = true;
		this.outputListeners.clear();
		this.titleListeners.clear();
		this.exitListeners.clear();
		this.anyListeners.clear();
		try {
			await killTerminal(this.sessionId, { signal: "SIGTERM", close: true });
		} finally {
			this.channel.close();
		}
	}

	public [DISPOSE_SYMBOL](): void {
		void this.close().catch(() => {});
	}

	public async [ASYNC_DISPOSE_SYMBOL](): Promise<void> {
		await this.close();
	}
}

let terminalChannelSeq = 0;
function nextTerminalChannelId(): string {
	terminalChannelSeq += 1;
	return `term-${Date.now().toString(36)}-${terminalChannelSeq.toString(36)}`;
}

export async function spawnTerminal(
	options: TerminalSpawnOptions = {},
): Promise<TerminalSession> {
	const channel =
		options.channel ??
		new Channel<unknown>(options.channelId ?? nextTerminalChannelId(), { stream: true });

	const raw = await invoke<unknown>(
		"terminal.spawn",
		JSON.stringify({
			...(options.sessionId !== undefined ? { session_id: options.sessionId } : {}),
			channel_id: channel.id,
			...(options.command !== undefined ? { command: options.command } : {}),
			...(options.args !== undefined ? { args: options.args } : {}),
			...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
			...(options.env !== undefined ? { env: options.env } : {}),
			...(options.cols !== undefined ? { cols: options.cols } : {}),
			...(options.rows !== undefined ? { rows: options.rows } : {}),
			...(options.maxScrollback !== undefined ? { max_scrollback: options.maxScrollback } : {}),
			...(options.term !== undefined ? { term: options.term } : {}),
		}),
	);
	const info = parseJsonValue<TerminalSessionInfo>(raw, "terminal.spawn");
	const session = new TerminalSession(info, channel);
	if (options.onOutput) session.onOutput(options.onOutput);
	if (options.onTitle) session.onTitle(options.onTitle);
	if (options.onExit) session.onExit(options.onExit);
	return session;
}

export const terminal = {
	spawn: spawnTerminal,
	write: writeTerminal,
	resize: resizeTerminal,
	snapshot: getTerminalSnapshot,
	kill: killTerminal,
	list: listTerminals,
	engineInfo: getTerminalEngineInfo,
	onOutput: onTerminalOutput,
	onTitle: onTerminalTitle,
	onExit: onTerminalExit,
} as const;

export type TerminalClient = typeof terminal;
