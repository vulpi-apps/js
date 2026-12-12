import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const packageName = "@vulpi-apps/cli-linux-arm64-musl";
export const platform = "linux";
export const arch = "arm64";
export const libc = "musl";
export const binaryPath = path.join(here, "bin/vulpi");

export function isBinaryStaged() {
	try {
		return fs.statSync(binaryPath).isFile();
	} catch {
		return false;
	}
}
