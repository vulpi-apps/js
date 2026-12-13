#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CLI_SCHEMAS_DIR = path.join(root, "packages", "cli", "schemas", "v1");
export const SCHEMA_NAMES = Object.freeze([
	"vulpi.config.schema.json",
	"capabilities.schema.json",
	"updater.schema.json",
	"resource-manifest.schema.json",
]);
export const DRAFT_2020_12 = "https://json-schema.org/draft/2020-12/schema";

export function validateBundledSchemas(schemasDir = CLI_SCHEMAS_DIR) {
	const results = [];
	for (const name of SCHEMA_NAMES) {
		const p = path.join(schemasDir, name);
		assert.ok(fs.existsSync(p), `Missing bundled schema: ${p}`);
		const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
		assert.equal(parsed.$schema, DRAFT_2020_12, `${name}: expected Draft 2020-12 $schema`);
		assert.equal(
			parsed.$id,
			`https://vulpi-apps.github.io/schemas/v1/${name}`,
			`${name}: unexpected $id "${parsed.$id}"`,
		);
		assert.ok(typeof parsed.title === "string" && parsed.title.length > 0, `${name}: missing title`);
		results.push({ name, path: p, id: parsed.$id });
	}
	return results;
}

export function syncSchemasFrom(vulpiDir, options = {}) {
	const srcDir = path.join(vulpiDir, "schemas", "v1");
	const checkOnly = Boolean(options.checkOnly);
	const destDir = options.destDir ?? CLI_SCHEMAS_DIR;
	fs.mkdirSync(destDir, { recursive: true });
	for (const name of SCHEMA_NAMES) {
		const srcPath = path.join(srcDir, name);
		const destPath = path.join(destDir, name);
		assert.ok(fs.existsSync(srcPath), `Missing upstream schema: ${srcPath}`);
		const srcText = fs.readFileSync(srcPath, "utf8");
		if (checkOnly) {
			const destText = fs.existsSync(destPath) ? fs.readFileSync(destPath, "utf8") : "";
			assert.equal(destText, srcText, `Bundled schema ${name} differs from ${srcPath}`);
		} else {
			fs.writeFileSync(destPath, srcText, "utf8");
		}
	}
	return validateBundledSchemas(destDir);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const args = process.argv.slice(2);
	let fromDir = process.env.VULPI_REPO_DIR ?? null;
	let checkOnly = false;
	for (let i = 0; i < args.length; i += 1) {
		if (args[i] === "--from") fromDir = args[++i];
		else if (args[i] === "--check") checkOnly = true;
	}
	const defaultSibling = path.resolve(root, "..", "vulpi");
	if (fromDir) {
		const synced = syncSchemasFrom(fromDir, { checkOnly });
		console.log(`Schemas ${checkOnly ? "verified" : "synced"} (${synced.length} Draft 2020-12 schemas)`);
	} else if (checkOnly && fs.existsSync(path.join(defaultSibling, "schemas", "v1"))) {
		const verified = syncSchemasFrom(defaultSibling, { checkOnly: true });
		console.log(`Schemas matched upstream vulpi (${verified.length} Draft 2020-12 schemas)`);
	} else {
		const validated = validateBundledSchemas();
		console.log(`Validated ${validated.length} bundled Draft 2020-12 schemas`);
	}
}
