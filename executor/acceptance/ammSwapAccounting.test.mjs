import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RADIX, encodeAmount} from '../../token/wide/arithmetic.mjs';
import {verifyAmmSwapAccounting} from './ammSwapAccounting.mjs';

const evidence = name => JSON.parse(readFileSync(new URL('../../docs/security/evidence/' + name, import.meta.url), 'utf8'));
const historical = evidence('STAG_AMM_58_SWAP_ACCOUNTING_20261205.json');
const pins = evidence('STAG_AMM_58_SETTLE_CLAIM_REPLAY_20261203.json');
const add = (value, n) => String(BigInt(value) + n);
const output = 949659475163118540n;

function replaceClaimLimbs(bundle, slot, from, to) {
  const receipt = bundle.receipts.claim;
  receipt.slot_updates = receipt.slot_updates.filter(r => r.contract_id !== 57 || ![slot, slot + 1].includes(r.slot_index));
  const end = encodeAmount(to);
  encodeAmount(from).forEach((limb, i) => {
    if (limb !== end[i]) receipt.slot_updates.push({contract_id: 57, slot_index: slot + i,
      old_value: String(limb), new_value: String(end[i])});
  });
}

test('archived exact settlement and claim reproduce the credited wallet balance', () => {
  const report = verifyAmmSwapAccounting(historical, pins);
  assert.equal(report.swapOutputBaseUnits, String(output));
  assert.equal(report.totalClaimCreditBaseUnits, String(output));
  assert.equal(report.earlierTransfersInClaimBaseUnits, '0');
  assert.equal(report.laterTransfersInClaimBaseUnits, '0');
  assert.equal(report.ownerBalanceBeforeClaimBaseUnits, '75000000000000000000');
  assert.equal(report.ownerBalanceAfterClaimBaseUnits, '75949659475163118540');
});

test('an aggregate claim distinguishes older and newer transfers and carries across limbs', () => {
  const bundle = structuredClone(historical), {beforeSettle, afterSettle, beforeClaim, afterClaim} = bundle.snapshots;
  for (const s of [beforeSettle, afterSettle, beforeClaim]) s.ownerClaimed = add(s.ownerClaimed, -7n);
  for (const s of [beforeClaim, afterClaim]) s.vaultSent = add(s.vaultSent, 13n);
  afterClaim.ownerClaimed = add(afterClaim.ownerClaimed, 13n);
  beforeClaim.ownerBalance = String(RADIX - 1n);
  afterClaim.ownerBalance = add(beforeClaim.ownerBalance, output + 20n);
  replaceClaimLimbs(bundle, 33554453 + 4 * bundle.vaultId + 2, BigInt(beforeClaim.ownerClaimed), BigInt(afterClaim.ownerClaimed));
  replaceClaimLimbs(bundle, 0, BigInt(beforeClaim.ownerBalance), BigInt(afterClaim.ownerBalance));

  const report = verifyAmmSwapAccounting(bundle, pins);
  assert.equal(report.swapOutputBaseUnits, String(output));
  assert.equal(report.totalClaimCreditBaseUnits, String(output + 20n));
  assert.equal(report.earlierTransfersInClaimBaseUnits, '7');
  assert.equal(report.laterTransfersInClaimBaseUnits, '13');
  bundle.receipts.claim.slot_updates = bundle.receipts.claim.slot_updates.filter(r => r.contract_id !== 57 || r.slot_index !== 1);
  assert.throws(() => verifyAmmSwapAccounting(bundle, pins), /receipt slot/);
});

test('another receipt, recipient, order, checkpoint or pending credit cannot replace the target', () => {
  const cases = [
    b => { b.receipts.claim.content_hash = b.receipts.settle.content_hash; },
    b => { b.receipts.settle.owner_user_id = b.ownerId; },
    b => { b.snapshots.beforeSettle.checkpoint--; },
    b => { b.snapshots.afterClaim.ownerLeafHash = b.snapshots.beforeClaim.ownerLeafHash; },
    b => { b.orderNonce = add(b.orderNonce, 1n); },
    b => { b.settlementSubmission += ' '; },
    b => { b.receipts.settle.slot_updates.find(r => r.contract_id === 57 && r.slot_index !== 0).slot_index += 4; },
    b => { b.receipts.claim.slot_updates.push(b.receipts.claim.slot_updates[0]); },
    b => { b.snapshots.beforeClaim.ownerClaimed = add(b.snapshots.afterSettle.vaultSent, -1n); },
    b => { b.snapshots.afterClaim.ownerBalance = add(b.snapshots.afterClaim.ownerBalance, 1n); },
    b => { b.snapshots.afterSettle.vaultSent = add(b.snapshots.afterSettle.vaultSent, -1n); },
  ];
  for (const mutate of cases) {
    const b = structuredClone(historical);
    mutate(b);
    assert.throws(() => verifyAmmSwapAccounting(b, pins));
  }
});
