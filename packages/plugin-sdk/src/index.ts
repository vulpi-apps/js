import {
	invoke,
	listen,
	VulpiError,
	type InvokeOptions,
	type Unsubscribe,
	type VulpiHandler,
} from "@vulpi-apps/api";

export interface PluginManifest {
	/** Unique plugin identifier (e.g. `my-org.my-plugin`). */
	name: string;
	/** SemVer version (`MAJOR.MINOR.PATCH[-prerelease][+build]`). */
	version: string;
	/** Explicit capabilities declared by this plugin (deny-by-default). */
	capabilities: readonly string[];
	/** Untrusted is the zero/default state; trust must be explicitly granted. */
	trusted?: boolean;
	description?: string;
}

export interface PluginContext {
	readonly manifest: PluginManifest;
	invoke<T = unknown>(command: string, args?: unknown, options?: InvokeOptions): Promise<T>;
	listen<TPayload = unknown>(event: string, handler: VulpiHandler<TPayload>): Unsubscribe;
}

export interface VulpiPlugin<TApi = Record<string, unknown>> {
	readonly manifest: PluginManifest;
	setup(ctx: PluginContext): TApi;
	teardown?(): void | Promise<void>;
}

const SEMVER_RE =
	/^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function isSemver(version: string): boolean {
	return typeof version === "string" && SEMVER_RE.test(version);
}

export function validatePluginManifest(manifest: PluginManifest): void {
	if (!manifest || typeof manifest !== "object") {
		throw new VulpiError("invalid_argument", "plugin manifest must be an object");
	}
	if (typeof manifest.name !== "string" || manifest.name.trim().length === 0) {
		throw new VulpiError("invalid_argument", "plugin name must not be empty");
	}
	if (!isSemver(manifest.version)) {
		throw new VulpiError(
			"invalid_argument",
			`plugin version "${manifest.version}" is not semver-ish (want MAJOR.MINOR.PATCH)`,
		);
	}
	if (!Array.isArray(manifest.capabilities)) {
		throw new VulpiError("invalid_argument", "plugin capabilities must be an array");
	}
	const seen = new Set<string>();
	for (const cap of manifest.capabilities) {
		if (typeof cap !== "string" || cap.trim().length === 0) {
			throw new VulpiError(
				"invalid_argument",
				`plugin "${manifest.name}" declares an empty capability`,
			);
		}
		if (seen.has(cap)) {
			throw new VulpiError(
				"invalid_argument",
				`plugin "${manifest.name}" declares capability "${cap}" more than once`,
			);
		}
		seen.add(cap);
	}
}

export function requirePluginCapability(manifest: PluginManifest, capability: string): void {
	validatePluginManifest(manifest);
	if (!manifest.capabilities.includes(capability)) {
		throw new VulpiError(
			"capability_denied",
			`plugin "${manifest.name}" does not declare capability "${capability}"`,
		);
	}
}

export function createPluginContext(manifest: PluginManifest): PluginContext {
	validatePluginManifest(manifest);
	const frozenManifest: PluginManifest = Object.freeze({
		...manifest,
		capabilities: Object.freeze([...manifest.capabilities]),
		trusted: Boolean(manifest.trusted),
	});
	return {
		manifest: frozenManifest,
		invoke<T = unknown>(command: string, args?: unknown, options?: InvokeOptions) {
			requirePluginCapability(frozenManifest, command);
			return invoke<T>(command, args, options);
		},
		listen<TPayload = unknown>(event: string, handler: VulpiHandler<TPayload>) {
			return listen<TPayload>(event, handler);
		},
	};
}

export function definePlugin<TApi = Record<string, unknown>>(
	definition: VulpiPlugin<TApi>,
): {
	readonly manifest: PluginManifest;
	init(): TApi;
	shutdown(): Promise<void>;
} {
	validatePluginManifest(definition.manifest);
	return {
		manifest: definition.manifest,
		init() {
			const ctx = createPluginContext(definition.manifest);
			return definition.setup(ctx);
		},
		async shutdown() {
			await definition.teardown?.();
		},
	};
}
