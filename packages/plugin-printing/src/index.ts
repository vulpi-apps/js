import { decodeBase64, invoke, VulpiError } from "@vulpi-apps/api";

export interface PrintOptions {
	window?: string;
	landscape?: boolean;
	silent?: boolean;
}

export interface PdfExportOptions {
	window?: string;
	landscape?: boolean;
	pageSize?: "A4" | "Letter" | "Legal" | string;
	outputPath?: string;
}

export interface PdfExportResult {
	path?: string;
	data_b64?: string;
	bytes?: Uint8Array;
}

export async function printingPrint(options: PrintOptions = {}): Promise<string> {
	return invoke<string>("printing.print", JSON.stringify(options));
}

export async function printingExportPdf(
	options: PdfExportOptions = {},
): Promise<PdfExportResult> {
	const raw = await invoke<unknown>("printing.export_pdf", JSON.stringify(options));
	let parsed: unknown = raw;
	if (typeof raw === "string") {
		try {
			parsed = JSON.parse(raw);
		} catch (cause) {
			throw new VulpiError(
				"invalid_response",
				"printing.export_pdf: bridge returned invalid JSON",
				{ cause },
			);
		}
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new VulpiError(
			"invalid_response",
			"printing.export_pdf: bridge returned a non-object result",
			{ cause: raw },
		);
	}
	const obj = parsed as PdfExportResult;
	if (typeof obj.data_b64 === "string" && !obj.bytes) {
		return {
			...obj,
			bytes: decodeBase64(obj.data_b64),
		};
	}
	return obj;
}

export const printing = {
	print: printingPrint,
	exportPdf: printingExportPdf,
} as const;

export type PrintingClient = typeof printing;
