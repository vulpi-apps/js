import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const packageName = "@vulpi-apps/cli-darwin-arm64";
export const platform = "darwin";
export const arch = "arm64";
export const libc = null;
export const binaryPath = path.join(here, "bin/vulpi");

export function isBinaryStaged() {
	try {
		return fs.statSync(binaryPath).isFile();
	} catch {
		return false;
	}
}
