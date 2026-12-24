import { decodeBase64, encodeBase64, invoke, VulpiError } from "@vulpi-apps/api";

export type SqlValue =
	| { type: "null" }
	| { type: "integer"; value: bigint }
	| { type: "real"; value: number }
	| { type: "text"; value: string }
	| { type: "blob"; value: Uint8Array };

export type SqlParamInput = SqlValue | null | bigint | number | string | boolean | Uint8Array;

export interface SqlWireValue {
	type: "null" | "integer" | "real" | "text" | "blob";
	value?: string | number;
}

export interface SqlQueryResult {
	columns: string[];
	rows: SqlValue[][];
}

export interface SqlExecuteResult {
	rows_affected: number;
	last_insert_rowid: bigint;
}

export interface SqlStatementInfo {
	db: string;
	name: string;
	kind: "query" | "execute";
}

export interface SqlAppliedMigration {
	version: number;
	description: string;
	applied_at: number;
}

export function sqlNull(): SqlValue {
	return { type: "null" };
}

export function sqlInt(value: bigint | number | string): SqlValue {
	if (typeof value === "bigint") {
		return { type: "integer", value };
	}
	if (typeof value === "number") {
		if (!Number.isInteger(value)) {
			throw new VulpiError("invalid_argument", "sqlInt: number must be an integer");
		}
		return { type: "integer", value: BigInt(value) };
	}
	if (typeof value === "string") {
		try {
			return { type: "integer", value: BigInt(value.trim()) };
		} catch (cause) {
			throw new VulpiError("invalid_argument", `sqlInt: invalid integer "${value}"`, { cause });
		}
	}
	throw new VulpiError("invalid_argument", "sqlInt: expected bigint, integer number, or string");
}

export function sqlReal(value: number): SqlValue {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		throw new VulpiError("invalid_argument", "sqlReal: value must be a finite number");
	}
	return { type: "real", value };
}

export function sqlText(value: string): SqlValue {
	if (typeof value !== "string") {
		throw new VulpiError("invalid_argument", "sqlText: value must be a string");
	}
	return { type: "text", value };
}

export function sqlBlob(value: Uint8Array | ArrayBuffer): SqlValue {
	const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
	return { type: "blob", value: bytes };
}

export function serializeSqlParam(param: SqlParamInput): SqlWireValue {
	if (param === null) return { type: "null" };
	if (typeof param === "bigint") return { type: "integer", value: param.toString() };
	if (typeof param === "boolean") return { type: "integer", value: param ? "1" : "0" };
	if (typeof param === "number") {
		if (!Number.isFinite(param)) {
			throw new VulpiError("invalid_argument", "sql: numeric parameter must be finite");
		}
		return Number.isInteger(param) && Number.isSafeInteger(param)
			? { type: "integer", value: String(param) }
			: { type: "real", value: param };
	}
	if (typeof param === "string") return { type: "text", value: param };
	if (param instanceof Uint8Array) return { type: "blob", value: encodeBase64(param) };
	if (param && typeof param === "object" && "type" in param) {
		switch (param.type) {
			case "null":
				return { type: "null" };
			case "integer":
				return { type: "integer", value: BigInt(param.value).toString() };
			case "real":
				return { type: "real", value: Number(param.value) };
			case "text":
				return { type: "text", value: String(param.value) };
			case "blob":
				return { type: "blob", value: encodeBase64(param.value) };
		}
	}
	throw new VulpiError("invalid_argument", "sql: unsupported parameter type");
}

export function deserializeSqlValue(raw: unknown): SqlValue {
	if (!raw || typeof raw !== "object") {
		throw new VulpiError("invalid_response", "sql: invalid cell wire object", { cause: raw });
	}
	const cell = raw as SqlWireValue;
	switch (cell.type) {
		case "null":
			return { type: "null" };
		case "integer":
			return { type: "integer", value: BigInt(String(cell.value ?? "0")) };
		case "real":
			return { type: "real", value: Number(cell.value ?? 0) };
		case "text":
			return { type: "text", value: String(cell.value ?? "") };
		case "blob":
			return {
				type: "blob",
				value: typeof cell.value === "string" && cell.value.length > 0
					? decodeBase64(cell.value)
					: new Uint8Array(0),
			};
		default:
			throw new VulpiError("invalid_response", `sql: unknown cell type "${String(cell.type)}"`);
	}
}

function parseJson<T>(raw: unknown, caller: string): T {
	if (typeof raw === "string") {
		try {
			return JSON.parse(raw) as T;
		} catch (cause) {
			throw new VulpiError("invalid_response", `${caller}: invalid JSON response`, { cause });
		}
	}
	if (raw !== null && typeof raw === "object") {
		return raw as T;
	}
	throw new VulpiError("invalid_response", `${caller}: unexpected response`, { cause: raw });
}

function requireNonEmpty(val: unknown, field: string, caller: string): string {
	if (typeof val !== "string" || val.trim().length === 0) {
		throw new VulpiError("invalid_argument", `${caller}: ${field} must be a non-empty string`);
	}
	return val.trim();
}

export async function sqlQuery(
	db: string,
	statement: string,
	params: readonly SqlParamInput[] = [],
): Promise<SqlQueryResult> {
	const dbName = requireNonEmpty(db, "db", "sql.query");
	const stmtName = requireNonEmpty(statement, "statement", "sql.query");
	const wireParams = params.map(serializeSqlParam);
	const raw = await invoke<unknown>(
		"sql.query",
		JSON.stringify({ db: dbName, statement: stmtName, params: wireParams }),
	);
	const parsed = parseJson<{ columns?: unknown[]; rows?: unknown[][] }>(raw, "sql.query");
	const columns = Array.isArray(parsed.columns) ? parsed.columns.map(String) : [];
	const rows = Array.isArray(parsed.rows)
		? parsed.rows.map((r) => (Array.isArray(r) ? r.map(deserializeSqlValue) : []))
		: [];
	return { columns, rows };
}

export async function sqlExecute(
	db: string,
	statement: string,
	params: readonly SqlParamInput[] = [],
): Promise<SqlExecuteResult> {
	const dbName = requireNonEmpty(db, "db", "sql.execute");
	const stmtName = requireNonEmpty(statement, "statement", "sql.execute");
	const wireParams = params.map(serializeSqlParam);
	const raw = await invoke<unknown>(
		"sql.execute",
		JSON.stringify({ db: dbName, statement: stmtName, params: wireParams }),
	);
	const parsed = parseJson<{ rows_affected?: unknown; last_insert_rowid?: unknown }>(
		raw,
		"sql.execute",
	);
	return {
		rows_affected: Number(parsed.rows_affected ?? 0),
		last_insert_rowid: BigInt(String(parsed.last_insert_rowid ?? "0")),
	};
}

export async function sqlListStatements(db?: string): Promise<SqlStatementInfo[]> {
	const payload = db !== undefined ? JSON.stringify({ db }) : "{}";
	const raw = await invoke<unknown>("sql.list_statements", payload);
	const parsed = parseJson<SqlStatementInfo[]>(raw, "sql.list_statements");
	if (!Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "sql.list_statements: expected array");
	}
	return parsed;
}

export async function sqlMigrations(db: string): Promise<SqlAppliedMigration[]> {
	const dbName = requireNonEmpty(db, "db", "sql.migrations");
	const raw = await invoke<unknown>("sql.migrations", JSON.stringify({ db: dbName }));
	const parsed = parseJson<SqlAppliedMigration[]>(raw, "sql.migrations");
	if (!Array.isArray(parsed)) {
		throw new VulpiError("invalid_response", "sql.migrations: expected array");
	}
	return parsed;
}

export class Database {
	public readonly alias: string;

	public constructor(alias: string) {
		this.alias = requireNonEmpty(alias, "alias", "Database");
	}

	public query(statement: string, params: readonly SqlParamInput[] = []): Promise<SqlQueryResult> {
		return sqlQuery(this.alias, statement, params);
	}

	public execute(
		statement: string,
		params: readonly SqlParamInput[] = [],
	): Promise<SqlExecuteResult> {
		return sqlExecute(this.alias, statement, params);
	}

	public listStatements(): Promise<SqlStatementInfo[]> {
		return sqlListStatements(this.alias);
	}

	public migrations(): Promise<SqlAppliedMigration[]> {
		return sqlMigrations(this.alias);
	}
}

export function openDatabase(alias: string): Database {
	return new Database(alias);
}

export const sql = {
	open: openDatabase,
	query: sqlQuery,
	execute: sqlExecute,
	listStatements: sqlListStatements,
	migrations: sqlMigrations,
	null: sqlNull,
	int: sqlInt,
	real: sqlReal,
	text: sqlText,
	blob: sqlBlob,
} as const;

export type SqlClient = typeof sql;
