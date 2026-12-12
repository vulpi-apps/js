/**
 * @deprecated Prefer `@vulpi-apps/api` and dedicated `@vulpi-apps/plugin-*` packages.
 * Retained as a thin backward-compatible re-export for existing consumers.
 */
export * from "@vulpi-apps/api";
export {
	createMockBridge,
	assertCapabilityDenied,
	assertOriginDenied,
	assertIpcCalled,
	isOriginAllowed,
	createIpcFixtureHarness,
	type MockBridge,
	type MockBridgeOptions,
	type MockCall,
	type MockHandler,
	type MockHandlers,
} from "@vulpi-apps/test";
export {
	fs,
	fsCopy,
	fsList,
	fsMkdir,
	fsRead,
	fsReadBytes,
	fsRemove,
	fsStat,
	fsWrite,
	fsWriteBytes,
	type FileStat,
	type FsClient,
} from "@vulpi-apps/plugin-fs";
export { log, logWrite, type LogClient, type LogLevel } from "@vulpi-apps/plugin-log";
export { os, osInfo, type OsClient, type OsInfo } from "@vulpi-apps/plugin-os";
export {
	storage,
	storageDelete,
	storageGet,
	storageHas,
	storageList,
	storageSet,
	type StorageClient,
} from "@vulpi-apps/plugin-storage";
export { i18n, i18nLocale, type I18nClient, type LocaleInfo } from "@vulpi-apps/plugin-i18n";
export {
	http,
	httpGet,
	httpRequest,
	type HttpClient,
	type HttpMethod,
	type HttpRequestOptions,
	type HttpResponse,
} from "@vulpi-apps/plugin-http";
