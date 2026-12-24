import {
	Channel,
	decodeBase64,
	encodeBase64,
	getBridge,
	invoke,
	invokeBinary,
	IPC_BIN_PREFIX,
	readResponseBytes,
	VulpiError,
} from "@vulpi-apps/api";

export type BaseDirectory =
	| "App"
	| "AppData"
	| "AppConfig"
	| "AppCache"
	| "AppLog"
	| "Cache"
	| "Config"
	| "Data"
	| "Resource"
	| "Home"
	| "Temp"
	| (string & {});

export interface PickedTargetRef {
	token: string;
}

export type PathOrToken = string | PickedTargetRef;

export interface FsRootOptions {
	root?: BaseDirectory;
	/** Optional one-time exact picked-target token issued by `dialog.open` / `dialog.save` (`SEC-6`). */
	token?: string;
}

export type ReadFileOptions = FsRootOptions;
export type WriteFileOptions = FsRootOptions;
export type FsTokenOnlyOptions = Omit<FsRootOptions, "root" | "token">;

export interface FsCopyOptions extends FsRootOptions {
	dstRoot?: BaseDirectory;
}

export interface FsTreeOptions extends FsRootOptions {
	depth?: number;
	maxEntries?: number;
}

export interface FsExportOptions extends FsRootOptions {
	overwrite?: boolean;
	dstToken?: string;
}

export interface FsBytesOptions extends FsRootOptions {
	/** Prefer raw binary IPC channel (`invokeBinary` / `vulpi://ipc-bin/`) when available. */
	binary?: boolean;
	/** Custom fetch implementation for resolving `vulpi://ipc-bin/` URLs in tests/hosts. */
	fetchImpl?: typeof fetch;
}

export interface FileStat {
	size: number;
	is_dir: boolean;
	is_file: boolean;
	is_link: boolean;
	modified_at: number;
	mode: number;
}

export interface FileTreeNode {
	path: string;
	name: string;
	is_dir: boolean;
	size: number;
	modified_ms: number;
}

function requirePath(path: unknown, caller: string, allowEmpty = false): string {
	if (typeof path !== "string" || (!allowEmpty && path.length === 0)) {
		throw new VulpiError(
			"invalid_argument",
			`${caller}: path must be a ${allowEmpty ? "" : "non-empty "}string`,
		);
	}
	if (path.includes("\n") || path.includes("\r") || path.includes("\0")) {
		throw new VulpiError(
			"invalid_argument",
			`${caller}: path must fit on the first payload line and contain no newline`,
		);
	}
	return path;
}

function requireToken(token: unknown, caller: string): string {
	if (typeof token !== "string" || token.length === 0) {
		throw new VulpiError("invalid_argument", `${caller}: token must be a non-empty string`);
	}
	if (token.includes("\n") || token.includes("\r") || token.includes("\0")) {
		throw new VulpiError("invalid_argument", `${caller}: token contains invalid characters`);
	}
	return token;
}

function resolvePathOrToken(
	pathOrToken: PathOrToken,
	options: FsRootOptions | undefined,
	caller: string,
): { path?: string; token?: string } {
	if (pathOrToken !== null && typeof pathOrToken === "object") {
		if (options?.root !== undefined) {
			throw new VulpiError(
				"invalid_argument",
				`${caller}: exact picked target token cannot be combined with root`,
			);
		}
		const tokenVal = (pathOrToken as Partial<PickedTargetRef>).token;
		return { token: requireToken(tokenVal, caller) };
	}
	if (options?.token !== undefined) {
		if (options?.root !== undefined) {
			throw new VulpiError(
				"invalid_argument",
				`${caller}: exact picked target token cannot be combined with root`,
			);
		}
		const token = requireToken(options.token, caller);
		if (typeof pathOrToken === "string" && pathOrToken.length === 0) {
			return { token };
		}
		return { path: requirePath(pathOrToken, caller), token };
	}
	return { path: requirePath(pathOrToken, caller) };
}

function parseJsonValue<T>(raw: unknown, caller: string): T {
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
	throw new VulpiError("invalid_response", `${caller}: bridge returned an invalid result`, {
		cause: raw,
	});
}

export async function fsRead(
	pathOrToken: PathOrToken,
	options?: ReadFileOptions,
): Promise<string> {
	const resolved = resolvePathOrToken(pathOrToken, options, "fs.read");
	if (options?.root || resolved.token !== undefined) {
		return invoke<string>(
			"fs.read",
			JSON.stringify({
				...(options?.root ? { root: options.root } : {}),
				...(resolved.path !== undefined ? { path: resolved.path } : {}),
				...(resolved.token !== undefined ? { token: resolved.token } : {}),
			}),
		);
	}
	return invoke<string>("fs.read", resolved.path!);
}

export async function fsWrite(
	pathOrToken: PathOrToken,
	content: string,
	options?: WriteFileOptions,
): Promise<string> {
	const resolved = resolvePathOrToken(pathOrToken, options, "fs.write");
	if (typeof content !== "string") {
		throw new VulpiError("invalid_argument", "fs.write: content must be a string");
	}
	if (options?.root || resolved.token !== undefined) {
		return invoke<string>(
			"fs.write",
			JSON.stringify({
				...(options?.root ? { root: options.root } : {}),
				...(resolved.path !== undefined ? { path: resolved.path } : {}),
				...(resolved.token !== undefined ? { token: resolved.token } : {}),
				content,
			}),
		);
	}
	return invoke<string>("fs.write", `${resolved.path!}\n${content}`);
}

/** Alias for `fsRead`, reading a UTF-8 text file relative to a scoped root, granted path, or exact picked token. */
export async function readTextFile(
	pathOrToken: PathOrToken,
	options?: ReadFileOptions,
): Promise<string> {
	return fsRead(pathOrToken, options);
}

/** Writes a UTF-8 text file relative to a scoped root, granted path, or exact picked token, resolving to `void`. */
export async function writeTextFile(
	pathOrToken: PathOrToken,
	content: string,
	options?: WriteFileOptions,
): Promise<void> {
	await fsWrite(pathOrToken, content, options);
}

/** Reads a UTF-8 text file authorized by a one-time exact picked-target token (`SEC-6`). */
export async function readTextFileByToken(
	token: string,
	options?: FsTokenOnlyOptions,
): Promise<string> {
	return fsRead({ token: requireToken(token, "fs.read_text_file") }, options);
}

/** Writes a UTF-8 text file authorized by a one-time exact picked-target token (`SEC-6`). */
export async function writeTextFileByToken(
	token: string,
	content: string,
	options?: FsTokenOnlyOptions,
): Promise<void> {
	await fsWrite({ token: requireToken(token, "fs.write_text_file") }, content, options);
}

export async function fsList(path = "", options?: FsRootOptions): Promise<string[]> {
	requirePath(path, "fs.list", true);
	const payload = options?.root ? JSON.stringify({ root: options.root, path }) : path;
	const raw = await invoke<unknown>("fs.list", payload);
	if (Array.isArray(raw)) return raw.map(String);
	if (typeof raw !== "string") {
		throw new VulpiError("invalid_response", "fs.list: bridge returned a non-string result", {
			cause: raw,
		});
	}
	if (raw.startsWith("[")) {
		const parsed = parseJsonValue<unknown[]>(raw, "fs.list");
		return parsed.map(String);
	}
	return raw === "" ? [] : raw.split("\n");
}

export async function fsStat(
	pathOrToken: PathOrToken,
	options?: FsRootOptions,
): Promise<FileStat> {
	const resolved = resolvePathOrToken(pathOrToken, options, "fs.stat");
	const payload =
		options?.root || resolved.token !== undefined
			? JSON.stringify({
					...(options?.root ? { root: options.root } : {}),
					...(resolved.path !== undefined ? { path: resolved.path } : {}),
					...(resolved.token !== undefined ? { token: resolved.token } : {}),
				})
			: resolved.path!;
	const raw = await invoke<unknown>("fs.stat", payload);
	const parsed = parseJsonValue<FileStat>(raw, "fs.stat");
	if (Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "fs.stat: bridge returned an invalid result", {
			cause: raw,
		});
	}
	return parsed;
}

export async function fsMkdir(path: string, options?: FsRootOptions): Promise<string> {
	requirePath(path, "fs.mkdir");
	const payload = options?.root ? JSON.stringify({ root: options.root, path }) : path;
	return invoke<string>("fs.mkdir", payload);
}

export async function fsRemove(path: string, options?: FsRootOptions): Promise<string> {
	requirePath(path, "fs.remove");
	const payload = options?.root ? JSON.stringify({ root: options.root, path }) : path;
	return invoke<string>("fs.remove", payload);
}

export async function fsCopy(
	src: string,
	dst: string,
	options?: FsCopyOptions,
): Promise<string> {
	requirePath(src, "fs.copy");
	requirePath(dst, "fs.copy");
	return invoke<string>(
		"fs.copy",
		JSON.stringify({
			...(options?.root ? { root: options.root } : {}),
			...(options?.dstRoot ? { dst_root: options.dstRoot } : {}),
			src,
			dst,
		}),
	);
}

export async function fsMove(
	src: string,
	dst: string,
	options?: FsCopyOptions,
): Promise<string> {
	requirePath(src, "fs.move");
	requirePath(dst, "fs.move");
	return invoke<string>(
		"fs.move",
		JSON.stringify({
			...(options?.root ? { root: options.root } : {}),
			...(options?.dstRoot ? { dst_root: options.dstRoot } : {}),
			src,
			dst,
		}),
	);
}

export async function fsFileTree(path = "", options?: FsTreeOptions): Promise<FileTreeNode[]> {
	requirePath(path, "fs.tree", true);
	const raw = await invoke<unknown>(
		"fs.tree",
		JSON.stringify({
			...(options?.root ? { root: options.root } : {}),
			path,
			...(options?.depth !== undefined ? { depth: options.depth } : {}),
			...(options?.maxEntries !== undefined ? { max_entries: options.maxEntries } : {}),
		}),
	);
	const parsed = parseJsonValue<unknown>(raw, "fs.tree");
	if (Array.isArray(parsed)) {
		return parsed as FileTreeNode[];
	}
	if (
		parsed &&
		typeof parsed === "object" &&
		Array.isArray((parsed as { entries?: unknown }).entries)
	) {
		return (parsed as { entries: FileTreeNode[] }).entries;
	}
	throw new VulpiError("invalid_response", "fs.tree: expected array of tree nodes", { cause: raw });
}

export async function fsCanonicalPath(path: string, options?: FsRootOptions): Promise<string> {
	requirePath(path, "fs.canonical_path");
	const payload = options?.root ? JSON.stringify({ root: options.root, path }) : path;
	return invoke<string>("fs.canonical_path", payload);
}

export async function fsTempFolders(): Promise<string[]> {
	const raw = await invoke<unknown>("fs.temp_folders");
	if (Array.isArray(raw)) return raw.map(String);
	if (typeof raw === "string") {
		if (raw.startsWith("[") || raw.startsWith("{")) {
			const parsed = parseJsonValue<unknown>(raw, "fs.temp_folders");
			if (Array.isArray(parsed)) return parsed.map(String);
			if (
				parsed &&
				typeof parsed === "object" &&
				Array.isArray((parsed as { folders?: unknown }).folders)
			) {
				return (parsed as { folders: unknown[] }).folders.map(String);
			}
		}
		return raw === "" ? [] : raw.split("\n");
	}
	throw new VulpiError("invalid_response", "fs.temp_folders: invalid response", { cause: raw });
}

export async function fsExportFile(
	src: string,
	dstPathOrToken: PathOrToken,
	options?: FsExportOptions,
): Promise<string> {
	requirePath(src, "fs.export_file");
	const resolvedDst: { path?: string; token?: string } =
		dstPathOrToken !== null && typeof dstPathOrToken === "object"
			? { token: requireToken((dstPathOrToken as Partial<PickedTargetRef>).token, "fs.export_file") }
			: options?.dstToken !== undefined || options?.token !== undefined
				? {
						...(typeof dstPathOrToken === "string" && dstPathOrToken.length > 0
							? { path: requirePath(dstPathOrToken, "fs.export_file") }
							: {}),
						token: requireToken(options.dstToken ?? options.token, "fs.export_file"),
					}
				: { path: requirePath(dstPathOrToken, "fs.export_file") };
	return invoke<string>(
		"fs.export_file",
		JSON.stringify({
			...(options?.root ? { root: options.root } : {}),
			src,
			...(resolvedDst.path !== undefined ? { dst: resolvedDst.path } : {}),
			...(resolvedDst.token !== undefined ? { token: resolvedDst.token } : {}),
			...(options?.overwrite !== undefined ? { overwrite: options.overwrite } : {}),
		}),
	);
}

export async function fsReadBytes(
	pathOrToken: PathOrToken,
	options?: FsBytesOptions,
): Promise<Uint8Array> {
	const resolved = resolvePathOrToken(pathOrToken, options, "fs.read_bytes");
	const payload =
		options?.root || options?.binary || resolved.token !== undefined
			? JSON.stringify({
					...(options?.root ? { root: options.root } : {}),
					...(resolved.path !== undefined ? { path: resolved.path } : {}),
					...(resolved.token !== undefined ? { token: resolved.token } : {}),
					...(options?.binary ? { binary: true } : {}),
				})
			: resolved.path!;
	const raw = await invoke<unknown>("fs.read_bytes", payload);
	if (raw instanceof Uint8Array) return raw;
	if (raw instanceof ArrayBuffer) return new Uint8Array(raw);

	if (typeof raw === "string" && raw.startsWith(IPC_BIN_PREFIX)) {
		const fetchFn = options?.fetchImpl ?? globalThis.fetch;
		if (typeof fetchFn !== "function") {
			throw new VulpiError(
				"invalid_response",
				"fs.read_bytes: fetch unavailable to resolve vulpi://ipc-bin URL",
			);
		}
		const resp = await fetchFn(raw);
		if (!resp.ok) {
			throw new VulpiError(
				"invalid_response",
				`fs.read_bytes: failed fetching binary payload (${resp.status})`,
			);
		}
		return readResponseBytes(resp, "fs.read_bytes");
	}

	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError("invalid_response", "fs.read_bytes: bridge returned invalid JSON", {
				cause,
			});
		}
	}
	if (parsed && typeof parsed === "object") {
		const obj = parsed as { data_b64?: unknown; binary_url?: unknown; url?: unknown };
		const binUrl =
			typeof obj.binary_url === "string"
				? obj.binary_url
				: typeof obj.url === "string"
					? obj.url
					: undefined;
		if (binUrl && binUrl.startsWith(IPC_BIN_PREFIX)) {
			const fetchFn = options?.fetchImpl ?? globalThis.fetch;
			if (typeof fetchFn !== "function") {
				throw new VulpiError(
					"invalid_response",
					"fs.read_bytes: fetch unavailable to resolve vulpi://ipc-bin URL",
				);
			}
			const resp = await fetchFn(binUrl);
			if (!resp.ok) {
				throw new VulpiError(
					"invalid_response",
					`fs.read_bytes: failed fetching binary payload (${resp.status})`,
				);
			}
			return readResponseBytes(resp, "fs.read_bytes");
		}
		if (typeof obj.data_b64 === "string") {
			return decodeBase64(obj.data_b64);
		}
	}
	throw new VulpiError("invalid_response", "fs.read_bytes: missing data_b64 or binary URL", {
		cause: raw,
	});
}

export async function fsWriteBytes(
	pathOrToken: PathOrToken,
	bytes: Uint8Array | ArrayBuffer,
	options?: FsBytesOptions,
): Promise<string> {
	const resolved = resolvePathOrToken(pathOrToken, options, "fs.write_bytes");
	const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	if (options?.binary) {
		const bridge = getBridge();
		if (typeof bridge.invokeBinary === "function") {
			const args: Record<string, unknown> = {
				...(options?.root ? { root: options.root } : {}),
				...(resolved.path !== undefined ? { path: resolved.path } : {}),
				...(resolved.token !== undefined ? { token: resolved.token } : {}),
			};
			return invokeBinary<string>("fs.write_bytes", arr, "application/octet-stream", {
				args,
			});
		}
	}
	return invoke<string>(
		"fs.write_bytes",
		JSON.stringify({
			...(options?.root ? { root: options.root } : {}),
			...(resolved.path !== undefined ? { path: resolved.path } : {}),
			...(resolved.token !== undefined ? { token: resolved.token } : {}),
			data_b64: encodeBase64(arr),
		}),
	);
}

export type SeekWhence = "start" | "current" | "end";

export interface FsOpenOptions extends FsRootOptions {
	read?: boolean;
	write?: boolean;
	append?: boolean;
	create?: boolean;
	truncate?: boolean;
}

export interface FsWatchOptions extends FsRootOptions {
	recursive?: boolean;
	delayMs?: number;
	immediate?: boolean;
	channel?: Channel<unknown>;
}

export interface FsWatchEvent {
	watch_id: string;
	kind: "create" | "modify" | "rename" | "delete";
	paths: string[];
	timestamp_ms: number;
}

export interface FsWatchHandle {
	watchId: string;
	channelId: string;
	stop(): Promise<void>;
}

export interface FsReadLinesOptions extends FsRootOptions {
	maxLineBytes?: number;
	maxLines?: number;
	channel?: Channel<unknown>;
}

export interface FsReadLinesResult {
	lines: string[];
	truncated: boolean;
}

export async function fsAppend(
	pathOrToken: PathOrToken,
	content: string | Uint8Array | ArrayBuffer,
	options?: WriteFileOptions,
): Promise<string> {
	const resolved = resolvePathOrToken(pathOrToken, options, "fs.append");
	const payload: Record<string, unknown> = {
		...(options?.root ? { root: options.root } : {}),
		...(resolved.path !== undefined ? { path: resolved.path } : {}),
		...(resolved.token !== undefined ? { token: resolved.token } : {}),
	};
	if (typeof content === "string") {
		payload.content = content;
	} else {
		const arr = content instanceof Uint8Array ? content : new Uint8Array(content);
		payload.data_b64 = encodeBase64(arr);
	}
	return invoke<string>("fs.append", JSON.stringify(payload));
}

export async function appendTextFile(
	pathOrToken: PathOrToken,
	content: string,
	options?: WriteFileOptions,
): Promise<void> {
	if (typeof content !== "string") {
		throw new VulpiError("invalid_argument", "fs.append: content must be a string");
	}
	await fsAppend(pathOrToken, content, options);
}

export async function fsUnwatch(watchId: string): Promise<void> {
	if (typeof watchId !== "string" || watchId.length === 0) {
		throw new VulpiError("invalid_argument", "fs.unwatch: watchId must be a non-empty string");
	}
	await invoke<unknown>("fs.unwatch", JSON.stringify({ watch_id: watchId }));
}

let fsChannelCounter = 0;
function nextFsChannelId(prefix: string): string {
	fsChannelCounter += 1;
	return `${prefix}-${Date.now().toString(36)}-${fsChannelCounter.toString(36)}`;
}

export async function fsWatch(
	path: string,
	onEvent: (event: FsWatchEvent) => void,
	options: FsWatchOptions = {},
): Promise<FsWatchHandle> {
	requirePath(path, "fs.watch", true);
	const channel =
		options.channel ??
		new Channel<unknown>(nextFsChannelId("fs-watch"), {
			stream: true,
			onData: (raw) => {
				onEvent(parseJsonValue<FsWatchEvent>(raw, "fs.watch"));
			},
		});
	if (options.channel) {
		channel.onmessage = (raw) => {
			onEvent(parseJsonValue<FsWatchEvent>(raw, "fs.watch"));
		};
	}
	const raw = await invoke<unknown>(
		"fs.watch",
		JSON.stringify({
			...(options.root ? { root: options.root } : {}),
			path,
			...(options.recursive !== undefined ? { recursive: Boolean(options.recursive) } : {}),
			...(options.delayMs !== undefined ? { delay_ms: options.delayMs } : {}),
			...(options.immediate !== undefined ? { immediate: Boolean(options.immediate) } : {}),
			channel_id: channel.id,
		}),
	);
	const parsed = parseJsonValue<{ watch_id: string; channel_id: string }>(raw, "fs.watch");
	return {
		watchId: parsed.watch_id,
		channelId: parsed.channel_id ?? channel.id,
		stop: async () => {
			await fsUnwatch(parsed.watch_id);
			channel.close();
		},
	};
}

export async function watchImmediate(
	path: string,
	onEvent: (event: FsWatchEvent) => void,
	options: Omit<FsWatchOptions, "immediate" | "delayMs"> = {},
): Promise<FsWatchHandle> {
	return fsWatch(path, onEvent, { ...options, immediate: true, delayMs: 0 });
}

export async function fsHandleRead(
	handleId: string,
	maxBytes = 65536,
): Promise<{ data: Uint8Array; bytesRead: number; eof: boolean }> {
	if (typeof handleId !== "string" || handleId.length === 0) {
		throw new VulpiError("invalid_argument", "fs.handle_read: handleId must be a non-empty string");
	}
	const raw = await invoke<unknown>(
		"fs.handle_read",
		JSON.stringify({ handle_id: handleId, max_bytes: maxBytes }),
	);
	const parsed = parseJsonValue<{ data_b64?: string; bytes_read?: number; eof?: boolean }>(
		raw,
		"fs.handle_read",
	);
	const data =
		typeof parsed.data_b64 === "string" && parsed.data_b64.length > 0
			? decodeBase64(parsed.data_b64)
			: new Uint8Array(0);
	return {
		data,
		bytesRead: Number(parsed.bytes_read ?? data.byteLength),
		eof: Boolean(parsed.eof ?? data.byteLength === 0),
	};
}

export async function fsHandleWrite(
	handleId: string,
	data: Uint8Array | ArrayBuffer | string,
): Promise<number> {
	if (typeof handleId !== "string" || handleId.length === 0) {
		throw new VulpiError("invalid_argument", "fs.handle_write: handleId must be a non-empty string");
	}
	const payload: Record<string, unknown> = { handle_id: handleId };
	if (typeof data === "string") {
		payload.text = data;
	} else {
		const arr = data instanceof Uint8Array ? data : new Uint8Array(data);
		payload.data_b64 = encodeBase64(arr);
	}
	const raw = await invoke<unknown>("fs.handle_write", JSON.stringify(payload));
	const parsed = parseJsonValue<{ bytes_written?: number }>(raw, "fs.handle_write");
	return Number(parsed.bytes_written ?? 0);
}

export async function fsHandleSeek(
	handleId: string,
	offset: number,
	whence: SeekWhence = "start",
): Promise<number> {
	if (typeof handleId !== "string" || handleId.length === 0) {
		throw new VulpiError("invalid_argument", "fs.handle_seek: handleId must be a non-empty string");
	}
	const raw = await invoke<unknown>(
		"fs.handle_seek",
		JSON.stringify({ handle_id: handleId, offset, whence }),
	);
	const parsed = parseJsonValue<{ position?: number }>(raw, "fs.handle_seek");
	return Number(parsed.position ?? 0);
}

export async function fsHandleStat(handleId: string): Promise<FileStat> {
	if (typeof handleId !== "string" || handleId.length === 0) {
		throw new VulpiError("invalid_argument", "fs.handle_stat: handleId must be a non-empty string");
	}
	const raw = await invoke<unknown>("fs.handle_stat", JSON.stringify({ handle_id: handleId }));
	return parseJsonValue<FileStat>(raw, "fs.handle_stat");
}

export async function fsHandleTruncate(handleId: string, size: number): Promise<void> {
	if (typeof handleId !== "string" || handleId.length === 0) {
		throw new VulpiError(
			"invalid_argument",
			"fs.handle_truncate: handleId must be a non-empty string",
		);
	}
	await invoke<unknown>(
		"fs.handle_truncate",
		JSON.stringify({ handle_id: handleId, size }),
	);
}

export async function fsHandleClose(handleId: string): Promise<void> {
	if (typeof handleId !== "string" || handleId.length === 0) {
		throw new VulpiError(
			"invalid_argument",
			"fs.handle_close: handleId must be a non-empty string",
		);
	}
	await invoke<unknown>("fs.handle_close", JSON.stringify({ handle_id: handleId }));
}

export class FileHandle {
	public readonly id: string;

	public constructor(id: string) {
		this.id = id;
	}

	public read(maxBytes = 65536): Promise<{ data: Uint8Array; bytesRead: number; eof: boolean }> {
		return fsHandleRead(this.id, maxBytes);
	}

	public write(data: Uint8Array | ArrayBuffer | string): Promise<number> {
		return fsHandleWrite(this.id, data);
	}

	public seek(offset: number, whence: SeekWhence = "start"): Promise<number> {
		return fsHandleSeek(this.id, offset, whence);
	}

	public stat(): Promise<FileStat> {
		return fsHandleStat(this.id);
	}

	public truncate(size: number): Promise<void> {
		return fsHandleTruncate(this.id, size);
	}

	public close(): Promise<void> {
		return fsHandleClose(this.id);
	}
}

export async function fsOpen(
	pathOrToken: PathOrToken,
	options: FsOpenOptions = {},
): Promise<FileHandle> {
	const resolved = resolvePathOrToken(pathOrToken, options, "fs.open");
	const raw = await invoke<unknown>(
		"fs.open",
		JSON.stringify({
			...(options.root ? { root: options.root } : {}),
			...(resolved.path !== undefined ? { path: resolved.path } : {}),
			...(resolved.token !== undefined ? { token: resolved.token } : {}),
			...(options.read !== undefined ? { read: Boolean(options.read) } : {}),
			...(options.write !== undefined ? { write: Boolean(options.write) } : {}),
			...(options.append !== undefined ? { append: Boolean(options.append) } : {}),
			...(options.create !== undefined ? { create: Boolean(options.create) } : {}),
			...(options.truncate !== undefined ? { truncate: Boolean(options.truncate) } : {}),
		}),
	);
	const parsed = parseJsonValue<{ handle_id: string }>(raw, "fs.open");
	return new FileHandle(parsed.handle_id);
}

export async function fsReadLines(
	pathOrToken: PathOrToken,
	options: FsReadLinesOptions = {},
): Promise<FsReadLinesResult> {
	const resolved = resolvePathOrToken(pathOrToken, options, "fs.read_lines");
	const raw = await invoke<unknown>(
		"fs.read_lines",
		JSON.stringify({
			...(options.root ? { root: options.root } : {}),
			...(resolved.path !== undefined ? { path: resolved.path } : {}),
			...(resolved.token !== undefined ? { token: resolved.token } : {}),
			...(options.maxLineBytes !== undefined ? { max_line_bytes: options.maxLineBytes } : {}),
			...(options.maxLines !== undefined ? { max_lines: options.maxLines } : {}),
			...(options.channel ? { channel_id: options.channel.id } : {}),
		}),
	);
	const parsed = parseJsonValue<{ lines?: unknown[]; truncated?: boolean }>(raw, "fs.read_lines");
	return {
		lines: Array.isArray(parsed.lines) ? parsed.lines.map(String) : [],
		truncated: Boolean(parsed.truncated),
	};
}

export async function readTextFileLines(
	pathOrToken: PathOrToken,
	onLine: (line: string, index: number) => void,
	options: FsReadLinesOptions = {},
): Promise<number> {
	const resolved = resolvePathOrToken(pathOrToken, options, "fs.read_lines");
	const owned = !options.channel;
	let delivered = 0;
	const handleLine = (raw: unknown) => {
		const ev = parseJsonValue<{ kind?: string; line?: string; index?: number }>(
			raw,
			"fs.read_lines",
		);
		if (ev.kind === "line" && typeof ev.line === "string") {
			onLine(ev.line, Number(ev.index ?? delivered));
			delivered += 1;
		}
	};
	const ch =
		options.channel ??
		new Channel<unknown>(nextFsChannelId("fs-lines"), {
			stream: true,
			onData: handleLine,
		});
	if (options.channel) {
		ch.onmessage = handleLine;
	}
	try {
		const raw = await invoke<unknown>(
			"fs.read_lines",
			JSON.stringify({
				...(options.root ? { root: options.root } : {}),
				...(resolved.path !== undefined ? { path: resolved.path } : {}),
				...(resolved.token !== undefined ? { token: resolved.token } : {}),
				...(options.maxLineBytes !== undefined ? { max_line_bytes: options.maxLineBytes } : {}),
				...(options.maxLines !== undefined ? { max_lines: options.maxLines } : {}),
				channel_id: ch.id,
			}),
		);
		const parsed = parseJsonValue<{ total_lines?: number }>(raw, "fs.read_lines");
		return Number(parsed.total_lines ?? delivered);
	} finally {
		if (owned) ch.close();
	}
}

export const fs = {
	read: fsRead,
	write: fsWrite,
	append: fsAppend,
	appendTextFile,
	readTextFile,
	writeTextFile,
	readTextFileByToken,
	writeTextFileByToken,
	readLines: fsReadLines,
	readTextFileLines,
	open: fsOpen,
	handleRead: fsHandleRead,
	handleWrite: fsHandleWrite,
	handleSeek: fsHandleSeek,
	handleStat: fsHandleStat,
	handleTruncate: fsHandleTruncate,
	handleClose: fsHandleClose,
	watch: fsWatch,
	watchImmediate,
	unwatch: fsUnwatch,
	list: fsList,
	stat: fsStat,
	mkdir: fsMkdir,
	remove: fsRemove,
	copy: fsCopy,
	move: fsMove,
	fileTree: fsFileTree,
	canonicalPath: fsCanonicalPath,
	tempFolders: fsTempFolders,
	exportFile: fsExportFile,
	readBytes: fsReadBytes,
	writeBytes: fsWriteBytes,
} as const;

export type FsClient = typeof fs;
