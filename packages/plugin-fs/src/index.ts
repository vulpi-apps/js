import { decodeBase64, encodeBase64, invoke, VulpiError } from "@vulpi-apps/api";

export interface FileStat {
	size: number;
	is_dir: boolean;
	is_file: boolean;
	is_link: boolean;
	modified_at: number;
	mode: number;
}

function requirePath(path: unknown, caller: string, allowEmpty = false): string {
	if (typeof path !== "string" || (!allowEmpty && path.length === 0)) {
		throw new VulpiError(
			"invalid_argument",
			`${caller}: path must be a ${allowEmpty ? "" : "non-empty "}string`,
		);
	}
	if (path.includes("\n") || path.includes("\r")) {
		throw new VulpiError(
			"invalid_argument",
			`${caller}: path must fit on the first payload line and contain no newline`,
		);
	}
	return path;
}

export async function fsRead(path: string): Promise<string> {
	requirePath(path, "fs.read");
	return invoke<string>("fs.read", path);
}

export async function fsWrite(path: string, content: string): Promise<string> {
	requirePath(path, "fs.write");
	if (typeof content !== "string") {
		throw new VulpiError("invalid_argument", "fs.write: content must be a string");
	}
	return invoke<string>("fs.write", `${path}\n${content}`);
}

export async function fsList(path = ""): Promise<string[]> {
	requirePath(path, "fs.list", true);
	const raw = await invoke<unknown>("fs.list", path);
	if (Array.isArray(raw)) return raw.map(String);
	if (typeof raw !== "string") {
		throw new VulpiError("invalid_response", "fs.list: bridge returned a non-string result", {
			cause: raw,
		});
	}
	return raw === "" ? [] : raw.split("\n");
}

export async function fsStat(path: string): Promise<FileStat> {
	requirePath(path, "fs.stat");
	const raw = await invoke<unknown>("fs.stat", path);
	if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
		return raw as FileStat;
	}
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as FileStat;
		} catch (cause) {
			throw new VulpiError("invalid_response", "fs.stat: bridge returned invalid JSON", { cause });
		}
	}
	throw new VulpiError("invalid_response", "fs.stat: bridge returned an invalid result", {
		cause: raw,
	});
}

export async function fsMkdir(path: string): Promise<string> {
	requirePath(path, "fs.mkdir");
	return invoke<string>("fs.mkdir", path);
}

export async function fsRemove(path: string): Promise<string> {
	requirePath(path, "fs.remove");
	return invoke<string>("fs.remove", path);
}

export async function fsCopy(src: string, dst: string): Promise<string> {
	requirePath(src, "fs.copy");
	requirePath(dst, "fs.copy");
	return invoke<string>("fs.copy", JSON.stringify({ src, dst }));
}

export async function fsReadBytes(path: string): Promise<Uint8Array> {
	requirePath(path, "fs.read_bytes");
	const raw = await invoke<unknown>("fs.read_bytes", path);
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
	if (!parsed || typeof parsed !== "object" || typeof (parsed as { data_b64?: unknown }).data_b64 !== "string") {
		throw new VulpiError("invalid_response", "fs.read_bytes: missing data_b64", { cause: raw });
	}
	return decodeBase64((parsed as { data_b64: string }).data_b64);
}

export async function fsWriteBytes(
	path: string,
	bytes: Uint8Array | ArrayBuffer,
): Promise<string> {
	requirePath(path, "fs.write_bytes");
	const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	return invoke<string>(
		"fs.write_bytes",
		JSON.stringify({ path, data_b64: encodeBase64(arr) }),
	);
}

export const fs = {
	read: fsRead,
	write: fsWrite,
	list: fsList,
	stat: fsStat,
	mkdir: fsMkdir,
	remove: fsRemove,
	copy: fsCopy,
	readBytes: fsReadBytes,
	writeBytes: fsWriteBytes,
} as const;

export type FsClient = typeof fs;
