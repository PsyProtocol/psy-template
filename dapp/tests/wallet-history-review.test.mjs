import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/markets/walletHistoryReview.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { refreshWalletReview } = await import(
  "data:text/javascript;base64," + Buffer.from(outputText).toString("base64")
);

test("first check cannot offer preparation while original history is pending or unavailable", async () => {
  let rejectHistory, listStarted;
  const started = new Promise(resolve => { listStarted = resolve; });
  const wallet = {
    capabilities: async () => ({ usable: true }),
    list: () => { listStarted(); return new Promise((_, reject) => { rejectHistory = reject; }); },
  };
  const changes = [];
  const check = refreshWalletReview(wallet, value => changes.push(value));
  await started;
  assert.deepEqual(changes, [null]);
  rejectHistory(new Error("wallet history unavailable"));
  await assert.rejects(check, /history unavailable/);
  assert.deepEqual(changes, [null]);
});

test("a failed refresh revokes the previous empty-history result; recovery returns the original intent", async () => {
  let current;
  let history = [];
  const publish = value => { current = value; };
  const wallet = {
    capabilities: async () => ({ usable: true }),
    list: async () => {
      if (history === null) throw Error("transport lost");
      return history;
    },
  };
  await refreshWalletReview(wallet, publish);
  assert.deepEqual(current, { available: true, entry: null });
  history = null;
  const retry = refreshWalletReview(wallet, publish);
  assert.equal(current, null);
  await assert.rejects(retry, /transport lost/);
  assert.equal(current, null);
  const original = { intentId: "existing", phase: "unresolved" };
  history = [original];
  await refreshWalletReview(wallet, publish);
  assert.deepEqual(current, { available: true, entry: original });
});
