import { execFile, spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import { promisify } from "node:util";
import {
	VulpiError,
	type InvokeOptions,
	type Unsubscribe,
	type VulpiBridge,
	type VulpiHandler,
} from "@vulpi-apps/api";

const execFileAsync = promisify(execFile);

export type AutomationPlatform = "linux" | "win32" | "darwin";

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

function stripTrailingSlashes(url: string): string {
	let end = url.length;
	while (end > 0 && url.charCodeAt(end - 1) === 47) {
		end -= 1;
	}
	return end === url.length ? url : url.slice(0, end);
}

/**
 * Minimal W3C WebDriver HTTP client for live display/headless E2E runs across
 * Linux (`WebKitWebDriver`), Windows (`msedgedriver` in WebView2 mode), and
 * macOS (`vulpi.automation` test-only loopback bridge driver).
 */
export class WebDriverAutomationDriver implements AutomationDriver {
	readonly mode = "webdriver" as const;
	readonly #baseUrl: string;
	readonly #fetch: typeof fetch;
	readonly #capabilities: Record<string, unknown>;
	#sessionId: string | null = null;

	constructor(options: WebDriverOptions) {
		this.#baseUrl = stripTrailingSlashes(options.endpointUrl);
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

export interface DriverCompatibilityCheck {
	readonly compatible: boolean;
	readonly driverVersion: string;
	readonly runtimeVersion: string;
	readonly driverMajor: number | null;
	readonly runtimeMajor: number | null;
	readonly message?: string;
}

/**
 * Extracts the major version number from version strings like
 * `"Microsoft Edge WebDriver 134.0.3124.51 (...)"` or `"134.0.3124.85"`.
 */
export function parseDriverMajorVersion(versionOutput: string): number | null {
	const match = /\b(\d+)\.\d+/.exec(String(versionOutput ?? ""));
	if (!match) return null;
	const major = Number(match[1]);
	return Number.isInteger(major) && major > 0 ? major : null;
}

/**
 * Checks whether `msedgedriver` and the installed Microsoft Edge WebView2
 * Runtime share the same major version, returning a clear actionable message
 * when mismatched.
 */
export function checkWebView2DriverCompatibility(
	driverVersion: string,
	runtimeVersion: string,
): DriverCompatibilityCheck {
	const driverMajor = parseDriverMajorVersion(driverVersion);
	const runtimeMajor = parseDriverMajorVersion(runtimeVersion);
	if (driverMajor === null) {
		return {
			compatible: false,
			driverVersion,
			runtimeVersion,
			driverMajor: null,
			runtimeMajor,
			message: `Could not parse msedgedriver version "${driverVersion}". Ensure msedgedriver matches WebView2 Runtime "${runtimeVersion}".`,
		};
	}
	if (runtimeMajor === null) {
		return {
			compatible: false,
			driverVersion,
			runtimeVersion,
			driverMajor,
			runtimeMajor: null,
			message: `Could not parse installed WebView2 Runtime version "${runtimeVersion}". Install Microsoft Edge WebView2 Runtime ${driverMajor}.x to match msedgedriver.`,
		};
	}
	if (driverMajor !== runtimeMajor) {
		return {
			compatible: false,
			driverVersion,
			runtimeVersion,
			driverMajor,
			runtimeMajor,
			message:
				`msedgedriver version ${driverVersion} (major ${driverMajor}) does not match installed WebView2 Runtime version ${runtimeVersion} (major ${runtimeMajor}). ` +
				`Download matching msedgedriver ${runtimeMajor}.x from https://developer.microsoft.com/en-us/microsoft-edge/tools/webdriver/ or set MSEDGEDRIVER_PATH.`,
		};
	}
	return {
		compatible: true,
		driverVersion,
		runtimeVersion,
		driverMajor,
		runtimeMajor,
	};
}

export function buildPlatformCapabilities(
	platform: AutomationPlatform,
	options: {
		appBinary?: string;
		appArgs?: string[];
		debuggerAddress?: string;
		capabilities?: Record<string, unknown>;
	},
): Record<string, unknown> {
	const capabilities: Record<string, unknown> = { ...(options.capabilities ?? {}) };
	if (platform === "win32") {
		if (!capabilities.browserName) {
			capabilities.browserName = "webview2";
		}
		if (!capabilities["ms:edgeOptions"]) {
			const edgeOpts: Record<string, unknown> = {};
			if (options.appBinary) {
				edgeOpts.binary = options.appBinary;
			}
			if (options.appArgs && options.appArgs.length > 0) {
				edgeOpts.args = options.appArgs;
			}
			if (options.debuggerAddress) {
				edgeOpts.debuggerAddress = options.debuggerAddress;
			}
			if (Object.keys(edgeOpts).length > 0) {
				capabilities["ms:edgeOptions"] = edgeOpts;
			}
		}
		return capabilities;
	}
	if (platform === "darwin") {
		if (!capabilities.browserName) {
			capabilities.browserName = "vulpi-bridge";
		}
		if (!capabilities.platformName) {
			capabilities.platformName = "darwin";
		}
		return capabilities;
	}
	if (options.appBinary && !capabilities["webkitgtk:browserOptions"]) {
		capabilities["webkitgtk:browserOptions"] = {
			binary: options.appBinary,
			...(options.appArgs ? { args: options.appArgs } : {}),
		};
	}
	return capabilities;
}

export interface WebKitWebDriverSessionOptions {
	/** Target automation platform (`"auto"` detects `process.platform`). */
	platform?: "auto" | AutomationPlatform;
	/** Existing WebDriver URL; when omitted, a platform driver/test app is spawned locally. */
	endpointUrl?: string;
	/** Path or command for the WebDriver binary (`WebKitWebDriver` on Linux, `msedgedriver` on Windows). */
	webdriverBinary?: string;
	/** Extra CLI args for the spawned driver binary. */
	webdriverArgs?: string[];
	/** Port for spawned driver or macOS test bridge (allocates an ephemeral free port if omitted). */
	port?: number;
	host?: string;
	/** Optional Vulpi app binary (`webkitgtk:browserOptions.binary` on Linux, `ms:edgeOptions.binary` on Windows, spawned with `VULPI_AUTOMATION_PORT` on macOS). */
	appBinary?: string;
	appArgs?: string[];
	/** Optional WebView2 `debuggerAddress` (Windows attach mode). */
	debuggerAddress?: string;
	/** Explicit driver version string (used for Windows compatibility check or tests). */
	driverVersion?: string;
	/** Explicit WebView2 Runtime version string (used for Windows compatibility check or tests). */
	runtimeVersion?: string;
	/** Custom driver version detector (Windows). */
	detectDriverVersion?: (bin: string) => Promise<string>;
	/** Custom WebView2 Runtime version detector (Windows). */
	detectRuntimeVersion?: () => Promise<string>;
	/** Skip Windows `msedgedriver` / WebView2 Runtime major version check. */
	skipVersionCheck?: boolean;
	cwd?: string;
	env?: Record<string, string | undefined>;
	capabilities?: Record<string, unknown>;
	startupTimeoutMs?: number;
	fetchImpl?: typeof fetch;
	spawnImpl?: typeof spawn;
}

export type CrossPlatformWebDriverSessionOptions = WebKitWebDriverSessionOptions;

export interface WebDriverSessionHandle {
	readonly platform: AutomationPlatform;
	readonly driver: WebDriverAutomationDriver;
	readonly endpointUrl: string;
	readonly sessionId: string;
	readonly env: Record<string, string>;
	readonly process: ChildProcess | null;
	stop(): Promise<void>;
}

function resolveAutomationPlatform(
	explicit: "auto" | AutomationPlatform | undefined,
): AutomationPlatform {
	if (explicit && explicit !== "auto") {
		return explicit;
	}
	if (process.platform === "win32") return "win32";
	if (process.platform === "darwin") return "darwin";
	return "linux";
}

async function defaultDetectEdgeDriverVersion(bin: string): Promise<string> {
	const { stdout, stderr } = await execFileAsync(bin, ["--version"], { timeout: 5000 });
	return `${stdout}\n${stderr}`.trim();
}

async function defaultDetectWebView2RuntimeVersion(): Promise<string> {
	if (process.env.WEBVIEW2_RUNTIME_VERSION) {
		return process.env.WEBVIEW2_RUNTIME_VERSION.trim();
	}
	const keys = [
		"HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
		"HKCU\\SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
		"HKLM\\SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
	];
	for (const key of keys) {
		try {
			const { stdout } = await execFileAsync("reg", ["query", key, "/v", "pv"], {
				timeout: 5000,
			});
			const match = /pv\s+REG_SZ\s+([^\r\n]+)/i.exec(stdout);
			if (match?.[1]) {
				return match[1].trim();
			}
		} catch {
			// Try next registry hive
		}
	}
	return "";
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
	platform: AutomationPlatform,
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
	const label =
		platform === "win32"
			? "msedgedriver (WebView2)"
			: platform === "darwin"
				? "macOS test bridge driver (ensure the app is a test/debug build or compiled with -d vulpi_allow_automation; release builds strip automation entry points)"
				: "WebKitWebDriver";
	throw new VulpiError(
		"timeout",
		`${label} did not become ready at ${endpointUrl} within ${timeoutMs}ms: ${String(lastErr ?? "unknown")}`,
	);
}

/**
 * Launches (or connects to) the platform automation backend behind one
 * cross-platform W3C WebDriver JS API:
 * - Linux: `WebKitWebDriver` (`webkitgtk:browserOptions`)
 * - Windows: `msedgedriver` in WebView2 mode (`browserName: "webview2"`,
 *   `ms:edgeOptions`) with automatic driver/runtime major-version checking
 * - macOS: `vulpi.automation` loopback bridge driver (compiled only into test
 *   builds; stripped from release builds)
 */
export async function createWebDriverSession(
	options: WebKitWebDriverSessionOptions = {},
): Promise<WebDriverSessionHandle> {
	const platform = resolveAutomationPlatform(options.platform);
	const host = options.host ?? "127.0.0.1";
	const fetchImpl = options.fetchImpl ?? fetch;
	const spawnImpl = options.spawnImpl ?? spawn;
	const startupTimeoutMs = options.startupTimeoutMs ?? 10_000;
	const webdriverEnv: Record<string, string> = {
		VULPI_WEBVIEW_AUTOMATION: "1",
	};

	let endpointUrl =
		options.endpointUrl !== undefined ? stripTrailingSlashes(options.endpointUrl) : undefined;
	let child: ChildProcess | null = null;
	let exitError: Error | null = null;

	// Windows WebView2: verify msedgedriver major version matches installed WebView2 Runtime.
	if (platform === "win32" && !options.skipVersionCheck) {
		const driverBin =
			options.webdriverBinary ?? process.env.MSEDGEDRIVER_PATH ?? "msedgedriver.exe";
		const shouldCheck =
			!endpointUrl ||
			options.driverVersion !== undefined ||
			options.runtimeVersion !== undefined ||
			options.detectDriverVersion !== undefined ||
			options.detectRuntimeVersion !== undefined;
		if (shouldCheck) {
			const driverVer =
				options.driverVersion ??
				(options.detectDriverVersion
					? await options.detectDriverVersion(driverBin)
					: await defaultDetectEdgeDriverVersion(driverBin).catch((err) => {
							throw new VulpiError(
								"invalid_argument",
								`Failed to query ${driverBin} --version: ${String(err)}. Install msedgedriver matching your WebView2 Runtime or set MSEDGEDRIVER_PATH.`,
								{ cause: err },
							);
						}));
			const runtimeVer =
				options.runtimeVersion ??
				(options.detectRuntimeVersion
					? await options.detectRuntimeVersion()
					: await defaultDetectWebView2RuntimeVersion());
			if (runtimeVer) {
				const compat = checkWebView2DriverCompatibility(driverVer, runtimeVer);
				if (!compat.compatible) {
					throw new VulpiError("invalid_argument", compat.message!);
				}
			}
		}
	}

	if (!endpointUrl) {
		const port = options.port ?? (await allocateFreePort(host));
		endpointUrl = `http://${host}:${port}`;

		let bin: string;
		let args: string[];
		if (platform === "win32") {
			bin = options.webdriverBinary ?? process.env.MSEDGEDRIVER_PATH ?? "msedgedriver.exe";
			args = options.webdriverArgs ?? [`--port=${port}`];
		} else if (platform === "darwin") {
			if (!options.appBinary && !options.webdriverBinary) {
				throw new VulpiError(
					"invalid_argument",
					"macOS automation requires either endpointUrl or appBinary (built as a test/debug binary or with -d vulpi_allow_automation; release builds strip automation entry points).",
				);
			}
			webdriverEnv.VULPI_AUTOMATION_PORT = String(port);
			bin = options.webdriverBinary ?? options.appBinary!;
			args = options.webdriverArgs ?? options.appArgs ?? [];
		} else {
			bin = options.webdriverBinary ?? "WebKitWebDriver";
			args = options.webdriverArgs ?? ["--port", String(port)];
		}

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
				const hint =
					platform === "darwin"
						? " (note: release builds strip automation entry points; rebuild as debug or with -d vulpi_allow_automation)"
						: "";
				exitError = new VulpiError(
					"invalid_response",
					`${bin} exited before ready (code=${String(code)}, signal=${String(signal)})${hint}`,
				);
			}
		});
	}

	const capabilities = buildPlatformCapabilities(platform, {
		appBinary: options.appBinary,
		appArgs: options.appArgs,
		debuggerAddress: options.debuggerAddress,
		capabilities: options.capabilities,
	});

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
		await waitForWebDriverStatus(
			endpointUrl,
			fetchImpl,
			startupTimeoutMs,
			platform,
			() => exitError,
		);
		const sessionId = await driver.startSession();
		return {
			platform,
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

/**
 * Convenience wrapper for launching a Windows WebView2 session via `msedgedriver`
 * with driver/runtime version compatibility verification.
 */
export async function createWindowsWebView2Session(
	options: Omit<WebKitWebDriverSessionOptions, "platform"> = {},
): Promise<WebDriverSessionHandle> {
	return await createWebDriverSession({ ...options, platform: "win32" });
}

/**
 * Convenience wrapper for connecting to or launching a macOS test-only bridge
 * driver session (stripped from release builds).
 */
export async function createMacOSBridgeSession(
	options: Omit<WebKitWebDriverSessionOptions, "platform"> = {},
): Promise<WebDriverSessionHandle> {
	return await createWebDriverSession({ ...options, platform: "darwin" });
}
