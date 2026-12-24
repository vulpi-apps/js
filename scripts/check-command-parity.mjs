#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const COMMANDS_MANIFEST_PATH = path.join(root, "packages", "api", "commands.json");

function walkTsFiles(dir, out = []) {
	if (!fs.existsSync(dir)) return out;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			walkTsFiles(full, out);
		} else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) {
			out.push(full);
		}
	}
	return out;
}

const INVOKE_RE =
	/\b(?:invoke|invokeBinary|invokeRaw|hasCapability|invokeCommand)\s*(?:<[^>]*>)?\s*\(\s*["']([a-z0-9_.-]+)["']/g;

export function collectJsCommands(packagesDir = path.join(root, "packages")) {
	const found = new Map();
	for (const pkg of fs.readdirSync(packagesDir, { withFileTypes: true })) {
		if (!pkg.isDirectory()) continue;
		const srcDir = path.join(packagesDir, pkg.name, "src");
		for (const file of walkTsFiles(srcDir)) {
			const rel = path.relative(packagesDir, file);
			const text = fs.readFileSync(file, "utf8");
			for (const match of text.matchAll(INVOKE_RE)) {
				const cmd = match[1];
				if (!found.has(cmd)) found.set(cmd, new Set());
				found.get(cmd).add(rel);
			}
		}
	}
	return found;
}

export function loadCommandManifest(manifestPath = COMMANDS_MANIFEST_PATH) {
	assert.ok(fs.existsSync(manifestPath), `Missing command manifest: ${manifestPath}`);
	const parsed = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
	assert.equal(parsed.schema_version, 1, "Expected commands.json schema_version === 1");
	assert.ok(Array.isArray(parsed.adapter_commands), "commands.json missing adapter_commands array");
	assert.ok(Array.isArray(parsed.builtin_commands), "commands.json missing builtin_commands array");
	return parsed;
}

export function parseUpstreamManifest(raw) {
	const builtin_commands = [];
	const adapter_commands = [];
	for (const line of raw.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		if (trimmed.startsWith("builtin:")) {
			builtin_commands.push(trimmed.slice("builtin:".length).trim());
		} else if (trimmed.startsWith("adapter:")) {
			adapter_commands.push(trimmed.slice("adapter:".length).trim());
		} else {
			throw new Error(`Unexpected upstream manifest line: ${trimmed}`);
		}
	}
	return { builtin_commands, adapter_commands };
}

export function checkCommandParity(options = {}) {
	const manifestPath = options.manifestPath ?? COMMANDS_MANIFEST_PATH;
	const packagesDir = options.packagesDir ?? path.join(root, "packages");
	const manifest = loadCommandManifest(manifestPath);

	if (options.vulpiDir) {
		const upstreamManifestPath = path.join(
			options.vulpiDir,
			"plugins",
			"adapters",
			"commands.manifest",
		);
		const upstreamJsonPath = path.join(options.vulpiDir, "plugins", "adapters", "commands.json");
		if (fs.existsSync(upstreamManifestPath)) {
			const upstream = parseUpstreamManifest(fs.readFileSync(upstreamManifestPath, "utf8"));
			assert.deepEqual(
				manifest.builtin_commands,
				upstream.builtin_commands,
				`packages/api/commands.json builtin_commands differ from ${upstreamManifestPath}`,
			);
			assert.deepEqual(
				manifest.adapter_commands,
				upstream.adapter_commands,
				`packages/api/commands.json adapter_commands differ from ${upstreamManifestPath}`,
			);
		} else if (fs.existsSync(upstreamJsonPath)) {
			assert.equal(
				fs.readFileSync(manifestPath, "utf8"),
				fs.readFileSync(upstreamJsonPath, "utf8"),
				`packages/api/commands.json differs from ${upstreamJsonPath}`,
			);
		} else {
			assert.fail(`Missing upstream V command manifest in ${options.vulpiDir}/plugins/adapters`);
		}
	}

	const expectedSet = new Set([...manifest.adapter_commands, ...manifest.builtin_commands]);
	const jsCommands = collectJsCommands(packagesDir);
	const jsSet = new Set(jsCommands.keys());

	const unregisteredInV = [...jsSet].filter((cmd) => !expectedSet.has(cmd)).sort();
	const unwrappedInJs = [...expectedSet].filter((cmd) => !jsSet.has(cmd)).sort();

	assert.deepEqual(
		unregisteredInV,
		[],
		`JS packages invoke commands not registered in Vulpi V adapters: ${unregisteredInV.join(", ")}`,
	);
	assert.deepEqual(
		unwrappedInJs,
		[],
		`Vulpi V commands missing a JS wrapper in @vulpi-apps/*: ${unwrappedInJs.join(", ")}`,
	);

	return {
		total: expectedSet.size,
		adapterCount: manifest.adapter_commands.length,
		builtinCount: manifest.builtin_commands.length,
	};
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const args = process.argv.slice(2);
	let vulpiDir = process.env.VULPI_REPO_DIR ?? null;
	for (let i = 0; i < args.length; i += 1) {
		if (args[i] === "--vulpi") vulpiDir = args[++i];
	}
	const defaultSibling = path.resolve(root, "..", "vulpi");
	if (
		!vulpiDir &&
		(fs.existsSync(path.join(defaultSibling, "plugins", "adapters", "commands.manifest")) ||
			fs.existsSync(path.join(defaultSibling, "plugins", "adapters", "commands.json")))
	) {
		vulpiDir = defaultSibling;
	}
	const result = checkCommandParity({ vulpiDir });
	console.log(
		`Command parity verified (${result.total} commands: ${result.adapterCount} adapter + ${result.builtinCount} builtin)`,
	);
}
