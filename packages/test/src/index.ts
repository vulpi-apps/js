import {
	decodeBinaryEnvelope,
	encodeBinaryEnvelope,
	VulpiError,
	type InvokeOptions,
	type NativeChannelHandlers,
	type Unsubscribe,
	type VulpiBridge,
	type VulpiHandler,
} from "@vulpi-apps/api";

export type MockHandler = (
	args: unknown,
	options?: InvokeOptions,
) => unknown | Promise<unknown>;
export type MockHandlers = Record<string, MockHandler | unknown>;

export interface MockCall {
	type: "invoke" | "invokeBinary" | "cancel" | "listen" | "emit";
	command?: string;
	event?: string;
	id?: string;
	args?: unknown;
	payload?: unknown;
	origin?: string;
}

export interface MockBridgeOptions {
	/** Simulate capability allowlist enforcement (`undefined` allows all registered handlers). */
	grantedCapabilities?: readonly string[];
	/** Simulate capability denylist (overrides `grantedCapabilities`). */
	deniedCapabilities?: readonly string[];
	/** Expected origin for per-frame origin verification. */
	expectedOrigin?: string;
	/** Active sender origin simulated on bridge calls. */
	currentOrigin?: string;
	/** Explicitly allowlisted subframe origins. */
	allowSubframeOrigins?: readonly string[];
}

export interface MockChannelAck {
	channel_id: string;
	credits: number;
}

export interface MockBridge extends VulpiBridge {
	readonly calls: MockCall[];
	readonly cancelledIds: string[];
	readonly channelAcks: MockChannelAck[];
	setOrigin(origin: string): void;
	emit(event: string, payload?: unknown): Promise<void>;
	emitDeepLink(url: string): Promise<void>;
	emitBackPressed(payload?: unknown): Promise<void>;
	emitKeyboardWillShow(heightPx?: number, durationMs?: number): Promise<void>;
	emitKeyboardWillHide(durationMs?: number): Promise<void>;
	install(): Unsubscribe;
	listenerCount(event: string): number;
	clearCalls(): void;
}

type AnyGlobal = {
	window?: { __vulpi__?: VulpiBridge };
	__vulpi__?: VulpiBridge;
};

export function isOriginAllowed(
	senderOrigin: string,
	expectedOrigin: string,
	allowSubframeOrigins: readonly string[] = [],
): boolean {
	if (!expectedOrigin && allowSubframeOrigins.length === 0) {
		return true;
	}
	if (!senderOrigin) {
		return false;
	}
	if (senderOrigin === expectedOrigin) {
		return true;
	}
	return allowSubframeOrigins.includes(senderOrigin);
}

/**
 * In-memory bridge for browser/Node tests and local development.
 * Unknown invoke commands fail closed, mirroring `vulpi.ipc` dispatch.
 */
export function createMockBridge(
	handlers: MockHandlers = {},
	options: MockBridgeOptions = {},
): MockBridge {
	const calls: MockCall[] = [];
	const cancelledIds: string[] = [];
	const channelAcks: MockChannelAck[] = [];
	const listeners = new Map<string, Set<VulpiHandler>>();
	let currentOrigin = options.currentOrigin ?? options.expectedOrigin ?? "";

	function assertPolicy(command: string): void {
		if (options.expectedOrigin !== undefined || (options.allowSubframeOrigins?.length ?? 0) > 0) {
			if (
				!isOriginAllowed(
					currentOrigin,
					options.expectedOrigin ?? "",
					options.allowSubframeOrigins ?? [],
				)
			) {
				throw new VulpiError(
					"origin_denied",
					`webview: origin "${currentOrigin}" denied for bridge message`,
				);
			}
		}
		if (options.deniedCapabilities?.includes(command)) {
			throw new VulpiError(
				"capability_denied",
				`webview: capability denied for command "${command}"`,
			);
		}
		if (
			options.grantedCapabilities !== undefined &&
			!options.grantedCapabilities.includes("*") &&
			!options.grantedCapabilities.includes(command)
		) {
			throw new VulpiError(
				"capability_denied",
				`webview: capability denied for command "${command}"`,
			);
		}
	}

	const mock: MockBridge = {
		calls,
		cancelledIds,
		channelAcks,

		setOrigin(origin: string) {
			currentOrigin = origin;
		},

		async invoke(command: string, args?: unknown, invokeOpts?: InvokeOptions) {
			calls.push({
				type: "invoke",
				command,
				args,
				...(options.expectedOrigin !== undefined ? { origin: currentOrigin } : {}),
			});
			if (command === "ipc.cancel") {
				const id = String(args ?? "");
				if (id) cancelledIds.push(id);
				if (command in handlers) {
					const entry = handlers[command];
					return typeof entry === "function"
						? await (entry as MockHandler)(args, invokeOpts)
						: entry;
				}
				return true;
			}
			if (command === "ipc.channel_ack") {
				let parsedAck: { channel_id?: string; id?: string; credits?: number } | null = null;
				if (typeof args === "string") {
					try {
						parsedAck = JSON.parse(args) as { channel_id?: string; id?: string; credits?: number };
					} catch {
						parsedAck = null;
					}
				} else if (args && typeof args === "object") {
					parsedAck = args as { channel_id?: string; id?: string; credits?: number };
				}
				const chId = parsedAck?.channel_id ?? parsedAck?.id ?? "";
				const credits = typeof parsedAck?.credits === "number" ? parsedAck.credits : 0;
				if (chId && credits > 0) {
					channelAcks.push({ channel_id: chId, credits });
				}
				if (command in handlers) {
					assertPolicy(command);
					const entry = handlers[command];
					return typeof entry === "function"
						? await (entry as MockHandler)(args, invokeOpts)
						: entry;
				}
				return JSON.stringify({
					ok: true,
					channel_id: chId,
					credits,
					available_credits: credits,
					seq: channelAcks.length,
				});
			}
			assertPolicy(command);
			if (!(command in handlers)) {
				throw new VulpiError("unknown_command", `ipc: unknown command "${command}"`);
			}
			const entry = handlers[command];
			return typeof entry === "function"
				? await (entry as MockHandler)(args, invokeOpts)
				: entry;
		},

		async invokeBinary(
			command: string,
			bytes: Uint8Array,
			mimeType?: string,
			invokeOpts?: InvokeOptions,
		) {
			const env = encodeBinaryEnvelope(
				bytes,
				mimeType ?? "application/octet-stream",
				undefined,
				invokeOpts?.args,
			);
			calls.push({ type: "invokeBinary", command, args: env });
			assertPolicy(command);
			if (!(command in handlers)) {
				throw new VulpiError("unknown_command", `ipc: unknown command "${command}"`);
			}
			const entry = handlers[command];
			if (typeof entry === "function") {
				return await (entry as MockHandler)(JSON.stringify(env), invokeOpts);
			}
			return entry;
		},

		cancel(id: string) {
			calls.push({ type: "cancel", id });
			cancelledIds.push(id);
			return true;
		},

		listen(event: string, handler: VulpiHandler) {
			calls.push({ type: "listen", event });
			let set = listeners.get(event);
			if (!set) {
				set = new Set();
				listeners.set(event, set);
			}
			set.add(handler);
			return () => {
				set.delete(handler);
				if (set.size === 0) listeners.delete(event);
			};
		},

		listenChannel(id: string, channelHandlers: NativeChannelHandlers) {
			const unsubs: Unsubscribe[] = [];
			if (channelHandlers.onData) {
				unsubs.push(mock.listen!(`channel:${id}:data`, channelHandlers.onData) as Unsubscribe);
			}
			if (channelHandlers.onEnd) {
				unsubs.push(mock.listen!(`channel:${id}:end`, channelHandlers.onEnd) as Unsubscribe);
			}
			if (channelHandlers.onError) {
				unsubs.push(mock.listen!(`channel:${id}:error`, channelHandlers.onError) as Unsubscribe);
			}
			return () => {
				for (const unsub of unsubs) unsub();
			};
		},

		async emit(event: string, payload?: unknown) {
			calls.push({ type: "emit", event, payload });
			const set = listeners.get(event);
			if (!set) return;
			for (const handler of [...set]) handler(payload);
		},

		async emitDeepLink(url: string) {
			await mock.emit("deep-link://new-url", JSON.stringify({ url }));
		},

		async emitBackPressed(payload: unknown = {}) {
			await mock.emit("mobile:back_pressed", payload);
		},

		async emitKeyboardWillShow(heightPx = 300, durationMs = 250) {
			await mock.emit(
				"keyboard:will_show",
				JSON.stringify({ visible: true, height_px: heightPx, duration_ms: durationMs }),
			);
		},

		async emitKeyboardWillHide(durationMs = 250) {
			await mock.emit(
				"keyboard:will_hide",
				JSON.stringify({ visible: false, height_px: 0, duration_ms: durationMs }),
			);
		},

		install() {
			const g = globalThis as unknown as AnyGlobal;
			const prevWindow = g.window;
			const prevBridge = prevWindow?.__vulpi__;
			const prevGlobal = g.__vulpi__;
			if (typeof g.window !== "object" || g.window === null) g.window = {};
			g.window.__vulpi__ = mock;
			g.__vulpi__ = mock;
			return () => {
				if (g.window) {
					if (prevBridge === undefined) delete g.window.__vulpi__;
					else g.window.__vulpi__ = prevBridge;
				}
				if (prevWindow === undefined && g.window && Object.keys(g.window).length === 0) {
					delete g.window;
				}
				if (prevGlobal === undefined) delete g.__vulpi__;
				else g.__vulpi__ = prevGlobal;
			};
		},

		listenerCount(event: string) {
			return listeners.get(event)?.size ?? 0;
		},

		clearCalls() {
			calls.length = 0;
			cancelledIds.length = 0;
			channelAcks.length = 0;
		},
	};
	return mock;
}

export async function assertCapabilityDenied(
	fn: () => unknown | Promise<unknown>,
	command?: string,
): Promise<VulpiError> {
	let caught: unknown;
	try {
		await fn();
	} catch (err) {
		caught = err;
	}
	if (!(caught instanceof VulpiError) || caught.code !== "capability_denied") {
		throw new Error(
			`Expected VulpiError("capability_denied")${command ? ` for "${command}"` : ""}, got: ${String(caught)}`,
		);
	}
	if (command && !caught.message.includes(command)) {
		throw new Error(
			`Expected capability_denied error message to mention "${command}", got: "${caught.message}"`,
		);
	}
	return caught;
}

export async function assertOriginDenied(
	fn: () => unknown | Promise<unknown>,
): Promise<VulpiError> {
	let caught: unknown;
	try {
		await fn();
	} catch (err) {
		caught = err;
	}
	if (!(caught instanceof VulpiError) || caught.code !== "origin_denied") {
		throw new Error(`Expected VulpiError("origin_denied"), got: ${String(caught)}`);
	}
	return caught;
}

export function assertIpcCalled(
	mock: MockBridge,
	command: string,
	expectedArgs?: unknown,
): MockCall {
	const found = mock.calls.find(
		(call) =>
			(call.type === "invoke" || call.type === "invokeBinary") && call.command === command,
	);
	if (!found) {
		throw new Error(`Expected IPC command "${command}" to have been invoked`);
	}
	if (expectedArgs !== undefined) {
		const actual = JSON.stringify(found.args);
		const expected = JSON.stringify(expectedArgs);
		if (actual !== expected) {
			throw new Error(
				`Expected IPC "${command}" args ${expected}, got ${actual}`,
			);
		}
	}
	return found;
}

export interface IpcFixture {
	command: string;
	payload?: string;
	response: unknown;
}

export function createIpcFixtureHarness(
	fixtures: readonly IpcFixture[],
	options: MockBridgeOptions = {},
): MockBridge {
	const handlers: MockHandlers = {};
	for (const fixture of fixtures) {
		handlers[fixture.command] = (args: unknown) => {
			if (fixture.payload !== undefined && args !== fixture.payload) {
				throw new VulpiError(
					"invalid_argument",
					`Fixture mismatch for "${fixture.command}": expected ${JSON.stringify(fixture.payload)}, got ${JSON.stringify(args)}`,
				);
			}
			return typeof fixture.response === "function"
				? (fixture.response as MockHandler)(args)
				: fixture.response;
		};
	}
	return createMockBridge(handlers, options);
}

export { decodeBinaryEnvelope };
