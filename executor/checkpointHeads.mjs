import {ReadUnavailable} from './readRetry.mjs';
import {readTogether} from './readConcurrency.mjs';

// Re-read the entire head set after exhausted transport retries. Never keep a
// successful sibling from the failed set, and never retry a transaction here.
export async function checkpointHeads(realms,rpc,{onRecovery=()=>{}}={}){
 for(let attempt=0;attempt<2;attempt++){
  try{return await readTogether(realms.map(r=>rpc(r.rpc_url[0],'psy_get_latest_l2_block_state',{})));}
  catch(error){
   if(!(error instanceof ReadUnavailable)||attempt===1)throw error;
   try{await onRecovery({schema:1,event:'checkpoint-head-read-recovery',attempt:2,scope:'fresh complete read set only; no proof, signature or broadcast retry'});}catch{/* telemetry cannot change read semantics */}
  }
 }
}

// RPC observations of the pinned chain instance. Full proof verification is separate.
export async function requireCheckpointOneRoot(state, expected) {
  if (typeof expected !== 'string' || !/^[a-f0-9]{64}$/.test(expected) || expected === '0'.repeat(64))
    throw Error('Invalid reviewed checkpoint-one root');
  const realms = state.network.realm_configs;
  if (!Array.isArray(realms) || realms.length === 0 || !state.coordinator)
    throw Error('Missing checkpoint endpoint configuration');
  const endpoints = new Set([state.coordinator, ...realms.map(realm => realm.rpc_url[0])]);
  await readTogether([...endpoints].map(async endpoint => {
    const leaf = await state.rpc(endpoint, 'psy_get_checkpoint_leaf_data', {checkpoint_id: 1});
    if (leaf?.global_chain_root !== expected) throw Error('Configured RPC chain instance changed');
  }));
}

function isCheckpoint(value) {
  return Number.isSafeInteger(value) && value > 0 && value < 2 ** 32;
}

// State proofs use historical roots. Planning and dispatch also need to know
// whether the signed checkpoint window is still open on every live endpoint.
export async function currentCheckpointWindow(state, start, end) {
  if (!isCheckpoint(start) || !isCheckpoint(end) || start > end) {
    throw new Error("Invalid checkpoint window");
  }
  const realms = state.network.realm_configs;
  if (!Array.isArray(realms) || realms.length === 0 || !state.coordinator) {
    throw new Error("Missing checkpoint endpoint configuration");
  }
  const [realmHeads, coordinatorHead] = await Promise.all([
    checkpointHeads(realms, state.rpc),
    state.rpc(state.coordinator, "psy_get_latest_l2_block_state", {}),
  ]);
  const heights = [...realmHeads, coordinatorHead].map((head) => head?.checkpoint_id);
  if (!heights.every(isCheckpoint)) throw new Error("Invalid observed checkpoint");
  return heights.every((height) => height >= start && height <= end);
}
