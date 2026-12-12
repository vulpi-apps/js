import { invoke, VulpiError } from "@vulpi-apps/api";

export type LogLevel = "debug" | "info" | "warn" | "error";

const LOG_LEVELS: readonly LogLevel[] = ["debug", "info", "warn", "error"];

export async function logWrite(message: string, level: LogLevel = "info"): Promise<string> {
	if (typeof message !== "string") {
		throw new VulpiError("invalid_argument", "log.write: message must be a string");
	}
	if (!LOG_LEVELS.includes(level)) {
		throw new VulpiError(
			"invalid_argument",
			`log.write: level must be one of ${LOG_LEVELS.join(", ")}`,
		);
	}
	return invoke<string>("log.write", `${level}:${message}`);
}

export const log = {
	write: logWrite,
	debug: (message: string) => logWrite(message, "debug"),
	info: (message: string) => logWrite(message, "info"),
	warn: (message: string) => logWrite(message, "warn"),
	error: (message: string) => logWrite(message, "error"),
} as const;

export type LogClient = typeof log;
