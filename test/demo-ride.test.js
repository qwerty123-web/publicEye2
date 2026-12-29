/* Demo ride steps and changing the passenger number on a ride. Run: node --test */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js');
const make = demo => { const app = core.createCore({ store: { load: () => ({}), put() {}, del() {}, begin() {}, commit() {}, rollback() {} }, geo, seed: demo ? seed : () => ({ users: [], settings: [{ id: 'main' }], meta: [], fares: [{ id: 'F1', minFare: 40, minKm: 1.5, perKm: 20, nightTimes: 1.5, nightFrom: '22:00', nightTo: '05:30', luggage: 0, from: 0 }] }), demo, now: () => Date.parse('2026-12-29T12:00:00+05:30'), hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x }); return { app, db: app._db }; };

test('a demo ride goes from booked to finished with a receipt', () => {
  const { app, db } = make(true); const t = app.call('book', { from: 'bus-stand', to: 'jnnce', phone: '5555592222', name: 'Demo', pay: 'driver' });
  let s = app.call('demoStep', { ticket: t.ticket, step: 'accept' }); assert.equal(s.status, 'accepted'); assert.ok(s.driver);
  assert.throws(() => app.call('demoStep', { ticket: t.ticket, step: 'end' }), /No ride to end/);
  s = app.call('demoStep', { ticket: t.ticket, step: 'start' }); assert.equal(s.status, 'started');
  s = app.call('demoStep', { ticket: t.ticket, step: 'end' }); assert.equal(s.status, 'completed'); assert.equal(s.pay.state, 'paid'); assert.equal(s.fare.total, t.fare.total, 'no waiting charge in a demo');
  assert.ok([...db.audit.values()].some(a => a.action === 'Demo ride: ended'));
  assert.throws(() => app.call('demoStep', { ticket: t.ticket, step: 'fly' }), /Unknown/);
});

test('demo steps are refused outside demo mode', () => {
  const { app } = make(false); assert.throws(() => app.call('demoStep', { ticket: 'x', step: 'accept' }), /demo/i);
});

test('the passenger can change their number until the ride ends, and the driver is told', () => {
  const { app, db } = make(true); const t = app.call('book', { from: 'bus-stand', to: 'jnnce', phone: '5555593333', name: 'P', pay: 'driver' });
  assert.equal(t.myPhone, '5555593333');
  app.call('demoStep', { ticket: t.ticket, step: 'accept' });
  const s = app.call('setPhone', { ticket: t.ticket, phone: '5555594444' }); assert.equal(s.myPhone, '5555594444');
  const d = db.drivers.get([...db.trips.values()].find(z => z.ref === t.ref).driverId);
  assert.ok([...db.notes.values()].some(n => n.userId === d.userId && n.text.includes('5555594444')));
  app.call('demoStep', { ticket: t.ticket, step: 'start' }); app.call('demoStep', { ticket: t.ticket, step: 'end' });
  assert.throws(() => app.call('setPhone', { ticket: t.ticket, phone: '5555595555' }), /before the ride ends/);
});

test('in the live demo the demo driver phone gets the request, and the guide has an expired sample', () => {
  const app = core.createCore({ store: { load: () => ({}), put() {}, del() {}, begin() {}, commit() {}, rollback() {} }, geo, seed, demo: true, demoDriverFirst: true, now: () => Date.parse('2026-12-29T12:00:00+05:30'), hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x }), db = app._db;
  for (const from of ['railway', 'gopala', 'vinobanagar']) {
    const t = app.call('book', { from, to: 'gandhi-bazar', phone: '55555' + String(Math.random()).slice(2, 7), name: 'J', pay: 'driver' });
    assert.equal(db.drivers.get([...db.trips.values()].find(z => z.ref === t.ref).offer).phone, '5555500002', 'from ' + from);
    app.call('cancel', { ticket: t.ticket });
  }
  const g = app.call('demoGuide', {}); assert.ok(g.expired && g.expired.token && g.expired.bad.length); assert.equal(g.driver.name, 'Manjunath K');
  const off = app.call('demoLogin', { role: 'officer' }).token, rec = app.call('record', { token: g.expired.token }, off); assert.equal(rec.status, 'expired');
});
