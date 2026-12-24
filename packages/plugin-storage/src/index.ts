import { invoke, listen, VulpiError } from "@vulpi-apps/api";

function requireStorageKey(key: unknown, caller: string): string {
	if (typeof key !== "string" || key.length === 0) {
		throw new VulpiError("invalid_argument", `${caller}: key must be a non-empty string`);
	}
	if (key.includes("\n") || key.includes("\r")) {
		throw new VulpiError(
			"invalid_argument",
			`${caller}: key must fit on the first payload line and contain no newline`,
		);
	}
	return key;
}

export async function storageGet(key: string): Promise<string> {
	requireStorageKey(key, "storage.get");
	return invoke<string>("storage.get", key);
}

export async function storageSet(key: string, value: string): Promise<string> {
	requireStorageKey(key, "storage.set");
	if (typeof value !== "string") {
		throw new VulpiError("invalid_argument", "storage.set: value must be a string");
	}
	return invoke<string>("storage.set", `${key}\n${value}`);
}

export async function storageDelete(key: string): Promise<string> {
	requireStorageKey(key, "storage.delete");
	return invoke<string>("storage.delete", key);
}

export async function storageHas(key: string): Promise<boolean> {
	requireStorageKey(key, "storage.has");
	const raw = await invoke<unknown>("storage.has", key);
	if (typeof raw === "boolean") return raw;
	return raw === "true";
}

export async function storageList(): Promise<string[]> {
	const raw = await invoke<unknown>("storage.list");
	if (Array.isArray(raw)) return raw.map(String);
	if (typeof raw === "string") {
		try {
			const parsed = JSON.parse(raw);
			if (Array.isArray(parsed)) return parsed.map(String);
		} catch (cause) {
			throw new VulpiError("invalid_response", "storage.list: bridge returned invalid JSON", {
				cause,
			});
		}
	}
	throw new VulpiError("invalid_response", "storage.list: bridge returned a non-array result", {
		cause: raw,
	});
}

export type StoreCorruptPolicy = "error" | "defaults";

export interface JsonStoreOptions {
	defaults?: Record<string, unknown>;
	autoSave?: boolean;
	autoSaveDelayMs?: number;
	corruptPolicy?: StoreCorruptPolicy;
}

export interface JsonStoreLoadResult {
	name: string;
	length: number;
	loaded: boolean;
	corrupt_recovered: boolean;
}

export interface StoreChangeEvent<T = unknown> {
	store: string;
	key: string;
	value: T | null;
	exists: boolean;
	source_window?: string;
}

function parseStoreJson<T>(raw: unknown, caller: string): T {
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
	throw new VulpiError("invalid_response", `${caller}: bridge returned invalid value`, { cause: raw });
}

export class JsonStore {
	public readonly name: string;

	public constructor(name: string) {
		this.name = requireStorageKey(name, "JsonStore");
	}

	public async get<T = unknown>(key: string): Promise<T | undefined> {
		requireStorageKey(key, "store.get");
		const raw = await invoke<unknown>(
			"store.get",
			JSON.stringify({ name: this.name, key }),
		);
		const parsed = parseStoreJson<{ found?: boolean; value?: T }>(raw, "store.get");
		return parsed.found ? parsed.value : undefined;
	}

	public async set(key: string, value: unknown): Promise<void> {
		requireStorageKey(key, "store.set");
		await invoke<unknown>(
			"store.set",
			JSON.stringify({ name: this.name, key, value: value === undefined ? null : value }),
		);
	}

	public async delete(key: string): Promise<boolean> {
		requireStorageKey(key, "store.delete");
		const raw = await invoke<unknown>(
			"store.delete",
			JSON.stringify({ name: this.name, key }),
		);
		const parsed = parseStoreJson<{ deleted?: boolean }>(raw, "store.delete");
		return Boolean(parsed.deleted);
	}

	public async has(key: string): Promise<boolean> {
		requireStorageKey(key, "store.has");
		const raw = await invoke<unknown>(
			"store.has",
			JSON.stringify({ name: this.name, key }),
		);
		const parsed = parseStoreJson<{ has?: boolean }>(raw, "store.has");
		return Boolean(parsed.has);
	}

	public async keys(): Promise<string[]> {
		const raw = await invoke<unknown>("store.keys", JSON.stringify({ name: this.name }));
		const parsed = parseStoreJson<unknown[]>(raw, "store.keys");
		return Array.isArray(parsed) ? parsed.map(String) : [];
	}

	public async values<T = unknown>(): Promise<T[]> {
		const raw = await invoke<unknown>("store.values", JSON.stringify({ name: this.name }));
		const parsed = parseStoreJson<T[]>(raw, "store.values");
		return Array.isArray(parsed) ? parsed : [];
	}

	public async entries<T = unknown>(): Promise<[string, T][]> {
		const raw = await invoke<unknown>("store.entries", JSON.stringify({ name: this.name }));
		const parsed = parseStoreJson<[string, T][]>(raw, "store.entries");
		return Array.isArray(parsed) ? parsed : [];
	}

	public async length(): Promise<number> {
		const raw = await invoke<unknown>("store.length", JSON.stringify({ name: this.name }));
		const parsed = parseStoreJson<{ length?: number }>(raw, "store.length");
		return Number(parsed.length ?? 0);
	}

	public async clear(): Promise<void> {
		await invoke<unknown>("store.clear", JSON.stringify({ name: this.name }));
	}

	public async reset(): Promise<void> {
		await invoke<unknown>("store.reset", JSON.stringify({ name: this.name }));
	}

	public async save(): Promise<void> {
		await invoke<unknown>("store.save", JSON.stringify({ name: this.name }));
	}

	public async reload(): Promise<void> {
		await invoke<unknown>("store.reload", JSON.stringify({ name: this.name }));
	}

	public onChange<T = unknown>(cb: (event: StoreChangeEvent<T>) => void): () => void {
		return listen<unknown>("storage:change", (raw) => {
			const ev = parseStoreJson<StoreChangeEvent<T>>(raw, "storage:change");
			if (ev.store === this.name) {
				cb(ev);
			}
		});
	}

	public onKeyChange<T = unknown>(
		key: string,
		cb: (value: T | undefined, event: StoreChangeEvent<T>) => void,
	): () => void {
		requireStorageKey(key, "store.onKeyChange");
		return this.onChange<T>((ev) => {
			if (ev.key === key) {
				cb(ev.exists ? (ev.value as T) : undefined, ev);
			}
		});
	}
}

export async function loadStore(
	name: string,
	options: JsonStoreOptions = {},
): Promise<JsonStore> {
	const storeName = requireStorageKey(name, "store.load");
	await invoke<unknown>(
		"store.load",
		JSON.stringify({
			name: storeName,
			...(options.defaults ? { defaults: options.defaults } : {}),
			...(options.autoSave !== undefined ? { auto_save: Boolean(options.autoSave) } : {}),
			...(options.autoSaveDelayMs !== undefined
				? { auto_save_delay_ms: options.autoSaveDelayMs }
				: {}),
			...(options.corruptPolicy ? { corrupt_policy: options.corruptPolicy } : {}),
		}),
	);
	return new JsonStore(storeName);
}

export const storage = {
	get: storageGet,
	set: storageSet,
	delete: storageDelete,
	has: storageHas,
	list: storageList,
	loadStore,
} as const;

export type StorageClient = typeof storage;
