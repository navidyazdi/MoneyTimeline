// The vault: the plan encrypted with a password, opened with the password or the recovery code, never readable without.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../../src/vault.js');

const PLAN = { app: 'money-timeline', version: 2, settings: { startMonth: '2026-11', horizon: 12, openingCurrent: 1234.56 }, items: [{ id: 'a', kind: 'income', name: 'Salary Navid', amount: 4321 }] };

test('vault: seal and open with the password; the plan is not in the envelope', async () => {
  const v = await V.create('vijf appels op de fiets');
  const env = await V.seal(v.key, v.slots, PLAN, { fileId: 'f1', savedAt: '2026-11-01T10:00:00.000Z', appVersion: '0.12.0' });
  assert.equal(V.isEnvelope(env), true);
  assert.equal(env.fileId, 'f1');
  assert.equal(env.savedAt, '2026-11-01T10:00:00.000Z');
  const text = JSON.stringify(env);
  for (const secret of ['Salary', 'Navid', '4321', '1234', 'income', 'startMonth', 'vijf']) assert.ok(!text.includes(secret), `"${secret}" must not be readable`);
  assert.equal(env.vault.slots.find(s => s.kind === 'password').iter, 600000);
  const open = await V.unlock(env, 'vijf appels op de fiets');
  assert.deepEqual(open.plan, PLAN);
  assert.equal(open.via, 'password');
});

test('vault: a wrong password is refused; the recovery code opens it in any case and with spaces', async () => {
  const v = await V.create('vijf appels op de fiets');
  const env = await V.seal(v.key, v.slots, PLAN);
  await assert.rejects(V.unlock(env, 'vijf appels op de fietz'), e => e.code === 'wrong');
  assert.match(v.recovery, /^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
  const r = await V.unlock(env, v.recovery.toLowerCase().replace(/-/g, ' '));
  assert.equal(r.via, 'recovery');
  assert.deepEqual(r.plan, PLAN);
});

test('vault: each seal uses a new IV, so the same plan never gives the same ciphertext', async () => {
  const v = await V.create('vijf appels op de fiets');
  const a = await V.seal(v.key, v.slots, PLAN), b = await V.seal(v.key, v.slots, PLAN);
  assert.notEqual(a.vault.iv, b.vault.iv);
  assert.notEqual(a.vault.data, b.vault.data);
});

test('vault: changing the password keeps the recovery code; a new recovery code keeps the password', async () => {
  const v = await V.create('old password here');
  let slots = await V.setPassword(v.key, v.slots, 'a brand new passphrase');
  let env = await V.seal(v.key, slots, PLAN);
  await assert.rejects(V.unlock(env, 'old password here'));
  assert.deepEqual((await V.unlock(env, 'a brand new passphrase')).plan, PLAN);
  assert.equal((await V.unlock(env, v.recovery)).via, 'recovery');
  const nr = await V.newRecovery(v.key, slots);
  env = await V.seal(v.key, nr.slots, PLAN);
  await assert.rejects(V.unlock(env, v.recovery), 'the old recovery code stops working');
  assert.equal((await V.unlock(env, nr.recovery)).via, 'recovery');
  assert.equal(await V.checkPassword(nr.slots, 'a brand new passphrase'), true);
  assert.equal(await V.checkPassword(nr.slots, 'nope'), false);
});

test('vault: a changed byte is noticed (no silent corruption)', async () => {
  const v = await V.create('vijf appels op de fiets');
  const env = await V.seal(v.key, v.slots, PLAN);
  const bad = JSON.parse(JSON.stringify(env));
  const d = bad.vault.data;
  // change one character in the middle, always to a different one (bug found 2026-11-03: the test looked at
  // one character and replaced another, so about 1 run in 64 changed nothing and failed)
  const at = Math.floor(d.length / 2);
  bad.vault.data = d.slice(0, at) + (d[at] === 'A' ? 'B' : 'A') + d.slice(at + 1);
  assert.notEqual(bad.vault.data, d);
  await assert.rejects(V.unlock(bad, 'vijf appels op de fiets'), e => e.code === 'damaged');
});

test('password strength: patterns count for little, passphrases for a lot', () => {
  for (const weak of ['1234', 'password1', 'Summer2024!', 'qwerty123', 'navid1988', 'aaaaaaaaaaaa']) assert.ok(V.strength(weak).score <= 1, weak + ' is weak');
  for (const strong of ['correct horse battery staple', 'vijf-appels-op-de-fiets']) assert.ok(V.strength(strong).score >= 3, strong + ' is strong');
  assert.equal(V.goodEnough('short1!'), false, 'under 8 characters is never enough');
  assert.equal(V.goodEnough('Mijn huis is groot'), true);
  assert.equal(V.strength('').label, '');
});

// Security review of 2026-11-30: a made-up backup file could ask for billions of key-stretching rounds, so opening it
// would hang the page; or for almost none. Such a slot is refused like a wrong password, right away.
test('vault: a file whose key slot asks for an absurd number of rounds is refused at once', async () => {
  const v = await V.create('vijf appels op de fiets');
  const env = await V.seal(v.key, v.slots, PLAN);
  const withIter = iter => Object.assign({}, env, { vault: Object.assign({}, env.vault, { slots: env.vault.slots.map(s => Object.assign({}, s, { iter })) }) });
  const t0 = Date.now();
  await assert.rejects(V.unlock(withIter(1e12), 'vijf appels op de fiets'), e => e.code === 'wrong');
  await assert.rejects(V.unlock(withIter(1), 'vijf appels op de fiets'), e => e.code === 'wrong');
  await assert.rejects(V.unlock(withIter('600000'), 'vijf appels op de fiets'), e => e.code === 'wrong');
  assert.ok(Date.now() - t0 < 3000, 'no rounds were run');
  assert.equal(await V.checkPassword(withIter(V.MAX_ROUNDS + 1).vault.slots,'vijf appels op de fiets'), false);
  assert.equal((await V.unlock(env, 'vijf appels op de fiets')).plan.items[0].amount, 4321, 'a normal file still opens');
});
