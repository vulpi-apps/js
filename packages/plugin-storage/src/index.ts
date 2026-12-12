import { invoke, VulpiError } from "@vulpi-apps/api";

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

export const storage = {
	get: storageGet,
	set: storageSet,
	delete: storageDelete,
	has: storageHas,
	list: storageList,
} as const;

export type StorageClient = typeof storage;
