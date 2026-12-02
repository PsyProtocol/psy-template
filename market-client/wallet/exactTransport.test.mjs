// HTTP/observation tests use explicit mocks, never claim cryptographic verification.
import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createExactMarketTransport} from "./exactTransport.mjs";
import {createStagedWallet} from "./staged.mjs";
import {nativeMethod} from "../nativeProtocol.mjs";
import {canonical,digest} from "../protocol.mjs";
import {parseLosslessJson,losslessJson} from "../../amm/u124/client.mjs";
const H=x=>createHash("sha256").update(x).digest("hex");
async function fixture(reset=false){
 const dep={contract:{contractId:0,codeRoot:H("code"),layoutRoot:H("layout"),stateTreeHeight:32},functionTreeRoot:H("functions"),layoutFieldCount:0,layoutSlotCount:0};
 const network={magic:"1384803358401154921",users_per_realm:1048576,realm_configs:[{id:0,rpc_url:["https://realm.invalid"]}],coordinator_configs:[{id:0,rpc_url:["https://coordinator.invalid"]}],api_services_url:["https://services.invalid"]};
 const registry={nativeProtocol:"mainnet-beta-20261027",sdkManifestSha256:"06d86a86775bef1f217e61a2192b525d657bc8de2d3687e5c28d93e7abfaec8f",network:{name:"testnet",magic:network.magic,usersPerRealm:1048576,chainRootAt1:H("genesis")},markets:[{marketId:1000,vaultId:100,publicKeyHash:H("vault"),dependencies:[dep]}]};
 if(reset===true){const {RESET_BETA_PROFILE,RESET_CHAIN_ROOT,RESET_NATIVE_BINDING}=await import('../nativeProtocol.mjs');registry.nativeProtocol=RESET_BETA_PROFILE;registry.network.chainRootAt1=RESET_CHAIN_ROOT;Object.assign(dep,structuredClone(RESET_NATIVE_BINDING));}
 if(reset==='audit'){const {AUDIT_PROFILE,AUDIT_MANIFEST,AUDIT_CHAIN_ROOT,AUDIT_NATIVE_BINDING}=await import('../nativeProtocol.mjs');registry.nativeProtocol=AUDIT_PROFILE;registry.sdkManifestSha256=AUDIT_MANIFEST;registry.network.chainRootAt1=AUDIT_CHAIN_ROOT;Object.assign(dep,structuredClone(AUDIT_NATIVE_BINDING));}
 const bundle={registry,registryHash:await digest(registry),networkConfig:network};
 const requestJson=losslessJson({user_ec_input:{core:{checkpoint_id:100,state_transition:{user_id:201,end_user_leaf_hash:H("end")}}},proof:[1,2,3]});
 const p={schema:2,userId:201,publicKeyHash:H("user"),startUserLeafHash:H("start"),walletNonce:"1",validUntilCheckpoint:164,actualFee:"1000000",requestJson,requestSha256:H(requestJson),contentHash:H("content"),registryHash:bundle.registryHash,networkHash:await digest(registry.network),sdkManifestSha256:registry.sdkManifestSha256,endUserLeafHash:H("end")};
 const record={registryHash:bundle.registryHash,plan:{marketId:1000,startCheckpoint:100,anchors:[{userId:201,contractId:0,root:H("state")}],sellerAnchors:[],debits:[{contractId:0,amount:"100"}],maxNetworkFee:"2000000"}};
 const state={sent:[],calls:[],included:false,drop:false,mutation:null};
 const respond=value=>new Response(losslessJson({jsonrpc:state.responseVersion??"2.0",id:state.responseId??1,...value,...(state.dualEnvelope?{error:{code:-32000,message:"conflicting error"}}:{})}));
 const fetcher=async(url,options={})=>{
  state.calls.push({url,options});
  if(options.body){const q=JSON.parse(options.body);if(q.method==="psy_submit_user_end_cap"){state.sent.push(options.body);if(state.drop)throw Error("connection lost after receive");return respond({result:p.endUserLeafHash});}
   let result;
   switch(q.method){
    case "psy_get_latest_l2_block_state":result={checkpoint_id:state.headAt?.(url)??state.checkpoint??110};break;
    case "psy_get_checkpoint_leaf_data":result={global_chain_root:state.anchorAt?state.anchorAt(url):state.mutation==="network"?H("other chain"):registry.network.chainRootAt1};break;
    case "psy_get_contract_leaf_data":result={code_root:dep.contract.codeRoot,state_layout_root:state.mutation==="layout"?H("changed"):dep.contract.layoutRoot,state_tree_height:state.height??32,function_tree_root:dep.functionTreeRoot,state_layout_field_count:dep.layoutFieldCount,state_layout_slot_count:state.slots??dep.layoutSlotCount};break;
    case "psy_get_user_ids_for_public_key":result=[100];break;
    case "psy_get_user_leaf_data":result={public_key:p.publicKeyHash,user_id:201,nonce:state.mutation==="nonce"?2:state.included?1:0};break;
    case "psy_get_user_tree_leaf_hash":break;
    case "psy_get_user_contract_tree_leaf_hash":result=state.mutation==="state"||q.params.checkpoint_id===state.changedAnchorAt?H("changed"):H("state");break;
    case "psy_get_user_contract_state_tree_leaf_hash":result=(state.mutation==="fees"?0n:1000000000000n).toString(16).padStart(64,"0");break;
    default:throw Error("unexpected public method "+q.method);
   }
   if(q.method==="psy_get_user_tree_leaf_hash") result=q.params.checkpoint_id===state.changedLeafAt?H("changed"):state.included?p.endUserLeafHash:p.startUserLeafHash;
   return respond({result});
  }
  if(url.includes("/get/user/transactions"))return respond({success:true,data:{items:state.included?[{tx_type:"user_endcap",owner_user_id:201,included_checkpoint_id:105,content_hash:state.mutation==="receipt"?H("unrelated"):p.contentHash}]:[],has_next:false}});
  if(url.includes("/transaction/hash/"))return respond({success:true,data:{status:"included",owner_user_id:201,included_checkpoint_id:105,content_hash:p.contentHash}});
  throw Error("unexpected fixed endpoint");
 };
 const transport=createExactMarketTransport({bundle,fetcher,parse:parseLosslessJson});
 return {bundle,p,record,state,transport};
}
test("fresh transport checks retain network/layout/state/nonce/fee gates",async()=>{
 const f=await fixture();assert.equal((await f.transport.recheck(f.record,f.p)).fullStateAndNonceVerified,true);
 for(const mutation of ["network","layout","state","nonce","fees"]){f.state.mutation=mutation;await assert.rejects(f.transport.recheck(f.record,f.p));assert.equal(f.state.sent.length,0);}
});
test("one call sends exact prepared bytes and ACK remains unconfirmed",async()=>{
 const f=await fixture();const ack=await f.transport.broadcastExact(f.p.requestJson,f.p.requestSha256);assert.equal(ack.confirmed,false);assert.equal(f.state.sent.length,1);assert.ok(f.state.sent[0].endsWith('"params":'+f.p.requestJson+'}'));
 await assert.rejects(f.transport.broadcastExact(f.p.requestJson+" ",f.p.requestSha256));assert.equal(f.state.sent.length,1);
});
test("dropped response has no transport retry; original receipt and historical endpoint both required",async()=>{
 const f=await fixture();f.state.drop=true;await assert.rejects(f.transport.broadcastExact(f.p.requestJson,f.p.requestSha256));assert.equal(f.state.sent.length,1);
 assert.equal((await f.transport.reconcile(f.p)).status,"unresolved");f.state.included=true;f.state.mutation="receipt";assert.equal((await f.transport.reconcile(f.p)).status,"unresolved");f.state.mutation=null;
 const receipt=await f.transport.reconcile(f.p);assert.equal(receipt.status,"included");assert.equal(receipt.contentHash,f.p.contentHash);assert.equal(f.state.sent.length,1);
});

test("reset transport accepts exact native slot count without relaxing checkpoint bounds",async()=>{
 const f=await fixture(true);
 for(const slots of [8594128984,"8594128984",8594128984n]){f.state.slots=slots;assert.equal((await f.transport.recheck(f.record,f.p)).fullStateAndNonceVerified,true);}
 for(const slots of [8594128985,9007199254740992,"9007199254740993",18446744073709551616n]){f.state.slots=slots;await assert.rejects(f.transport.recheck(f.record,f.p));}
 f.state.slots=8594128984;f.state.checkpoint=4294967296;await assert.rejects(f.transport.recheck(f.record,f.p));f.state.checkpoint=110;f.state.height=4294967296;await assert.rejects(f.transport.recheck(f.record,f.p));
 assert.equal(f.state.sent.length,0);
});

test("wrong RPC identities and contradictory replies cannot satisfy wallet preflight or a broadcast ACK",async()=>{
 for(const mode of ["responseId","responseVersion","dualEnvelope"]){
  const f=await fixture();f.state[mode]=mode==="responseId"?2:mode==="responseVersion"?"1.0":true;
  await assert.rejects(f.transport.recheck(f.record,f.p));
  assert.equal(f.state.sent.length,0);
  await assert.rejects(f.transport.broadcastExact(f.p.requestJson,f.p.requestSha256));
  assert.equal(f.state.sent.length,1,"a malformed ACK must never trigger another send");
 }
});

test('audit transport retains every fresh state check and exact unknown identity',async()=>{
 const f=await fixture('audit');assert.equal((await f.transport.recheck(f.record,f.p)).fullStateAndNonceVerified,true);
 f.state.drop=true;await assert.rejects(f.transport.broadcastExact(f.p.requestJson,f.p.requestSha256));assert.equal(f.state.sent.length,1);
 assert.equal((await f.transport.reconcile(f.p)).status,'unresolved');f.state.included=true;assert.equal((await f.transport.reconcile(f.p)).status,'included');assert.equal(f.state.sent.length,1);
 for(const mutation of ['network','layout','state','nonce','fees']){f.state.mutation=mutation;await assert.rejects(f.transport.recheck(f.record,f.p));assert.equal(f.state.sent.length,1);}
});

test("wallet refuses expired approvals even if the common checkpoint is still in range", async () => {
  for (const faster of ["coordinator", "realm"]) {
    const f = await fixture("audit");
    f.state.headAt = url => url.includes(faster) ? 165 : 110;
    await assert.rejects(f.transport.recheck(f.record, f.p), /expired/);
    assert.equal(f.state.sent.length, 0);
  }
});

test("wallet accepts the inclusive deadline and rejects stale leaf or anchor at the actor's head", async () => {
  const f = await fixture();
  f.state.headAt = url => url.includes("coordinator") ? 110 : 164;
  assert.equal((await f.transport.recheck(f.record, f.p)).checkpoint, 110);
  f.state.changedAnchorAt = 164;
  await assert.rejects(f.transport.recheck(f.record, f.p), /state endpoint/);
  delete f.state.changedAnchorAt;
  f.state.changedLeafAt = 164;
  await assert.rejects(f.transport.recheck(f.record, f.p), /Wallet state changed/);
  assert.equal(f.state.sent.length, 0);
});

test("wallet checks for expiration and rollback again after state and fee reads", async () => {
  for (const last of [165, 109]) {
    const f = await fixture();
    let coordinatorReads = 0;
    f.state.headAt = url => url.includes("coordinator") && ++coordinatorReads === 2 ? last : 110;
    await assert.rejects(f.transport.recheck(f.record, f.p), /expired|moved backwards/);
    assert.equal(f.state.sent.length, 0);
  }
});

test("a reset of the signing Realm cannot authorize exact dispatch or settle original reconciliation", async () => {
  for (const profile of [false, true, "audit"]) {
    const f = await fixture(profile);
    await f.transport.recheck(f.record, f.p);
    const expected = f.bundle.registry.network.chainRootAt1;
    f.state.anchorAt = url => url.includes("realm") ? H("different Realm genesis") : expected;
    await assert.rejects(f.transport.recheck(f.record, f.p), /chain instance/);
    f.state.included = true;
    await assert.rejects(f.transport.reconcile(f.p), /chain instance/);
    assert.equal(f.state.sent.length, 0);
  }
});

test("a changed Realm during fresh reads or receipt lookup fails the closing identity check", async () => {
  for (const step of ["recheck", "reconcile"]) {
    const f = await fixture("audit");
    const expected = f.bundle.registry.network.chainRootAt1;
    let signerReads = 0;
    f.state.included = step === "reconcile";
    f.state.anchorAt = url => url.includes("realm") && ++signerReads === 2 ? H("reset after lookup") : expected;
    const run = step === "reconcile" ? f.transport.reconcile(f.p) : f.transport.recheck(f.record, f.p);
    await assert.rejects(run, /chain instance/);
    assert.equal(signerReads, 2);
    assert.equal(f.state.sent.length, 0);
  }
});

test("an indexed result ahead of the coordinator stays unresolved", async () => {
  const f = await fixture("audit");
  f.state.included = true;
  f.state.headAt = url => url.includes("coordinator") ? 104 : 110;
  assert.deepEqual(await f.transport.reconcile(f.p), {status: "unresolved"});
  assert.equal(f.state.sent.length, 0);
});

test("wallet finishes chain reads before saving the exact send intent and holds a dropped POST", async () => {
  const {bundle, p, record, state, transport} = await fixture();
  const context = {origin: "https://wallet-test.example", account: p.publicKeyHash,
    userId: p.userId, networkHash: p.networkHash, fingerprint: H("signer"), chainKey: H("domain")};
  Object.assign(record, {recordId: H("record"), request: {userId: p.userId}, snapshot: {user: {publicKeyHash: context.account}}});
  Object.assign(record.plan, {nativeProtocol: bundle.registry.nativeProtocol, network: bundle.registry.network, userId: p.userId, recipientId: p.userId, financialAuthorization: false,
    startUserLeafHash: p.startUserLeafHash, walletNonce: p.walletNonce, validUntilCheckpoint: p.validUntilCheckpoint,
    sdkManifestSha256: p.sdkManifestSha256, calls: [{contract_id: "58", method_name: "close_order", inputs: []}]});
  // The staged proof fixture is synthetic. The journal and RPC transport are the production implementations.
  const prepared = {...p, verificationBundleJson: "{}", verificationBundleSha256: H("{}"), verifierPackSha256: H("pack"),
    manifestSha256: H("manifest"), sigHash: H("signature"), sessionHash: H("session"),
    fingerprint: context.fingerprint, fullCalls: [...record.plan.calls,
      {contract_id: "0", method_name: nativeMethod(record.plan, "burn"), inputs: [p.actualFee]}]};
  const memory = new Map(), intentBoundaries = [];
  const wallet = createStagedWallet({
    store: {get: async key => structuredClone(memory.get(key)), set: async (key, value) => {
      if (value.entries.some(entry => entry.phase === "broadcast-intent")) intentBoundaries.push(state.calls.length);
      memory.set(key, structuredClone(value));
    }},
    exclusive: async (_key, run) => run(),
    verifyRecord: async r => assert.equal(r.recordId, record.recordId),
    confirmBroadcast: async terms => ({approved: true, approvalSha256: H(canonical(terms))}),
    backend: {...transport, prepareOnly: async () => prepared, verifyPrepared: async () => ({
      fullProofVerified: true, fullCallsBound: true, sessionBound: true, sigHashBound: true, endpointsAndFeesBound: true,
      contentHash: p.contentHash, requestSha256: p.requestSha256, manifestSha256: prepared.manifestSha256, sdkManifestSha256: p.sdkManifestSha256
    })}
  });
  const task = await wallet.prepare(context, record);
  const broadcast = () => wallet.broadcast(context, task.intentId, task.preparedHash);
  let realmReads = 0;
  state.anchorAt = url => url.includes("realm") && ++realmReads === 2 ? H("reset") : bundle.registry.network.chainRootAt1;
  await assert.rejects(broadcast(), /chain instance/);
  assert.equal((await wallet.list(context))[0].phase, "prepared");
  assert.deepEqual(intentBoundaries, []);
  assert.equal(state.sent.length, 0);
  delete state.anchorAt;
  state.drop = true;
  assert.equal((await broadcast()).phase, "unresolved");
  assert.equal(intentBoundaries.length, 1);
  const afterIntent = state.calls.slice(intentBoundaries[0]).map(call => JSON.parse(call.options.body).method);
  assert.deepEqual(afterIntent, ["psy_submit_user_end_cap"]);
  assert.equal(state.sent.length, 1);
  assert.equal((await wallet.reconcile(context, task.intentId)).phase, "unresolved");
  await assert.rejects(wallet.assertNoPending(context));
  assert.equal(state.sent.length, 1);
});
