import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface VulpiProjectConfig {
	name?: string;
	app_id?: string;
	entry?: string;
	distDir?: string;
	devUrl?: string;
	remote?: {
		csp?: string;
		allow_remote?: boolean;
		navigation_allowlist?: string[];
	};
}

export interface CodegenOptions {
	enabled?: boolean;
	/** Custom CLI command argv (defaults to `["vulpi", "codegen"]`). */
	command?: string[];
	/** Extra file paths or extensions to watch during `vite dev`. */
	watchExtensions?: string[];
	/** Custom callback invoked instead of spawning `vulpi codegen`. */
	run?: (context: { root: string; reason: "build" | "watch"; changedFile?: string }) => void | Promise<void>;
}

export interface VulpiVitePluginOptions {
	/** Project root containing `vulpi.config.json` (defaults to Vite `root`). */
	projectRoot?: string;
	/** Emit `vulpi-assets-manifest.json` during build (default `true`). */
	emitManifest?: boolean;
	/** Filename for the generated asset manifest inside build output. */
	manifestFileName?: string;
	/** File written during `vite dev` so `vulpi dev` discovers the active HMR URL. */
	devUrlFile?: string;
	/** Optional callback notified when the dev server URL is known. */
	onDevUrl?: (url: string) => void;
	/** TypeScript bindings codegen hook for `buildStart` and `vite dev` file changes. */
	codegen?: boolean | CodegenOptions;
}

export type ViteHmrOption =
	| boolean
	| {
			protocol?: string;
			host?: string;
			port?: number;
			path?: string;
			timeout?: number;
			overlay?: boolean;
			clientPort?: number;
			server?: unknown;
	  };

export interface ViteBuildPatch {
	outDir?: string;
	target?: string | string[] | false;
}

export interface ViteServerPatch {
	port?: number;
	strictPort?: boolean;
	host?: string | boolean;
	hmr?: ViteHmrOption;
}

export interface ViteConfigPatch {
	root?: string;
	base?: string;
	command?: "build" | "serve";
	build?: ViteBuildPatch;
	server?: ViteServerPatch;
}

export interface ViteMinimalConfig {
	root?: string;
	base?: string;
	command?: "build" | "serve";
	plugins?: unknown[];
	worker?: {
		format?: "es" | "iife";
		[key: string]: unknown;
	};
	build?: {
		outDir?: string;
		target?: string | string[] | false;
		[key: string]: unknown;
	};
	server?: {
		port?: number;
		strictPort?: boolean;
		host?: string | boolean;
		hmr?: ViteHmrOption;
	};
}

export interface ViteResolvedConfig {
	root: string;
	base: string;
	command: "build" | "serve";
	build: {
		outDir: string;
	};
}

export interface ViteMinimalServer {
	httpServer?: {
		address(): { port: number; address: string } | string | null;
		once(event: "listening", listener: () => void): void;
	} | null;
	watcher?: {
		on(event: "change" | "add" | "unlink", listener: (filePath: string) => void): void;
	};
	config: ViteResolvedConfig;
}

export interface ViteBundleEntry {
	type?: string;
	fileName?: string;
	source?: string | Uint8Array;
	code?: string;
}

export interface VitePluginContextLike {
	emitFile?(file: { type: "asset"; fileName: string; source: string }): void;
}

export interface VulpiAssetManifestEntry {
	fileName: string;
	mimeType: string;
	size: number;
}

export interface VulpiAssetManifest {
	schema: "vulpi-assets/1";
	appId: string;
	base: string;
	csp: string | null;
	assets: VulpiAssetManifestEntry[];
}

const MIME_BY_EXT: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "application/javascript; charset=utf-8",
	".mjs": "application/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".avif": "image/avif",
	".bmp": "image/bmp",
	".woff2": "font/woff2",
	".otf": "font/otf",
	".wasm": "application/wasm",
	".mp3": "audio/mpeg",
	".wav": "audio/wav",
	".ogg": "audio/ogg",
	".opus": "audio/opus",
	".m4a": "audio/mp4",
	".aac": "audio/aac",
	".flac": "audio/flac",
	".weba": "audio/webm",
	".mp4": "video/mp4",
	".m4v": "video/mp4",
	".webm": "video/webm",
	".ogv": "video/ogg",
	".mov": "video/quicktime",
	".csv": "text/csv; charset=utf-8",
	".md": "text/markdown; charset=utf-8",
	".txt": "text/plain; charset=utf-8",
};

export function inferMimeType(fileName: string): string {
	const ext = path.extname(fileName).toLowerCase();
	return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

export function loadVulpiConfig(projectRoot: string): VulpiProjectConfig | null {
	const configPath = path.join(projectRoot, "vulpi.config.json");
	if (!fs.existsSync(configPath)) {
		return null;
	}
	const raw = fs.readFileSync(configPath, "utf8");
	return JSON.parse(raw) as VulpiProjectConfig;
}

export function resolveDevServerUrl(
	address: { port: number; address: string } | string | null | undefined,
	fallbackPort = 5173,
): string {
	if (process.env.VULPI_DEV_URL) {
		return process.env.VULPI_DEV_URL;
	}
	if (typeof address === "string" && address.length > 0) {
		return address;
	}
	if (address && typeof address === "object" && typeof address.port === "number") {
		const host =
			address.address === "::" || address.address === "0.0.0.0" || !address.address
				? "127.0.0.1"
				: address.address;
		return `http://${host}:${address.port}`;
	}
	return `http://127.0.0.1:${fallbackPort}`;
}

export function createAssetManifest(
	bundle: Record<string, ViteBundleEntry>,
	options: { appId?: string; base?: string; csp?: string | null } = {},
): VulpiAssetManifest {
	const assets: VulpiAssetManifestEntry[] = [];
	for (const [key, item] of Object.entries(bundle)) {
		const fileName = item.fileName ?? key;
		const content = item.source ?? item.code ?? "";
		const size =
			typeof content === "string"
				? Buffer.byteLength(content, "utf8")
				: content.byteLength;
		assets.push({
			fileName,
			mimeType: inferMimeType(fileName),
			size,
		});
	}
	assets.sort((a, b) => a.fileName.localeCompare(b.fileName));
	return {
		schema: "vulpi-assets/1",
		appId: options.appId ?? "vulpi",
		base: options.base ?? "./",
		csp: options.csp ?? null,
		assets,
	};
}

function normalizeCodegenOptions(codegen?: boolean | CodegenOptions): CodegenOptions {
	if (!codegen) {
		return { enabled: false };
	}
	if (codegen === true) {
		return { enabled: true };
	}
	return { enabled: codegen.enabled ?? true, ...codegen };
}

async function runCodegenHook(
	opts: CodegenOptions,
	ctx: { root: string; reason: "build" | "watch"; changedFile?: string },
): Promise<void> {
	if (!opts.enabled) return;
	if (typeof opts.run === "function") {
		await opts.run(ctx);
		return;
	}
	const cmd = opts.command && opts.command.length > 0 ? opts.command : ["vulpi", "codegen"];
	const [bin, ...args] = cmd;
	if (!bin) return;
	const res = spawnSync(bin, args, {
		cwd: ctx.root,
		stdio: "inherit",
	});
	if (res.error) {
		throw res.error;
	}
	if (typeof res.status === "number" && res.status !== 0) {
		throw new Error(`${bin} ${args.join(" ")} exited with code ${res.status}`);
	}
}

export function vulpiVitePlugin(options: VulpiVitePluginOptions = {}) {
	const emitManifest = options.emitManifest ?? true;
	const manifestFileName = options.manifestFileName ?? "vulpi-assets-manifest.json";
	const devUrlFileRel = options.devUrlFile ?? path.join(".vulpi", "dev-url");
	const codegenOpts = normalizeCodegenOptions(options.codegen);

	let resolvedRoot = options.projectRoot ?? process.cwd();
	let resolvedBase = "./";
	let vulpiCfg: VulpiProjectConfig | null = null;

	return {
		name: "@vulpi-apps/vite-plugin",

		config(userConfig: ViteMinimalConfig, env?: { command?: "build" | "serve" }): ViteConfigPatch {
			const root = options.projectRoot ?? userConfig.root ?? process.cwd();
			const cfg = loadVulpiConfig(root);
			const isBuild = (env?.command ?? userConfig.command) === "build";
			const patch: ViteConfigPatch = {};

			if (isBuild && userConfig.base === undefined) {
				patch.base = "./";
			}
			if (cfg?.distDir && !userConfig.build?.outDir) {
				patch.build = { outDir: cfg.distDir };
			}
			if (!isBuild && cfg?.devUrl && !userConfig.server?.port) {
				try {
					const parsed = new URL(cfg.devUrl);
					const port = Number(parsed.port);
					if (Number.isInteger(port) && port > 0) {
						patch.server = {
							...(userConfig.server?.hmr !== undefined ? { hmr: userConfig.server.hmr } : {}),
							port,
							strictPort: true,
						};
					}
				} catch {
					// Ignore non-URL devUrl
				}
			}
			return patch;
		},

		configResolved(config: ViteResolvedConfig) {
			resolvedRoot = options.projectRoot ?? config.root;
			resolvedBase = config.base ?? "./";
			vulpiCfg = loadVulpiConfig(resolvedRoot);
		},

		async buildStart() {
			await runCodegenHook(codegenOpts, { root: resolvedRoot, reason: "build" });
		},

		configureServer(server: ViteMinimalServer) {
			const root = options.projectRoot ?? server.config?.root ?? resolvedRoot;
			const notifyUrl = (url: string) => {
				const outPath = path.resolve(root, devUrlFileRel);
				fs.mkdirSync(path.dirname(outPath), { recursive: true });
				fs.writeFileSync(outPath, `${url}\n`, "utf8");
				options.onDevUrl?.(url);
			};

			if (server.httpServer) {
				server.httpServer.once("listening", () => {
					const url = resolveDevServerUrl(server.httpServer?.address());
					notifyUrl(url);
				});
			} else {
				notifyUrl(resolveDevServerUrl(undefined));
			}

			if (codegenOpts.enabled && server.watcher) {
				const watchExts = new Set(codegenOpts.watchExtensions ?? [".v"]);
				const onFsEvent = (filePath: string) => {
					const ext = path.extname(filePath).toLowerCase();
					if (watchExts.has(ext) || path.basename(filePath) === "vulpi.config.json") {
						void runCodegenHook(codegenOpts, {
							root,
							reason: "watch",
							changedFile: filePath,
						});
					}
				};
				server.watcher.on("change", onFsEvent);
				server.watcher.on("add", onFsEvent);
			}
		},

		generateBundle(
			this: VitePluginContextLike,
			_outputOptions: unknown,
			bundle: Record<string, ViteBundleEntry>,
		) {
			if (!emitManifest) return;
			const manifest = createAssetManifest(bundle, {
				appId: vulpiCfg?.app_id ?? vulpiCfg?.name ?? "vulpi",
				base: resolvedBase,
				csp: vulpiCfg?.remote?.csp ?? null,
			});
			const source = JSON.stringify(manifest, null, 2) + "\n";
			if (typeof this.emitFile === "function") {
				this.emitFile({
					type: "asset",
					fileName: manifestFileName,
					source,
				});
			} else {
				bundle[manifestFileName] = {
					type: "asset",
					fileName: manifestFileName,
					source,
				};
			}
		},
	};
}

export default vulpiVitePlugin;
