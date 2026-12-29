/* Routes follow the roads of Shivamogga. Run: node --test */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js'), net = require('../public/roadnet.js');
const make = withNet => core.createCore({ store: { load: () => ({}), put() {}, del() {}, begin() {}, commit() {}, rollback() {} }, geo, net: withNet ? net : null, seed, demo: true, now: () => Date.parse('2026-12-29T12:00:00+05:30'), hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x });
const HOTEL = { lat: 13.92925, lng: 75.57145, en: 'Hotel Samrat Ashok', kn: 'ಹೋಟೆಲ್ ಸಾಮ್ರಾಟ್ ಅಶೋಕ್' };

test('a trip to any point follows the roads and is longer than a straight line', () => {
  const app = make(true), q = app.call('quote', { from: HOTEL, to: 'railway' }), rail = geo.places.find(p => p.id === 'railway'), crow = core.km(HOTEL, rail);
  assert.ok(q.path && q.path.length > 5, 'a road line with turns'); assert.equal(q.est, false);
  assert.ok(q.fare.km > crow && q.fare.km < crow * 2.2, 'road distance ' + q.fare.km + ' vs straight ' + crow.toFixed(2));
  assert.deepEqual(q.path[0], [HOTEL.lat, HOTEL.lng]); assert.deepEqual(q.path.at(-1), [rail.lat, rail.lng]);
});

test('listed places keep their published road distances', () => {
  const a = make(true).call('quote', { from: 'bus-stand', to: 'jnnce' }), b = make(false).call('quote', { from: 'bus-stand', to: 'jnnce' });
  assert.equal(a.fare.km, b.fare.km); assert.equal(a.fare.total, b.fare.total);
});

test('without the road network, or far from every road, the old estimate is used', () => {
  const q = make(false).call('quote', { from: HOTEL, to: 'railway' }); assert.equal(q.est, true); assert.equal(q.path, null);
  const far = make(true).call('quote', { from: 'bus-stand', to: 'kuvempu' }); assert.equal(far.tooFar, true);
});

test('the road line is saved with the ride for the ride screens', () => {
  const app = make(true), t = app.call('book', { from: HOTEL, to: 'railway', phone: '5555591111', name: 'R', pay: 'driver' });
  const back = app.call('trip', { ticket: t.ticket }); assert.ok(back.path && back.path.length > 5);
});

test('one-way streets are followed: there and back can differ, both stay on roads', () => {
  const app = make(true), A = { lat: 13.9300, lng: 75.5690 }, B = { lat: 13.9400, lng: 75.5800 };
  const go = app.call('quote', { from: A, to: B }), back = app.call('quote', { from: B, to: A });
  assert.ok(go.path && back.path); assert.ok(Math.abs(go.fare.km - back.fare.km) < 2, 'similar, not wildly different');
});
