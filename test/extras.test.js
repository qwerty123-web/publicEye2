/* Waiting charge and empty return charge: worked out by the app, capped, shown on the fare. Run: node --test */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js');
function make() {
  let t = Date.parse('2026-12-29T12:00:00+05:30');
  const store = { load: () => ({}), put() {}, del() {}, begin() {}, commit() {}, rollback() {} };
  const app = core.createCore({ store, geo, seed, demo: true, now: () => t, hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x });
  const as = role => app.call('demoLogin', { role }).token;
  return { app, as, go: ms => { t += ms; }, db: app._db };
}
const OFF = { waitFree: 5, waitPerMin: 0, waitCap: 30, retPerKm: 0, retFreeKm: 3, retCap: 60 };
const toStand = p => Math.round(Math.min(...geo.stands.map(s => core.km(s, p))) * 1.3 * 10) / 10;
const farDrop = geo.places.filter(p => p.id !== 'bus-stand').sort((a, b) => toStand(b) - toStand(a))[0];
const nearDrop = geo.places.find(p => p.id !== 'bus-stand' && toStand(p) <= 3);
const audits = x => [...x.db.audit.values()].map(a => a.action);

test('empty return charge is added for drops far from every stand, capped, and only when turned on', () => {
  const x = make(), adm = x.as('admin');
  x.app.call('setExtras', OFF, adm);
  const plain = x.app.call('quote', { from: 'bus-stand', to: farDrop.id }).fare; assert.equal(plain.ret, undefined, 'off at 0');
  x.app.call('setExtras', { ...OFF, retPerKm: 5, retCap: 300 }, adm);
  const f = x.app.call('quote', { from: 'bus-stand', to: farDrop.id }).fare, want = Math.min(300, Math.floor(Math.max(0, toStand(farDrop) - 3)) * 5);
  assert.ok(toStand(farDrop) > 3, 'test place is far from stands'); assert.equal(f.ret, want); assert.equal(f.total, plain.total + want);
  assert.equal(x.app.call('quote', { from: 'bus-stand', to: nearDrop.id }).fare.ret, undefined, 'no charge near a stand');
  x.app.call('setExtras', { ...OFF, retPerKm: 50, retCap: 10 }, adm); assert.equal(x.app.call('quote', { from: 'bus-stand', to: farDrop.id }).fare.ret, 10, 'capped');
  assert.ok(audits(x).includes('Empty return charge changed'));
  assert.throws(() => x.app.call('setExtras', { ...OFF, waitPerMin: -1 }, adm), /extra charges/);
});

test('waiting charge starts only after "I have arrived" and the free minutes, and is capped', () => {
  const x = make(), adm = x.as('admin'); x.app.call('setExtras', { ...OFF, waitPerMin: 2 }, adm);
  const ride = phone => { const t = x.app.call('book', { from: 'bus-stand', to: 'jnnce', phone, name: 'W', pay: 'driver' }), d = x.as('driver'); x.app.call('answer', { ref: t.ref, yes: true }, d); return { t, d }; };
  // 12 minutes after arriving: 7 paid minutes at ₹2
  let { t, d } = ride('5555599911'); const base = t.fare.total;
  x.app.call('arrived', { ref: t.ref }, d); assert.throws(() => x.app.call('arrived', { ref: t.ref }, d), /already/);
  assert.ok(x.app.call('trip', { ticket: t.ticket }).arrivedAt); x.go(12 * 60000);
  let s = x.app.call('startCode', { ref: t.ref, code: t.code }, d); assert.equal(s.fare.waiting, 14); assert.equal(s.fare.waitMin, 7); assert.equal(s.fare.total, base + 14);
  assert.ok(audits(x).includes('Waiting charge added')); x.app.call('end', { ref: t.ref }, d);
  // a very long wait stops at the cap
  ({ t, d } = ride('5555599912')); x.app.call('arrived', { ref: t.ref }, d); x.go(90 * 60000);
  s = x.app.call('startCode', { ref: t.ref, code: t.code }, d); assert.equal(s.fare.waiting, 30); x.app.call('end', { ref: t.ref }, d);
  // inside the free minutes, or without tapping "arrived": nothing is added
  ({ t, d } = ride('5555599913')); x.app.call('arrived', { ref: t.ref }, d); x.go(4 * 60000);
  assert.equal(x.app.call('startCode', { ref: t.ref, code: t.code }, d).fare.waiting, undefined); x.app.call('end', { ref: t.ref }, d);
  ({ t, d } = ride('5555599914')); x.go(30 * 60000); assert.equal(x.app.call('startCode', { ref: t.ref, code: t.code }, d).fare.waiting, undefined);
});

test('with both charges off the fare is unchanged', () => {
  const x = make(); x.app.call('setExtras', OFF, x.as('admin'));
  const q = x.app.call('quote', { from: 'bus-stand', to: farDrop.id }).fare, F = [...x.db.fares.values()].sort((a, b) => b.from - a.from)[0];
  assert.equal(q.total, core.fareFor(q.km, Date.parse('2026-12-29T12:00:00+05:30'), F).total);
});
