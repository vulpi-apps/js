import { invoke, VulpiError, type InvokeOptions } from "@vulpi-apps/api";

export interface OAuthPkceConfig {
	authorizationEndpoint: string;
	clientId: string;
	scopes?: string[];
	redirectPort?: number;
	state?: string;
}

export interface OAuthPkceSession {
	authorization_url: string;
	redirect_uri: string;
	state: string;
	code_verifier: string;
}

export interface OAuthCallbackResult {
	code: string;
	state: string;
}

export interface OAuthTokenRequest {
	tokenEndpoint: string;
	clientId: string;
	code: string;
	redirectUri: string;
	codeVerifier: string;
}

export interface OAuthTokenResponse {
	access_token: string;
	token_type: string;
	expires_in?: number;
	refresh_token?: string;
	scope?: string;
}

function parseObject<T>(raw: unknown, caller: string): T {
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: bridge returned invalid JSON`, { cause });
		}
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", `${caller}: expected JSON object`, { cause: raw });
	}
	return parsed as T;
}

export async function oauthStartPkce(config: OAuthPkceConfig): Promise<OAuthPkceSession> {
	if (!config?.authorizationEndpoint || !config?.clientId) {
		throw new VulpiError(
			"invalid_argument",
			"oauth.startPkce: authorizationEndpoint and clientId are required",
		);
	}
	const raw = await invoke<unknown>("oauth.start_pkce", JSON.stringify(config));
	return parseObject<OAuthPkceSession>(raw, "oauth.start_pkce");
}

export async function oauthAwaitCallback(
	state: string,
	options?: InvokeOptions,
): Promise<OAuthCallbackResult> {
	if (typeof state !== "string" || state.length === 0) {
		throw new VulpiError("invalid_argument", "oauth.awaitCallback: state must be non-empty");
	}
	const raw = await invoke<unknown>("oauth.await_callback", state, options);
	return parseObject<OAuthCallbackResult>(raw, "oauth.await_callback");
}

export async function oauthExchangeCode(
	request: OAuthTokenRequest,
): Promise<OAuthTokenResponse> {
	if (!request?.tokenEndpoint || !request?.clientId || !request?.code) {
		throw new VulpiError(
			"invalid_argument",
			"oauth.exchangeCode: tokenEndpoint, clientId, and code are required",
		);
	}
	const raw = await invoke<unknown>("oauth.exchange_code", JSON.stringify(request));
	return parseObject<OAuthTokenResponse>(raw, "oauth.exchange_code");
}

export const oauth = {
	startPkce: oauthStartPkce,
	awaitCallback: oauthAwaitCallback,
	exchangeCode: oauthExchangeCode,
} as const;

export type OAuthClient = typeof oauth;
