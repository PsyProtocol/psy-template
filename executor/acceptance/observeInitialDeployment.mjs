// Inspect allocations after a timed-out initial deployment. A state match is
// a candidate for receipt reconciliation, never a registration authorization.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {publicState} from '../publicState.mjs';

export async function observeInitialDeployment(state, intent, verified, start = intent.nextContractId) {
  assert.equal(state.networkName, 'testnet');
  assert.equal(verified.initialLayoutVerified, true);
  assert.equal(verified.publicEndpointsBound, true);
  assert.equal(verified.requestSha256, intent.requestSha256);
  assert.equal(verified.expectedDeployer, String(intent.owner));
  const read = (method, params) => state.rpc(state.coordinator, method, params);
  const checkpoint = state.checkpoint;
  assert.ok(Number.isSafeInteger(checkpoint) && checkpoint >= intent.checkpoint);
  const anchor = await read('psy_get_checkpoint_leaf_data', {checkpoint_id: 1});
  assert.equal(anchor.global_chain_root, intent.chainRootAt1, 'chain anchor mismatch');
  const head = await read('psy_get_latest_l2_block_state', []);
  assert.equal(head.checkpoint_id, checkpoint, 'coordinator advanced or realms differ; take a fresh snapshot');
  assert.ok(Number.isSafeInteger(intent.nextContractId) && intent.nextContractId > 0);
  assert.ok(Number.isSafeInteger(start) && start >= intent.nextContractId);
  assert.ok(Number.isSafeInteger(head.next_contract_id) && head.next_contract_id >= start);
  const end = Math.min(start + 64, head.next_contract_id);
  const matches = [];
  for (let contractId = start; contractId < end; contractId++) {
    const leaf = await read('psy_get_contract_leaf_data', {checkpoint_id: checkpoint, contract_id: contractId});
    assert.ok(leaf && typeof leaf.code_root === 'string', 'allocated contract leaf unavailable');
    if (leaf.deployer === intent.owner &&
        leaf.code_root === verified.codeRoot &&
        leaf.state_layout_root === verified.layoutRoot &&
        leaf.function_tree_root === verified.functionTreeRoot &&
        leaf.state_tree_height === verified.stateTreeHeight &&
        leaf.state_layout_field_count === verified.newFieldCount &&
        leaf.state_layout_slot_count === verified.newSlotCount) matches.push(contractId);
  }
  return {
    checkpoint, start, endExclusive: end, allocationCeiling: head.next_contract_id,
    nextPage: end < head.next_contract_id ? end : null,
    matches, requestSha256: intent.requestSha256,
    disposition: matches.length ? 'matching-allocation-requires-receipt' : 'unknown',
    retryAllowed: false, registrationAllowed: false,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [config, attempt, verifiedFile, cursor] = process.argv.slice(2);
  assert.ok(config && attempt && verifiedFile, 'RPC_CONFIG ATTEMPT VERIFIED_INITIAL [START_ID]');
  const read = async path => JSON.parse(await readFile(path, 'utf8'));
  await readFile(join(attempt, 'send-once.lock'));
  const intent = await read(join(attempt, 'intent.json'));
  const result = await observeInitialDeployment(await publicState(config), intent,
    await read(verifiedFile), cursor === undefined ? undefined : Number(cursor));
  console.log(JSON.stringify(result, null, 2));
}
