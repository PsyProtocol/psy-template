import {IntegerDsl} from './math.mjs';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
export const fixture={assetA:42,assetB:43,issuer:5,target:400,cap:1000000,liquidity:1000000,unit:'1000000000000000000',base:'1000000000000000000',step:'100000000000000',threshold:1000000};
const F=1000100000;
const prefix=`pub native_view: ContractStateArray<33554453, Felt>,\npub wide_outbox: ContractStateArray<16777216, WideOutbox>,\npub reserved_view: ContractStateArray<1073741904, Felt>,`;
const arrays=`pub consumed: ContractStateArray<16777216, Felt>,\npub settled_fee: ContractStateArray<16777216, Felt>,\npub settled_a: ContractStateArray<16777216, [Felt; 2]>,\npub settled_b: ContractStateArray<16777216, [Felt; 2]>,`;
const order=`pub kind: Felt, pub pool: Felt, pub side: Felt, pub deadline: Felt, pub nonce: Felt,\npub x: [Felt; 2], pub y: [Felt; 2], pub z: [Felt; 2],`;
function read(dsl, expression) {
  const local = dsl.name('read');
  dsl.emit(`let ${local} = ${expression};`);
  return local;
}

const own = (dsl, field) => read(dsl, `self.${field}`);
const remote = (dsl, user, field) =>
  read(dsl, `ctx.users[${user}].contract_state::<Self::ABI>(ctx.contract_id).${field}`);

function id(dsl, peer) {
  dsl.range(peer, 24);
  dsl.emit(`require(${peer} != 0 && ${peer} != ctx.user_id, "invalid peer");`);
}

function fee(dsl, payer) {
  const sent = read(dsl, `ctx.users[${payer}].contract_state::<Self::ABI>(0).native_view[3 + 2 * ctx.user_id]`);
  const settled = own(dsl, `settled_fee[${payer}]`);
  dsl.range(sent, 62);
  dsl.range(settled, 62);
  dsl.emit(`require(${sent} == ${settled} + ${F}, "fee deposit mismatch");\nself.settled_fee[${payer}] = ${sent};`);
}

function paid(dsl, config, payer, side, amount) {
  const token = side === 'a' ? config.assetA : config.assetB;
  const sent = read(dsl, `ctx.users[${payer}].contract_state::<Self::ABI>(${token}).wide_outbox[ctx.user_id].sent`);
  const settled = own(dsl, `settled_${side}[${payer}]`);
  const deposit = dsl.sub(sent, settled);
  dsl.emit(`require(${dsl.eq(deposit, amount)}, "asset deposit mismatch");\nself.settled_${side}[${payer}] = ${sent};`);
}

function guard(dsl, payer, kind, nonce, live = true) {
  id(dsl, payer);
  dsl.range(nonce, 62);
  const orderKind = remote(dsl, payer, 'kind');
  const pool = remote(dsl, payer, 'pool');
  dsl.emit(`require(${orderKind} == ${kind} && ${pool} == ctx.user_id, "wrong order");`);

  const orderNonce = remote(dsl, payer, 'nonce');
  const consumed = own(dsl, `consumed[${payer}]`);
  const unused = dsl.lessLimb(consumed, nonce);
  dsl.emit(`require(${orderNonce} == ${nonce} && ${unused}, "order consumed");`);
  if (live) {
    const deadline = remote(dsl, payer, 'deadline');
    dsl.range(deadline, 32);
    dsl.emit(`require(ctx.checkpoint_id <= ${deadline}, "order expired");`);
  }
}

function finish(dsl, payer, nonce) {
  dsl.emit(`self.consumed[${payer}] = ${nonce};`);
}

function open(dsl, kind) {
  id(dsl, 'pool');
  dsl.range('nonce', 62);
  dsl.range('deadline', 32);
  const previousNonce = own(dsl, 'nonce');
  const increasing = dsl.lessLimb(previousNonce, 'nonce');
  dsl.emit(`require(self.kind == 0 && ${increasing} && deadline >= ctx.checkpoint_id, "invalid new order");\nself.kind = ${kind}; self.pool = pool; self.nonce = nonce; self.deadline = deadline;`);
}

function amountMatch(dsl, payer, field, amount) {
  const signed = remote(dsl, payer, field);
  dsl.pair(signed);
  dsl.emit(`require(${dsl.eq(signed, amount)}, "signed amount mismatch");`);
}

function method(name, params, body) {
  const dsl = new IntegerDsl();
  dsl.range('ctx.checkpoint_id', 32);
  body(dsl);
  return `#[contract_method]\npub fn ${name}(&mut self, ctx: &mut ChainContext${params ? ', ' + params : ''}) {\n${dsl.text()}\n}`;
}

function close(dsl, config, kind, side, depositedSides) {
  const requiredSide = side === null ? '' : ` && self.side == ${side}`;
  dsl.emit(`require(self.kind == ${kind}${requiredSide}, "wrong order type");`);
  const pool = own(dsl, 'pool');
  id(dsl, pool);

  // The user's cumulative outbox must match the vault's settled cursor.
  const feeSent = read(dsl, `ctx.users[ctx.user_id].contract_state::<Self::ABI>(0).native_view[3 + 2 * ${pool}]`);
  const feeSettled = remote(dsl, pool, 'settled_fee[ctx.user_id]');
  dsl.range(feeSent, 62);
  dsl.range(feeSettled, 62);
  dsl.emit(`require(${feeSent} == ${feeSettled}, "unsettled fee");`);

  for (const depositSide of depositedSides) {
    const token = depositSide === 'a' ? config.assetA : config.assetB;
    const sent = read(dsl, `ctx.users[ctx.user_id].contract_state::<Self::ABI>(${token}).wide_outbox[${pool}].sent`);
    const settled = remote(dsl, pool, `settled_${depositSide}[ctx.user_id]`);
    dsl.pair(sent);
    dsl.pair(settled);
    dsl.emit(`require(${dsl.eq(sent, settled)}, "unsettled asset");`);
  }
  dsl.emit('self.kind = 0;');
}
function envelope(name,fields,methods){return `// UNDEPLOYED U124 profile; use the owned build pass, never raw compiler output.\n// Market state and U124 tokens have height 31; PSY fee reads have height 32.\n#[derive(FeltSized)]\npub struct WideOutbox { pub sent: [Felt; 2], pub claimed: [Felt; 2], }\n#[contract]\npub struct ${name} {\n${prefix}\n${fields}\n}\n#[contract_implementation]\nimpl ${name} {\n${methods.join('\n')}\n}\n`;}
export function generateAmm(c){const m=[];
 m.push(method('noop','',()=>{}));
 m.push(method('open_swap', 'pool: Felt, side: Felt, amount: [Felt; 2], minimum: [Felt; 2], deadline: Felt, nonce: Felt', dsl => {
   open(dsl, 1);
   dsl.nonzero('amount');
   dsl.nonzero('minimum');
   dsl.emit('require(side == 0 || side == 1, "invalid side"); self.side = side; self.x = amount; self.y = minimum;');
 }));
 m.push(method('open_add','pool: Felt, a: [Felt; 2], b: [Felt; 2], minimum: [Felt; 2], deadline: Felt, nonce: Felt',d=>{open(d,2);for(const x of['a','b','minimum'])d.nonzero(x);d.emit('self.x = a; self.y = b; self.z = minimum;');}));
 m.push(method('open_remove','pool: Felt, shares: [Felt; 2], minimum_a: [Felt; 2], minimum_b: [Felt; 2], deadline: Felt, nonce: Felt',d=>{open(d,3);d.nonzero('shares');d.pair('minimum_a');d.pair('minimum_b');d.emit('self.x = shares; self.y = minimum_a; self.z = minimum_b;');}));
 for (const [name, kind, side, deposits] of [
   ['close_swap_0', 1, 0, ['a']],
   ['close_swap_1', 1, 1, ['b']],
   ['close_add', 2, null, ['a', 'b']],
   ['close_remove', 3, null, []],
 ]) {
   m.push(method(name, '', dsl => close(dsl, c, kind, side, deposits)));
 }

 const swap = side => method(`swap_${side}`, 'payer: Felt, amount: [Felt; 2], output: [Felt; 2], nonce: Felt', dsl => {
   guard(dsl, 'payer', 1, 'nonce');
   dsl.nonzero('amount');
   dsl.nonzero('output');
   dsl.emit(`require(${remote(dsl, 'payer', 'side')} == ${side}, "wrong side");`);
   amountMatch(dsl, 'payer', 'x', 'amount');
   const minimum = remote(dsl, 'payer', 'y');
   dsl.emit(`require(${dsl.le(minimum, 'output')}, "slippage");`);

   const reserveA = own(dsl, 'reserve_a');
   const reserveB = own(dsl, 'reserve_b');
   const [reserveIn, reserveOut, inputSide, outputSide] = side === 0
     ? [reserveA, reserveB, 'a', 'b']
     : [reserveB, reserveA, 'b', 'a'];
   dsl.nonzero(reserveIn);
   dsl.nonzero(reserveOut);

   // Keep the constant-product quote in integers and round down once.
   const weightedInput = dsl.mul(dsl.digits('amount'), ['9970']);
   const denominator = dsl.addDigits(dsl.mul(dsl.digits(reserveIn), ['10000']), weightedInput);
   const numerator = dsl.mul(weightedInput, dsl.digits(reserveOut));
   dsl.floor('output', numerator, denominator, 'exact swap quote');

   const nextReserveIn = dsl.add(reserveIn, 'amount');
   const nextReserveOut = dsl.sub(reserveOut, 'output');
   fee(dsl, 'payer');
   paid(dsl, c, 'payer', inputSide, 'amount');
   dsl.emit(`self.reserve_${inputSide} = ${nextReserveIn}; self.reserve_${outputSide} = ${nextReserveOut};`);
   finish(dsl, 'payer', 'nonce');
 });
 m.push(swap(0), swap(1));
 m.push(method('add_liquidity','payer: Felt, a: [Felt; 2], b: [Felt; 2], minted: [Felt; 2], nonce: Felt',d=>{guard(d,'payer',2,'nonce');for(const v of['a','b','minted'])d.nonzero(v);amountMatch(d,'payer','x','a');amountMatch(d,'payer','y','b');const minimum=remote(d,'payer','z');d.emit(`require(${d.le(minimum,'minted')}, "share slippage");`);const ra=own(d,'reserve_a'),rb=own(d,'reserve_b'),total=own(d,'total_shares');d.pair(total);d.emit(`if ${total}[0] == 0 && ${total}[1] == 0 {\nrequire(${ra}[0] == 0 && ${ra}[1] == 0 && ${rb}[0] == 0 && ${rb}[1] == 0, "initial reserves");`);const gross=d.add('minted',d.constant(1000)),prod=d.product('a','b');d.cmpDigits(d.product(gross,gross),prod,'<=','initial shares too high');const plus=d.addDigits(d.digits(gross),['1']);d.cmpDigits(prod,d.mul(plus,plus),'<','initial shares too low');d.emit(`self.total_shares = ${gross};\n} else {`);d.nonzero(ra);d.nonzero(rb);d.cmpDigits(d.product('a',rb),d.product('b',ra),'==','deposit ratio');d.floor('minted',d.product('a',total),d.digits(ra),'exact shares a');d.floor('minted',d.product('b',total),d.digits(rb),'exact shares b');const nt=d.add(total,'minted');d.emit(`self.total_shares = ${nt};\n}`);const owned=own(d,'shares[payer]'),ns=d.add(owned,'minted'),na=d.add(ra,'a'),nb=d.add(rb,'b');fee(d,'payer');paid(d,c,'payer','a','a');paid(d,c,'payer','b','b');d.emit(`self.shares[payer] = ${ns}; self.reserve_a = ${na}; self.reserve_b = ${nb};`);finish(d,'payer','nonce');}));
 m.push(method('remove_liquidity','payer: Felt, burned: [Felt; 2], a: [Felt; 2], b: [Felt; 2], nonce: Felt',d=>{guard(d,'payer',3,'nonce');for(const v of['burned','a','b'])d.nonzero(v);amountMatch(d,'payer','x','burned');for(const[f,v]of[['y','a'],['z','b']]){const min=remote(d,'payer',f);d.emit(`require(${d.le(min,v)}, "withdrawal slippage");`);}const owned=own(d,'shares[payer]'),total=own(d,'total_shares'),ra=own(d,'reserve_a'),rb=own(d,'reserve_b'),ns=d.sub(owned,'burned'),nt=d.sub(total,'burned');d.emit(`require(${d.le(d.constant(1000),nt)}, "locked shares");`);d.floor('a',d.product('burned',ra),d.digits(total),'exact withdrawal a');d.floor('b',d.product('burned',rb),d.digits(total),'exact withdrawal b');const na=d.sub(ra,'a'),nb=d.sub(rb,'b');fee(d,'payer');d.emit(`self.shares[payer] = ${ns}; self.total_shares = ${nt}; self.reserve_a = ${na}; self.reserve_b = ${nb};`);finish(d,'payer','nonce');}));
 for(const side of[0,1])m.push(method(`refund_swap_${side}`,'payer: Felt, amount: [Felt; 2], nonce: Felt',d=>{guard(d,'payer',1,'nonce',false);d.nonzero('amount');d.emit(`require(${remote(d,'payer','side')} == ${side}, "wrong side");`);amountMatch(d,'payer','x','amount');fee(d,'payer');paid(d,c,'payer',side===0?'a':'b','amount');finish(d,'payer','nonce');}));
 m.push(method('refund_add','payer: Felt, a: [Felt; 2], b: [Felt; 2], nonce: Felt',d=>{guard(d,'payer',2,'nonce',false);d.nonzero('a');d.nonzero('b');amountMatch(d,'payer','x','a');amountMatch(d,'payer','y','b');fee(d,'payer');paid(d,c,'payer','a','a');paid(d,c,'payer','b','b');finish(d,'payer','nonce');}));
 m.push(method('cancel_remove','payer: Felt, nonce: Felt',d=>{guard(d,'payer',3,'nonce',false);fee(d,'payer');finish(d,'payer','nonce');}));
 return envelope('U124Amm',`${arrays}\n${order}\npub reserve_a: [Felt; 2], pub reserve_b: [Felt; 2], pub total_shares: [Felt; 2], pub shares: ContractStateArray<16777216, [Felt; 2]>,`,m);
}
export function generateBook(c){const m=[method('noop','',()=>{})];m.push(method('open_sell','pool: Felt, side: Felt, amount: [Felt; 2], minimum: [Felt; 2], deadline: Felt, nonce: Felt',d=>{open(d,1);d.nonzero('amount');d.nonzero('minimum');d.emit('require(side == 0 || side == 1, "invalid side"); self.side = side; self.x = amount; self.y = minimum;');}));for(const side of[0,1])m.push(method(`close_${side}`,'',d=>close(d,c,1,side,[side===0?'a':'b'])));
 m.push(method('match_orders','seller_a: Felt, seller_b: Felt, a: [Felt; 2], b: [Felt; 2], nonce_a: Felt, nonce_b: Felt',d=>{d.emit('require(seller_a != seller_b, "same seller");');for(const[u,s,a,n]of[['seller_a',0,'a','nonce_a'],['seller_b',1,'b','nonce_b']]){guard(d,u,1,n);d.emit(`require(${remote(d,u,'side')} == ${s}, "wrong side");`);d.nonzero(a);amountMatch(d,u,'x',a);const min=remote(d,u,'y');d.emit(`require(${d.le(min,s===0?'b':'a')}, "limit price");`);fee(d,u);paid(d,c,u,s===0?'a':'b',a);finish(d,u,n);}}));
 for(const side of[0,1])m.push(method(`cancel_${side}`,'payer: Felt, amount: [Felt; 2], nonce: Felt',d=>{guard(d,'payer',1,'nonce',false);d.nonzero('amount');d.emit(`require(${remote(d,'payer','side')} == ${side}, "wrong side");`);amountMatch(d,'payer','x','amount');fee(d,'payer');paid(d,c,'payer',side===0?'a':'b','amount');finish(d,'payer','nonce');}));return envelope('U124Orderbook',`${arrays}\n${order}`,m);
}
export function generateCurve(c){const m=[method('noop','',()=>{})];const quote=(d,lots,sold,buy)=>{const slope=d.name('slope');d.range(lots,20);d.range(sold,20);d.emit(`let ${slope} = ${lots} * (2 * ${sold} ${buy?'+':'-'} ${lots} - 1) / 2;`);d.range(slope,41);return d.addDigits(d.mul(d.digits(d.constant(c.base)),[lots]),d.mul(d.digits(d.constant(c.step)),d.scalar(slope,41)));};const tokens=(d,lots,amount)=>{d.nonzero(amount);d.cmpDigits(d.mul(d.digits(d.constant(c.unit)),[lots]),d.digits(amount),'==','lot token quantity');};
 m.push(method('initialize','',d=>{d.emit('require(self.phase == 0, "already initialized");');const inventory=d.constant(BigInt(c.unit)*BigInt(c.cap+c.liquidity));fee(d,String(c.issuer));paid(d,c,String(c.issuer),'a',inventory);d.emit('self.phase = 1;');}));
 for(const buy of[true,false])m.push(method(buy?'open_buy':'open_sell','pool: Felt, lots: Felt, expected_sold: Felt, quoted: [Felt; 2], deadline: Felt, nonce: Felt',d=>{open(d,buy?1:2);d.range('lots',20);d.range('expected_sold',20);d.nonzero('quoted');d.emit(`require(lots != 0 && lots <= ${c.cap}, "invalid lots"); self.lots = lots; self.expected_sold = expected_sold; self.x = quoted;`);}));
 for(const buy of[true,false])m.push(method(buy?'close_buy':'close_sell','',d=>close(d,c,buy?1:2,null,[buy?'b':'a'])));
 for(const buy of[true,false])m.push(method(buy?'settle_buy':'settle_sell','payer: Felt, lots: Felt, quoted: [Felt; 2], token_amount: [Felt; 2], nonce: Felt',d=>{guard(d,'payer',buy?1:2,'nonce');d.emit('require(self.phase == 1, "not trading");');d.range('lots',20);const sold=own(d,'sold_lots');d.range(sold,20);d.emit(`require(lots != 0 && ${buy?`${sold} + lots <= ${c.cap}`:`lots <= ${sold}`}, "lot capacity"); require(${remote(d,'payer','lots')} == lots && ${remote(d,'payer','expected_sold')} == ${sold}, "stale quote");`);amountMatch(d,'payer','x','quoted');d.nonzero('quoted');d.cmpDigits(quote(d,'lots',sold,buy),d.digits('quoted'),'==','curve exact price');tokens(d,'lots','token_amount');const reserve=own(d,'quote_reserve'),next=buy?d.add(reserve,'quoted'):d.sub(reserve,'quoted');fee(d,'payer');paid(d,c,'payer',buy?'b':'a',buy?'quoted':'token_amount');d.emit(`self.quote_reserve = ${next}; self.sold_lots = ${sold} ${buy?'+':'-'} lots;`);finish(d,'payer','nonce');}));
 for(const buy of[true,false])m.push(method(buy?'refund_buy':'refund_sell',`payer: Felt, lots: Felt, ${buy?'quoted':'token_amount'}: [Felt; 2], nonce: Felt`,d=>{guard(d,'payer',buy?1:2,'nonce',false);d.emit(`require(self.phase == 1 || self.phase == 2, "not initialized"); require(${remote(d,'payer','lots')} == lots, "wrong refund lots");`);d.range('lots',20);d.emit('require(lots != 0, "invalid lots");');if(buy){d.nonzero('quoted');amountMatch(d,'payer','x','quoted');}else tokens(d,'lots','token_amount');fee(d,'payer');paid(d,c,'payer',buy?'b':'a',buy?'quoted':'token_amount');finish(d,'payer','nonce');}));
 m.push(method('graduate','target: Felt, quote_amount: [Felt; 2], token_amount: [Felt; 2]',d=>{const sold=own(d,'sold_lots');d.range(sold,20);d.emit(`require(self.phase == 1 && ${sold} >= ${c.threshold} && ${sold} <= ${c.cap}, "graduation threshold"); require(target == ${c.target}, "graduation target");`);const reserve=own(d,'quote_reserve');d.nonzero('quote_amount');d.emit(`require(${d.eq(reserve,'quote_amount')}, "graduation reserve");`);tokens(d,`${c.cap+c.liquidity} - ${sold}`,'token_amount');fee(d,String(c.issuer));if(c.bootstrap)fee(d,String(c.bootstrap.funderId));d.emit('self.quote_reserve = [0, 0]; self.phase = 2;');}));return envelope('U124Curve',`${arrays}\n${order}\npub lots: Felt, pub expected_sold: Felt, pub phase: Felt, pub sold_lots: Felt, pub quote_reserve: [Felt; 2],`,m);
}
export function sources(config=fixture){return {amm:generateAmm(config),orderbook:generateBook(config),bondingcurve:generateCurve(config)};}
if(process.argv[1]===fileURLToPath(import.meta.url)){for(const[market,source]of Object.entries(sources())){const path=new URL(market==='amm'?'./contract/src/main.psy.rs':`../../${market}/u124/contract/src/main.psy.rs`,import.meta.url);if(process.argv.includes('--check')){if(readFileSync(path,'utf8')!==source)throw Error(`${market} generated source differs`);}else{mkdirSync(new URL('.',path),{recursive:true});writeFileSync(path,source);}}console.log('Generated the three U124 market profiles.');}
