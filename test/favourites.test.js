/* Favourite drivers (asked first) and favourite rides (book again). Run: node --test */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js');
function make() {
  let t = Date.parse('2026-12-29T12:00:00+05:30');
  const store = { load: () => ({}), put() {}, del() {}, begin() {}, commit() {}, rollback() {} };
  const app = core.createCore({ store, geo, seed, demo: true, now: () => t, hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x });
  return { app, as: role => app.call('demoLogin', { role }).token, db: app._db, go: ms => { t += ms; } };
}
/* A finished ride for the demo passenger, with the given driver. */
function rideWith(x, pas, driverId, from = 'bus-stand', to = 'jnnce') {
  const t = x.app.call('book', { from, to, pay: 'driver' }, pas), trip = [...x.db.trips.values()].find(z => z.ref === t.ref);
  x.db.trips.set(trip.id, { ...trip, status: 'completed', driverId, offer: null, endedAt: Date.now() }); return t;
}

test('a passenger can save several drivers, and a saved driver is asked first', () => {
  const x = make(), pas = x.as('passenger'), act = [...x.db.drivers.values()].filter(d => d.status === 'active');
  for (const d of act) x.db.drivers.set(d.id, { ...d, online: false });
  const [a, b] = act; x.db.drivers.set(a.id, { ...a, online: true }); x.db.drivers.set(b.id, { ...b, online: true });
  const t1 = rideWith(x, pas, a.id), t2 = rideWith(x, pas, b.id, 'railway', 'gandhi-bazar');
  x.app.call('favourite', { ticket: t1.ticket }, pas); x.app.call('favourite', { ticket: t2.ticket }, pas);
  let f = x.app.call('favs', {}, pas); assert.deepEqual(f.drivers.map(d => d.id).sort(), [a.id, b.id].sort()); assert.equal(typeof f.drivers[0].free, 'boolean');
  x.app.call('favourite', { driver: a.id, off: 1 }, pas); f = x.app.call('favs', {}, pas); assert.deepEqual(f.drivers.map(d => d.id), [b.id], 'removed');
  // b is saved: asked first even if a stands closer to the pickup
  x.db.drivers.set(a.id, { ...x.db.drivers.get(a.id), pos: { lat: 13.92899, lng: 75.56806 } }); x.db.drivers.set(b.id, { ...x.db.drivers.get(b.id), pos: { lat: 13.94, lng: 75.575 } });
  const n = x.app.call('book', { from: 'bus-stand', to: 'railway', pay: 'driver' }, pas);
  assert.equal([...x.db.trips.values()].find(z => z.ref === n.ref).offer, b.id);
});

test('a ride can be saved once and removed', () => {
  const x = make(), pas = x.as('passenger'), d = [...x.db.drivers.values()].find(z => z.status === 'active');
  const t = rideWith(x, pas, d.id);
  x.app.call('saveRide', { ticket: t.ticket }, pas); x.app.call('saveRide', { ticket: t.ticket }, pas);
  let r = x.app.call('favs', {}, pas).rides; assert.equal(r.length, 1, 'no duplicates'); assert.equal(r[0].from, 'bus-stand'); assert.equal(r[0].to, 'jnnce'); assert.equal(r[0].toName.en, 'JNN College of Engineering');
  x.app.call('unsaveRide', { id: r[0].id }, pas); r = x.app.call('favs', {}, pas).rides; assert.equal(r.length, 0);
});

test('only passengers keep favourites', () => {
  const x = make();
  for (const role of ['driver', 'officer']) for (const n of ['favs', 'saveRide', 'unsaveRide', 'favourite']) assert.throws(() => x.app.call(n, { ticket: 'x' }, x.as(role)), /not allowed/i, role + ' ' + n);
  assert.throws(() => x.app.call('favs', {}), /log in/i);
});
