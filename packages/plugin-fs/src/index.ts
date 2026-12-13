import {
	decodeBase64,
	encodeBase64,
	getBridge,
	invoke,
	invokeBinary,
	IPC_BIN_PREFIX,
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

export interface FsRootOptions {
	root?: BaseDirectory;
}

export interface FsCopyOptions extends FsRootOptions {
	dstRoot?: BaseDirectory;
}

export interface FsTreeOptions extends FsRootOptions {
	depth?: number;
	maxEntries?: number;
}

export interface FsExportOptions extends FsRootOptions {
	overwrite?: boolean;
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

export async function fsRead(path: string, options?: FsRootOptions): Promise<string> {
	requirePath(path, "fs.read");
	if (options?.root) {
		return invoke<string>("fs.read", JSON.stringify({ root: options.root, path }));
	}
	return invoke<string>("fs.read", path);
}

export async function fsWrite(
	path: string,
	content: string,
	options?: FsRootOptions,
): Promise<string> {
	requirePath(path, "fs.write");
	if (typeof content !== "string") {
		throw new VulpiError("invalid_argument", "fs.write: content must be a string");
	}
	if (options?.root) {
		return invoke<string>("fs.write", JSON.stringify({ root: options.root, path, content }));
	}
	return invoke<string>("fs.write", `${path}\n${content}`);
}

/** Alias for `fsRead`, reading a UTF-8 text file relative to a scoped root or granted absolute path. */
export async function readTextFile(path: string, options?: FsRootOptions): Promise<string> {
	return fsRead(path, options);
}

/** Writes a UTF-8 text file relative to a scoped root or granted absolute path, resolving to `void`. */
export async function writeTextFile(
	path: string,
	content: string,
	options?: FsRootOptions,
): Promise<void> {
	await fsWrite(path, content, options);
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

export async function fsStat(path: string, options?: FsRootOptions): Promise<FileStat> {
	requirePath(path, "fs.stat");
	const payload = options?.root ? JSON.stringify({ root: options.root, path }) : path;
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
	dstPath: string,
	options?: FsExportOptions,
): Promise<string> {
	requirePath(src, "fs.export_file");
	requirePath(dstPath, "fs.export_file");
	return invoke<string>(
		"fs.export_file",
		JSON.stringify({
			...(options?.root ? { root: options.root } : {}),
			src,
			dst: dstPath,
			...(options?.overwrite !== undefined ? { overwrite: options.overwrite } : {}),
		}),
	);
}

export async function fsReadBytes(
	path: string,
	options?: FsBytesOptions,
): Promise<Uint8Array> {
	requirePath(path, "fs.read_bytes");
	const payload =
		options?.root || options?.binary
			? JSON.stringify({
					...(options?.root ? { root: options.root } : {}),
					path,
					...(options?.binary ? { binary: true } : {}),
				})
			: path;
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
		return new Uint8Array(await resp.arrayBuffer());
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
			return new Uint8Array(await resp.arrayBuffer());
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
	path: string,
	bytes: Uint8Array | ArrayBuffer,
	options?: FsBytesOptions,
): Promise<string> {
	requirePath(path, "fs.write_bytes");
	const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	if (options?.binary) {
		const bridge = getBridge();
		if (typeof bridge.invokeBinary === "function") {
			const args: Record<string, unknown> = {
				...(options?.root ? { root: options.root } : {}),
				path,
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
			path,
			data_b64: encodeBase64(arr),
		}),
	);
}

export const fs = {
	read: fsRead,
	write: fsWrite,
	readTextFile,
	writeTextFile,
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
