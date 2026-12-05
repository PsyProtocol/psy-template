// Offline accounting for a single A-to-B swap in the deployed selected-order AMM 58.
// Pass the observed bundle and independently reconciled settle/claim request pins.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {encodeAmount, parseLosslessJson, swapQuote} from '../../amm/u124/client.mjs';
import {AUDIT_CHAIN_ROOT} from '../../market-client/nativeProtocol.mjs';
import {sha256} from '../requestBinding.mjs';

const hash = /^[0-9a-f]{64}$/;
const decimal = /^(0|[1-9]\d*)$/;
// Reviewed AMM 58 and QA FT layout offsets. Each wide token peer occupies four limbs.
const consumed = 1174405221, reserveA = 1275068528, reserveB = 1275068530;
const sentSlot = peer => 33554453 + 4 * peer;

function amount(text) {
  assert.equal(typeof text, 'string', 'base units must be exact decimal strings');
  assert.match(text, decimal);
  const value = BigInt(text);
  encodeAmount(value);
  return value;
}

function receiptSlots(receipt, pin, userId, role, before, after) {
  assert.equal(receipt.status, 'included');
  assert.equal(pin.userId, userId);
  assert.equal(receipt.owner_user_id, userId);
  assert.match(pin.receiptContentHash, hash);
  assert.equal(receipt.content_hash, pin.receiptContentHash);
  assert.ok(Number.isSafeInteger(pin.receiptCheckpoint) && pin.receiptCheckpoint > 1);
  assert.equal(receipt.included_checkpoint_id, pin.receiptCheckpoint);
  assert.equal(after.checkpoint, pin.receiptCheckpoint);
  assert.equal(before.checkpoint, after.checkpoint - 1);
  assert.match(pin.startUserLeafHash, hash);
  assert.match(pin.endUserLeafHash, hash);
  assert.notEqual(pin.startUserLeafHash, pin.endUserLeafHash);
  assert.equal(before[role + 'LeafHash'], pin.startUserLeafHash);
  assert.equal(after[role + 'LeafHash'], pin.endUserLeafHash);
  assert.ok(Number.isSafeInteger(pin.nonce) && pin.nonce > 0);
  assert.equal(before[role + 'Nonce'], String(pin.nonce - 1));
  assert.equal(after[role + 'Nonce'], String(pin.nonce));
  const slots = new Map();
  for (const row of receipt.slot_updates) {
    assert.ok(Number.isSafeInteger(row.contract_id) && row.contract_id >= 0);
    assert.ok(Number.isSafeInteger(row.slot_index) && row.slot_index >= 0);
    const key = row.contract_id + '/' + row.slot_index;
    assert.ok(!slots.has(key), 'duplicate receipt slot ' + key);
    slots.set(key, [amount(row.old_value), amount(row.new_value)]);
  }
  return slots;
}

// Receipts omit unchanged limbs. Compare each changed limb to both RPC values,
// including carries across the 62-bit boundary.
function checkSlots(slots, contractId, offset, oldLimbs, newLimbs) {
  oldLimbs.forEach((oldValue, i) => {
    const key = contractId + '/' + (offset + i), change = slots.get(key);
    if (change || oldValue !== newLimbs[i]) {
      assert.deepEqual(change, [oldValue, newLimbs[i]], 'receipt slot differs from observed state at ' + key);
    }
  });
}

export function verifyAmmSwapAccounting(bundle, pins) {
  const {marketId, vaultId, ownerId, assetIn, assetOut, receipts, snapshots} = bundle;
  assert.equal(bundle.chainRootAt1, AUDIT_CHAIN_ROOT);
  assert.deepEqual([marketId, vaultId, assetIn, assetOut], [58, 570752, 56, 57]);
  assert.ok(Number.isSafeInteger(ownerId) && ownerId > 0 && ownerId < 2 ** 24 && ownerId !== vaultId);
  const {beforeSettle, afterSettle, beforeClaim, afterClaim} = snapshots;
  const operations = pins.operations;
  assert.equal(pins.marketId, marketId);
  assert.equal(pins.vaultId, vaultId);
  const settlement = receiptSlots(receipts.settle, operations.settle, vaultId, 'vault', beforeSettle, afterSettle);
  const claim = receiptSlots(receipts.claim, operations.claim, ownerId, 'owner', beforeClaim, afterClaim);
  assert.ok(afterSettle.checkpoint <= beforeClaim.checkpoint, 'claim must follow settlement');
  assert.notEqual(receipts.settle.content_hash, receipts.claim.content_hash);
  if (afterSettle.checkpoint === beforeClaim.checkpoint) {
    assert.deepEqual(beforeClaim, afterSettle, 'a shared checkpoint must have the same snapshot');
  }

  const states = [beforeSettle, afterSettle, beforeClaim, afterClaim];
  let lastSent = 0n, lastClaimed = 0n;
  for (const state of states) {
    assert.match(state.commonCheckpointRoot, hash);
    const sent = amount(state.vaultSent), claimed = amount(state.ownerClaimed);
    assert.ok(sent >= lastSent && claimed >= lastClaimed && claimed <= sent, 'nonmonotonic Outbox cursor');
    lastSent = sent;
    lastClaimed = claimed;
  }

  const nonce = amount(bundle.orderNonce), oldNonce = amount(beforeSettle.consumed);
  assert.ok(oldNonce < nonce && nonce < (1n << 62n));
  assert.equal(amount(afterSettle.consumed), nonce);
  checkSlots(settlement, marketId, consumed + ownerId, [oldNonce], [nonce]);

  const input = amount(bundle.inputBaseUnits);
  const output = swapQuote(input, amount(beforeSettle.reserveA), amount(beforeSettle.reserveB));
  assert.ok(output > 0n, 'swap must deliver a positive output');
  assert.equal(sha256(bundle.settlementSubmission), operations.settle.originalStackEvidence.reviewedCallsSha256,
    'settlement call transcript differs from its independent pin');
  const calls = parseLosslessJson(bundle.settlementSubmission).contract_calls;
  assert.deepEqual(calls.map(c => String(c.contract_id) + '.' + c.method_name),
    ['58.begin_batch', '58.swap_0', '0.claim', '56.claim', '57.transfer', '58.finish_batch']);
  const owner = BigInt(ownerId);
  assert.deepEqual(calls[1].inputs, [owner, ...encodeAmount(input), ...encodeAmount(output), nonce]);
  assert.deepEqual(calls[2].inputs, [owner]);
  assert.deepEqual(calls[3].inputs, [owner]);
  assert.deepEqual(calls[4].inputs, [owner, ...encodeAmount(output)]);
  const claimCalls = operations.claim.originalClaimEvidence.approvedCalls;
  assert.equal(claimCalls.length, 1, 'expected the ordinary wallet token claim');
  assert.deepEqual([String(claimCalls[0].contract_id), claimCalls[0].method_name,
    claimCalls[0].inputs.map(String)], [String(assetOut), 'claim', [String(vaultId)]]);
  function movement(receipt, before, after, key, contractId, offset, expected) {
    const from = amount(before[key]), to = amount(after[key]);
    assert.equal(to - from, expected, key + ' delta');
    checkSlots(receipt, contractId, offset, encodeAmount(from), encodeAmount(to));
  }
  movement(settlement, beforeSettle, afterSettle, 'reserveA', marketId, reserveA, input);
  movement(settlement, beforeSettle, afterSettle, 'reserveB', marketId, reserveB, -output);
  movement(settlement, beforeSettle, afterSettle, 'vaultInputBalance', assetIn, 0, input);
  movement(settlement, beforeSettle, afterSettle, 'vaultOutputBalance', assetOut, 0, -output);
  movement(settlement, beforeSettle, afterSettle, 'vaultSent', assetOut, sentSlot(ownerId), output);

  // The swap occupies the cumulative sent interval (swapStart, swapEnd].
  // The claim occupies (claimStart, claimEnd]. Only their overlap belongs to this swap.
  const swapStart = amount(beforeSettle.vaultSent), swapEnd = amount(afterSettle.vaultSent);
  const claimStart = amount(beforeClaim.ownerClaimed), claimEnd = amount(afterClaim.ownerClaimed);
  assert.ok(claimStart <= swapStart && claimEnd >= swapEnd, 'claim does not contain the entire swap output');
  const credited = claimEnd - claimStart;
  movement(claim, beforeClaim, afterClaim, 'ownerClaimed', assetOut, sentSlot(vaultId) + 2, credited);
  movement(claim, beforeClaim, afterClaim, 'ownerBalance', assetOut, 0, credited);

  return {
    marketId, vaultId, ownerId, orderNonce: String(nonce),
    settlementContentHash: receipts.settle.content_hash, claimContentHash: receipts.claim.content_hash,
    swapOutputBaseUnits: String(output), totalClaimCreditBaseUnits: String(credited),
    earlierTransfersInClaimBaseUnits: String(swapStart - claimStart),
    laterTransfersInClaimBaseUnits: String(claimEnd - swapEnd),
    ownerBalanceBeforeClaimBaseUnits: beforeClaim.ownerBalance,
    ownerBalanceAfterClaimBaseUnits: afterClaim.ownerBalance,
    assurance: 'Offline agreement of indexed receipt slot changes, independently supplied request pins and RPC-observed state. Browser execution, Merkle membership and proof verification are separate.',
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assert.equal(process.argv.length, 4, 'Usage: node ammSwapAccounting.mjs observed-bundle.json request-pins.json');
  const [bundle, pins] = await Promise.all(process.argv.slice(2).map(async file => JSON.parse(await readFile(file, 'utf8'))));
  console.log(JSON.stringify(verifyAmmSwapAccounting(bundle, pins), null, 2));
}
