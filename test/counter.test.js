/* Prepaid counter: an officer issues an e-ticket for a passenger's mobile number. Run: node --test */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js');
function make() {
  let t = Date.parse('2026-12-29T12:00:00+05:30');
  const store = { load: () => ({}), put() {}, del() {}, begin() {}, commit() {}, rollback() {} };
  const app = core.createCore({ store, geo, seed, demo: true, now: () => t, hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x });
  return { app, as: role => app.call('demoLogin', { role }).token, db: app._db };
}

test('only officers and admins can issue counter tickets', () => {
  const x = make(), a = { phone: '9876543210', from: 'bus-stand', to: 'jnnce' };
  assert.throws(() => x.app.call('counterBook', a), /log in/i);
  assert.throws(() => x.app.call('counterBook', a, x.as('passenger')), /not allowed/i);
  assert.throws(() => x.app.call('counterBook', a, x.as('driver')), /not allowed/i);
  assert.throws(() => x.app.call('counterList', {}, x.as('passenger')), /not allowed/i);
});

test('an officer issues a paid e-ticket for a mobile number, and it is listed and audited', () => {
  const x = make(), off = x.as('officer');
  const t = x.app.call('counterBook', { phone: '+91 98765 43210', name: 'Ravi', from: 'bus-stand', to: 'jnnce', payWith: 'upi' }, off);
  assert.equal(t.myPhone, '9876543210'); assert.equal(t.pay.how, 'prepaid'); assert.equal(t.pay.with, 'upi'); assert.ok(t.code && t.ticket && t.ref);
  const l = x.app.call('counterList', {}, off); assert.equal(l[0].ticket, t.ticket); assert.equal(l[0].phone, '9876543210');
  assert.ok([...x.db.audit.values()].some(e => e.action === 'E-ticket issued at counter' && e.target === t.ref && !e.detail.includes('9876543210')), 'audit hides the full number');
  // the passenger opens the link without an account
  assert.equal(x.app.call('trip', { ticket: t.ticket }).ref, t.ref);
  // the same number cannot get a second live ticket
  assert.throws(() => x.app.call('counterBook', { phone: '9876543210', from: 'bus-stand', to: 'railway' }, off), /already has a ride/i);
});

test('a passenger who signs in with that number sees the counter ticket in My rides', () => {
  const x = make(), off = x.as('officer'), phone = '5555500001'; // the demo passenger
  const t = x.app.call('counterBook', { phone, from: 'bus-stand', to: 'jnnce' }, off);
  const mine = x.app.call('trips', { tickets: [] }, x.as('passenger'));
  assert.ok(mine.some(r => r.ticket === t.ticket));
});
