import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Channel,
  VulpiError,
  createChannel,
  createMockBridge,
  emit,
  getBridge,
  invoke,
  isBridgeAvailable,
  listen,
} from "../dist/index.js";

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

test("window.__vulpi__ shape is honoured directly (browser-style)", async () => {
  cleanGlobal();
  globalThis.window = { __vulpi__: createMockBridge({ greet: (n) => `hi ${n}` }) };
  try {
    assert.equal(await invoke("greet", "vulpi"), "hi vulpi");
  } finally {
    cleanGlobal();
  }
});
