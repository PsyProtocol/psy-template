import {isFundedProfile} from './fundedProfiles.mjs';
import {CORE_PROFILE_KINDS,isCoreProfile} from './coreMarketProfiles.mjs';
import {readFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {validateFundedOptions} from './fundedOptions.mjs';

const compactProfiles=[...Object.keys(CORE_PROFILE_KINDS),'batch-admission-compact-v1','previous-checkpoint-seeded-v1'];
const kinds=['amm','orderbook','bondingcurve','launchamm','nftmarket'];
const paths=['rpcConfig','wallet','abi','driverConfig','runtimeDirectory','usersFile','policy','dependencyBindings','admissionPlan'];
const allowed=new Set(['kind','name','network','contractId','vaultId','publicKeyHash','fingerprint','codeRoot','layoutRoot','walletSha256',
  ...paths,'users','intervalMs','receiptMaxPages','cli','pool','launch','automaticInitialize','automaticGraduation','profile','assetA','assetB','collection','paymentToken','batchSponsorId','batchExpiryCheckpoints','activationPayerId','batchMemberLimit','testnetProfile','proverThreads','proverMode','proverMemoryMode','fixedVerifierMode','admissionMode','performanceMetrics','bulkFallbackRemainingCheckpoints','producerSeedAcknowledgement','chainRootAt1']);
export function validateUsers(users,vaultId){
  if(!Array.isArray(users)||users.length>10000||users.some(x=>!Number.isSafeInteger(x)||x<1||x>=16777216||x===vaultId))throw Error('users must contain at most 10000 valid payer IDs');
  return [...new Set(users)].sort((a,b)=>a-b);
}
export function validateOptions(input,base=process.cwd()){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('executor config must be an object');
  if(isFundedProfile(input.profile))return validateFundedOptions(input,base);
  for(const key of Object.keys(input))if(!allowed.has(key))throw Error(`unknown executor config field: ${key}`);
  const o={...input};
  if(o.performanceMetrics!==undefined&&typeof o.performanceMetrics!=='boolean')throw Error('boolean performanceMetrics required');
  if(o.performanceMetrics&&!compactProfiles.includes(o.profile))throw Error('phase metrics require a compact Executor profile');
  if(!kinds.includes(o.kind))throw Error('unsupported executor kind');
  if(o.profile!==undefined&&!['legacy','u124','nft-v3-u124','batch-v2',...compactProfiles].includes(o.profile))throw Error('unsupported amount profile');
  if(o.kind==='nftmarket'){
    if(!['nft-v3-u124','batch-v2','nft-core-compact-v1','nft-core-dependency-bound-v1','batch-admission-compact-v1','previous-checkpoint-seeded-v1'].includes(o.profile)||o.assetA||o.assetB)throw Error('NFT marketplace requires nft-v3-u124 profile');
    for(const key of ['policy','driverConfig'])if(typeof o[key]!=='string'||!o[key])throw Error(`path required: ${key}`);
    for(const key of ['collection','paymentToken']){
      const a=o[key];if(!a||Object.keys(a).some(k=>!['contractId','codeRoot','layoutRoot','abi'].includes(k)))throw Error(`invalid ${key} binding`);
      if(!Number.isSafeInteger(a.contractId)||a.contractId<5||a.contractId>=16777216||a.contractId===o.contractId)throw Error(`invalid ${key} contract`);
      for(const hash of ['codeRoot','layoutRoot'])if(!/^[0-9a-f]{64}$/.test(a[hash]??''))throw Error(`explicit ${key} ${hash} required`);
      if(typeof a.abi!=='string'||!a.abi)throw Error(`${key} ABI required`);o[key]={...a,abi:resolve(base,a.abi)};
    }
    if(o.collection.contractId===o.paymentToken.contractId)throw Error('distinct NFT and FT required');
    if(!Number.isSafeInteger(o.contractId)||o.contractId<5||o.contractId>=16777216)throw Error('invalid NFT market contract ID');
  }else if(o.profile==='nft-v3-u124'||o.collection||o.paymentToken)throw Error('NFT bindings require nftmarket');
  if(o.profile==='u124'||(['batch-v2',...compactProfiles].includes(o.profile)&&o.kind!=='nftmarket')){
    if(!['amm','orderbook','bondingcurve'].includes(o.kind))throw Error('unsupported U124 market');
    for(const key of ['policy','driverConfig'])if(typeof o[key]!=='string'||!o[key])throw Error(`path required: ${key}`);
    for(const key of ['assetA','assetB']){
      const asset=o[key];
      if(!asset||Object.keys(asset).some(k=>!['contractId','codeRoot','layoutRoot','abi'].includes(k)))throw Error(`invalid ${key} binding`);
      if(!Number.isSafeInteger(asset.contractId)||asset.contractId<5||asset.contractId>=16777216)throw Error(`invalid ${key} contract`);
      for(const hash of ['codeRoot','layoutRoot'])if(!/^[0-9a-f]{64}$/.test(asset[hash]??''))throw Error(`explicit ${key} ${hash} required`);
      if(typeof asset.abi!=='string'||!asset.abi)throw Error(`${key} ABI required`);
      o[key]={...asset,abi:resolve(base,asset.abi)};
    }
    if(o.assetA.contractId===o.assetB.contractId)throw Error('distinct U124 assets required');
    if([o.assetA.contractId,o.assetB.contractId].includes(o.contractId))throw Error('market and asset contract IDs must be distinct');
  }else if(o.kind!=='nftmarket'&&(o.policy||o.assetA||o.assetB))throw Error('U124 binding requires profile u124');
  if(o.profile==='u124'||o.profile==='batch-v2'||compactProfiles.includes(o.profile)||o.kind==='nftmarket')if(typeof o.walletSha256!=='string'||!/^[0-9a-f]{64}$/.test(o.walletSha256))throw Error('explicit reviewed walletSha256 required');
  if(['batch-v2',...compactProfiles].includes(o.profile)){
    if(!['amm','orderbook','bondingcurve','nftmarket'].includes(o.kind))throw Error('unsupported batch market');
    if(!Number.isSafeInteger(o.batchSponsorId)||o.batchSponsorId<1||o.batchSponsorId>=16777216||o.batchSponsorId===o.vaultId)throw Error('distinct batchSponsorId required');
    if(o.activationPayerId!==undefined&&(!Number.isSafeInteger(o.activationPayerId)||o.activationPayerId<1||o.activationPayerId>=16777216||o.activationPayerId===o.vaultId))throw Error('invalid activationPayerId');
    o.batchExpiryCheckpoints??=256;if(!Number.isSafeInteger(o.batchExpiryCheckpoints)||o.batchExpiryCheckpoints<1||o.batchExpiryCheckpoints>1024)throw Error('batchExpiryCheckpoints must be 1..1024');
    const paired=['orderbook','nftmarket'].includes(o.kind);o.batchMemberLimit??=isCoreProfile(o.profile)?(paired?4:1):['batch-admission-compact-v1','previous-checkpoint-seeded-v1'].includes(o.profile)?4:paired?4:2;if(!Number.isSafeInteger(o.batchMemberLimit)||o.batchMemberLimit<(paired?2:1)||o.batchMemberLimit>4)throw Error('invalid batchMemberLimit for market');
  }else if(o.batchSponsorId!==undefined||o.batchExpiryCheckpoints!==undefined||o.activationPayerId!==undefined||o.batchMemberLimit!==undefined)throw Error('batch fields require batch-v2');
  if(o.bulkFallbackRemainingCheckpoints!==undefined&&(!Number.isSafeInteger(o.bulkFallbackRemainingCheckpoints)||o.bulkFallbackRemainingCheckpoints<1||o.bulkFallbackRemainingCheckpoints>64||o.profile!=='batch-admission-compact-v1'||o.admissionMode!=='all-four-v1'))throw Error('bulk fallback requires all-four-v1 and 1..64 remaining checkpoints');
  if(o.admissionMode!==undefined&&(o.profile!=='batch-admission-compact-v1'||!['single-v1','all-four-v1'].includes(o.admissionMode)))throw Error('explicit supported compact admissionMode required');
  if(compactProfiles.includes(o.profile)){
    const core=isCoreProfile(o.profile);
    if(core){if(o.kind!==CORE_PROFILE_KINDS[o.profile]||o.network!=='testnet'||o.testnetProfile!=='sdk-audit-20261102-v1'||o.admissionPlan!==undefined||o.usersFile!==undefined||!/^([a-f0-9]{64})$/.test(o.chainRootAt1??'')||o.chainRootAt1==='0'.repeat(64))throw Error('explicit selected-release core market, chain and scope required');}
    for(const key of core?['dependencyBindings']:['dependencyBindings','admissionPlan'])if(typeof o[key]!=='string'||!o[key])throw Error(`path required: ${key}`);
    if(!core&&!(o.network==='testnet'&&(o.testnetProfile==='mainnet-beta-20261027-v1'||(o.profile==='previous-checkpoint-seeded-v1'&&o.testnetProfile==='sdk-audit-20261102-v1')))&&(o.network!=='sepolia'||!['sepolia-config-v1','staging-bundled-regtest-20261020-v1'].includes(o.testnetProfile)))throw Error('explicit supported compact testnet profile required');
    if(!core&&o.batchMemberLimit!==4)throw Error('compact admission processes the complete four-member capacity');
    o.proverMode??='subprocess';if(!['subprocess','resident'].includes(o.proverMode))throw Error('proverMode must be subprocess or resident');
    if(o.fixedVerifierMode!==undefined&&!['fresh-v1','cached-v1'].includes(o.fixedVerifierMode))throw Error('unsupported explicit fixedVerifierMode');
    if(o.proverMemoryMode!==undefined&&!['retain-v1','release-unused-v1'].includes(o.proverMemoryMode))throw Error('unsupported explicit proverMemoryMode');
    o.proverThreads??=2;if(!Number.isSafeInteger(o.proverThreads)||o.proverThreads<1||o.proverThreads>32)throw Error('proverThreads must be 1..32');
  }else if(o.dependencyBindings!==undefined||o.admissionPlan!==undefined||o.testnetProfile!==undefined||o.proverThreads!==undefined||o.proverMode!==undefined||o.proverMemoryMode!==undefined||o.fixedVerifierMode!==undefined)throw Error('compact admission fields require batch-admission-compact-v1');
  if(o.chainRootAt1!==undefined&&!isCoreProfile(o.profile))throw Error('chainRootAt1 belongs to explicit core profile');
  if(o.profile==='previous-checkpoint-seeded-v1'){if(!['amm','bondingcurve'].includes(o.kind)||o.producerSeedAcknowledgement!=='producer-may-bias-v1'||o.network!=='testnet'||!['mainnet-beta-20261027-v1','sdk-audit-20261102-v1'].includes(o.testnetProfile)||o.batchExpiryCheckpoints<2)throw Error('explicit testnet producer-seeded trust and timing profile required');}else if(o.producerSeedAcknowledgement!==undefined)throw Error('producer acknowledgement requires previous checkpoint profile');
  if(typeof o.network!=='string'||!/^[a-zA-Z0-9_-]+$/.test(o.network))throw Error('explicit network required');
  if(!Number.isSafeInteger(o.contractId)||o.contractId<5||o.contractId>=16777216)throw Error('invalid contract ID');
  if(!Number.isSafeInteger(o.vaultId)||o.vaultId<1||o.vaultId>=16777216)throw Error('invalid vault ID');
  for(const key of ['publicKeyHash','fingerprint','codeRoot','layoutRoot'])if(!/^[0-9a-f]{64}$/.test(o[key]??''))throw Error(`explicit lowercase ${key} required`);
  for(const key of ['rpcConfig','wallet','abi','runtimeDirectory',...(['bondingcurve','launchamm'].includes(o.kind)?['driverConfig']:[])])
    if(typeof o[key]!=='string'||!o[key])throw Error(`path required: ${key}`);
  for(const key of paths)if(o[key]!==undefined){if(typeof o[key]!=='string'||!o[key])throw Error(`invalid path: ${key}`);o[key]=resolve(base,o[key]);}
  o.users=validateUsers(o.users??[],o.vaultId);
  if(isCoreProfile(o.profile)&&o.users.length>4)throw Error('core accepts at most four explicit order hints per scan');
  o.intervalMs=o.intervalMs??10000;
  if(!Number.isSafeInteger(o.intervalMs)||o.intervalMs<1000||o.intervalMs>3600000)throw Error('intervalMs must be 1000..3600000');
  o.receiptMaxPages=o.receiptMaxPages??20;
  if(!Number.isSafeInteger(o.receiptMaxPages)||o.receiptMaxPages<1||o.receiptMaxPages>100)throw Error('receiptMaxPages must be 1..100');
  for(const key of ['automaticInitialize','automaticGraduation'])if(o[key]!==undefined&&typeof o[key]!=='boolean')throw Error(`boolean required: ${key}`);
  if(o.kind==='launchamm'&&(!o.pool||o.pool.poolUserId!==o.vaultId||o.pool.poolContractId!==o.contractId))throw Error('launch pool must match vault and contract');
  if(o.name!==undefined&&(typeof o.name!=='string'||!(/^[a-zA-Z0-9_-]{1,80}$/).test(o.name)))throw Error('invalid executor name');
  return o;
}
export async function loadOptions(file){return validateOptions(JSON.parse(await readFile(file,'utf8')),dirname(resolve(file)));}
export async function currentUsers(options){return options.usersFile?validateUsers(JSON.parse(await readFile(options.usersFile,'utf8')),options.vaultId):options.users;}
export async function loadService(file){
  const raw=JSON.parse(await readFile(file,'utf8')),base=dirname(resolve(file));
  for(const key of Object.keys(raw))if(!['vaults','maxConcurrentExecutions','statusFile','maxBackoffMs'].includes(key))throw Error(`unknown service config field: ${key}`);
  if(!Array.isArray(raw.vaults)||!raw.vaults.length||raw.vaults.some(x=>typeof x!=='string'))throw Error('vaults must list executor config paths');
  const vaults=await Promise.all(raw.vaults.map(x=>loadOptions(resolve(base,x))));
  const identities=vaults.map(x=>`${x.network}:${x.vaultId}`);
  if(new Set(identities).size!==vaults.length)throw Error('duplicate network/vault in service config');
  const maxConcurrentExecutions=raw.maxConcurrentExecutions??1,maxBackoffMs=raw.maxBackoffMs??300000;
  if(!Number.isSafeInteger(maxConcurrentExecutions)||maxConcurrentExecutions<1||maxConcurrentExecutions>vaults.length)throw Error('invalid execution concurrency');
  if(!Number.isSafeInteger(maxBackoffMs)||maxBackoffMs<1000||maxBackoffMs>3600000)throw Error('invalid maxBackoffMs');
  if(raw.statusFile!==undefined&&(typeof raw.statusFile!=='string'||!raw.statusFile))throw Error('invalid statusFile');
  return {vaults,maxConcurrentExecutions,maxBackoffMs,statusFile:raw.statusFile?resolve(base,raw.statusFile):null};
}
