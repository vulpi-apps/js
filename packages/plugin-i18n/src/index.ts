import { invoke, VulpiError } from "@vulpi-apps/api";

export interface LocaleInfo {
	locale: string;
	language: string;
	region: string;
	encoding: string;
	timezone: string;
}

function parseLocaleInfo(raw: unknown, caller: string): LocaleInfo {
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, {
				cause,
			});
		}
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", `${caller}: bridge returned a non-object result`, {
			cause: raw,
		});
	}
	return parsed as LocaleInfo;
}

export async function i18nLocale(): Promise<LocaleInfo> {
	const raw = await invoke<unknown>("i18n.locale");
	return parseLocaleInfo(raw, "i18n.locale");
}

export async function i18nNative(): Promise<LocaleInfo> {
	const raw = await invoke<unknown>("i18n.native");
	return parseLocaleInfo(raw, "i18n.native");
}

export const i18n = {
	locale: i18nLocale,
	native: i18nNative,
} as const;

export type I18nClient = typeof i18n;
