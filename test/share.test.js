/* Stops on the way, and two passengers sharing one auto. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js');
function make() {
  let t = Date.parse('2026-12-29T12:00:00+05:30'); const store = { load: () => ({}), put() { }, del() { }, begin() { }, commit() { }, rollback() { } };
  const app = core.createCore({ store, geo, seed, demo: true, demoDriverFirst: true, now: () => t, hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x }), call = app.call.bind(app);
  const drv = call('login', { phone: '5555500002', password: 'demo123' }).token; call('online', { on: true }, drv);
  const x = { app, call, db: app._db, drv, go: ms => t += ms, tick: app.tick, trip: k => call('trip', { ticket: k.ticket }), as: role => call('demoLogin', { role }).token };
  x.pool = (phone, to = 'jnnce', from = 'bus-stand') => { t += 1000; return call('book', { from, to, pool: true, phone, name: 'Asha Rao', pay: 'driver' }); };
  return x;
}
test('stops: one fixed fare for the whole road, shown on every copy of the ticket', () => {
  const x = make(), a = x.call('quote', { from: 'bus-stand', to: 'jnnce' }), b = x.call('quote', { from: 'bus-stand', to: 'jnnce', stops: ['gandhi-bazar'] });
  const l1 = x.call('quote', { from: 'bus-stand', to: 'gandhi-bazar' }).fare.km, l2 = x.call('quote', { from: 'gandhi-bazar', to: 'jnnce' }).fare.km;
  assert.equal(b.fare.km, Math.round((l1 + l2) * 10) / 10); assert.ok(b.fare.total >= a.fare.total); assert.equal(b.shared, null, 'no sharing with stops'); assert.ok(a.shared.total < a.fare.total);
  const k = x.call('book', { from: 'bus-stand', to: 'jnnce', stops: ['gandhi-bazar'], phone: '9000000001' }); assert.equal(x.trip(k).stops[0].id, 'gandhi-bazar'); assert.equal(k.fare.total, b.fare.total);
  assert.equal(x.call('driver', {}, x.drv).offer.stops.length, 1); assert.equal(x.call('ride', { ref: k.ref }, x.as('officer')).stops.length, 1); assert.equal(x.call('shared', { id: k.share }).stops.length, 1);
});
test('stops: at most two, never the same place twice in a row, and the trip limit counts the whole road', () => {
  const x = make(), q = stops => x.call('quote', { from: 'bus-stand', to: 'jnnce', stops });
  assert.throws(() => q(['gandhi-bazar', 'railway', 'mcgann']), /up to 2/); assert.throws(() => q(['bus-stand']), /same as/); assert.throws(() => q(['gandhi-bazar', 'gandhi-bazar']), /same as/);
  x.call('setMaxKm', { maxKm: 1 }, x.as('admin')); assert.equal(q(['gandhi-bazar']).tooFar, true); assert.throws(() => x.call('book', { from: 'bus-stand', to: 'jnnce', stops: ['gandhi-bazar'], phone: '9000000001' }), /too far/);
});
test('sharing: two passengers going the same way get one driver, two codes and two lower fares', () => {
  const x = make(), a = x.pool('9000000001'); assert.equal(a.status, 'pooling'); assert.equal(x.call('driver', {}, x.drv).offer, null, 'no driver is asked before there are two');
  const b = x.pool('9000000002'); assert.equal(x.trip(a).status, 'requested'); assert.equal(b.status, 'requested'); assert.ok(a.fare.total < a.pool.solo);
  assert.equal(b.pool.mate, 'Asha'); assert.ok(!JSON.stringify(b).includes('9000000001'), 'the other number is never shown'); assert.ok(!JSON.stringify(x.trip(b)).includes(a.ticket));
  const o = x.call('driver', {}, x.drv).offer; assert.ok(o.pool.mate); x.call('answer', { ref: o.ref, yes: true }, x.drv);
  assert.equal(x.trip(a).status, 'accepted'); assert.equal(x.trip(b).status, 'accepted'); assert.equal(x.trip(a).driver.id, x.trip(b).driver.id);
  const order = []; for (let i = 0; i < 2; i++) { const c = x.call('driver', {}, x.drv).current, k = c.ref === a.ref ? a : b; assert.equal(c.status, 'accepted'); order.push(c.ref); x.call('startCode', { ref: c.ref, code: k.code }, x.drv); }
  assert.deepEqual(order, [a.ref, b.ref], 'the first to book is picked up first');
  for (let i = 0; i < 2; i++) { const d = x.call('driver', {}, x.drv); assert.equal(d.current.status, 'started'); assert.equal(d.current.pool.drop, i + 1); x.call('end', { ref: d.current.ref, method: 'cash' }, x.drv); }
  const d = x.call('driver', {}, x.drv); assert.equal(d.current, null); assert.equal(d.today.money >= a.fare.total + b.fare.total, true); assert.ok(a.fare.total + b.fare.total > a.pool.solo, 'the driver earns more than for one passenger');
});
test('sharing: people going another way, or starting far away, are not put together', () => {
  const x = make(); x.pool('9000000001', 'jnnce'); const far = geo.places.filter(p => !p.outside && p.id !== 'bus-stand' && p.id !== 'jnnce' && core.km(p, geo.places.find(q => q.id === 'bus-stand')) > 1)[0];
  assert.equal(x.pool('9000000002', 'jnnce', far.id).status, 'pooling'); assert.throws(() => x.call('book', { from: 'bus-stand', to: 'jnnce', stops: ['railway'], pool: true, phone: '9000000003' }), /not available/);
});
test('sharing: nobody found, the passenger decides; an old search ends by itself', () => {
  const x = make(), a = x.pool('9000000001'); x.go(121000); assert.equal(x.trip(a).pool.open, false); assert.equal(x.pool('9000000002').status, 'pooling', 'a passenger whose time is over is not matched without asking');
  assert.equal(x.call('poolWait', { ticket: a.ticket }).status, 'requested'); const y = make(), c = y.pool('9000000001'), s = y.call('poolSolo', { ticket: c.ticket }); assert.equal(s.status, 'requested'); assert.equal(s.fare.total, c.pool.solo); assert.equal(s.pool, null);
  const z = make(), e = z.pool('9000000001'); z.go(18 * 60000); z.tick(); assert.equal(z.trip(e).status, 'cancelled');
});
test('sharing: when one cancels, the other keeps the offer, the auto and the price', () => {
  const x = make(), a = x.pool('9000000001'), b = x.pool('9000000002'); x.call('cancel', { ticket: a.ticket }); assert.equal(x.trip(b).status, 'requested'); assert.equal(x.trip(b).fare.total, b.fare.total); assert.equal(x.trip(b).pool.state, 'left');
  const o = x.call('driver', {}, x.drv).offer; assert.equal(o.ref, b.ref); x.call('answer', { ref: o.ref, yes: true }, x.drv); assert.equal(x.trip(b).status, 'accepted'); assert.equal(x.trip(a).status, 'cancelled');
  const y = make(), c = y.pool('9000000001'), d = y.pool('9000000002'); y.call('answer', { ref: y.call('driver', {}, y.drv).offer.ref, yes: true }, y.drv); y.call('cancel', { ticket: d.ticket }); assert.equal(y.trip(c).status, 'accepted');
});
test('sharing: a refusal, no answer or a no-show moves the right people to the next driver', () => {
  const x = make(), a = x.pool('9000000001'), b = x.pool('9000000002'), first = x.call('driver', {}, x.drv).offer; x.call('answer', { ref: first.ref, yes: false }, x.drv);
  const t = x.db.trips.get(a.ticket), m = x.db.trips.get(b.ticket); assert.ok([t, m].filter(z => z.offer).length <= 1, 'only one offer at a time'); assert.equal(t.status, m.status); x.go(91000); x.tick(); assert.equal(x.db.trips.get(a.ticket).status, x.db.trips.get(b.ticket).status);
  const y = make(), c = y.pool('9000000001'), d = y.pool('9000000002'); y.call('answer', { ref: y.call('driver', {}, y.drv).offer.ref, yes: true }, y.drv); y.call('dropRide', { ref: d.ref, why: 'Passenger did not come' }, y.drv); assert.equal(y.trip(c).status, 'accepted'); assert.notEqual(y.trip(d).status, 'accepted');
  const z = make(), e = z.pool('9000000001'), f = z.pool('9000000002'); z.call('answer', { ref: z.call('driver', {}, z.drv).offer.ref, yes: true }, z.drv); z.call('dropRide', { ref: e.ref, why: 'Auto problem' }, z.drv); assert.equal(z.trip(e).status, z.trip(f).status); assert.equal(z.db.trips.get(e.ticket).driverId, null); assert.equal(z.db.trips.get(f.ticket).driverId, null);
});
test('sharing: the sample co-passenger follows the demo ride; the admin can change or turn off the price', () => {
  const x = make(), a = x.pool('9000000001'); x.call('demoMate', { ticket: a.ticket }); assert.equal(x.trip(a).status, 'requested'); for (const step of ['accept', 'start', 'end']) x.call('demoStep', { ticket: a.ticket, step });
  assert.equal(x.trip(a).status, 'completed'); assert.equal(x.trip(a).pool.mateStatus, 'completed'); assert.equal(x.db.drivers.size > 0 && [...x.db.trips.values()].some(t => t.sample && t.status !== 'completed'), false);
  assert.throws(() => x.call('meter', { ticket: a.ticket, reading: 90 }), /shared auto/);
  assert.throws(() => x.call('setShare', { shareOff: 60 }, x.as('admin')), /0 to 50/); assert.throws(() => x.call('setShare', { shareOff: 10 }, x.as('officer')), /not allowed/i); x.call('setShare', { shareOff: 0 }, x.as('admin')); const q = x.call('quote', { from: 'bus-stand', to: 'jnnce' }); assert.equal(q.shared, null); assert.equal(q.shareOn, false);
});
