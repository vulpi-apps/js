import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packagesDir = path.join(root, "packages");

for (const entry of fs.readdirSync(packagesDir, { withFileTypes: true })) {
	if (!entry.isDirectory()) continue;
	const pkgDir = path.join(packagesDir, entry.name);
	fs.rmSync(path.join(pkgDir, "dist"), { recursive: true, force: true });
	fs.rmSync(path.join(pkgDir, "tsconfig.tsbuildinfo"), { force: true });
}

for (const name of fs.readdirSync(root)) {
	if (name.endsWith(".tgz") || name === "sbom.cdx.json" || name === ".tmp-tarballs") {
		fs.rmSync(path.join(root, name), { recursive: true, force: true });
	}
}
