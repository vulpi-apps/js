import {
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

export const fs = {
	read: fsRead,
	write: fsWrite,
	readTextFile,
	writeTextFile,
	readTextFileByToken,
	writeTextFileByToken,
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
