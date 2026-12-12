/**
 * @vulpi-apps/sdk — TypeScript SDK for Vulpi applications.
 *
 * Status: pre-release and unpublished. The native side (Vulpi core,
 * `vulpi.ipc`) routes commands by name and fails closed on unknown
 * commands, but core does not yet inject a `window.__vulpi__` bridge
 * (JS SDK is level 1 / backlog in core STATUS.md). This package defines
 * the expected bridge contract so apps and tests can code against it
 * today; when no bridge is present every entry point fails explicitly
 * instead of silently doing nothing.
 */

export type VulpiErrorCode =
  | "bridge_unavailable"
  | "invalid_argument"
  | "unknown_command"
  | "unknown_event"
  | string;

export class VulpiError extends Error {
  readonly code: VulpiErrorCode;
  override readonly cause: unknown;

  constructor(code: VulpiErrorCode, message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = "VulpiError";
    this.code = code;
    this.cause = options?.cause;
  }
}

export type VulpiHandler<TPayload = unknown> = (payload: TPayload) => void;
export type Unsubscribe = () => void;

/** Bridge the native webview host is expected to inject as `window.__vulpi__`. */
export interface VulpiBridge {
  invoke(command: string, args?: unknown): Promise<unknown>;
  listen?(event: string, handler: VulpiHandler): Unsubscribe | Promise<Unsubscribe>;
  emit?(event: string, payload?: unknown): Promise<void> | void;
  /** Aliases accepted from hosts that use on/off naming. */
  on?(event: string, handler: VulpiHandler): Unsubscribe | Promise<Unsubscribe>;
}

export interface VulpiGlobal {
  __vulpi__?: VulpiBridge;
}

type AnyGlobal = {
  window?: VulpiGlobal;
  __vulpi__?: VulpiBridge;
};

function resolveBridge(): VulpiBridge | undefined {
  const g = globalThis as unknown as AnyGlobal;
  return g.window?.__vulpi__ ?? g.__vulpi__;
}

export function getBridge(): VulpiBridge {
  const bridge = resolveBridge();
  if (!bridge || typeof bridge.invoke !== "function") {
    throw new VulpiError(
      "bridge_unavailable",
      "Vulpi bridge unavailable: window.__vulpi__ is not present. " +
        "Run inside a Vulpi webview or install createMockBridge() in tests.",
    );
  }
  return bridge;
}

export function isBridgeAvailable(): boolean {
  try {
    getBridge();
    return true;
  } catch {
    return false;
  }
}

export async function invoke<T = unknown>(command: string, args?: unknown): Promise<T> {
  if (typeof command !== "string" || command.length === 0) {
    throw new VulpiError("invalid_argument", "invoke: command must be a non-empty string");
  }
  const bridge = getBridge();
  return (await bridge.invoke(command, args)) as T;
}

export function listen<TPayload = unknown>(
  event: string,
  handler: VulpiHandler<TPayload>,
): Unsubscribe {
  if (typeof event !== "string" || event.length === 0) {
    throw new VulpiError("invalid_argument", "listen: event must be a non-empty string");
  }
  if (typeof handler !== "function") {
    throw new VulpiError("invalid_argument", "listen: handler must be a function");
  }
  const bridge = getBridge();
  const subscribe = bridge.listen ?? bridge.on;
  if (typeof subscribe !== "function") {
    throw new VulpiError(
      "bridge_unavailable",
      "Vulpi bridge unavailable: bridge does not implement listen(event, handler)",
    );
  }
  let cleanup: Unsubscribe | undefined;
  let cancelled = false;
  const result = subscribe.call(bridge, event, handler as VulpiHandler);
  if (result instanceof Promise) {
    result.then(
      (fn) => {
        if (cancelled) fn();
        else cleanup = fn;
      },
      () => undefined,
    );
  } else {
    cleanup = result;
  }
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    cancelled = true;
    cleanup?.();
  };
}

export async function emit(event: string, payload?: unknown): Promise<void> {
  if (typeof event !== "string" || event.length === 0) {
    throw new VulpiError("invalid_argument", "emit: event must be a non-empty string");
  }
  const bridge = getBridge();
  if (typeof bridge.emit !== "function") {
    throw new VulpiError(
      "bridge_unavailable",
      "Vulpi bridge unavailable: bridge does not implement emit(event, payload)",
    );
  }
  await bridge.emit(event, payload);
}

export type MockHandler = (args: unknown) => unknown | Promise<unknown>;
export type MockHandlers = Record<string, MockHandler | unknown>;

export interface MockCall {
  type: "invoke" | "listen" | "emit";
  command?: string;
  event?: string;
  args?: unknown;
  payload?: unknown;
}

export interface MockBridge extends VulpiBridge {
  readonly calls: MockCall[];
  /** Deliver an event to local listeners (simulates native -> web). */
  emit(event: string, payload?: unknown): Promise<void>;
  /** Install as window.__vulpi__ (and globalThis.__vulpi__); returns uninstall. */
  install(): Unsubscribe;
  listenerCount(event: string): number;
  clearCalls(): void;
}

/**
 * In-memory bridge for browser tests and local development.
 * Unknown invoke commands fail closed, mirroring `vulpi.ipc` dispatch.
 */
export function createMockBridge(handlers: MockHandlers = {}): MockBridge {
  const calls: MockCall[] = [];
  const listeners = new Map<string, Set<VulpiHandler>>();

  const mock: MockBridge = {
    calls,

    async invoke(command: string, args?: unknown) {
      calls.push({ type: "invoke", command, args });
      if (!(command in handlers)) {
        throw new VulpiError("unknown_command", `ipc: unknown command "${command}"`);
      }
      const entry = handlers[command];
      return typeof entry === "function" ? await (entry as MockHandler)(args) : entry;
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

    async emit(event: string, payload?: unknown) {
      calls.push({ type: "emit", event, payload });
      const set = listeners.get(event);
      if (!set) return;
      for (const handler of [...set]) handler(payload);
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
    },
  };
  return mock;
}

declare global {
  interface Window {
    __vulpi__?: VulpiBridge;
  }
}
