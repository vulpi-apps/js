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
	fsCanonicalPath,
	fsCopy,
	fsExportFile,
	fsFileTree,
	fsList,
	fsMkdir,
	fsMove,
	fsRead,
	fsReadBytes,
	fsRemove,
	fsStat,
	fsTempFolders,
	fsWrite,
	fsWriteBytes,
	type BaseDirectory,
	type FileStat,
	type FileTreeNode,
	type FsBytesOptions,
	type FsClient,
	type FsCopyOptions,
	type FsExportOptions,
	type FsRootOptions,
	type FsTreeOptions,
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
	cancelHttpStream,
	downloadFile,
	http,
	httpGet,
	httpRequest,
	streamHttp,
	type HttpBody,
	type HttpClient,
	type HttpDownloadOptions,
	type HttpDownloadResult,
	type HttpMethod,
	type HttpRedirectPolicy,
	type HttpRequestOptions,
	type HttpResponse,
	type HttpStreamEvent,
	type HttpStreamHandle,
	type HttpStreamOptions,
} from "@vulpi-apps/plugin-http";
export {
	openPath,
	openUrl,
	opener,
	revealItemInDir,
	type OpenerClient,
	type OpenPathOptions,
	type OpenUrlOptions,
} from "@vulpi-apps/plugin-opener";
export { idle, userIdleMs, type IdleClient } from "@vulpi-apps/plugin-idle";
export {
	getWindow,
	type GdkBackend,
	type MonitorInfo,
	type WindowOptions,
	type WindowPosition,
} from "@vulpi-apps/window";
