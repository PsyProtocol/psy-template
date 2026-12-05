import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTaskIntent} from './taskIntent.mjs';

test('a reviewed scan retains its exact submission and numeric checkpoint', () => {
 const task = {
  kind: 'batch_settle',
  batchId: '4',
  minimumSourceCheckpoint: 123,
  validUntilCheckpoint: '187',
  submission: '{"inputs":[18446744073709551615]}',
 };
 assert.deepEqual(parseTaskIntent(JSON.stringify(task, null, 2)), task);
});

test('a reviewed task rejects conflicting fields before choosing an action', () => {
 for (const text of [
  '{"kind":"batch_commit","kind":"batch_settle"}',
  '{"submission":"reviewed","submi\\u0073sion":"different"}',
  '{"order":{"nonce":4,"nonce":5}}',
 ]) assert.throws(() => parseTaskIntent(text), /invalid object key/);
 assert.throws(() => parseTaskIntent('{"nonce":9007199254740993}'), /unsafe task integer/);
});
