import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {generateDelayedCheckpointCandidate, generatePreviousCheckpointProcessor} from './generate.mjs';

const fixtures = JSON.parse(readFileSync(new URL('./legacy-golden.json', import.meta.url)));
for (const market of ['amm', 'bondingcurve']) {
 test(`${market}: delayed draw changes exactly the two commit timing constraints`, () => {
  const config = {...fixtures.cases.find(entry => entry.market === market).config, networkMagic: '1'};
  const original = generatePreviousCheckpointProcessor(market, config);
  const candidate = generateDelayedCheckpointCandidate(market, config, 64);
  assert.match(candidate, /ctx\.checkpoint_id \+ 64 < self\.batch_expiry/);
  assert.match(candidate, /self\.processor_draw = ctx\.checkpoint_id \+ 64/);
  assert.match(candidate, /draw_checkpoint == self\.processor_draw && draw_checkpoint == ctx\.checkpoint_id/);
  assert.equal(candidate.replaceAll('ctx.checkpoint_id + 64', 'ctx.checkpoint_id + 1'), original);
  for (const invalid of [undefined, 1, 2.5, 513, '64']) {
   assert.throws(() => generateDelayedCheckpointCandidate(market, config, invalid), /bounded fixed draw delay/);
  }
 });
}
