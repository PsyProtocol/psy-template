import assert from 'node:assert/strict';
import {parseLosslessJson} from '../amm/u124/client.mjs';

export function parseTaskIntent(text) {
 // Verify the original keys before JSON.parse collapses duplicate fields in a
 // reviewed task. Keep the scanner's Number metadata and exact submission string.
 parseLosslessJson(text);
 const task = JSON.parse(text, (_key, value) => {
  if (typeof value === 'number') assert.ok(Number.isSafeInteger(value), 'unsafe task integer');
  return value;
 });
 assert.ok(task && typeof task === 'object' && !Array.isArray(task), 'expected task must be an object');
 return task;
}

// Optional operator intent pin. The normal fresh scanner still determines and
// validates the action; an expected file can only restrict it, never supply it.
export function assertSameAction(actual,expected){
 assert.ok(actual&&expected,'expected action unavailable');
 const{validUntilCheckpoint:oldWindow,...a}=expected,{validUntilCheckpoint:newWindow,...b}=actual;
 assert.deepEqual(b,a,'fresh scanner changed reviewed action');
 assert.match(String(oldWindow),/^[1-9][0-9]*$/);assert.match(String(newWindow),/^[1-9][0-9]*$/);
 assert.ok(BigInt(newWindow)>=BigInt(oldWindow),'send window regressed');
}
