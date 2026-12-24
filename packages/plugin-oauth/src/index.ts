import { invoke, VulpiError, type InvokeOptions } from "@vulpi-apps/api";

export interface OAuthPkceConfig {
	authorizationEndpoint: string;
	clientId: string;
	tokenEndpoint?: string;
	redirectUri?: string;
	callbackPath?: string;
	scopes?: string[];
	redirectPort?: number;
	state?: string;
}

export interface OAuthPkceSession {
	authorization_url: string;
	url?: string;
	redirect_uri: string;
	state: string;
	code_verifier: string;
	code_challenge?: string;
	code_challenge_method?: string;
}

export interface OAuthProviderConfig {
	client_id: string;
	auth_endpoint: string;
	token_endpoint: string;
	redirect_uri: string;
	scopes?: string[];
}

export interface OAuthAuthorizationRequest {
	url: string;
	state: string;
	code_verifier: string;
	code_challenge: string;
	code_challenge_method: string;
}

export interface OAuthCallbackInput {
	state: string;
	code?: string;
	error?: string;
	error_description?: string;
}

export interface OAuthTokenExchangeRequest {
	grant_type: string;
	client_id: string;
	code: string;
	redirect_uri: string;
	code_verifier: string;
	token_endpoint: string;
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
	state?: string;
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

export async function oauthStart(config: OAuthProviderConfig): Promise<OAuthAuthorizationRequest> {
	if (!config?.client_id || !config?.auth_endpoint || !config?.token_endpoint || !config?.redirect_uri) {
		throw new VulpiError(
			"invalid_argument",
			"oauth.start: client_id, auth_endpoint, token_endpoint, and redirect_uri are required",
		);
	}
	const raw = await invoke<unknown>("oauth.start", JSON.stringify(config));
	return parseObject<OAuthAuthorizationRequest>(raw, "oauth.start");
}

export async function oauthCallback(
	input: OAuthCallbackInput,
): Promise<OAuthTokenExchangeRequest> {
	if (!input?.state) {
		throw new VulpiError("invalid_argument", "oauth.callback: state is required");
	}
	const raw = await invoke<unknown>("oauth.callback", JSON.stringify(input));
	return parseObject<OAuthTokenExchangeRequest>(raw, "oauth.callback");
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
	start: oauthStart,
	callback: oauthCallback,
	startPkce: oauthStartPkce,
	awaitCallback: oauthAwaitCallback,
	exchangeCode: oauthExchangeCode,
} as const;

export type OAuthClient = typeof oauth;
