import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Channel,
  MOBILE_LIFECYCLE_EVENTS,
  VulpiError,
  createChannel,
  createMockBridge,
  emit,
  getBridge,
  getBridgeTransport,
  hasAndroidBridge,
  invoke,
  isBridgeAvailable,
  isMobilePlatform,
  listen,
  onMobileLowMemory,
  onMobilePause,
  onMobileResume,
} from "@vulpi-apps/sdk";

function cleanGlobal() {
  delete globalThis.__vulpi__;
  delete globalThis.window;
}

test("invoke/listen/emit throw VulpiError bridge_unavailable without bridge", async () => {
  cleanGlobal();
  assert.equal(isBridgeAvailable(), false);
  assert.throws(() => getBridge(), (e) => e instanceof VulpiError && e.code === "bridge_unavailable");
  await assert.rejects(invoke("echo", "hi"), (e) => e instanceof VulpiError && e.code === "bridge_unavailable");
  assert.throws(() => listen("ready", () => {}), (e) => e.code === "bridge_unavailable");
  await assert.rejects(emit("ready"), (e) => e.code === "bridge_unavailable");
});

test("invoke validates empty command", async () => {
  cleanGlobal();
  await assert.rejects(invoke(""), (e) => e instanceof VulpiError && e.code === "invalid_argument");
});

test("mock bridge: invoke dispatches handler and records call", async () => {
  cleanGlobal();
  const mock = createMockBridge({ echo: (args) => `echo:${args}` });
  const uninstall = mock.install();
  try {
    assert.equal(isBridgeAvailable(), true);
    assert.equal(await invoke("echo", "hello"), "echo:hello");
    assert.deepEqual(mock.calls.at(-1), { type: "invoke", command: "echo", args: "hello" });
  } finally {
    uninstall();
  }
  assert.equal(isBridgeAvailable(), false);
});

test("mock bridge: unknown command fails closed like vulpi.ipc", async () => {
  cleanGlobal();
  const mock = createMockBridge({ echo: (a) => a });
  const uninstall = mock.install();
  try {
    await assert.rejects(invoke("nope"), (e) => e instanceof VulpiError && e.code === "unknown_command");
  } finally {
    uninstall();
  }
});

test("mock bridge: static handler value and async handler", async () => {
  cleanGlobal();
  const mock = createMockBridge({ version: "0.0.0", ping: async () => "pong" });
  const uninstall = mock.install();
  try {
    assert.equal(await invoke("version"), "0.0.0");
    assert.equal(await invoke("ping"), "pong");
  } finally {
    uninstall();
  }
});

test("listen receives emit payload and unsubscribe cleans up (idempotent)", async () => {
  cleanGlobal();
  const mock = createMockBridge();
  const uninstall = mock.install();
  try {
    const seen = [];
    const off = listen("ready", (p) => seen.push(p));
    assert.equal(mock.listenerCount("ready"), 1);
    await emit("ready", { v: 1 });
    await mock.emit("ready", { v: 2 });
    assert.deepEqual(seen, [{ v: 1 }, { v: 2 }]);
    off();
    off();
    assert.equal(mock.listenerCount("ready"), 0);
    await emit("ready", { v: 3 });
    assert.deepEqual(seen, [{ v: 1 }, { v: 2 }]);
  } finally {
    uninstall();
  }
});

test("Channel delivers payloads in order via onmessage", async () => {
  cleanGlobal();
  const mock = createMockBridge();
  const uninstall = mock.install();
  try {
    const seen = [];
    const channel = createChannel("tick");
    assert.ok(channel instanceof Channel);
    assert.equal(channel.event, "tick");
    assert.equal(channel.closed, false);
    channel.onmessage = (p) => seen.push(p);
    await mock.emit("tick", 1);
    await emit("tick", 2);
    await mock.emit("tick", 3);
    assert.deepEqual(seen, [1, 2, 3]);
    channel.close();
  } finally {
    uninstall();
  }
});

test("Channel close drops listenerCount and double close is safe", async () => {
  cleanGlobal();
  const mock = createMockBridge();
  const uninstall = mock.install();
  try {
    const channel = new Channel("tick");
    assert.equal(mock.listenerCount("tick"), 1);
    channel.close();
    assert.equal(channel.closed, true);
    assert.equal(mock.listenerCount("tick"), 0);
    channel.close();
    assert.equal(channel.closed, true);
    assert.equal(mock.listenerCount("tick"), 0);
  } finally {
    uninstall();
  }
});

test("Channel post-close emit delivers nothing", async () => {
  cleanGlobal();
  const mock = createMockBridge();
  const uninstall = mock.install();
  try {
    const seen = [];
    const channel = createChannel("tick");
    channel.onmessage = (p) => seen.push(p);
    await mock.emit("tick", "a");
    channel.close();
    await mock.emit("tick", "b");
    await emit("tick", "c");
    assert.deepEqual(seen, ["a"]);
  } finally {
    uninstall();
  }
});

test("Channel validates invalid event", () => {
  cleanGlobal();
  const mock = createMockBridge();
  const uninstall = mock.install();
  try {
    for (const bad of ["", undefined, null, 42]) {
      assert.throws(() => new Channel(bad), (e) => e instanceof VulpiError && e.code === "invalid_argument");
      assert.throws(() => createChannel(bad), (e) => e instanceof VulpiError && e.code === "invalid_argument");
    }
    assert.equal(mock.listenerCount(""), 0);
  } finally {
    uninstall();
  }
});

test("hardening: listen unsubscribe stops delivery even if the bridge calls a stale handler", async () => {
  cleanGlobal();
  const mock = createMockBridge();
  const uninstall = mock.install();
  try {
    const seen = [];
    const off = listen("ready", (p) => seen.push(p));
    await mock.emit("ready", "before");
    off();
    // Simulate a host that still invokes the captured handler after
    // unsubscribe (async subscribe race or a host that ignores removal):
    // the SDK-side guard must not deliver after unsubscribe.
    await mock.emit("ready", "after-mock");
    assert.deepEqual(seen, ["before"]);
    assert.equal(mock.listenerCount("ready"), 0);
    off();
    assert.equal(mock.listenerCount("ready"), 0);
  } finally {
    uninstall();
  }
});

test("hardening: listen unsubscribe before an async subscribe resolves stops all delivery", async () => {
  cleanGlobal();
  let captured;
  let resolveSubscribe;
  let unsubscribeCalls = 0;
  const bridge = {
    invoke: async () => undefined,
    listen: (_event, handler) => {
      captured = handler;
      return new Promise((resolve) => {
        resolveSubscribe = () =>
          resolve(() => {
            unsubscribeCalls += 1;
          });
      });
    },
    emit: async () => undefined,
  };
  globalThis.__vulpi__ = bridge;
  try {
    const seen = [];
    const off = listen("ready", (p) => seen.push(p));
    captured("before-unsubscribe");
    off();
    off();
    captured("after-unsubscribe");
    resolveSubscribe();
    // Flush the promise continuation that registers/cancels cleanup.
    await new Promise((resolve) => setImmediate(resolve));
    captured("after-subscribe-resolved");
    assert.deepEqual(seen, ["before-unsubscribe"]);
    assert.equal(unsubscribeCalls, 1);
  } finally {
    cleanGlobal();
  }
});

test("hardening: emit with no bridge rejects with a VulpiError", async () => {
  cleanGlobal();
  await assert.rejects(
    emit("ready", { v: 1 }),
    (e) => e instanceof VulpiError && e.name === "VulpiError" && e.code === "bridge_unavailable",
  );
  // A bridge without emit() must also reject, not silently succeed.
  globalThis.__vulpi__ = { invoke: async () => undefined };
  try {
    await assert.rejects(
      emit("ready"),
      (e) => e instanceof VulpiError && e.code === "bridge_unavailable",
    );
  } finally {
    cleanGlobal();
  }
});

test("hardening: Channel drops post-close messages from a stale handler and close() is idempotent", async () => {
  cleanGlobal();
  let captured;
  let unsubscribeCalls = 0;
  globalThis.__vulpi__ = {
    invoke: async () => undefined,
    listen: (_event, handler) => {
      captured = handler;
      // Host unsubscribe deliberately keeps `captured` callable, so only
      // the Channel's own closed guard can drop post-close messages.
      return () => {
        unsubscribeCalls += 1;
      };
    },
    emit: async () => undefined,
  };
  try {
    const seen = [];
    const channel = createChannel("tick");
    channel.onmessage = (p) => seen.push(p);
    captured(1);
    channel.close();
    channel.close();
    channel.close();
    assert.equal(channel.closed, true);
    assert.equal(unsubscribeCalls, 1);
    captured(2);
    captured(3);
    assert.deepEqual(seen, [1]);
  } finally {
    cleanGlobal();
  }
});

test("hardening: Channel close() repeated calls stay idempotent through the mock bridge", async () => {
  cleanGlobal();
  const mock = createMockBridge();
  const uninstall = mock.install();
  try {
    const seen = [];
    const channel = createChannel("tick");
    channel.onmessage = (p) => seen.push(p);
    await mock.emit("tick", "a");
    channel.close();
    channel.close();
    channel.close();
    assert.equal(channel.closed, true);
    assert.equal(mock.listenerCount("tick"), 0);
    await mock.emit("tick", "b");
    assert.deepEqual(seen, ["a"]);
  } finally {
    uninstall();
  }
});

test("hardening: createMockBridge records invocations in order", async () => {
  cleanGlobal();
  const mock = createMockBridge({ echo: (args) => `echo:${args}` });
  const uninstall = mock.install();
  try {
    const seen = [];
    assert.equal(await invoke("echo", "a"), "echo:a");
    const off = listen("ready", (p) => seen.push(p));
    await emit("ready", 1);
    assert.equal(await invoke("echo", "b"), "echo:b");
    off();
    await mock.emit("ready", 2);
    assert.deepEqual(seen, [1]);
    assert.deepEqual(mock.calls, [
      { type: "invoke", command: "echo", args: "a" },
      { type: "listen", event: "ready" },
      { type: "emit", event: "ready", payload: 1 },
      { type: "invoke", command: "echo", args: "b" },
      { type: "emit", event: "ready", payload: 2 },
    ]);
    mock.clearCalls();
    assert.deepEqual(mock.calls, []);
    assert.equal(await invoke("echo", "c"), "echo:c");
    assert.deepEqual(mock.calls, [{ type: "invoke", command: "echo", args: "c" }]);
  } finally {
    uninstall();
  }
});

test("window.__vulpi__ shape is honoured directly (browser-style)", async () => {
  cleanGlobal();
  globalThis.window = { __vulpi__: createMockBridge({ greet: (n) => `hi ${n}` }) };
  try {
    assert.equal(await invoke("greet", "vulpi"), "hi vulpi");
  } finally {
    cleanGlobal();
  }
});

test("@vulpi-apps/sdk re-exports mobile platform and lifecycle helpers", async () => {
  cleanGlobal();
  assert.equal(isMobilePlatform("android"), true);
  assert.equal(isMobilePlatform("ios"), true);
  assert.equal(hasAndroidBridge(), false);
  assert.equal(getBridgeTransport(), "none");
  assert.equal(MOBILE_LIFECYCLE_EVENTS.PAUSE, "mobile:pause");

  const mock = createMockBridge();
  const uninstall = mock.install();
  try {
    const seen = [];
    const off1 = onMobilePause((ev) => seen.push(ev));
    const off2 = onMobileResume((ev) => seen.push(ev));
    const off3 = onMobileLowMemory((ev) => seen.push(ev));
    await mock.emit("mobile:pause", '{"event":"on_pause"}');
    await mock.emit("mobile:resume", '{"event":"on_resume"}');
    await mock.emit("mobile:low_memory", '{"event":"on_low_memory"}');
    assert.deepEqual(seen, [
      { name: "mobile:pause", event: "on_pause" },
      { name: "mobile:resume", event: "on_resume" },
      { name: "mobile:low_memory", event: "on_low_memory" },
    ]);
    off1();
    off2();
    off3();
  } finally {
    uninstall();
    cleanGlobal();
  }
});
