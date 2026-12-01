// Read-only fee gate for the previous-checkpoint staging acceptance journey.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {FEE_ESCROW} from '../../amm/u124/client.mjs';
import {publicState} from '../publicState.mjs';

export function feeReadiness({balance, sent, claimed, settled, settlementGrants, recoveryGrants}) {
  assert.ok([balance, sent, claimed, settled].every(value => typeof value === 'bigint' && value >= 0n));
  assert.ok([settlementGrants, recoveryGrants].every(count => Number.isSafeInteger(count) && count >= 1 && count <= 4));
  assert.ok(settled <= claimed && claimed <= sent, 'invalid sponsor funding cursors');

  // One ordinary sponsorship UPS and a full two-fee grant per authorization.
  const required = BigInt(settlementGrants + recoveryGrants) * 3n * FEE_ESCROW;
  const shortfall = balance < required ? required - balance : 0n;
  const clear = sent === claimed && claimed === settled;
  return {
    ready: clear && shortfall === 0n,
    reason: !clear ? 'reconcile-existing-sponsorship' : shortfall ? 'insufficient-sponsor-balance' : null,
    required, balance, shortfall, sent, claimed, settled,
  };
}

async function main([configPath, settlementGrants, recoveryGrants]) {
  const options = JSON.parse(await readFile(configPath, 'utf8'));
  assert.equal(options.profile, 'previous-checkpoint-seeded-v1');
  assert.equal(options.network, 'testnet');
  const {batchSponsorId: sponsor, vaultId: vault, contractId: market} = options;
  assert.ok([sponsor, vault, market].every(id => Number.isSafeInteger(id) && id > 0));
  const abi = JSON.parse(await readFile(options.abi, 'utf8'));
  const field = abi.contract.state.find(entry => entry.name === 'settled_fee');
  assert.ok(field && Number.isSafeInteger(field.offset) && field.felt_size > sponsor);
  const state = await publicState(options.rpcConfig);
  assert.equal(state.networkName, options.network);
  const [balance, sent, claimed, settled] = await Promise.all([
    state.slot(sponsor, 0, 0),
    state.slot(sponsor, 0, 3 + 2 * vault),
    state.slot(vault, 0, 4 + 2 * sponsor),
    state.slot(vault, market, field.offset + sponsor),
  ]);
  const report = feeReadiness({balance, sent, claimed, settled, settlementGrants: Number(settlementGrants), recoveryGrants: Number(recoveryGrants)});
  console.log(JSON.stringify({checkpoint: state.checkpoint, sponsor, vault, market, ...report}, (_key, value) => typeof value === 'bigint' ? value.toString() : value));
  if (!report.ready) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
