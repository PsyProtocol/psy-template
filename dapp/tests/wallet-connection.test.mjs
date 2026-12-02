import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import React from "react";
import ts from "typescript";

// Execute the actual hook and provider bridge with an in-memory React state
// dispatcher. These are offline lifecycle checks, not browser/wallet acceptance.
const asModule = (source) => "data:text/javascript;base64," + Buffer.from(
  ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022,
  } }).outputText,
).toString("base64");
const bridgeUrl = asModule(readFileSync(new URL("../src/lib/psy.ts", import.meta.url), "utf8"));
const reactUrl = pathToFileURL(createRequire(import.meta.url).resolve("react")).href;
const hookSource = readFileSync(new URL("../src/hooks/usePsy.ts", import.meta.url), "utf8")
  .replace('from "react"', `from "${reactUrl}"`)
  .replace('from "../lib/psy"', `from "${bridgeUrl}"`);
const { usePsy } = await import(asModule(hookSource));

function mountHook() {
  const current = React.__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED.ReactCurrentDispatcher;
  const slots = [], effects = [], cleanups = [];
  let cursor = 0;
  const dispatcher = {
    useState(initial) {
      const i = cursor++;
      if (!slots[i]) slots[i] = { value: typeof initial === "function" ? initial() : initial };
      return [slots[i].value, (next) => {
        slots[i].value = typeof next === "function" ? next(slots[i].value) : next;
      }];
    },
    useRef(initial) {
      const i = cursor++;
      if (!slots[i]) slots[i] = { current: initial };
      return slots[i];
    },
    useEffect(effect, dependencies) {
      assert.deepEqual(dependencies, [], "this fixture supports mount-only effects");
      const i = cursor++;
      if (!slots[i]) { slots[i] = {}; effects.push(effect); }
    },
    useCallback(callback, dependencies) {
      assert.deepEqual(dependencies, [], "this fixture supports stable callbacks");
      const i = cursor++;
      if (!slots[i]) slots[i] = { callback };
      return slots[i].callback;
    },
  };
  const read = () => {
    const previous = current.current;
    current.current = dispatcher;
    cursor = 0;
    try { return usePsy(); } finally { current.current = previous; }
  };
  read();
  for (const effect of effects) cleanups.push(effect());
  return { read, unmount: () => cleanups.forEach(cleanup => cleanup?.()) };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
async function withWallet(fn, { restore = async () => [] } = {}) {
  const calls = [], listeners = new Map();
  const provider = {
    request: async (message) => {
      calls.push(message.method);
      assert.equal(message.method, "psy_accounts", "restore reads approved accounts only");
      return restore();
    },
    requestAccounts: async () => { calls.push("requestAccounts"); throw Error("Approval timed out"); },
    on: (name, callback) => listeners.set(name, callback),
    removeListener: (name, callback) => { if (listeners.get(name) === callback) listeners.delete(name); },
    sendTransaction: () => assert.fail("connecting must not spend"),
  };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { psy: provider } });
  const hook = mountHook();
  try {
    await tick();
    await fn({ hook, provider, calls, emit: value => listeners.get("accountsChanged")?.(value) });
  } finally {
    hook.unmount();
    assert.equal(listeners.size, 0);
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else delete globalThis.window;
  }
}

test("late authorized account clears the connection timeout without preparing or sending", () => withWallet(async ({ hook, emit, calls }) => {
  await hook.read().connect();
  assert.equal(hook.read().account, null);
  assert.match(hook.read().error, /approval expired/);
  emit(["approved-account"]);
  assert.equal(hook.read().account, "approved-account");
  assert.equal(hook.read().error, null);
  assert.equal(hook.read().connecting, false);
  assert.deepEqual(calls, ["psy_accounts", "requestAccounts", "psy_accounts"]);
}));

test("an approved site restores its active account on a fresh mount with no new prompt or spend", () => withWallet(async ({ hook, calls }) => {
  assert.equal(hook.read().account, "approved-account");
  assert.equal(hook.read().error, null);
  assert.deepEqual(calls, ["psy_accounts"]);
}, { restore: async () => ["approved-account"] }));

test("empty or malformed account events do not clear a timeout or restore another account", () => withWallet(async ({ hook, emit }) => {
  await hook.read().connect();
  const timeout = hook.read().error;
  emit([]);
  assert.equal(hook.read().account, null);
  assert.equal(hook.read().error, timeout);
  emit({ accounts: [123] });
  assert.equal(hook.read().account, null);
  assert.match(hook.read().error, /Invalid wallet account update/);
  emit([]);
  assert.equal(hook.read().account, null);
  assert.match(hook.read().error, /Invalid wallet account update/);
  emit({ accounts: ["approved-account"] });
  assert.equal(hook.read().account, "approved-account");
  assert.equal(hook.read().error, null);
}));

test("a stale connect rejection cannot replace the later authorized account or its clean state", () => withWallet(async ({ hook, provider, emit }) => {
  const request = deferred();
  provider.requestAccounts = () => request.promise;
  const pending = hook.read().connect();
  await tick();
  emit(["new-active-account"]);
  request.reject(Error("User rejected request"));
  await pending;
  assert.equal(hook.read().account, "new-active-account");
  assert.equal(hook.read().error, null);
}));

test("a stale successful connect cannot resurrect an account after an empty authorization event", () => withWallet(async ({ hook, provider, emit }) => {
  const request = deferred();
  provider.requestAccounts = () => request.promise;
  const pending = hook.read().connect();
  await tick();
  emit([]);
  request.resolve(["stale-account"]);
  await pending;
  assert.equal(hook.read().account, null);
  assert.equal(hook.read().error, null);
}));

test("a stale page-restoration response cannot override a newer disconnected account event", async () => {
  const restored = deferred();
  await withWallet(async ({ hook, emit, calls }) => {
    emit([]);
    restored.resolve(["previously-approved-account"]);
    await tick();
    assert.equal(hook.read().account, null);
    assert.equal(hook.read().error, null);
    assert.deepEqual(calls, ["psy_accounts"]);
  }, { restore: () => restored.promise });
});
