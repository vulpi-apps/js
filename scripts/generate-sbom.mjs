#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const RESERVED_CAPABILITY_SLUGS = new Set([
	"tray",
	"menu",
	"menus",
	"dialog",
	"dialogs",
	"clipboard",
	"notification",
	"notifications",
	"shortcut",
	"shortcuts",
	"global-shortcut",
	"shell",
	"sidecar",
	"sql",
	"sqlite",
	"secure-storage",
	"keychain",
	"deep-link",
	"autostart",
	"single-instance",
	"window-state",
	"dnd",
	"drag-and-drop",
]);

/** Track C, Wave 2, and Wave 4 thin IPC client wrappers co-attributed to @medvednikov's V modules. */
export const AUTHORIZED_TRACK_C_ADAPTER_SLUGS = new Set([
	"menu",
	"dialog",
	"notification",
	"sidecar",
	"tray",
	"deep-link",
	"single-instance",
	"global-shortcut",
	"autostart",
	"window-state",
	"clipboard",
	"sql",
]);

function toPurl(name, version) {
	return `pkg:npm/${encodeURIComponent(name)}@${version}`;
}

export function generateCycloneDxSbom(options = {}) {
	const rootDir = options.rootDir ?? root;
	const packagesDir = path.join(rootDir, "packages");
	const tarballsDir = options.tarballsDir ?? null;
	const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));

	const components = [];
	const dependencies = [];
	const pkgDirs = fs
		.readdirSync(packagesDir, { withFileTypes: true })
		.filter((d) => d.isDirectory())
		.map((d) => d.name)
		.sort();

	for (const dirName of pkgDirs) {
		const pkgJsonPath = path.join(packagesDir, dirName, "package.json");
		if (!fs.existsSync(pkgJsonPath)) continue;
		const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
		if (dirName.startsWith("plugin-")) {
			const slug = dirName.slice("plugin-".length).toLowerCase();
			if (RESERVED_CAPABILITY_SLUGS.has(slug) && !AUTHORIZED_TRACK_C_ADAPTER_SLUGS.has(slug)) {
				throw new Error(`Forbidden reserved capability package detected: ${dirName}`);
			}
		}

		const purl = toPurl(pkg.name, pkg.version);
		const comp = {
			type: "library",
			"bom-ref": purl,
			name: pkg.name,
			version: pkg.version,
			description: pkg.description ?? "",
			licenses: pkg.license ? [{ license: { id: pkg.license } }] : [],
			purl,
		};

		if (tarballsDir) {
			const tgzName = `${pkg.name.replace(/^@/, "").replace("/", "-")}-${pkg.version}.tgz`;
			const tgzPath = path.join(tarballsDir, tgzName);
			if (fs.existsSync(tgzPath)) {
				const sha256 = crypto.createHash("sha256").update(fs.readFileSync(tgzPath)).digest("hex");
				comp.hashes = [{ alg: "SHA-256", content: sha256 }];
			}
		}

		components.push(comp);

		const deps = [];
		for (const depMap of [pkg.dependencies, pkg.optionalDependencies]) {
			if (!depMap) continue;
			for (const [depName, depVer] of Object.entries(depMap)) {
				if (depName.startsWith("@vulpi-apps/")) {
					deps.push(toPurl(depName, String(depVer).replace(/^[\^~]/, "")));
				}
			}
		}
		dependencies.push({
			ref: purl,
			dependsOn: deps.sort(),
		});
	}

	return {
		$schema: "http://cyclonedx.org/schema/bom-1.5.schema.json",
		bomFormat: "CycloneDX",
		specVersion: "1.5",
		serialNumber: `urn:uuid:${crypto.randomUUID()}`,
		version: 1,
		metadata: {
			timestamp: new Date().toISOString(),
			component: {
				type: "application",
				"bom-ref": toPurl(rootPkg.name, rootPkg.version),
				name: rootPkg.name,
				version: rootPkg.version,
				licenses: rootPkg.license ? [{ license: { id: rootPkg.license } }] : [],
			},
		},
		components,
		dependencies,
	};
}

export function verifyCycloneDxSbom(sbom) {
	const errors = [];
	if (!sbom || typeof sbom !== "object") {
		return ["SBOM is not an object"];
	}
	if (sbom.bomFormat !== "CycloneDX") {
		errors.push(`Invalid bomFormat: ${sbom.bomFormat}`);
	}
	if (sbom.specVersion !== "1.5") {
		errors.push(`Invalid specVersion: ${sbom.specVersion}`);
	}
	if (!Array.isArray(sbom.components) || sbom.components.length === 0) {
		errors.push("SBOM components must be a non-empty array");
	}
	const refs = new Set();
	for (const comp of sbom.components ?? []) {
		if (!comp["bom-ref"] || !comp.name || !comp.version || !comp.purl) {
			errors.push(`Incomplete component: ${JSON.stringify(comp)}`);
			continue;
		}
		if (refs.has(comp["bom-ref"])) {
			errors.push(`Duplicate bom-ref: ${comp["bom-ref"]}`);
		}
		refs.add(comp["bom-ref"]);
		if (comp.name.startsWith("@vulpi-apps/plugin-")) {
			const slug = comp.name.slice("@vulpi-apps/plugin-".length).toLowerCase();
			if (RESERVED_CAPABILITY_SLUGS.has(slug) && !AUTHORIZED_TRACK_C_ADAPTER_SLUGS.has(slug)) {
				errors.push(`Forbidden reserved capability package in SBOM: ${comp.name}`);
			}
		}
	}
	for (const dep of sbom.dependencies ?? []) {
		if (!refs.has(dep.ref)) {
			errors.push(`Dependency ref missing from components: ${dep.ref}`);
		}
		for (const target of dep.dependsOn ?? []) {
			if (!refs.has(target)) {
				errors.push(`Dependency target missing from components: ${target}`);
			}
		}
	}
	return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const args = process.argv.slice(2);
	let outputPath = "sbom.cdx.json";
	let verifyPath = null;
	let tarballsDir = null;

	for (let i = 0; i < args.length; i += 1) {
		if (args[i] === "--output") outputPath = args[++i];
		else if (args[i] === "--verify") verifyPath = args[++i];
		else if (args[i] === "--tarballs-dir") tarballsDir = args[++i];
	}

	if (verifyPath) {
		const loaded = JSON.parse(fs.readFileSync(verifyPath, "utf8"));
		const errs = verifyCycloneDxSbom(loaded);
		if (errs.length > 0) {
			console.error("SBOM verification failed:", errs);
			process.exit(1);
		}
		console.log(`SBOM verified OK (${loaded.components.length} components): ${verifyPath}`);
		process.exit(0);
	}

	const sbom = generateCycloneDxSbom({ tarballsDir });
	const errs = verifyCycloneDxSbom(sbom);
	if (errs.length > 0) {
		console.error("Generated SBOM invalid:", errs);
		process.exit(1);
	}
	fs.writeFileSync(path.resolve(root, outputPath), JSON.stringify(sbom, null, 2) + "\n");
	console.log(`Generated CycloneDX SBOM (${sbom.components.length} components) -> ${outputPath}`);
}
