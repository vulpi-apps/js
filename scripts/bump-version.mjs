#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const DEP_SECTIONS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];

export function normalizeVersion(raw) {
	if (typeof raw !== "string") {
		throw new Error(`Invalid version: expected string, got ${typeof raw}`);
	}
	const trimmed = raw.trim().replace(/^v/, "");
	if (!SEMVER_RE.test(trimmed)) {
		throw new Error(`Invalid SemVer version "${raw}"`);
	}
	return trimmed;
}

function updateDepSpec(currentSpec, targetVersion) {
	if (typeof currentSpec !== "string") return currentSpec;
	if (currentSpec.startsWith("^")) return `^${targetVersion}`;
	if (currentSpec.startsWith("~")) return `~${targetVersion}`;
	return targetVersion;
}

function writeFileAtomic(filePath, content) {
	const dir = path.dirname(filePath);
	const tmpPath = path.join(
		dir,
		`.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`,
	);
	fs.writeFileSync(tmpPath, content, "utf8");
	fs.renameSync(tmpPath, filePath);
}

function listWorkspacePackageDirs(rootDir) {
	const packagesDir = path.join(rootDir, "packages");
	if (!fs.existsSync(packagesDir)) {
		throw new Error(`Missing packages directory: ${packagesDir}`);
	}
	return fs
		.readdirSync(packagesDir, { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && fs.existsSync(path.join(packagesDir, entry.name, "package.json")))
		.map((entry) => entry.name)
		.sort();
}

function updateVulpiDepsMap(depMap, targetVersion) {
	if (!depMap || typeof depMap !== "object") return false;
	let changed = false;
	for (const [depName, spec] of Object.entries(depMap)) {
		if (!depName.startsWith("@vulpi-apps/")) continue;
		const nextSpec = updateDepSpec(spec, targetVersion);
		if (nextSpec !== spec) {
			depMap[depName] = nextSpec;
			changed = true;
		}
	}
	return changed;
}

export function bumpWorkspaceVersion(targetVersionInput, options = {}) {
	const rootDir = options.rootDir ?? root;
	const dryRun = Boolean(options.dryRun);
	const checkOnly = Boolean(options.checkOnly);

	const rootPkgPath = path.join(rootDir, "package.json");
	if (!fs.existsSync(rootPkgPath)) {
		throw new Error(`Missing root package.json: ${rootPkgPath}`);
	}
	const rootPkgRaw = fs.readFileSync(rootPkgPath, "utf8");
	const rootPkg = JSON.parse(rootPkgRaw);
	const targetVersion = normalizeVersion(targetVersionInput ?? rootPkg.version);

	const plannedWrites = [];
	const mismatches = [];

	if (rootPkg.version !== targetVersion) {
		mismatches.push(`package.json version is "${rootPkg.version}", expected "${targetVersion}"`);
		rootPkg.version = targetVersion;
		plannedWrites.push({
			path: rootPkgPath,
			relPath: "package.json",
			content: JSON.stringify(rootPkg, null, 2) + "\n",
		});
	}

	const pkgDirs = listWorkspacePackageDirs(rootDir);
	for (const dirName of pkgDirs) {
		const pkgPath = path.join(rootDir, "packages", dirName, "package.json");
		const relPath = `packages/${dirName}/package.json`;
		const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
		let changed = false;
		if (pkg.version !== targetVersion) {
			mismatches.push(`${relPath} version is "${pkg.version}", expected "${targetVersion}"`);
			pkg.version = targetVersion;
			changed = true;
		}
		for (const section of DEP_SECTIONS) {
			if (updateVulpiDepsMap(pkg[section], targetVersion)) {
				mismatches.push(`${relPath} ${section} has @vulpi-apps/* mismatch against "${targetVersion}"`);
				changed = true;
			}
		}
		if (changed) {
			plannedWrites.push({
				path: pkgPath,
				relPath,
				content: JSON.stringify(pkg, null, 2) + "\n",
			});
		}
	}

	const lockPath = path.join(rootDir, "package-lock.json");
	if (fs.existsSync(lockPath)) {
		const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
		let lockChanged = false;
		if (lock.version !== targetVersion) {
			mismatches.push(`package-lock.json version is "${lock.version}", expected "${targetVersion}"`);
			lock.version = targetVersion;
			lockChanged = true;
		}
		if (lock.packages && typeof lock.packages === "object") {
			const rootEntry = lock.packages[""];
			if (rootEntry && rootEntry.version !== targetVersion) {
				mismatches.push(`package-lock.json packages[""].version is "${rootEntry.version}", expected "${targetVersion}"`);
				rootEntry.version = targetVersion;
				lockChanged = true;
			}
			for (const dirName of pkgDirs) {
				const key = `packages/${dirName}`;
				const entry = lock.packages[key];
				if (!entry) continue;
				if (entry.version !== targetVersion) {
					mismatches.push(`package-lock.json ${key}.version is "${entry.version}", expected "${targetVersion}"`);
					entry.version = targetVersion;
					lockChanged = true;
				}
				for (const section of DEP_SECTIONS) {
					if (updateVulpiDepsMap(entry[section], targetVersion)) {
						mismatches.push(`package-lock.json ${key}.${section} has @vulpi-apps/* mismatch against "${targetVersion}"`);
						lockChanged = true;
					}
				}
			}
		}
		if (lockChanged) {
			plannedWrites.push({
				path: lockPath,
				relPath: "package-lock.json",
				content: JSON.stringify(lock, null, 2) + "\n",
			});
		}
	}

	if (checkOnly && mismatches.length > 0) {
		throw new Error(`Version alignment check failed (${mismatches.length} issue(s)):\n- ${mismatches.join("\n- ")}`);
	}

	if (!dryRun && !checkOnly) {
		for (const item of plannedWrites) {
			writeFileAtomic(item.path, item.content);
		}
	}

	return {
		version: targetVersion,
		packagesCount: pkgDirs.length,
		changedFiles: plannedWrites.map((w) => w.relPath),
		dryRun,
		checkOnly,
	};
}

function parseArgs(argv) {
	const parsed = {
		version: null,
		dryRun: false,
		checkOnly: false,
	};
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === "--dry-run") {
			parsed.dryRun = true;
		} else if (arg === "--check") {
			parsed.checkOnly = true;
		} else if (arg === "--version") {
			parsed.version = argv[++i];
		} else if (arg.startsWith("-")) {
			throw new Error(`Unknown option: ${arg}`);
		} else if (!parsed.version) {
			parsed.version = arg;
		} else {
			throw new Error(`Unexpected extra argument: ${arg}`);
		}
	}
	return parsed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const args = parseArgs(process.argv.slice(2));
	if (!args.version && !args.checkOnly) {
		console.error("Usage: bump-version.mjs <version> [--dry-run] | --check [version]");
		process.exit(2);
	}
	const result = bumpWorkspaceVersion(args.version, {
		dryRun: args.dryRun,
		checkOnly: args.checkOnly,
	});
	if (args.checkOnly) {
		console.log(`Version check OK (${result.packagesCount} packages aligned at ${result.version}).`);
	} else if (args.dryRun) {
		console.log(
			`[dry-run] Would align ${result.packagesCount} packages to ${result.version} (${result.changedFiles.length} file(s)): ${result.changedFiles.join(", ")}`,
		);
	} else {
		console.log(
			`Aligned ${result.packagesCount} packages to ${result.version} (${result.changedFiles.length} file(s) updated).`,
		);
	}
}
