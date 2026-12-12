#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const TARGET_SPECS = Object.freeze({
	"linux-x64": { binaryName: "vulpi", format: "elf" },
	"linux-arm64": { binaryName: "vulpi", format: "elf" },
	"linux-x64-musl": { binaryName: "vulpi", format: "elf" },
	"linux-arm64-musl": { binaryName: "vulpi", format: "elf" },
	"darwin-x64": { binaryName: "vulpi", format: "macho" },
	"darwin-arm64": { binaryName: "vulpi", format: "macho" },
	"win32-x64": { binaryName: "vulpi.exe", format: "pe" },
	"win32-arm64": { binaryName: "vulpi.exe", format: "pe" },
});

export function validateBinaryMagic(filePath, expectedFormat) {
	const fd = fs.openSync(filePath, "r");
	try {
		const buf = Buffer.alloc(4);
		const bytesRead = fs.readSync(fd, buf, 0, 4, 0);
		if (bytesRead < 4) {
			throw new Error(`Binary "${filePath}" is smaller than 4 bytes`);
		}
		if (expectedFormat === "elf") {
			if (buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46) {
				throw new Error(`Expected ELF magic header in "${filePath}", got ${buf.toString("hex")}`);
			}
			return;
		}
		if (expectedFormat === "pe") {
			if (buf[0] !== 0x4d || buf[1] !== 0x5a) {
				throw new Error(`Expected PE/MZ magic header in "${filePath}", got ${buf.toString("hex")}`);
			}
			return;
		}
		if (expectedFormat === "macho") {
			const magicBE = buf.readUInt32BE(0);
			const validMachO = new Set([0xfeedface, 0xcefaedfe, 0xfeedfacf, 0xcffaedfe, 0xcafebabe, 0xbebafeca]);
			if (!validMachO.has(magicBE)) {
				throw new Error(`Expected Mach-O magic header in "${filePath}", got ${buf.toString("hex")}`);
			}
			return;
		}
		throw new Error(`Unknown binary format "${expectedFormat}"`);
	} finally {
		fs.closeSync(fd);
	}
}

export function stageBinary(slug, sourcePath, options = {}) {
	const spec = TARGET_SPECS[slug];
	if (!spec) {
		throw new Error(`Unknown CLI target "${slug}". Valid: ${Object.keys(TARGET_SPECS).join(", ")}`);
	}
	if (!fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
		throw new Error(`Source binary not found: "${sourcePath}"`);
	}
	validateBinaryMagic(sourcePath, spec.format);

	const bytes = fs.readFileSync(sourcePath);
	const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
	if (options.expectedSha256 && options.expectedSha256.toLowerCase() !== sha256) {
		throw new Error(
			`SHA-256 mismatch for "${sourcePath}": expected ${options.expectedSha256}, got ${sha256}`,
		);
	}

	const pkgRoot = options.packagesRoot ?? path.join(root, "packages");
	const binDir = path.join(pkgRoot, `cli-${slug}`, "bin");
	fs.mkdirSync(binDir, { recursive: true });
	const destPath = path.join(binDir, spec.binaryName);
	fs.copyFileSync(sourcePath, destPath);
	if (!slug.startsWith("win32-")) {
		fs.chmodSync(destPath, 0o755);
	}
	fs.rmSync(path.join(binDir, "PLACEHOLDER.json"), { force: true });
	fs.writeFileSync(
		path.join(binDir, "STAGED.json"),
		JSON.stringify(
			{
				target: slug,
				binary: spec.binaryName,
				format: spec.format,
				sha256,
				size: bytes.byteLength,
				stagedAt: new Date().toISOString(),
			},
			null,
			2,
		) + "\n",
	);
	return { target: slug, destPath, sha256, size: bytes.byteLength };
}

function parseArgs(argv) {
	const parsed = { inputDir: null, target: null, binary: null, sha256: null, strictAll: false };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "--input-dir") parsed.inputDir = argv[++i];
		else if (arg === "--target") parsed.target = argv[++i];
		else if (arg === "--binary") parsed.binary = argv[++i];
		else if (arg === "--sha256") parsed.sha256 = argv[++i];
		else if (arg === "--strict-all") parsed.strictAll = true;
		else throw new Error(`Unknown argument: ${arg}`);
	}
	return parsed;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const args = parseArgs(process.argv.slice(2));
	const results = [];
	if (args.target && args.binary) {
		results.push(stageBinary(args.target, args.binary, { expectedSha256: args.sha256 }));
	} else if (args.inputDir) {
		for (const [slug, spec] of Object.entries(TARGET_SPECS)) {
			const candidate1 = path.join(args.inputDir, slug, spec.binaryName);
			const candidate2 = path.join(args.inputDir, `vulpi-${slug}${slug.startsWith("win32-") ? ".exe" : ""}`);
			const found = fs.existsSync(candidate1) ? candidate1 : fs.existsSync(candidate2) ? candidate2 : null;
			if (!found) {
				if (args.strictAll) {
					throw new Error(`Missing release binary for "${slug}" in "${args.inputDir}"`);
				}
				continue;
			}
			results.push(stageBinary(slug, found));
		}
		if (results.length === 0) {
			throw new Error(`No matching Vulpi release binaries found in "${args.inputDir}"`);
		}
	} else {
		console.error(
			"Usage: stage-cli-binaries.mjs --input-dir <dir> [--strict-all] | --target <slug> --binary <path> [--sha256 <hex>]",
		);
		process.exit(2);
	}
	console.log(JSON.stringify({ staged: results }, null, 2));
}
