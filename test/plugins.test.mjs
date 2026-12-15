import { test } from "node:test";
import assert from "node:assert/strict";
import {
  VulpiError,
  createMockBridge,
  fs,
  fsList,
  fsRead,
  fsWrite,
  http,
  httpGet,
  i18n,
  i18nLocale,
  log,
  logWrite,
  os,
  osInfo,
  storage,
  storageDelete,
  storageGet,
  storageSet,
} from "@vulpi-apps/sdk";
import { fs as fsSubpath } from "@vulpi-apps/sdk/fs";
import { log as logSubpath } from "@vulpi-apps/sdk/log";
import { os as osSubpath } from "@vulpi-apps/sdk/os";
import { storage as storageSubpath } from "@vulpi-apps/sdk/storage";
import { i18n as i18nSubpath } from "@vulpi-apps/sdk/i18n";
import { http as httpSubpath } from "@vulpi-apps/sdk/http";

function cleanGlobal() {
  delete globalThis.__vulpi__;
  delete globalThis.window;
}

// Mirrors the native adapters (vulpi.plugins.adapters): string payloads,
// "ok" for fs.write, "\n"-joined entries for fs.list, a rendered line for
// log.write, and a flat JSON string for os.info.
function nativeLikeHandlers() {
  return {
    "fs.read": (path) => `contents of ${path}`,
    "fs.write": () => "ok",
    "fs.list": (path) => (path === "" ? "a.txt\nb.txt" : "inner.txt"),
    "log.write": (payload) => `rendered:${payload}`,
    "os.info": () =>
      '{"os_name":"linux","arch":"amd64","hostname":"testhost","home_dir":"/home/tester","temp_dir":"/tmp"}',
    "storage.get": (key) => `value-of:${key}`,
    "storage.set": () => "ok",
    "storage.delete": () => "ok",
    "i18n.locale": () =>
      '{"locale":"en_US.UTF-8","language":"en","region":"US","encoding":"UTF-8","timezone":"America/New_York"}',
    "http.get": (url) => `body-of:${url}`,
  };
}

function withMock(handlers, fn) {
  return async () => {
    cleanGlobal();
    const mock = createMockBridge(handlers);
    const uninstall = mock.install();
    try {
      await fn(mock);
    } finally {
      uninstall();
    }
    cleanGlobal();
  };
}

test("subpath exports expose the same clients as the root export", () => {
  assert.equal(fsSubpath, fs);
  assert.equal(logSubpath, log);
  assert.equal(osSubpath, os);
  assert.equal(storageSubpath, storage);
  assert.equal(i18nSubpath, i18n);
});

test("fs.read invokes fs.read with the bare path payload", withMock(nativeLikeHandlers(), async (mock) => {
  assert.equal(await fs.read("data/file.txt"), "contents of data/file.txt");
  assert.equal(await fsRead("other.txt"), "contents of other.txt");
  assert.deepEqual(mock.calls, [
    { type: "invoke", command: "fs.read", args: "data/file.txt" },
    { type: "invoke", command: "fs.read", args: "other.txt" },
  ]);
}));

test("fs.write invokes fs.write with '<path>\\n<content>' payload", withMock(nativeLikeHandlers(), async (mock) => {
  assert.equal(await fs.write("data/file.txt", "hello\nworld"), "ok");
  assert.equal(await fsWrite("empty.txt", ""), "ok");
  assert.deepEqual(mock.calls, [
    { type: "invoke", command: "fs.write", args: "data/file.txt\nhello\nworld" },
    { type: "invoke", command: "fs.write", args: "empty.txt\n" },
  ]);
}));

test("fs.list invokes fs.list, defaults to root, and parses joined entries", withMock(nativeLikeHandlers(), async (mock) => {
  assert.deepEqual(await fs.list(), ["a.txt", "b.txt"]);
  assert.deepEqual(await fsList("data"), ["inner.txt"]);
  assert.deepEqual(mock.calls, [
    { type: "invoke", command: "fs.list", args: "" },
    { type: "invoke", command: "fs.list", args: "data" },
  ]);
}));

test("fs.list parses an empty native result into an empty array", withMock(
  { "fs.list": () => "" },
  async () => {
    assert.deepEqual(await fs.list("empty-dir"), []);
  },
));

test("log.write invokes log.write with '<level>:<message>' payload", withMock(nativeLikeHandlers(), async (mock) => {
  assert.equal(await log.write("hello"), "rendered:info:hello");
  assert.equal(await log.write("boom", "error"), "rendered:error:boom");
  assert.equal(await logWrite("careful", "warn"), "rendered:warn:careful");
  assert.equal(await log.debug("trace"), "rendered:debug:trace");
  assert.deepEqual(mock.calls, [
    { type: "invoke", command: "log.write", args: "info:hello" },
    { type: "invoke", command: "log.write", args: "error:boom" },
    { type: "invoke", command: "log.write", args: "warn:careful" },
    { type: "invoke", command: "log.write", args: "debug:trace" },
  ]);
}));

test("os.info invokes os.info with no payload and parses the JSON string", withMock(nativeLikeHandlers(), async (mock) => {
  const expected = {
    os_name: "linux",
    arch: "amd64",
    hostname: "testhost",
    home_dir: "/home/tester",
    temp_dir: "/tmp",
  };
  assert.deepEqual(await os.info(), expected);
  assert.deepEqual(await osInfo(), expected);
  assert.deepEqual(mock.calls, [
    { type: "invoke", command: "os.info", args: undefined },
    { type: "invoke", command: "os.info", args: undefined },
  ]);
}));

test("plugin clients propagate bridge and handler errors unchanged", withMock(
  {
    "fs.read": () => {
      throw new VulpiError("capability_denied", 'capability denied for command "fs.read"');
    },
    "log.write": () => {
      throw new Error("log entry below minimum level");
    },
  },
  async () => {
    await assert.rejects(
      fs.read("data/file.txt"),
      (e) => e instanceof VulpiError && e.code === "capability_denied",
    );
    await assert.rejects(log.write("quiet", "debug"), /^Error: log entry below minimum level$/);
  },
));

test("plugin clients fail closed on unknown commands like vulpi.ipc", withMock({}, async () => {
  await assert.rejects(fs.read("x.txt"), (e) => e instanceof VulpiError && e.code === "unknown_command");
  await assert.rejects(os.info(), (e) => e.code === "unknown_command");
}));

test("plugin clients reject bridge_unavailable without a bridge", async () => {
  cleanGlobal();
  await assert.rejects(fs.read("x.txt"), (e) => e instanceof VulpiError && e.code === "bridge_unavailable");
  await assert.rejects(fs.write("x.txt", "v"), (e) => e.code === "bridge_unavailable");
  await assert.rejects(fs.list(), (e) => e.code === "bridge_unavailable");
  await assert.rejects(log.write("hi"), (e) => e.code === "bridge_unavailable");
  await assert.rejects(os.info(), (e) => e.code === "bridge_unavailable");
});

test("plugin clients validate arguments before invoking", withMock(nativeLikeHandlers(), async (mock) => {
  await assert.rejects(fs.read(""), (e) => e instanceof VulpiError && e.code === "invalid_argument");
  await assert.rejects(fs.write("", "v"), (e) => e.code === "invalid_argument");
  await assert.rejects(fs.write("bad\npath.txt", "v"), (e) => e.code === "invalid_argument");
  await assert.rejects(fs.list("bad\npath"), (e) => e.code === "invalid_argument");
  await assert.rejects(log.write("hi", "verbose"), (e) => e.code === "invalid_argument");
  assert.deepEqual(mock.calls, []);
}));

test("os.info rejects invalid JSON and non-object results", async () => {
  await withMock({ "os.info": () => "not-json" }, async () => {
    await assert.rejects(os.info(), (e) => e instanceof VulpiError && e.code === "invalid_response");
  })();
  await withMock({ "os.info": () => '"just-a-string"' }, async () => {
    await assert.rejects(os.info(), (e) => e.code === "invalid_response");
  })();
});

test("os.info accepts a bridge that already returns an object", withMock(
  { "os.info": () => ({ os_name: "macos", arch: "arm64", hostname: "h", home_dir: "/Users/t", temp_dir: "/tmp" }) },
  async () => {
    assert.equal((await os.info()).os_name, "macos");
  },
));

test("os.info supports mobile os_name values (android and ios)", async () => {
  await withMock(
    { "os.info": () => JSON.stringify({ os_name: "android", arch: "arm64", hostname: "localhost", home_dir: "/data/user/0/dev.vulpi.app/files", temp_dir: "/data/local/tmp" }) },
    async () => {
      assert.equal((await os.info()).os_name, "android");
    },
  )();
  await withMock(
    { "os.info": () => JSON.stringify({ os_name: "ios", arch: "arm64", hostname: "iPhone", home_dir: "/var/mobile/Containers/Data/Application/123", temp_dir: "/tmp" }) },
    async () => {
      assert.equal((await os.info()).os_name, "ios");
    },
  )();
});

test("storage.get invokes storage.get with the bare key payload", withMock(nativeLikeHandlers(), async (mock) => {
  assert.equal(await storage.get("theme"), "value-of:theme");
  assert.equal(await storageGet("lang"), "value-of:lang");
  assert.deepEqual(mock.calls, [
    { type: "invoke", command: "storage.get", args: "theme" },
    { type: "invoke", command: "storage.get", args: "lang" },
  ]);
}));

test("storage.set invokes storage.set with '<key>\\n<value>' payload", withMock(nativeLikeHandlers(), async (mock) => {
  assert.equal(await storage.set("theme", "dark\nmode"), "ok");
  assert.equal(await storageSet("empty", ""), "ok");
  assert.deepEqual(mock.calls, [
    { type: "invoke", command: "storage.set", args: "theme\ndark\nmode" },
    { type: "invoke", command: "storage.set", args: "empty\n" },
  ]);
}));

test("storage.delete invokes storage.delete with the bare key payload", withMock(nativeLikeHandlers(), async (mock) => {
  assert.equal(await storage.delete("theme"), "ok");
  assert.equal(await storageDelete("lang"), "ok");
  assert.deepEqual(mock.calls, [
    { type: "invoke", command: "storage.delete", args: "theme" },
    { type: "invoke", command: "storage.delete", args: "lang" },
  ]);
}));

test("i18n.locale invokes i18n.locale with no payload and parses the JSON string", withMock(nativeLikeHandlers(), async (mock) => {
  const expected = {
    locale: "en_US.UTF-8",
    language: "en",
    region: "US",
    encoding: "UTF-8",
    timezone: "America/New_York",
  };
  assert.deepEqual(await i18n.locale(), expected);
  assert.deepEqual(await i18nLocale(), expected);
  assert.deepEqual(mock.calls, [
    { type: "invoke", command: "i18n.locale", args: undefined },
    { type: "invoke", command: "i18n.locale", args: undefined },
  ]);
}));

test("storage and i18n clients propagate bridge and handler errors unchanged", withMock(
  {
    "storage.get": () => {
      throw new VulpiError("capability_denied", 'capability denied for command "storage.get"');
    },
    "i18n.locale": () => {
      throw new Error("locale unavailable");
    },
  },
  async () => {
    await assert.rejects(
      storage.get("theme"),
      (e) => e instanceof VulpiError && e.code === "capability_denied",
    );
    await assert.rejects(i18n.locale(), /^Error: locale unavailable$/);
  },
));

test("storage and i18n clients fail closed on unknown commands like vulpi.ipc", withMock({}, async () => {
  await assert.rejects(storage.get("x"), (e) => e instanceof VulpiError && e.code === "unknown_command");
  await assert.rejects(storage.set("x", "v"), (e) => e.code === "unknown_command");
  await assert.rejects(storage.delete("x"), (e) => e.code === "unknown_command");
  await assert.rejects(i18n.locale(), (e) => e.code === "unknown_command");
}));

test("storage and i18n clients reject bridge_unavailable without a bridge", async () => {
  cleanGlobal();
  await assert.rejects(storage.get("x"), (e) => e instanceof VulpiError && e.code === "bridge_unavailable");
  await assert.rejects(storage.set("x", "v"), (e) => e.code === "bridge_unavailable");
  await assert.rejects(storage.delete("x"), (e) => e.code === "bridge_unavailable");
  await assert.rejects(i18n.locale(), (e) => e.code === "bridge_unavailable");
});

test("storage clients validate arguments before invoking", withMock(nativeLikeHandlers(), async (mock) => {
  await assert.rejects(storage.get(""), (e) => e instanceof VulpiError && e.code === "invalid_argument");
  await assert.rejects(storage.get("bad\nkey"), (e) => e.code === "invalid_argument");
  await assert.rejects(storage.get(42), (e) => e.code === "invalid_argument");
  await assert.rejects(storage.set("", "v"), (e) => e.code === "invalid_argument");
  await assert.rejects(storage.set("bad\nkey", "v"), (e) => e.code === "invalid_argument");
  await assert.rejects(storage.set("key", 42), (e) => e.code === "invalid_argument");
  await assert.rejects(storage.set("key", undefined), (e) => e.code === "invalid_argument");
  await assert.rejects(storage.delete(""), (e) => e.code === "invalid_argument");
  await assert.rejects(storage.delete("bad\nkey"), (e) => e.code === "invalid_argument");
  assert.deepEqual(mock.calls, []);
}));

test("i18n.locale rejects invalid JSON and non-object results", async () => {
  await withMock({ "i18n.locale": () => "not-json" }, async () => {
    await assert.rejects(i18n.locale(), (e) => e instanceof VulpiError && e.code === "invalid_response");
  })();
  await withMock({ "i18n.locale": () => '"just-a-string"' }, async () => {
    await assert.rejects(i18n.locale(), (e) => e.code === "invalid_response");
  })();
  await withMock({ "i18n.locale": () => "[1,2]" }, async () => {
    await assert.rejects(i18n.locale(), (e) => e.code === "invalid_response");
  })();
});

test("i18n.locale accepts a bridge that already returns an object", withMock(
  { "i18n.locale": () => ({ locale: "es_ES.UTF-8", language: "es", region: "ES", encoding: "UTF-8", timezone: "Europe/Madrid" }) },
  async () => {
    assert.equal((await i18n.locale()).language, "es");
  },
));

test("http.get sends the URL as payload and resolves with the body", withMock(nativeLikeHandlers(), async (mock) => {
  assert.equal(await http.get("https://example.com/x"), "body-of:https://example.com/x");
  assert.equal(await httpGet("https://example.com/"), "body-of:https://example.com/");
  assert.strictEqual(httpSubpath.get, httpGet);
  assert.deepEqual(mock.calls, [
    { type: "invoke", command: "http.get", args: "https://example.com/x" },
    { type: "invoke", command: "http.get", args: "https://example.com/" },
  ]);
}));

test("http.get validates the URL before touching the bridge", withMock(nativeLikeHandlers(), async (mock) => {
  await assert.rejects(http.get(""), (e) => e instanceof VulpiError && e.code === "invalid_argument");
  await assert.rejects(http.get("https://example.com/\nbad"), (e) => e.code === "invalid_argument");
  await assert.rejects(http.get(42), (e) => e.code === "invalid_argument");
  assert.deepEqual(mock.calls, []);
}));
