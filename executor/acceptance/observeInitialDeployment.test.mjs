import test from 'node:test';
import assert from 'node:assert/strict';
import {observeInitialDeployment} from './observeInitialDeployment.mjs';

const intent = {owner: 7, checkpoint: 100, nextContractId: 481, chainRootAt1: 'anchor', requestSha256: 'request'};
const verified = {expectedDeployer: '7', initialLayoutVerified: true, publicEndpointsBound: true,
  requestSha256: 'request', codeRoot: 'code', layoutRoot: 'layout', functionTreeRoot: 'functions',
  stateTreeHeight: 31, newFieldCount: 62, newSlotCount: 123};
const leaf = {deployer: 7, code_root: 'code', state_layout_root: 'layout', function_tree_root: 'functions',
  state_tree_height: 31, state_layout_field_count: 62, state_layout_slot_count: 123};
function state({anchor = 'anchor', next = 483, candidate = leaf} = {}) {
  return {networkName: 'testnet', checkpoint: 120, coordinator: 'test', async rpc(_, method, params) {
    if (method === 'psy_get_checkpoint_leaf_data') return {global_chain_root: anchor};
    if (method === 'psy_get_latest_l2_block_state') return {checkpoint_id: 120, next_contract_id: next};
    assert.equal(method, 'psy_get_contract_leaf_data');
    assert.equal(params.checkpoint_id, 120);
    return params.contract_id === 481 ? candidate : {...leaf, deployer: 8};
  }};
}

test('a matching chain allocation still requires the original receipt', async () => {
  const result = await observeInitialDeployment(state(), intent, verified);
  assert.deepEqual(result.matches, [481]);
  assert.equal(result.disposition, 'matching-allocation-requires-receipt');
  assert.equal(result.registrationAllowed, false);
});

test('a different allocated layout does not resolve the original send', async () => {
  const result = await observeInitialDeployment(state({candidate: {...leaf, state_layout_root: 'other'}}), intent, verified);
  assert.deepEqual(result.matches, []);
  assert.equal(result.disposition, 'unknown');
  assert.equal(result.retryAllowed, false);
});

test('a wrong chain is rejected and large allocation ranges are paginated', async () => {
  await assert.rejects(observeInitialDeployment(state({anchor: 'other'}), intent, verified), /chain anchor mismatch/);
  const result = await observeInitialDeployment(state({next: 600}), intent, verified);
  assert.equal(result.nextPage, 545);
  assert.equal(result.allocationCeiling, 600);
});
