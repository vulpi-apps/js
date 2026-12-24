#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const TARGET_SPECS = Object.freeze({
	"linux-x64": {
		binaryName: "vulpi",
		format: "elf",
		releaseAsset: (tag) => `vulpi-cli-${tag}-linux-x86_64.tar.gz`,
	},
	"linux-arm64": {
		binaryName: "vulpi",
		format: "elf",
		releaseAsset: (tag) => `vulpi-cli-${tag}-linux-arm64.tar.gz`,
	},
	"linux-x64-musl": {
		binaryName: "vulpi",
		format: "elf",
		releaseAsset: (tag) => `vulpi-cli-${tag}-linux-x86_64-musl.tar.gz`,
	},
	"linux-arm64-musl": {
		binaryName: "vulpi",
		format: "elf",
		releaseAsset: (tag) => `vulpi-cli-${tag}-linux-arm64-musl.tar.gz`,
	},
	"darwin-x64": {
		binaryName: "vulpi",
		format: "macho",
		releaseAsset: (tag) => `vulpi-cli-${tag}-darwin-x86_64.tar.gz`,
	},
	"darwin-arm64": {
		binaryName: "vulpi",
		format: "macho",
		releaseAsset: (tag) => `vulpi-cli-${tag}-darwin-arm64.tar.gz`,
	},
	"win32-x64": {
		binaryName: "vulpi.exe",
		format: "pe",
		releaseAsset: (tag) => `vulpi-cli-${tag}-windows-x86_64.zip`,
	},
	"win32-arm64": {
		binaryName: "vulpi.exe",
		format: "pe",
		optionalBefore: "0.24.0",
		releaseAsset: (tag) => `vulpi-cli-${tag}-windows-arm64.zip`,
	},
});

function compareSemverTag(tag, minVersion) {
	const parse = (v) =>
		String(v)
			.trim()
			.replace(/^v/, "")
			.split("-")[0]
			.split(".")
			.map((n) => Number.parseInt(n, 10) || 0);
	const a = parse(tag);
	const b = parse(minVersion);
	for (let i = 0; i < 3; i += 1) {
		if ((a[i] ?? 0) !== (b[i] ?? 0)) {
			return (a[i] ?? 0) - (b[i] ?? 0);
		}
	}
	return 0;
}

export function parseSha256Sums(content) {
	const sums = new Map();
	for (const line of content.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(trimmed);
		if (!match) {
			throw new Error(`Invalid SHA256SUMS line: "${trimmed}"`);
		}
		sums.set(path.basename(match[2].trim()), match[1].toLowerCase());
	}
	return sums;
}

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
				...(options.releaseTag ? { releaseTag: options.releaseTag } : {}),
				...(options.archiveAsset ? { archiveAsset: options.archiveAsset } : {}),
				...(options.archiveSha256 ? { archiveSha256: options.archiveSha256 } : {}),
				stagedAt: new Date().toISOString(),
			},
			null,
			2,
		) + "\n",
	);
	return { target: slug, destPath, sha256, size: bytes.byteLength };
}

export function resetStagedBinaries(options = {}) {
	const pkgRoot = options.packagesRoot ?? path.join(root, "packages");
	for (const [slug, spec] of Object.entries(TARGET_SPECS)) {
		const binDir = path.join(pkgRoot, `cli-${slug}`, "bin");
		fs.mkdirSync(binDir, { recursive: true });
		fs.rmSync(path.join(binDir, spec.binaryName), { force: true });
		fs.rmSync(path.join(binDir, "STAGED.json"), { force: true });
		fs.writeFileSync(
			path.join(binDir, "PLACEHOLDER.json"),
			JSON.stringify(
				{
					package: `@vulpi-apps/cli-${slug}`,
					target: slug,
					binary: `bin/${spec.binaryName}`,
					staged: false,
					note: "Native vulpi CLI binary is injected during release CI via scripts/stage-cli-binaries.mjs. Never claim verified binaries until CI builds and stages them.",
				},
				null,
				2,
			) + "\n",
		);
	}
}

async function downloadFile(url, destPath, token) {
	const headers = { "User-Agent": "vulpi-apps-js-staging" };
	if (token && url.startsWith("https://github.com/")) {
		headers.Authorization = `Bearer ${token}`;
	}
	const res = await fetch(url, { headers, redirect: "follow" });
	if (!res.ok) {
		throw new Error(`HTTP ${res.status} downloading ${url}`);
	}
	const bytes = new Uint8Array(await res.arrayBuffer());
	fs.writeFileSync(destPath, bytes);
	return bytes;
}

function extractArchive(archivePath, extractDir) {
	fs.mkdirSync(extractDir, { recursive: true });
	if (archivePath.endsWith(".tar.gz") || archivePath.endsWith(".tgz")) {
		execFileSync("tar", ["-xzf", archivePath, "-C", extractDir]);
		return;
	}
	if (archivePath.endsWith(".zip")) {
		if (process.platform === "win32") {
			// Windows 10/11 bsdtar handles zip natively; fallback to PowerShell Expand-Archive
			const tarRes = spawnSync("tar", ["-xf", archivePath, "-C", extractDir], {
				encoding: "utf8",
			});
			if (tarRes.status === 0) return;
			execFileSync("pwsh", [
				"-NoProfile",
				"-Command",
				`Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
			]);
			return;
		}
		const unzipRes = spawnSync("unzip", ["-oq", archivePath, "-d", extractDir], {
			encoding: "utf8",
		});
		if (unzipRes.status === 0) return;
		execFileSync("python3", ["-m", "zipfile", "-e", archivePath, extractDir]);
		return;
	}
	throw new Error(`Unsupported archive extension: ${archivePath}`);
}

function readCliPackageVersion(packagesRoot = path.join(root, "packages")) {
	const cliPkgPath = path.join(packagesRoot, "cli", "package.json");
	if (!fs.existsSync(cliPkgPath)) return "";
	const parsed = JSON.parse(fs.readFileSync(cliPkgPath, "utf8"));
	return typeof parsed.version === "string" ? parsed.version.trim() : "";
}

export async function resolveReleaseTag(tagOrMode, options = {}) {
	if (!tagOrMode) {
		throw new Error("Release tag must be non-empty");
	}
	if (tagOrMode !== "auto" && tagOrMode !== "latest") {
		return tagOrMode;
	}
	const repo = options.repo ?? "vulpi-apps/vulpi";
	const token = options.token ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? "";
	const fetchImpl = options.fetchImpl ?? fetch;
	const headers = {
		"User-Agent": "vulpi-apps-js-staging",
		Accept: "application/vnd.github+json",
	};
	if (token) {
		headers.Authorization = `Bearer ${token}`;
	}

	if (tagOrMode === "auto") {
		const candidates = [];
		const preferred = options.preferredTag?.trim();
		if (preferred && /^v\d+\.\d+\.\d+/.test(preferred)) {
			candidates.push(preferred);
		}
		const cliVersion = options.cliVersion ?? readCliPackageVersion(options.packagesRoot);
		if (cliVersion) {
			const cliTag = `v${cliVersion.replace(/^v/, "")}`;
			if (!candidates.includes(cliTag)) {
				candidates.push(cliTag);
			}
		}
		for (const candidate of candidates) {
			const tagUrl = `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(candidate)}`;
			const res = await fetchImpl(tagUrl, { headers, redirect: "follow" });
			if (res.ok) {
				return candidate;
			}
		}
	}

	const latestUrl = `https://api.github.com/repos/${repo}/releases/latest`;
	const res = await fetchImpl(latestUrl, { headers, redirect: "follow" });
	if (!res.ok) {
		throw new Error(`HTTP ${res.status} resolving latest release from ${latestUrl}`);
	}
	const payload = await res.json();
	if (!payload || typeof payload.tag_name !== "string" || payload.tag_name.length === 0) {
		throw new Error(`Missing tag_name in latest release response from ${latestUrl}`);
	}
	return payload.tag_name;
}

export async function stageFromRelease(tagOrMode, options = {}) {
	const repo = options.repo ?? "vulpi-apps/vulpi";
	const token = options.token ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? "";
	const tag = await resolveReleaseTag(tagOrMode, { ...options, repo, token });
	const baseUrl = `https://github.com/${repo}/releases/download/${tag}`;
	const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vulpi-release-stage-"));
	try {
		const sumsPath = path.join(tmpDir, "SHA256SUMS");
		const sumsBytes = await downloadFile(`${baseUrl}/SHA256SUMS`, sumsPath, token);
		const sumsMap = parseSha256Sums(Buffer.from(sumsBytes).toString("utf8"));

		const results = [];
		for (const [slug, spec] of Object.entries(TARGET_SPECS)) {
			const assetName = spec.releaseAsset(tag);
			const expectedArchiveSha = sumsMap.get(assetName);
			const isOptionalForTag =
				Boolean(spec.optionalBefore) && compareSemverTag(tag, spec.optionalBefore) < 0;
			if (!expectedArchiveSha) {
				if (options.strictAll && !isOptionalForTag) {
					throw new Error(`SHA256SUMS in ${repo}@${tag} missing entry for ${assetName}`);
				}
				continue;
			}
			const archivePath = path.join(tmpDir, assetName);
			const archiveBytes = await downloadFile(`${baseUrl}/${assetName}`, archivePath, token);
			const actualArchiveSha = crypto
				.createHash("sha256")
				.update(archiveBytes)
				.digest("hex");
			if (actualArchiveSha !== expectedArchiveSha) {
				throw new Error(
					`Archive SHA-256 mismatch for ${assetName}: expected ${expectedArchiveSha}, got ${actualArchiveSha}`,
				);
			}
			const extractDir = path.join(tmpDir, "extract", slug);
			extractArchive(archivePath, extractDir);
			const binaryPath = path.join(extractDir, spec.binaryName);
			results.push(
				stageBinary(slug, binaryPath, {
					packagesRoot: options.packagesRoot,
					releaseTag: tag,
					archiveAsset: assetName,
					archiveSha256: actualArchiveSha,
				}),
			);
		}
		if (results.length === 0) {
			throw new Error(`No release binaries staged from ${repo}@${tag}`);
		}
		return results;
	} finally {
		fs.rmSync(tmpDir, { recursive: true, force: true });
	}
}

function parseArgs(argv) {
	const parsed = {
		inputDir: null,
		target: null,
		binary: null,
		sha256: null,
		fromRelease: null,
		preferredTag: null,
		repo: "vulpi-apps/vulpi",
		strictAll: false,
		reset: false,
	};
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "--input-dir") parsed.inputDir = argv[++i];
		else if (arg === "--target") parsed.target = argv[++i];
		else if (arg === "--binary") parsed.binary = argv[++i];
		else if (arg === "--sha256") parsed.sha256 = argv[++i];
		else if (arg === "--from-release") parsed.fromRelease = argv[++i];
		else if (arg === "--preferred-tag") parsed.preferredTag = argv[++i];
		else if (arg === "--repo") parsed.repo = argv[++i];
		else if (arg === "--strict-all") parsed.strictAll = true;
		else if (arg === "--reset") parsed.reset = true;
		else throw new Error(`Unknown argument: ${arg}`);
	}
	return parsed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const args = parseArgs(process.argv.slice(2));
	if (args.reset) {
		resetStagedBinaries();
		console.log("Reset staged binaries back to placeholders.");
		process.exit(0);
	}
	let results = [];
	if (args.fromRelease) {
		results = await stageFromRelease(args.fromRelease, {
			repo: args.repo,
			preferredTag: args.preferredTag,
			strictAll: args.strictAll,
		});
	} else if (args.target && args.binary) {
		results.push(stageBinary(args.target, args.binary, { expectedSha256: args.sha256 }));
	} else if (args.inputDir) {
		for (const [slug, spec] of Object.entries(TARGET_SPECS)) {
			const candidate1 = path.join(args.inputDir, slug, spec.binaryName);
			const candidate2 = path.join(
				args.inputDir,
				`vulpi-${slug}${slug.startsWith("win32-") ? ".exe" : ""}`,
			);
			const found = fs.existsSync(candidate1)
				? candidate1
				: fs.existsSync(candidate2)
					? candidate2
					: null;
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
			"Usage: stage-cli-binaries.mjs --from-release <tag> [--repo <owner/repo>] [--strict-all] | --input-dir <dir> [--strict-all] | --target <slug> --binary <path> [--sha256 <hex>] | --reset",
		);
		process.exit(2);
	}
	console.log(JSON.stringify({ staged: results }, null, 2));
}
