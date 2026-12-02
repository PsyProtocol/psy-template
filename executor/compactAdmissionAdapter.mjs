import {producerBatchBindings} from './producerBatchBinding.mjs';
import {loadPreviousFiles,validatePreviousPlan,scanPrevious,previousCommitWindowOpen} from './previousCheckpointReader.mjs';
import {makePreviousCheckpointPolicy,processorRequest} from '../batching/checkpoint-processor/policy.mjs';
import{bindNativePolicy,PROFILE as MAINNET_BETA_PROFILE}from'../batching/mainnet-beta/native.mjs';
import{savedPreflightCandidate,pendingPreflight,recheckSavedPreflight}from'./preflightRecovery.mjs';
import assert from 'node:assert/strict';
import {readFile,mkdir,open} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {residentProver} from './residentProver.mjs';
import {processCompactIdentity} from './identityCache.mjs';
import{withBulkAdmission}from'../batching/admission/bulk.mjs';
import{preSessionTransportFailure,preSessionMissingCheckpointProof}from'./preSessionRetry.mjs';
import{ReadUnavailable}from'./readRetry.mjs';
import {publicState} from './publicState.mjs';
import {currentCheckpointWindow,requireCheckpointOneRoot} from './checkpointHeads.mjs';
import {readTogether} from './readConcurrency.mjs';
import {receiptReader} from './chainReceipts.mjs';
import {sealDriver} from './sealedDriver.mjs';
import {captureInputs} from './submissionGuard.mjs';
import {publishFile} from './durableFile.mjs';
import {sha256} from './requestBinding.mjs';
import {driverRecords,runDurableSubmission} from './driverProcess.mjs';
import {loadBatchFiles} from '../batching/v2/reader.mjs';
import {isCoreProfile,assertCoreRoute,canonicalCorePolicy} from './coreMarketProfiles.mjs';
import {CORE_DEPENDENCY_KEY_PROFILE,requireCoreDependencyPolicy,fullCoreDependency,assertCoreDependencyEvidence} from './coreDependencyPolicy.mjs';
import {scanCoreMarket, checkCoreSourceCheckpoint} from './coreAmmReader.mjs';
import {makeAdmissionPolicy} from '../batching/admission/prepare.mjs';
import {compactRequest} from '../batching/admission/reader.mjs';
import {scanExecutorAdmission,validateAdmissionPlan} from './admissionReader.mjs';
import {losslessJson,parseLosslessJson} from '../amm/u124/client.mjs';
import {validateU124TokenAbi} from './u124Abi.mjs';
import {validateNftAbi} from '../nft-marketplace/abi.mjs';
const json=async p=>JSON.parse(await readFile(p,'utf8'));
const exactJson=async p=>parseLosslessJson(await readFile(p,'utf8'));
const integer=x=>{assert.ok(typeof x==='bigint'||Number.isSafeInteger(x),'unsafe integer metadata');return BigInt(x);};
const publish=async(p,v)=>{await mkdir(dirname(p),{recursive:true,mode:0o700});const text=typeof v==='string'?v:JSON.stringify(v,null,2)+'\n';try{await publishFile(p,text);}catch(e){if(e.code!=='EEXIST')throw e;assert.equal(await readFile(p,'utf8'),text,'immutable Executor artifact changed');}};
export function bindCompactRequest(task,policy){
 assert.equal(task.profile,'compact-v1');const r=parseLosslessJson(task.submission),f=r.software_defined_call.inputs;
 assert.deepEqual(r,parseLosslessJson(losslessJson(policy.version===4?processorRequest(policy,f):compactRequest(policy,f))),'complete compact request differs');
 assert.equal(task.kind,['','batch_commit','batch_settle','batch_expire','batch_maintenance'][Number(f[0])],'compact task mode');
 if(policy.version===4)assert.equal(task.batchId,f[1].toString(),'producer task batch identity');
 assert.ok(Number.isSafeInteger(Number(task.validUntilCheckpoint))&&BigInt(task.validUntilCheckpoint)>0n&&BigInt(task.validUntilCheckpoint)<2n**32n);
 return r;
}
export async function createCompactAdmissionAdapter(o,{readState=publicState,readReceipts=receiptReader,runDriver,submitDriver=runDurableSubmission,residentScope}={}){
 const producer=o.profile==='previous-checkpoint-seeded-v1',core=isCoreProfile(o.profile);assert.ok(core||producer||o.profile==='batch-admission-compact-v1');
 if(core)assertCoreRoute(o);
 const assets=o.kind==='nftmarket'?[o.paymentToken,o.collection]:[o.assetA,o.assetB];
 const inputsCurrent=await captureInputs([o.abi,o.driverConfig,o.policy,o.rpcConfig,o.dependencyBindings,...(core?[]:[o.admissionPlan]),...assets.map(a=>a.abi)]);
 const files=await(producer?loadPreviousFiles:loadBatchFiles)(o);
 if(!core){files.admissionPlan=(producer?validatePreviousPlan:validateAdmissionPlan)(await json(o.admissionPlan));assert.ok(files.admissionPlan.members.every(m=>m.owner!==o.vaultId&&m.owner!==o.batchSponsorId),'plan members must differ from vault and batch sponsor');}
 const [token,other]=await Promise.all(assets.map(a=>json(a.abi)));validateU124TokenAbi(token);if(o.kind==='nftmarket')validateNftAbi(other);else validateU124TokenAbi(other);
 const canonical=core?await canonicalCorePolicy(o,files,token,other):(producer?makePreviousCheckpointPolicy:makeAdmissionPolicy)(o.kind,o.contractId,files.config,files.abi,token,o.kind==='nftmarket'?other:undefined);
 assert.deepEqual(files.policy,core||producer?canonical:bindNativePolicy(o.admissionMode==='all-four-v1'?withBulkAdmission(canonical):canonical,o.testnetProfile==='mainnet-beta-20261027-v1'?MAINNET_BETA_PROFILE:'legacy-v1'),'exact policy differs from ABI/config/mode');
 for(const [a,id]of assets.map((a,i)=>[a,o.kind==='nftmarket'?(i===0?files.config.tokenId:files.config.nftId):(i===0?files.config.assetA:files.config.assetB)]))assert.equal(a.contractId,id);
 const dependencies=await json(o.dependencyBindings),required=[...new Set(files.policy.branches.flatMap(b=>b.calls.map(c=>c.contract_id)))].sort((a,b)=>a-b);
 assert.ok(Array.isArray(dependencies));assert.deepEqual(dependencies.map(b=>b.contract.contractId).sort((a,b)=>a-b),required,'complete dependency whitelist');
 for(const c of [{contractId:o.contractId,codeRoot:o.codeRoot,layoutRoot:o.layoutRoot},...assets]){const b=dependencies.find(b=>b.contract.contractId===c.contractId);assert.equal(b.contract.codeRoot,c.codeRoot);assert.equal(b.contract.layoutRoot,c.layoutRoot);}
 const identity={version:1,network:o.network,marketId:o.contractId,vaultId:o.vaultId,fingerprint:o.fingerprint,publicKeyHash:o.publicKeyHash,contracts:dependencies.map(b=>b.contract)};
 const pin=join(o.runtimeDirectory,'bindings',o.network,String(o.vaultId),o.fingerprint+'-compact.json');await publish(pin,{identity,dependencies,testnetProfile:o.testnetProfile});
 const bindingCurrent=async()=>{await inputsCurrent();const s=await readState(o.rpcConfig);assert.equal(s.networkName,o.network);assert.equal(BigInt(s.network.magic),BigInt(files.config.networkMagic));
  if(core && o.kind==='amm') await requireCheckpointOneRoot(s,o.chainRootAt1);
  else if(core){const anchor=await s.rpc(s.coordinator,'psy_get_checkpoint_leaf_data',{checkpoint_id:1});assert.equal(anchor.global_chain_root,o.chainRootAt1,'AMM chain instance changed');}
  const [leaves,registered]=await readTogether([readTogether(dependencies.map(b=>s.contractLeaf(b.contract.contractId))),s.userIds(o.publicKeyHash)]);
  if(files.policy.key_profile===CORE_DEPENDENCY_KEY_PROFILE){const pinned=requireCoreDependencyPolicy(files.policy),actual=dependencies.map((b,i)=>fullCoreDependency(b.contract.contractId,leaves[i])).sort((a,b)=>a.contractId-b.contractId);assert.deepEqual(actual,pinned,'current full dependency leaf changed');}
  for(const [i,b]of dependencies.entries()){const l=leaves[i];assert.deepEqual({contract:{contractId:b.contract.contractId,codeRoot:l.code_root,layoutRoot:l.state_layout_root,stateTreeHeight:l.state_tree_height},functionTreeRoot:l.function_tree_root,layoutFieldCount:l.state_layout_field_count,layoutSlotCount:l.state_layout_slot_count},b,'live compact dependency changed');}
  assert.deepEqual(registered,[o.vaultId],'compact registered identity');await inputsCurrent();return s;};
 const initialState=await bindingCurrent(),retryUrls=[...initialState.network.realm_configs,...(initialState.network.coordinator_configs??[])].flatMap(r=>r.rpc_url);const pinCurrent=await captureInputs([pin]),driver=await sealDriver(o);
 const producerPins=producer?producerBatchBindings({directory:o.runtimeDirectory,policy:files.policy,scope:{identity,dependencies,driverSha256:driver.sha256,policySha256:sha256(await readFile(o.policy)),rpcConfigSha256:sha256(await readFile(o.rpcConfig)),configSha256:sha256(await readFile(o.driverConfig))}}):null;
 const env={...process.env,PSY_MARKET_TESTNET_PROFILE:o.testnetProfile,RAYON_NUM_THREADS:String(o.proverThreads??2),PSY_PROVER_MEMORY_MODE:o.proverMemoryMode??'retain-v1',PSY_FIXED_VERIFIER_MODE:o.fixedVerifierMode??'cached-v1'};for(const k of Object.keys(env))if(k.endsWith('_WITNESS_WALLET')||k.endsWith('_LOCAL_DEFS')||k==='PSY_MARKET_BENCH_SOURCE_CHECKPOINT')delete env[k];
 const makeResident=async()=>o.proverMode!=='resident'?null:residentScope?residentScope.acquire({driverSha256:driver.sha256,policySha256:sha256(await readFile(o.policy)),rpcSha256:sha256(await readFile(o.rpcConfig)),identity,dependencies,env},driver.file,o.policy,o.rpcConfig,{env}):residentProver(driver.file,o.policy,o.rpcConfig,{env});
 // Only public deterministic key metadata is reusable. sealDriver and fresh
 // live dependency/registry checks still run on EVERY factory construction.
 await processCompactIdentity({driverSha256:driver.sha256,policySha256:sha256(await readFile(o.policy)),rpcConfigSha256:sha256(await readFile(o.rpcConfig)),identity,dependencies,...(core||producer&&o.testnetProfile==='sdk-audit-20261102-v1'?{sdkProfile:o.testnetProfile}:{})},async()=>{const value=driverRecords((await runDriver(driver.file,['identity',o.policy],{env,timeout:120000,maxBuffer:2000000})).stdout).find(r=>r.profile==='compact-v1');if(files.policy.key_profile===CORE_DEPENDENCY_KEY_PROFILE)assertCoreDependencyEvidence(value);return value;});
 await inputsCurrent();await driver.check();
 const reader=await readReceipts(o.rpcConfig,{maxPages:o.receiptMaxPages??20,
  ...(core && o.kind==='amm' ? {expectedNetwork:o.network, expectedChainRootAt1:o.chainRootAt1} : {})});
 const root=task=>join(o.runtimeDirectory,'compact',o.network,String(o.vaultId),sha256(task.submission+'\n'+task.validUntilCheckpoint));
 const paths=task=>({calls:join(root(task),'calls.json'),guard:join(root(task),'guard.json')});
 const safePath=(task,prefix,p)=>{assert.ok(typeof p==='string'&&p.startsWith(join(root(task),prefix)+'-')&&/^[0-9a-f-]{36}$/.test(p.slice((join(root(task),prefix)+'-').length)),'compact attempt path binding');return p;};
 // Reuse this call's fixed-checkpoint leaf cache, never a prior check/session.
 const deriveOrder=async input=>{const id=sha256(JSON.stringify({identity,policySha256:sha256(await readFile(o.policy)),input})),path=join(o.runtimeDirectory,'producer-order',id+'.json'),report=join(o.runtimeDirectory,'producer-order',id+'.result.json');await publish(path,input);try{await readFile(report);}catch(e){if(e.code!=='ENOENT')throw e;await runDriver(driver.file,['producer-order',o.policy,path,report],{env,timeout:120000,maxBuffer:2000000});}const result=await json(report);assert.equal(result.profile,'previous-checkpoint-seeded-v1');assert.equal(result.qualifiedRandomness,false);return result.rank;};
 const quote=async task=>{await producerPins?.check(task);const q=paths(task);await publish(q.calls,task.submission);await publish(q.guard,{identity,dependencies,validUntilCheckpoint:Number(task.validUntilCheckpoint)});const out=join(root(task),'quote-'+randomUUID()),args=['quote',o.policy,o.rpcConfig,q.calls,q.guard,out];const active=await requireResident();if(active)await active.quote(args);else await runDriver(driver.file,args,{env,timeout:900000,maxBuffer:2000000});const result=await exactJson(join(out,'quote.json'));assert.equal(result.broadcast,false);assert.equal(result.endcapSigned,false);return result.fee;};
 const scanRoute=async state=>{const result=await(core?scanCoreMarket(o,state,files):producer?scanPrevious(o,async()=>state,files,{deriveOrder,quote}):scanExecutorAdmission(o,async()=>state,files));if(result.action)await producerPins?.check(result.action);return result;};
 const scan=async()=>scanRoute(await bindingCurrent());
 const proofFiles=async(task,p)=>{assert.equal(p.version,1);assert.equal(p.driverSha256,driver.sha256);safePath(task,'proof',p.preparedDirectory);const m=await readFile(join(p.preparedDirectory,'prepared.json'));assert.equal(sha256(m),p.manifestSha256);const v=JSON.parse(m);
  const q=paths(task);for(const[file,hash]of [[o.policy,v.policySha256],[q.calls,v.callsSha256],[q.guard,v.guardSha256],[join(p.preparedDirectory,'preflight.json'),v.preflightSha256],[join(p.preparedDirectory,'request.json'),v.requestSha256]])assert.equal(sha256(await readFile(file)),hash,'prepared artifact changed');
  assert.equal(await readFile(q.calls,'utf8'),task.submission);const pre=await exactJson(join(p.preparedDirectory,'preflight.json'));assert.equal(pre.fullUpsVerified,true);assert.equal(pre.exactStackAndSessionVerified,true);assert.equal(pre.broadcast,false);if(files.policy.key_profile===CORE_DEPENDENCY_KEY_PROFILE)assertCoreDependencyEvidence(pre,{openingBytes:await readFile(join(p.preparedDirectory,'dependency-opening.json'))});if(producer){assert.equal(pre.orderingModel,o.profile);assert.equal(pre.producerInfluence,true);assert.equal(pre.qualifiedRandomness,false);const f=bindCompactRequest(task,files.policy).software_defined_call.inputs;if(f[0]===2n){assert.equal(BigInt(pre.producerSourceCheckpoint),f[3]);assert.equal(pre.core.checkpoint_id,f[3]);}}assert.equal(pre.callsSha256,v.callsSha256);assert.equal(pre.guardSha256,v.guardSha256);assert.equal(pre.core.new_user_leaf.user_id,BigInt(o.vaultId));if(core)checkCoreSourceCheckpoint(task,pre.core);assert.equal(pre.core.new_user_leaf.public_key,o.publicKeyHash);if(pre.persistenceProfile!==undefined){assert.equal(pre.persistenceProfile,'crypto-before-final-guard-v1');assert.equal(pre.liveGuardsPending,true);if(p.liveRecovery){safePath(task,'recheck',p.liveRecovery.directory);const raw=await readFile(join(p.liveRecovery.directory,'verification.json'));assert.equal(sha256(raw),p.liveRecovery.verificationSha256);const r=JSON.parse(raw);assert.equal(r.fullUpsVerified,true);assert.equal(r.exactStackAndSessionVerified,true);assert.equal(r.broadcast,false);assert.equal(r.reproved,false);if(files.policy.key_profile===CORE_DEPENDENCY_KEY_PROFILE)assertCoreDependencyEvidence(r,{openingBytes:await readFile(join(p.preparedDirectory,'dependency-opening.json'))});assert.equal(r.preparedManifestSha256,p.manifestSha256);assert.equal(r.requestSha256,v.requestSha256);}else{const r=await json(join(p.preparedDirectory,'final-live-state.json'));assert.equal(r.liveGuardsPassed,true);assert.equal(r.broadcast,false);assert.equal(r.preparedManifestSha256,p.manifestSha256);assert.equal(r.requestSha256,v.requestSha256);}}await producerPins?.check(task);return {manifest:v,pre};};
 const reconcile=async attempt=>{const p=attempt.proof,out=safePath(attempt.task,'send',p.submissionDirectory);
  let intent;try{intent=await exactJson(join(out,'intent.json'));}catch(e){if(e.code!=='ENOENT')throw e;let f;try{f=await json(join(out,'failure.json'));}catch(e){if(e.code!=='ENOENT')throw e;}
   if(core && o.kind==='amm' && f?.phase==='executor-before-driver') {
    assert.equal(f.ok,false);assert.equal(f.broadcastMayHaveBeenAttempted,false);
    assert.equal(f.preparedManifestSha256,p.manifestSha256);assert.equal(f.driverSha256,p.driverSha256);
    return {status:'not-submitted',reason:f.reason,source:'exclusive-executor-predispatch-rejection'};
   }
   await proofFiles(attempt.task,p);
   if(f?.ok===false&&f.broadcastMayHaveBeenAttempted===false){
    if(core&&o.kind==='amm'&&(f.exclusivePreparedOutput!==true||f.preparedManifestSha256!==p.manifestSha256))
     return {status:'unresolved',reason:'Native rejection lacks exclusive output ownership bound to the original manifest'};
    return {status:'not-submitted',reason:f.reason,source:'explicit-compact-driver-rejection'};
   }
   return {status:'unresolved',reason:'No durable broadcast identity; child may still be running. Never automatically re-sign.'};}
  const {manifest:m,pre}=await proofFiles(attempt.task,p),verified=await json(join(out,'verification.json'));
  assert.equal(verified.fullUpsVerified,true);assert.equal(verified.reproved,false);assert.equal(verified.preparedManifestSha256,p.manifestSha256);assert.equal(verified.requestSha256,m.requestSha256);assert.equal(intent.requestSha256,m.requestSha256);assert.equal(intent.endUserLeafHash,pre.core.state_transition.end_user_leaf_hash);assert.equal(intent.userId,BigInt(o.vaultId));assert.equal(intent.nonce,pre.core.new_user_leaf.nonce);
  const receipt=await reader({userId:o.vaultId,endUserLeafHash:intent.endUserLeafHash,minCheckpoint:Number(pre.core.checkpoint_id)});if(receipt.status==='included'){const common=await readState(o.rpcConfig);if(common.checkpoint<receipt.checkpoint)return {status:'unresolved',reason:'included-awaiting-common-state',includedReceipt:receipt,commonCheckpoint:common.checkpoint};return {...receipt,commonCheckpoint:common.checkpoint};}return receipt;};
 // The oldest materialized realm selects state for the scan. A faster realm or
 // coordinator can already have passed the approved validity window.
 const taskWindowOpen = async (state, task, start = task.minimumSourceCheckpoint) => {
   const end = Number(task.validUntilCheckpoint);
   if (state.checkpoint > end) return false;
   if (!core || o.kind !== 'amm') return true;
   return state.checkpoint >= start && await currentCheckpointWindow(state, start, end);
 };
 const isCurrent=async task=>{bindCompactRequest(task,files.policy);await pinCurrent();await driver.check();const s=await bindingCurrent();if(!await taskWindowOpen(s,task))return false;const next=(await scanRoute(s)).action;if(!next)return false;
   const x=structuredClone(next),a=bindCompactRequest(task,files.policy),b=bindCompactRequest(next,files.policy);if(a.software_defined_call.inputs[0]===1n){const f=b.software_defined_call.inputs;f[3]=a.software_defined_call.inputs[3];if(f[3]<=BigInt(s.checkpoint)||f[3]>BigInt(s.checkpoint)+1024n)return false;x.submission=losslessJson(producer?processorRequest(files.policy,f):compactRequest(files.policy,f));}x.validUntilCheckpoint=task.validUntilCheckpoint;if(core)x.minimumSourceCheckpoint=task.minimumSourceCheckpoint;return JSON.stringify(x)===JSON.stringify(task);};
 // Acquire only after every fallible factory guard, preventing leaked leases
 // if identity/receipt initialization rejects before returning an adapter.
 let resident=null;const requireResident=async()=>{if(!resident)resident=await makeResident();return resident;};
 const finishProof=async(task,out,liveRecovery)=>{await inputsCurrent();await pinCurrent();await driver.check();const p={version:1,driverSha256:driver.sha256,preparedDirectory:out,manifestSha256:sha256(await readFile(join(out,'prepared.json'))),...(liveRecovery?{liveRecovery}:{})};await proofFiles(task,p);await producerPins?.retainVerified(task);return p;};
 const recoveryOptions=async task=>({driverSha256:driver.sha256,taskSha256:sha256(task.submission+'\n'+task.validUntilCheckpoint),policySha256:sha256(await readFile(o.policy)),rpcConfigSha256:sha256(await readFile(o.rpcConfig)),urls:retryUrls});
 const recoverCandidate=(task,candidate)=>recheckSavedPreflight(candidate,{root:root(task),driverFile:driver.file,policy:o.policy,rpcConfig:o.rpcConfig,calls:paths(task).calls,guard:paths(task).guard,runDriver,env});
 return {scan,reconcile,warm:async()=>{assert.equal(o.proverMode,'resident','warm requires explicit resident mode');await bindingCurrent();await pinCurrent();await driver.check();const result=await(await requireResident()).warm();await bindingCurrent();await driver.check();return result;},close:async()=>resident?.close(),
  isCurrent,
  validateProof:async(task,p)=>{try{const {pre}=await proofFiles(task,p),s=await bindingCurrent();if(!await taskWindowOpen(s,task,Number(pre.core.checkpoint_id)))return false;if(producer&&task.kind==='batch_commit'&&!previousCommitWindowOpen(pre.core.checkpoint_id,s.checkpoint))return false;const url=s.network.realm_configs.find(r=>r.id===Math.floor(o.vaultId/s.network.users_per_realm)).rpc_url[0],args={checkpoint_id:s.checkpoint,user_id:o.vaultId};const [leaf,hash]=await readTogether([s.rpc(url,'psy_get_user_leaf_data',args,{exactIntegers:true}),s.rpc(url,'psy_get_user_tree_leaf_hash',args)]);return integer(leaf.nonce)+1n===pre.core.new_user_leaf.nonce&&(hash===pre.core.state_transition.start_user_leaf_hash||(integer(leaf.nonce)===0n&&pre.core.state_transition.start_user_leaf_hash==='0'.repeat(64)));}catch(e){if(e.code==='ENOENT')return false;throw e;}},
  prove:async task=>{bindCompactRequest(task,files.policy);const state=await bindingCurrent();if(core&&o.kind==='amm')assert.ok(await taskWindowOpen(state,task),'core AMM proof window closed before preflight');await pinCurrent();await driver.check();const q=paths(task);await publish(q.calls,task.submission);await publish(q.guard,{identity,dependencies,validUntilCheckpoint:Number(task.validUntilCheckpoint)});let out,result,liveRecovery;const pending=await pendingPreflight(root(task),await recoveryOptions(task));if(pending)return finishProof(task,pending.directory,await recoverCandidate(task,pending));
   for(let attempt=0;attempt<2;attempt++){
    out=join(root(task),'proof-'+randomUUID());await publish(out+'.producer.json',{driverSha256:driver.sha256,taskSha256:sha256(task.submission+'\n'+task.validUntilCheckpoint),policySha256:sha256(await readFile(o.policy)),rpcConfigSha256:sha256(await readFile(o.rpcConfig))});
    try{const args=['preflight',o.policy,o.rpcConfig,q.calls,q.guard,out];const active=await requireResident();result=active?await active.prove(args):await runDriver(driver.file,args,{env,timeout:900000,maxBuffer:2000000});}
    catch(error){
     await publish(out+'.preflight-failure.log',(error.stdout??'')+'\n'+(error.stderr??''));
     const candidate=await savedPreflightCandidate(out,await recoveryOptions(task));if(candidate){await resident?.close();resident=null;liveRecovery=await recoverCandidate(task,candidate);result={stdout:'reused exact persisted crypto candidate after native live verification',stderr:''};break;}
     const missingCheckpoint=core?await preSessionMissingCheckpointProof(out):null;
     if(missingCheckpoint===null&&!await preSessionTransportFailure(out,retryUrls,o.publicKeyHash))throw error;
     if(missingCheckpoint!==null){
      assert.ok(missingCheckpoint>=task.minimumSourceCheckpoint&&missingCheckpoint<=Number(task.validUntilCheckpoint),'missing proof outside approved source window');
      const s=await bindingCurrent();assert.ok(s.checkpoint>=missingCheckpoint&&s.checkpoint<=Number(task.validUntilCheckpoint),'checkpoint readiness outside original window');
      const realm=s.network.realm_configs.find(r=>r.id===Math.floor(o.vaultId/s.network.users_per_realm))?.rpc_url[0];assert.ok(realm,'configured vault realm required');
      // Availability only. Never install this RPC result as a proof or trust
      // anchor; normal SDK startup must authenticate its own fresh witnesses.
      await s.rpc(realm,'psy_get_user_tree_merkle_proof',{checkpoint_id:missingCheckpoint,user_id:o.vaultId});
     }
     if(!await isCurrent(task))throw Error('pre-session transport failure: original task no longer current; no retry');
     if(attempt!==0){await resident?.close();resident=null;throw new ReadUnavailable('verified pre-session RPC failure after bounded retries; no UPS or broadcast exists',{cause:error});}
     await publish(out+'.read-retry.json',{version:1,attempt:1,reason:missingCheckpoint===null?'verified pre-call transport failure':'exact pre-call checkpoint proof became available',...(missingCheckpoint===null?{}:{missingCheckpoint}),failedDirectory:out,financialBroadcastRetry:false,newSession:true,originalWindowUnchanged:true,scope:'one bounded read-only preflight restart; no request/preflight/prepared/intent exists in failed directory'});
     await resident?.close();resident=null;continue;
    }
    await publish(out+'.preflight.log',(result.stdout??'')+'\n'+(result.stderr??''));break;
   }
   return finishProof(task,out,liveRecovery);},
  prepareSubmission:async(task,p)=>({...p,submissionDirectory:join(root(task),'send-'+randomUUID())}),
  submit:async(task,p)=>{
   const out=safePath(task,'send',p.submissionDirectory),q=paths(task);
   let stage='chain and dependency bindings';
   try {
    const state=await bindingCurrent();
    stage='release pins';await pinCurrent();await driver.check();
    stage='prepared artifacts';const {pre}=await proofFiles(task,p);
    if(producer&&task.kind==='batch_commit')assert.ok(previousCommitWindowOpen(pre.core.checkpoint_id,(await readState(o.rpcConfig)).checkpoint),'fixed draw already reached before commit broadcast');
    if(core&&o.kind==='amm'){
     stage='observed checkpoint window';
     assert.ok(await taskWindowOpen(state,task,Number(pre.core.checkpoint_id)));
    }
   } catch (error) {
    if(!core||o.kind!=='amm')throw error;
    // mkdir is shared with the native driver. A collision belongs to a prior
    // attempt, whose disposition must come from its own evidence.
    await mkdir(out,{mode:0o700});
    const parent=await open(dirname(out),'r');
    try{await parent.sync();}finally{await parent.close();}
    const reason=`Core AMM ${stage} could not be verified before driver dispatch`;
    await publish(join(out,'failure.json'),{ok:false,broadcastMayHaveBeenAttempted:false,
     phase:'executor-before-driver',reason,preparedManifestSha256:p.manifestSha256,driverSha256:p.driverSha256});
    return {submissionStatus:'not-submitted',reason};
   }
   let error;try{await submitDriver(driver.file,['broadcast-prepared',o.policy,o.rpcConfig,q.calls,q.guard,p.preparedDirectory,p.manifestSha256,out],{env,timeout:900000,logFile:out+'.log'});}catch(e){error=e.message;}return {error,preparedManifestSha256:p.manifestSha256,submissionDirectory:out,reproved:false};}
 };
}
