/* Pickup distance limits and far pickups. Run: node --test */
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
const BUS = geo.places.find(p => p.id === 'bus-stand');
/* Put only the demo driver online, the given km north of the City Bus Stand. Returns his token and id. */
function only(x, kmAway) {
  const tok = x.as('driver'), me = x.app.call('driver', {}, tok);
  for (const d of x.db.drivers.values()) x.db.drivers.set(d.id, { ...d, online: false });
  const d = x.db.drivers.get(me.id); x.db.drivers.set(d.id, { ...d, online: true, pos: { lat: BUS.lat + kmAway / 111.2, lng: BUS.lng } });
  return { tok, id: me.id };
}
const book = (x, a) => x.app.call('book', { from: 'bus-stand', to: 'jnnce', phone: '5555599999', name: 'Test', pay: 'driver', ...a });
const audits = x => [...x.db.audit.values()].map(a => a.action);

test('driver at 3 km gets a normal request', () => {
  const x = make(), dr = only(x, 3); const t = book(x);
  assert.equal(t.status, 'requested'); const o = x.app.call('driver', {}, dr.tok).offer; assert.ok(o); assert.equal(o.far, null);
});

test('only driver at 8 km: the passenger is asked first, then the driver sees a far pickup', () => {
  const x = make(), dr = only(x, 8), quote = x.app.call('quote', { from: 'bus-stand', to: 'jnnce' }); let t = book(x);
  assert.equal(t.status, 'far_ask'); assert.equal(Math.round(t.farAsk.km), 8); assert.ok(t.farAsk.mins > 0); assert.equal(t.farAsk.near, 5);
  assert.equal(x.app.call('driver', {}, dr.tok).offer, null, 'driver is not asked before the passenger agrees');
  t = x.app.call('farAnswer', { ticket: t.ticket, yes: true }); assert.equal(t.status, 'requested');
  const o = x.app.call('driver', {}, dr.tok).offer; assert.equal(Math.round(o.far.km), 8); assert.equal(o.fare.total, quote.fare.total, 'fee at 0 leaves the fare unchanged');
  assert.ok(audits(x).includes('Far pickup agreed by passenger')); assert.ok(audits(x).includes('Far pickup asked'));
});

test('passenger says no to a far pickup: ride waits with the nearest stand shown', () => {
  const x = make(); only(x, 8); let t = book(x); t = x.app.call('farAnswer', { ticket: t.ticket, yes: false }); assert.equal(t.status, 'no_driver');
});

test('only driver at 12 km is never offered', () => {
  const x = make(), dr = only(x, 12); const t = book(x);
  assert.equal(t.status, 'no_driver'); assert.equal(x.app.call('driver', {}, dr.tok).offer, null);
});

test('declining a far pickup has no penalty', () => {
  const x = make(), dr = only(x, 8); let t = book(x); x.app.call('farAnswer', { ticket: t.ticket, yes: true });
  x.app.call('answer', { ref: t.ref, yes: false }, dr.tok); t = x.app.call('trip', { ticket: t.ticket });
  assert.equal(t.status, 'no_driver', 'nobody else, so the nearest stand is shown');
  const trip = [...x.db.trips.values()].find(z => z.ref === t.ref); assert.equal(trip.declined[0].far, true);
  assert.ok(audits(x).includes('Far pickup declined, no penalty')); assert.ok(!audits(x).includes('Ride request declined'));
  assert.equal(x.app.call('driver', {}, dr.tok).status, 'active');
});

test('a finished far pickup gives priority once, measured from the drop point', () => {
  const x = make(), dr = only(x, 8); let t = book(x); x.app.call('farAnswer', { ticket: t.ticket, yes: true });
  x.app.call('answer', { ref: t.ref, yes: true }, dr.tok); x.app.call('startCode', { ref: t.ref, code: t.code }, dr.tok); x.app.call('end', { ref: t.ref }, dr.tok);
  let d = x.db.drivers.get(dr.id); const drop = geo.places.find(p => p.id === 'jnnce');
  assert.ok(d.priority); assert.deepEqual(d.pos, { lat: drop.lat, lng: drop.lng }); assert.equal(x.app.call('driver', {}, dr.tok).priority, true);
  // another free driver stands closer to the next pickup, but the priority driver is asked first
  const other = [...x.db.drivers.values()].find(z => z.id !== dr.id && z.status === 'active'); x.db.drivers.set(other.id, { ...other, online: true, pos: { lat: drop.lat + 0.001, lng: drop.lng } });
  x.db.drivers.set(dr.id, { ...d, pos: { lat: drop.lat + 0.02, lng: drop.lng } });
  let n = x.app.call('book', { from: 'jnnce', to: 'bus-stand', phone: '5555599998', name: 'Next', pay: 'driver' });
  assert.equal([...x.db.trips.values()].find(z => z.ref === n.ref).offer, dr.id); assert.equal(x.db.drivers.get(dr.id).priority, null, 'used once');
  x.app.call('cancel', { ticket: n.ticket });
  n = x.app.call('book', { from: 'jnnce', to: 'bus-stand', phone: '5555599997', name: 'Later', pay: 'driver' });
  assert.equal([...x.db.trips.values()].find(z => z.ref === n.ref).offer, other.id, 'the closer driver is first again');
});

test('admin can set the limits and a far pickup fee, shown as its own line', () => {
  const x = make(), adm = x.as('admin'); only(x, 8);
  assert.throws(() => x.app.call('setPickup', { nearKm: 6, farKm: 5, farFee: 0 }, adm), /pickup limits/);
  x.app.call('setPickup', { nearKm: 5, farKm: 10, farFee: 10 }, adm);
  assert.ok(audits(x).includes('Far pickup fee changed'));
  const base = x.app.call('quote', { from: 'bus-stand', to: 'jnnce' }).fare.total; let t = book(x);
  assert.equal(t.farAsk.fee, 30); assert.equal(t.farAsk.total, base + 30);
  t = x.app.call('farAnswer', { ticket: t.ticket, yes: true }); assert.equal(t.fare.pickup, 30); assert.equal(t.fare.total, base + 30);
  x.app.call('cancel', { ticket: t.ticket }); x.app.call('setPickup', { nearKm: 9, farKm: 10, farFee: 0 }, adm); assert.ok(audits(x).includes('Pickup limits changed'));
  const t2 = x.app.call('book', { from: 'bus-stand', to: 'jnnce', phone: '5555599996', name: 'B', pay: 'driver' }); assert.equal(t2.status, 'requested', 'at 9 km the driver now counts as near'); assert.equal(t2.fare.pickup, undefined);
});
