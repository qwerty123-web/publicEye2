/* Driver ranking: fair, private where it must be, and live. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js');
function make() { const t = Date.parse('2026-12-29T12:00:00+05:30'), store = { load: () => ({}), put() { }, del() { }, begin() { }, commit() { }, rollback() { } }, app = core.createCore({ store, geo, seed, demo: true, demoDriverFirst: true, now: () => t, hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x });
  return { call: app.call.bind(app), db: app._db, now: t, as: role => app.call('demoLogin', { role }).token, drv: app.call('login', { phone: '5555500002', password: 'demo123' }).token }; }
/* Give a driver exactly these ratings in the last 30 days. */
const rated = (x, id, stars) => { let base; for (const t of [...x.db.trips.values()]) if (t.driverId === id) { base = base || t; x.db.trips.delete(t.id); } stars.forEach((s, i) => { const k = id + 'r' + i; x.db.trips.set(k, { ...base, id: k, ref: k, status: 'completed', rating: s, at: x.now - 864e5, endedAt: x.now - 864e5 }); }); };
test('passengers see the best rated active drivers, without scores or phone numbers', () => {
  const x = make(), b = x.call('leaders', {}), s = JSON.stringify(b.list.map(d => ({ ...d, photo: '' }))); assert.ok(b.list.length && b.list.length <= 10); assert.equal(b.mine, null); assert.ok(!/score|phone|complaint/.test(s));
  for (const d of b.list) { assert.equal(x.db.drivers.get(d.id).status, 'active'); assert.ok(d.ratings >= 3); } assert.deepEqual(b.list.map(d => d.rank), b.list.map((d, i) => i + 1));
  assert.equal(x.call('leaders', { by: 'score' }).by, 'rating', 'only drivers can open the performance list');
});
test('a few perfect ratings do not beat many good ones, and under three ratings nobody is ranked', () => {
  const x = make(), [a, b, c] = make().call('leaders', {}).list.map(d => d.id); rated(x, a, Array(40).fill(5)); rated(x, b, [5, 5, 5]); rated(x, c, [5, 5]);
  const l = x.call('leaders', {}, x.drv); assert.equal(l.list[0].id, a); assert.ok(!l.list.some(d => d.id === c)); assert.ok(l.list.find(d => d.id === b).rank > 1);
});
test('a driver sees the own place, and the promised number of 5-star rides really moves it up', () => {
  const x = make(), b = x.call('leaders', {}, x.drv); assert.ok(b.mine.me && b.mine.rank > 1); const id = b.mine.id, was = [...x.db.trips.values()].filter(t => t.driverId === id && t.rating && t.at >= x.now - 30 * 864e5).map(t => t.rating);
  const y = make(); rated(y, id, [...was, ...Array(b.next.n - 1).fill(5)]); assert.ok(y.call('leaders', {}, y.drv).mine.rank >= b.mine.rank); const z = make(); rated(z, id, [...was, ...Array(b.next.n).fill(5)]); assert.ok(z.call('leaders', {}, z.drv).mine.rank <= b.next.rank);
  const s = x.call('leaders', { by: 'score' }, x.drv).list.map(d => d.score); assert.deepEqual(s, s.slice().sort((p, q) => q - p)); const n = make(); rated(n, id, [5]); const e = n.call('leaders', {}, n.drv); assert.equal(e.mine, null); assert.equal(e.need, 2);
});
test('the top three carry the mark after a scan; a suspended driver loses the place', () => {
  const x = make(), [a, , , d] = x.call('leaders', {}).list; assert.equal(x.call('verify', { reg: a.reg }).rank, 1); assert.equal(x.call('verify', { reg: d.reg }).rank, null);
  x.call('setStatus', { id: a.id, to: 'suspended', remarks: 'Test' }, x.as('officer')); assert.ok(!x.call('leaders', {}).list.some(z => z.id === a.id)); assert.equal(x.call('verify', { reg: a.reg }).rank, null);
});
test('a new 5-star rating counts at once', () => {
  const x = make(), n = x.call('leaders', {}, x.drv).mine.ratings, k = x.call('book', { from: 'bus-stand', to: 'jnnce', phone: '9000000001', pay: 'driver' }); x.call('online', { on: true }, x.drv); const o = x.call('driver', {}, x.drv).offer; assert.equal(o.ref, k.ref);
  x.call('answer', { ref: k.ref, yes: true }, x.drv); x.call('startCode', { ref: k.ref, code: k.code }, x.drv); x.call('end', { ref: k.ref }, x.drv); x.call('rate', { ticket: k.ticket, stars: 5 }); assert.equal(x.call('leaders', {}, x.drv).mine.ratings, n + 1);
});
