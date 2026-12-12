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
  const guarded = (payload: unknown) => {
    if (cancelled) return;
    (handler as VulpiHandler)(payload);
  };
  const result = subscribe.call(bridge, event, guarded);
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

/**
 * Streaming channel over `listen`: subscribes on construction and forwards
 * payloads in delivery order to the settable `onmessage` handler. `close()`
 * unsubscribes exactly once (idempotent); payloads after close are dropped.
 */
export class Channel<TPayload = unknown> {
  onmessage: VulpiHandler<TPayload> | null = null;
  readonly event: string;
  #unsubscribe: Unsubscribe;
  #closed = false;

  constructor(event: string) {
    if (typeof event !== "string" || event.length === 0) {
      throw new VulpiError("invalid_argument", "Channel: event must be a non-empty string");
    }
    this.event = event;
    this.#unsubscribe = listen<TPayload>(event, (payload) => {
      if (this.#closed) return;
      this.onmessage?.(payload);
    });
  }

  get closed(): boolean {
    return this.#closed;
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#unsubscribe();
  }
}

export function createChannel<TPayload = unknown>(event: string): Channel<TPayload> {
  return new Channel<TPayload>(event);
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

/**
 * Typed plugin clients for the native adapters in Vulpi core
 * (`vulpi.plugins.adapters`). They invoke the exact capability command
 * names through the existing `invoke` bridge and use the native string
 * payload formats — no JSON argument wrapping:
 *
 * | Command | Payload | Native result |
 * |---|---|---|
 * | `fs.read` | relative path | file contents |
 * | `fs.write` | `"<path>\\n<content>"` | `"ok"` |
 * | `fs.list` | relative path, or `""` for the root | entries joined by `"\\n"` |
 * | `log.write` | `"<level>:<message>"` (native default is `info`) | rendered log line |
 * | `os.info` | ignored (no payload sent) | flat JSON object as a string |
 * | `storage.get` | storage key | stored value |
 * | `storage.set` | `"<key>\n<value>"` | `"ok"` |
 * | `storage.delete` | storage key | `"ok"` |
 * | `i18n.locale` | ignored (no payload sent) | flat JSON object as a string |
 * | `http.get` | absolute URL | response body (native-enforced allowlist) |
 *
 * Like core, the bridge is not yet injected by the native host, so these
 * reject with `bridge_unavailable` outside a Vulpi webview (or without
 * an installed mock bridge) and propagate native/bridge errors unchanged.
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

const LOG_LEVELS: readonly LogLevel[] = ["debug", "info", "warn", "error"];

/** Locale information returned by `i18n.locale`, mirroring `i18n.info()` in core. */
export interface LocaleInfo {
  locale: string;
  language: string;
  region: string;
  encoding: string;
  timezone: string;
}

/** Host information returned by `os.info`, mirroring `osinfo.Info` in core. */
export interface OsInfo {
  os_name: string;
  arch: string;
  hostname: string;
  home_dir: string;
  temp_dir: string;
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

/** `fs.read`: payload is the relative path; resolves with the file contents. */
export async function fsRead(path: string): Promise<string> {
  requirePath(path, "fs.read");
  return invoke<string>("fs.read", path);
}

/**
 * `fs.write`: payload is `"<path>\\n<content>"` (content may contain
 * newlines and may be empty); resolves with the native `"ok"` result.
 */
export async function fsWrite(path: string, content: string): Promise<string> {
  requirePath(path, "fs.write");
  if (typeof content !== "string") {
    throw new VulpiError("invalid_argument", "fs.write: content must be a string");
  }
  return invoke<string>("fs.write", `${path}\n${content}`);
}

/**
 * `fs.list`: payload is the relative path, or `""` for the root; the
 * native `"\\n"`-joined entries are parsed into an array (`""` -> `[]`).
 */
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

/**
 * `log.write`: payload is `"<level>:<message>"`, e.g. `"warn:low disk"`.
 * Resolves with the rendered log line returned by the native adapter.
 */
export async function logWrite(message: string, level: LogLevel = "info"): Promise<string> {
  if (typeof message !== "string") {
    throw new VulpiError("invalid_argument", "log.write: message must be a string");
  }
  if (!LOG_LEVELS.includes(level)) {
    throw new VulpiError(
      "invalid_argument",
      `log.write: level must be one of ${LOG_LEVELS.join(", ")}`,
    );
  }
  return invoke<string>("log.write", `${level}:${message}`);
}

/**
 * `os.info`: sends no payload and parses the native flat-JSON string
 * result into an {@link OsInfo}. A bridge that already returns an object
 * is accepted as-is; invalid JSON throws `VulpiError(invalid_response)`.
 */
export async function osInfo(): Promise<OsInfo> {
  const raw = await invoke<unknown>("os.info");
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch (cause) {
      throw new VulpiError("invalid_response", "os.info: bridge returned invalid JSON", { cause });
    }
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new VulpiError("invalid_response", "os.info: bridge returned a non-object result", {
      cause: raw,
    });
  }
  return parsed as OsInfo;
}

/** `storage.get`: payload is the key; resolves with the stored value. */
export async function storageGet(key: string): Promise<string> {
  requireStorageKey(key, "storage.get");
  return invoke<string>("storage.get", key);
}

/**
 * `storage.set`: payload is `"<key>\n<value>"` (value may contain
 * newlines and may be empty); resolves with the native `"ok"` result.
 */
export async function storageSet(key: string, value: string): Promise<string> {
  requireStorageKey(key, "storage.set");
  if (typeof value !== "string") {
    throw new VulpiError("invalid_argument", "storage.set: value must be a string");
  }
  return invoke<string>("storage.set", `${key}\n${value}`);
}

/** `storage.delete`: payload is the key; resolves with the native `"ok"` result. */
export async function storageDelete(key: string): Promise<string> {
  requireStorageKey(key, "storage.delete");
  return invoke<string>("storage.delete", key);
}

/**
 * `i18n.locale`: sends no payload and parses the native flat-JSON string
 * result into a {@link LocaleInfo}. A bridge that already returns an object
 * is accepted as-is; invalid JSON throws `VulpiError(invalid_response)`.
 */
export async function i18nLocale(): Promise<LocaleInfo> {
  const raw = await invoke<unknown>("i18n.locale");
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch (cause) {
      throw new VulpiError("invalid_response", "i18n.locale: bridge returned invalid JSON", { cause });
    }
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new VulpiError("invalid_response", "i18n.locale: bridge returned a non-object result", {
      cause: raw,
    });
  }
  return parsed as LocaleInfo;
}

/**
 * `http.get`: payload is the absolute URL; resolves with the response
 * body. Which hosts may be fetched is decided natively by the http
 * plugin's allowlist (https only, except loopback), so this client only
 * checks the payload shape and propagates native errors unchanged.
 */
export async function httpGet(url: string): Promise<string> {
  if (typeof url !== "string" || url.length === 0) {
    throw new VulpiError("invalid_argument", "http.get: url must be a non-empty string");
  }
  if (url.includes("\n") || url.includes("\r")) {
    throw new VulpiError("invalid_argument", "http.get: url must contain no newline");
  }
  return invoke<string>("http.get", url);
}

/** Typed client for the native filesystem plugin (`fs.read`/`fs.write`/`fs.list`). */
export const fs = {
  read: fsRead,
  write: fsWrite,
  list: fsList,
} as const;
export type FsClient = typeof fs;

/** Typed client for the native log plugin (`log.write` with a level). */
export const log = {
  write: logWrite,
  debug: (message: string) => logWrite(message, "debug"),
  info: (message: string) => logWrite(message, "info"),
  warn: (message: string) => logWrite(message, "warn"),
  error: (message: string) => logWrite(message, "error"),
} as const;
export type LogClient = typeof log;

/** Typed client for the native OS-info plugin (`os.info`). */
export const os = {
  info: osInfo,
} as const;
export type OsClient = typeof os;

/** Typed client for the native storage plugin (`storage.get`/`storage.set`/`storage.delete`). */
export const storage = {
  get: storageGet,
  set: storageSet,
  delete: storageDelete,
} as const;
export type StorageClient = typeof storage;

/** Typed client for the native i18n plugin (`i18n.locale`). */
export const i18n = {
  locale: i18nLocale,
} as const;
export type I18nClient = typeof i18n;

/** Typed client for the native http plugin (`http.get`, native host allowlist). */
export const http = {
  get: httpGet,
} as const;
export type HttpClient = typeof http;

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
