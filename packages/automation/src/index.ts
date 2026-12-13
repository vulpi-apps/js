import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import {
	VulpiError,
	type InvokeOptions,
	type Unsubscribe,
	type VulpiBridge,
	type VulpiHandler,
} from "@vulpi-apps/api";

export interface AutomationDriver {
	readonly mode: "bridge" | "webdriver";
	goto(url: string): Promise<void>;
	eval<T = unknown>(script: string, args?: unknown[]): Promise<T>;
	invoke<T = unknown>(command: string, args?: unknown, options?: InvokeOptions): Promise<T>;
	emit(event: string, payload?: unknown): Promise<void>;
	listen<TPayload = unknown>(event: string, handler: VulpiHandler<TPayload>): Unsubscribe;
	title(): Promise<string>;
	waitForSelector(selector: string, timeoutMs?: number): Promise<{ elementId: string }>;
	textContent(selector: string): Promise<string>;
	click(selector: string): Promise<void>;
	close(): Promise<void>;
}

export interface BridgeDriverOptions {
	bridge: VulpiBridge;
	initialUrl?: string;
	initialTitle?: string;
	evalHandler?: (script: string, args?: unknown[]) => unknown | Promise<unknown>;
	selectors?: Record<string, { text?: string; onClick?: () => void | Promise<void> }>;
}

export function createBridgeAutomationDriver(options: BridgeDriverOptions): AutomationDriver {
	let currentUrl = options.initialUrl ?? "vulpi://app/index.html";
	const currentTitle = options.initialTitle ?? "Vulpi App";
	const selectors = new Map(Object.entries(options.selectors ?? {}));
	const cleanups: Unsubscribe[] = [];
	let closed = false;

	function ensureOpen(): void {
		if (closed) {
			throw new VulpiError("channel_closed", "Automation driver session is closed");
		}
	}

	return {
		mode: "bridge",

		async goto(url: string) {
			ensureOpen();
			currentUrl = url;
		},

		async eval<T = unknown>(script: string, args: unknown[] = []): Promise<T> {
			ensureOpen();
			if (options.evalHandler) {
				return (await options.evalHandler(script, args)) as T;
			}
			if (script === "window.location.href") {
				return currentUrl as unknown as T;
			}
			throw new VulpiError(
				"invalid_argument",
				"BridgeAutomationDriver.eval requires an evalHandler option for custom scripts",
			);
		},

		async invoke<T = unknown>(command: string, args?: unknown, invokeOpts?: InvokeOptions) {
			ensureOpen();
			return (await options.bridge.invoke(command, args, invokeOpts)) as T;
		},

		async emit(event: string, payload?: unknown) {
			ensureOpen();
			if (typeof options.bridge.emit !== "function") {
				throw new VulpiError("bridge_unavailable", "Bridge does not implement emit()");
			}
			await options.bridge.emit(event, payload);
		},

		listen<TPayload = unknown>(event: string, handler: VulpiHandler<TPayload>): Unsubscribe {
			ensureOpen();
			const sub = options.bridge.listen ?? options.bridge.on;
			if (typeof sub !== "function") {
				throw new VulpiError("bridge_unavailable", "Bridge does not implement listen()");
			}
			const res = sub.call(options.bridge, event, handler as VulpiHandler);
			let inner: Unsubscribe | undefined;
			if (res instanceof Promise) {
				void res.then((fn) => {
					inner = fn;
				});
			} else {
				inner = res;
			}
			const off = () => inner?.();
			cleanups.push(off);
			return off;
		},

		async title() {
			ensureOpen();
			return currentTitle;
		},

		async waitForSelector(selector: string, timeoutMs = 5000) {
			ensureOpen();
			const deadline = Date.now() + timeoutMs;
			while (!selectors.has(selector)) {
				if (Date.now() >= deadline) {
					throw new VulpiError(
						"timeout",
						`Timed out waiting for selector "${selector}" after ${timeoutMs}ms`,
					);
				}
				await new Promise((r) => setTimeout(r, 10));
			}
			return { elementId: selector };
		},

		async textContent(selector: string) {
			ensureOpen();
			const entry = selectors.get(selector);
			if (!entry) {
				throw new VulpiError("invalid_argument", `Unknown selector "${selector}"`);
			}
			return entry.text ?? "";
		},

		async click(selector: string) {
			ensureOpen();
			const entry = selectors.get(selector);
			if (!entry) {
				throw new VulpiError("invalid_argument", `Unknown selector "${selector}"`);
			}
			await entry.onClick?.();
		},

		async close() {
			if (closed) return;
			closed = true;
			while (cleanups.length > 0) {
				cleanups.pop()?.();
			}
		},
	};
}

export interface WebDriverOptions {
	endpointUrl: string;
	capabilities?: Record<string, unknown>;
	fetchImpl?: typeof fetch;
}

interface WebDriverResponse<T> {
	value: T;
}

/**
 * Minimal W3C WebDriver HTTP client for live display/headless E2E runs.
 */
export class WebDriverAutomationDriver implements AutomationDriver {
	readonly mode = "webdriver" as const;
	readonly #baseUrl: string;
	readonly #fetch: typeof fetch;
	readonly #capabilities: Record<string, unknown>;
	#sessionId: string | null = null;

	constructor(options: WebDriverOptions) {
		this.#baseUrl = options.endpointUrl.replace(/\/+$/, "");
		this.#fetch = options.fetchImpl ?? fetch;
		this.#capabilities = options.capabilities ?? {};
	}

	async startSession(): Promise<string> {
		if (this.#sessionId) return this.#sessionId;
		const res = await this.#request<{ sessionId?: string }>("POST", "/session", {
			capabilities: { alwaysMatch: this.#capabilities },
		});
		if (!res.sessionId) {
			throw new VulpiError("invalid_response", "WebDriver did not return a sessionId");
		}
		this.#sessionId = res.sessionId;
		return res.sessionId;
	}

	async #ensureSession(): Promise<string> {
		return this.#sessionId ?? (await this.startSession());
	}

	async #request<T>(method: string, route: string, body?: unknown): Promise<T> {
		const response = await this.#fetch(`${this.#baseUrl}${route}`, {
			method,
			headers: { "content-type": "application/json" },
			body: body !== undefined ? JSON.stringify(body) : undefined,
		});
		const json = (await response.json()) as WebDriverResponse<T & { error?: string; message?: string }>;
		if (!response.ok) {
			throw new VulpiError(
				"invalid_response",
				`WebDriver ${method} ${route} failed (${response.status}): ${json?.value?.message ?? response.statusText}`,
			);
		}
		return json.value;
	}

	async goto(url: string): Promise<void> {
		const sid = await this.#ensureSession();
		await this.#request("POST", `/session/${sid}/url`, { url });
	}

	async eval<T = unknown>(script: string, args: unknown[] = []): Promise<T> {
		const sid = await this.#ensureSession();
		return await this.#request<T>("POST", `/session/${sid}/execute/sync`, { script, args });
	}

	async evalAsync<T = unknown>(script: string, args: unknown[] = []): Promise<T> {
		const sid = await this.#ensureSession();
		return await this.#request<T>("POST", `/session/${sid}/execute/async`, { script, args });
	}

	async invoke<T = unknown>(command: string, args?: unknown): Promise<T> {
		const scriptArgs = args === undefined ? [command] : [command, args];
		const res = await this.evalAsync<{ ok?: boolean; value?: T; error?: string } | null>(
			"const done = arguments[arguments.length - 1]; " +
				"const cmd = arguments[0]; " +
				"const hasArgs = arguments.length > 2; " +
				"const payload = hasArgs ? arguments[1] : undefined; " +
				"Promise.resolve(hasArgs ? window.__vulpi__.invoke(cmd, payload) : window.__vulpi__.invoke(cmd)).then(" +
				"(value) => done({ ok: true, value }), " +
				"(err) => done({ ok: false, error: err && err.message ? err.message : String(err) })" +
				");",
			scriptArgs,
		);
		if (res && typeof res === "object" && "ok" in res) {
			if (!res.ok) {
				throw new VulpiError("invalid_response", res.error ?? `invoke("${command}") failed`);
			}
			return res.value as T;
		}
		return res as unknown as T;
	}

	async emit(event: string, payload?: unknown): Promise<void> {
		const scriptArgs = payload === undefined ? [event] : [event, payload];
		const res = await this.evalAsync<{ ok?: boolean; error?: string } | null>(
			"const done = arguments[arguments.length - 1]; " +
				"const ev = arguments[0]; " +
				"const hasPayload = arguments.length > 2; " +
				"const payload = hasPayload ? arguments[1] : undefined; " +
				"Promise.resolve(hasPayload ? window.__vulpi__.emit(ev, payload) : window.__vulpi__.emit(ev)).then(" +
				"() => done({ ok: true }), " +
				"(err) => done({ ok: false, error: err && err.message ? err.message : String(err) })" +
				");",
			scriptArgs,
		);
		if (res && typeof res === "object" && res.ok === false) {
			throw new VulpiError("invalid_response", res.error ?? `emit("${event}") failed`);
		}
	}

	listen(): Unsubscribe {
		throw new VulpiError(
			"invalid_argument",
			"WebDriverAutomationDriver does not stream live callbacks; poll via eval() instead.",
		);
	}

	async title(): Promise<string> {
		const sid = await this.#ensureSession();
		return await this.#request<string>("GET", `/session/${sid}/title`);
	}

	async waitForSelector(selector: string, timeoutMs = 5000): Promise<{ elementId: string }> {
		const sid = await this.#ensureSession();
		const deadline = Date.now() + timeoutMs;
		let lastErr: unknown;
		while (Date.now() < deadline) {
			try {
				const found = await this.#request<Record<string, string>>(
					"POST",
					`/session/${sid}/element`,
					{ using: "css selector", value: selector },
				);
				const elementId = Object.values(found)[0];
				if (elementId) return { elementId };
			} catch (err) {
				lastErr = err;
			}
			await new Promise((r) => setTimeout(r, 25));
		}
		throw new VulpiError(
			"timeout",
			`Timed out waiting for selector "${selector}": ${String(lastErr ?? "not found")}`,
		);
	}

	async textContent(selector: string): Promise<string> {
		const sid = await this.#ensureSession();
		const { elementId } = await this.waitForSelector(selector, 1000);
		return await this.#request<string>("GET", `/session/${sid}/element/${elementId}/text`);
	}

	async click(selector: string): Promise<void> {
		const sid = await this.#ensureSession();
		const { elementId } = await this.waitForSelector(selector, 1000);
		await this.#request("POST", `/session/${sid}/element/${elementId}/click`, {});
	}

	async close(): Promise<void> {
		if (!this.#sessionId) return;
		const sid = this.#sessionId;
		this.#sessionId = null;
		await this.#request("DELETE", `/session/${sid}`);
	}
}

export function createAutomationSession(
	options:
		| ({ mode: "bridge" } & BridgeDriverOptions)
		| ({ mode: "webdriver" } & WebDriverOptions),
): AutomationDriver {
	if (options.mode === "webdriver") {
		return new WebDriverAutomationDriver(options);
	}
	return createBridgeAutomationDriver(options);
}

export interface WebKitWebDriverSessionOptions {
	/** Existing WebDriver URL; when omitted, `WebKitWebDriver` is spawned locally. */
	endpointUrl?: string;
	/** Path or command for WebKitWebDriver (defaults to `"WebKitWebDriver"`). */
	webdriverBinary?: string;
	/** Extra CLI args for WebKitWebDriver (defaults to `["--port", String(port)]`). */
	webdriverArgs?: string[];
	/** Port for spawned WebKitWebDriver (allocates an ephemeral free port if omitted). */
	port?: number;
	host?: string;
	/** Optional Vulpi app binary passed via `webkitgtk:browserOptions.binary`. */
	appBinary?: string;
	appArgs?: string[];
	cwd?: string;
	env?: Record<string, string | undefined>;
	capabilities?: Record<string, unknown>;
	startupTimeoutMs?: number;
	fetchImpl?: typeof fetch;
	spawnImpl?: typeof spawn;
}

export interface WebDriverSessionHandle {
	readonly driver: WebDriverAutomationDriver;
	readonly endpointUrl: string;
	readonly sessionId: string;
	readonly env: Record<string, string>;
	readonly process: ChildProcess | null;
	stop(): Promise<void>;
}

async function allocateFreePort(host = "127.0.0.1"): Promise<number> {
	return await new Promise<number>((resolve, reject) => {
		const srv = net.createServer();
		srv.once("error", reject);
		srv.listen(0, host, () => {
			const addr = srv.address();
			const port = typeof addr === "object" && addr ? addr.port : 0;
			srv.close((err) => {
				if (err) reject(err);
				else resolve(port);
			});
		});
	});
}

async function waitForWebDriverStatus(
	endpointUrl: string,
	fetchImpl: typeof fetch,
	timeoutMs: number,
	getExitError: () => Error | null,
): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	let lastErr: unknown;
	while (Date.now() < deadline) {
		const exitErr = getExitError();
		if (exitErr) throw exitErr;
		try {
			const res = await fetchImpl(`${endpointUrl}/status`);
			if (res.ok) return;
			lastErr = new Error(`status ${res.status}`);
		} catch (err) {
			lastErr = err;
		}
		await new Promise((r) => setTimeout(r, 40));
	}
	throw new VulpiError(
		"timeout",
		`WebKitWebDriver did not become ready at ${endpointUrl} within ${timeoutMs}ms: ${String(lastErr ?? "unknown")}`,
	);
}

/**
 * Launches (or connects to) `WebKitWebDriver` with `VULPI_WEBVIEW_AUTOMATION=1`
 * and starts an active `WebDriverAutomationDriver` session ready for E2E specs.
 */
export async function createWebDriverSession(
	options: WebKitWebDriverSessionOptions = {},
): Promise<WebDriverSessionHandle> {
	const host = options.host ?? "127.0.0.1";
	const fetchImpl = options.fetchImpl ?? fetch;
	const spawnImpl = options.spawnImpl ?? spawn;
	const startupTimeoutMs = options.startupTimeoutMs ?? 10_000;
	const webdriverEnv: Record<string, string> = {
		VULPI_WEBVIEW_AUTOMATION: "1",
	};

	let endpointUrl = options.endpointUrl?.replace(/\/+$/, "");
	let child: ChildProcess | null = null;
	let exitError: Error | null = null;

	if (!endpointUrl) {
		const port = options.port ?? (await allocateFreePort(host));
		endpointUrl = `http://${host}:${port}`;
		const bin = options.webdriverBinary ?? "WebKitWebDriver";
		const args = options.webdriverArgs ?? ["--port", String(port)];
		const mergedEnv: Record<string, string | undefined> = {
			...process.env,
			...webdriverEnv,
			...options.env,
		};
		child = spawnImpl(bin, args, {
			cwd: options.cwd,
			env: mergedEnv,
			stdio: "ignore",
		});
		child.once("error", (err) => {
			exitError = new VulpiError(
				"invalid_response",
				`Failed to launch ${bin}: ${err.message}`,
				{ cause: err },
			);
		});
		child.once("exit", (code, signal) => {
			if (!exitError) {
				exitError = new VulpiError(
					"invalid_response",
					`${bin} exited before ready (code=${String(code)}, signal=${String(signal)})`,
				);
			}
		});
	}

	const capabilities: Record<string, unknown> = { ...(options.capabilities ?? {}) };
	if (options.appBinary && !capabilities["webkitgtk:browserOptions"]) {
		capabilities["webkitgtk:browserOptions"] = {
			binary: options.appBinary,
			...(options.appArgs ? { args: options.appArgs } : {}),
		};
	}

	const stop = async () => {
		await driver.close().catch(() => undefined);
		if (child && !child.killed && child.exitCode === null) {
			child.kill("SIGTERM");
			await new Promise<void>((resolve) => {
				const timer = setTimeout(() => {
					if (child && child.exitCode === null) {
						child.kill("SIGKILL");
					}
					resolve();
				}, 1500);
				child?.once("exit", () => {
					clearTimeout(timer);
					resolve();
				});
			});
		}
	};

	const driver = new WebDriverAutomationDriver({
		endpointUrl,
		capabilities,
		fetchImpl,
	});

	try {
		await waitForWebDriverStatus(endpointUrl, fetchImpl, startupTimeoutMs, () => exitError);
		const sessionId = await driver.startSession();
		return {
			driver,
			endpointUrl,
			sessionId,
			env: webdriverEnv,
			process: child,
			stop,
		};
	} catch (err) {
		await stop();
		throw err;
	}
}
