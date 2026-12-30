/* Live GPS, meter check, driver score, hotspots, refusals, emergency contacts, fare preview, stickers, account closing. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js');
function make(when = '2026-12-29T12:00:00+05:30') {
  let t = Date.parse(when), puts = 0, revs = 0;
  const store = { load: () => ({}), put() { puts++; }, del() {}, begin() {}, commit() {}, rollback() {} };
  const app = core.createCore({ store, geo, seed, demo: true, demoDriverFirst: true, now: () => t, hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x }); app.watch(() => revs++);
  const x = { app, db: app._db, as: role => app.call('demoLogin', { role }).token, go: ms => t += ms, puts: () => puts, revs: () => revs, now: () => t };
  /* A ride of the demo passenger with the demo driver, up to the given step. */
  x.ride = step => { const pas = x.as('passenger'), drv = app.call('login', { phone: '5555500002', password: 'demo123' }).token; app.call('online', { on: true }, drv); const k = app.call('book', { from: 'bus-stand', to: 'jnnce', pay: 'prepaid' }, pas); app.call('answer', { ref: k.ref, yes: true }, drv);
    if (step !== 'accepted') app.call('startCode', { ref: k.ref, code: k.code }, drv); if (step === 'completed') app.call('end', { ref: k.ref }, drv); return { pas, drv, ticket: k.ticket, ref: k.ref, share: k.share }; };
  return x;
}
const AT = { lat: 13.93, lng: 75.57, acc: 12 };

test('live GPS: seen by the ticket, the shared link and the police, without a database write or a refresh', () => {
  const x = make(), r = x.ride('accepted'), off = x.as('officer'), p = x.puts(), v = x.revs();
  assert.equal(x.app.call('gps', AT, r.drv).ok, 1); assert.equal(x.puts(), p); assert.equal(x.revs(), v);
  const w = x.app.call('where', { ticket: r.ticket }); assert.equal(w.live.lat, 13.93); assert.ok(w.live.mins >= 1);
  assert.equal(x.app.call('where', { share: r.share }).live.lng, 75.57); assert.equal(x.app.call('wheres', {}, off)[0].ref, r.ref);
  assert.throws(() => x.app.call('wheres', {}, r.pas), /not allowed/i); assert.throws(() => x.app.call('gps', AT, r.pas), /not allowed/i);
  x.go(60000); assert.equal(x.app.call('where', { ticket: r.ticket }).live, null, 'an old position is not shown as live');
});
test('live GPS stops when the ride ends and when the driver goes offline; places far away are refused', () => {
  const x = make(), r = x.ride('completed'); x.app.call('gps', AT, r.drv); assert.equal(x.app.call('where', { ticket: r.ticket }).live, null);
  x.app.call('online', { on: false }, r.drv); assert.equal(x.app.call('gps', AT, r.drv).ok, 0); assert.equal(x.app.call('wheres', {}, x.as('officer')).length, 0);
  x.app.call('online', { on: true }, r.drv); assert.equal(x.app.call('gps', { lat: 12.97, lng: 77.59 }, r.drv).away, true); assert.throws(() => x.app.call('gps', { lat: null, lng: 1 }, r.drv), /not read/);
});
test('meter within 10 rupees is fine; above that a complaint is filed once with the proof', () => {
  const a = make(), r = a.ride('completed'), f = a.db.trips.get(r.ticket).fare, should = f.minFare + f.more, n = a.db.complaints.size;
  const ok = a.app.call('meter', { ticket: r.ticket, reading: should + 10 }, r.pas); assert.equal(ok.meter.state, 'ok'); assert.equal(ok.complaint, null); assert.equal(a.db.complaints.size, n);
  assert.throws(() => a.app.call('meter', { ticket: r.ticket, reading: 5 }, r.pas), /already checked/);
  const b = make(), q = b.ride('completed'), hi = b.app.call('meter', { ticket: q.ticket, reading: should + 11 }, q.pas); assert.equal(hi.meter.state, 'high'); assert.equal(hi.complaint.cat, 'overcharge');
  const c = b.app.call('issue', { ref: hi.complaint.ref }, b.as('officer')); assert.equal(c.meter.diff, 11); assert.equal(c.trip.ref, q.ref); assert.equal(c.asked, null, 'the meter is not what the driver asked for');
  const e = make(), z = e.ride('accepted'); assert.throws(() => e.app.call('meter', { ticket: z.ticket, reading: 50 }), /not ended/); 
});
test('at night the meter is compared with the day fare', () => {
  const x = make('2026-12-29T23:00:00+05:30'), r = x.ride('completed'), f = x.db.trips.get(r.ticket).fare; assert.ok(f.night && f.nightAdd > 10);
  assert.equal(x.app.call('meter', { ticket: r.ticket, reading: f.total }, r.pas).meter.state, 'high');
});
test('driver score: complaints and refusals lower it, closed-without-action ones do not, far pickups never count', () => {
  const x = make(), off = x.as('officer'), l = x.app.call('scorecard', {}, off); assert.ok(l.length > 15); for (let i = 1; i < l.length; i++) assert.ok(l[i].score >= l[i - 1].score); for (const d of l) assert.ok(d.score >= 0 && d.score <= 100);
  const id = 'SMG-D-0001', s = () => x.app.call('record', { id }, off).score, before = s().score, reg = x.db.vehicles.get('SMG-V-0001').reg;
  const c = x.app.call('complain', { cat: 'overcharge', text: 'Asked more', reg, phone: '9876543210' }); assert.equal(s().score, before - 4);
  x.app.call('act', { ref: c.ref, action: 'dismissed', remarks: 'Not proved' }, off); assert.equal(s().score, before);
  const t = [...x.db.trips.values()][0]; x.db.trips.set(t.id, { ...t, declined: [{ id, at: x.now(), why: 'declined' }, { id, at: x.now(), why: 'declined', far: true }, { id, at: x.now(), why: 'timeout' }] }); assert.equal(s().parts.find(p => p.key === 'refusals').n, 1);
  assert.throws(() => x.app.call('scorecard', {}, x.as('passenger')), /not allowed/i);
});
test('of two free autos at the same stand, the better rated one is asked first', () => {
  const x = make(), two = [...x.db.drivers.values()].filter(d => d.status === 'active').slice(2, 4); for (const d of x.db.drivers.values()) x.db.drivers.set(d.id, { ...d, online: two.some(z => z.id === d.id), standId: 'x', pos: null });
  two.forEach((d, i) => x.db.drivers.set(d.id, { ...x.db.drivers.get(d.id), pos: { lat: 13.93, lng: 75.57 }, lastRide: i })); for (const t of x.db.trips.values()) { const i = two.findIndex(d => d.id === t.driverId); if (i >= 0) x.db.trips.set(t.id, { ...t, rating: i ? 5 : 2 }); }
  for (const v of x.db.vehicles.values()) x.db.vehicles.set(v.id, { ...v, insuranceExpiry: '2028-01-01', fitnessExpiry: '2028-01-01', pucExpiry: '2028-01-01', permitExpiry: '2029-01-01' });
  const k = x.app.call('book', { from: { lat: 13.93, lng: 75.57, en: 'Here' }, to: 'jnnce', phone: '9876543210' }); assert.equal(x.db.trips.get(k.ticket).offer, two[1].id);
});
test('hotspots add up by place, day and time, and leave out closed-without-action complaints', () => {
  const x = make(), off = x.as('officer'), h = x.app.call('hotspots', { days: 90 }, off), sum = h.grid.flat().reduce((a, b) => a + b, 0); assert.equal(sum, h.total); assert.equal(h.spots.reduce((n, s) => n + s.n, 0) + h.nowhere, h.total); assert.ok(h.total > 25);
  assert.ok(h.spots[0].n >= h.spots.at(-1).n); const o = x.app.call('hotspots', { days: 90, kind: 'overcharge' }, off); assert.ok(o.total < h.total && o.spots.every(s => s.over === s.n));
});
test('a refusal needs only the auto number, works for an unknown auto, and is not counted twice', () => {
  const x = make(), reg = x.db.vehicles.get('SMG-V-0003').reg, a = { reg, why: 'near', phone: '9876543210', lat: 13.93, lng: 75.57 }, r = x.app.call('refuse', a); assert.equal(r.known, true); assert.equal(r.cat, 'refusal');
  assert.throws(() => x.app.call('refuse', a), /last hour/); x.go(61 * 60000); x.app.call('refuse', a);
  assert.equal(x.app.call('refuse', { reg: 'KA 14 B 9999', phone: '9876543211' }).known, false); assert.throws(() => x.app.call('refuse', { reg: 'hello', phone: '9876543211' }), /auto number/); assert.throws(() => x.app.call('refuse', { reg }), /mobile number/);
});
test('emergency contacts: at most two, told on SOS and on a night ride, private to the passenger', () => {
  const x = make('2026-12-29T23:00:00+05:30'), friend = [...x.db.users.values()].find(u => u.role === 'passenger' && u.phone !== '5555500001'), pas = x.as('passenger');
  assert.throws(() => x.app.call('setContacts', { list: [{ name: 'Me', phone: '5555500001' }] }, pas), /not your own/); x.app.call('setContacts', { list: [{ name: 'Friend', phone: friend.phone }, { name: '', phone: '' }] }, pas); assert.equal(x.app.call('contacts', {}, pas).length, 1);
  const got = () => [...x.db.notes.values()].filter(n => n.userId === friend.id), r = x.ride('started'); assert.equal(got().length, 1); assert.equal(got()[0].link, 'share-' + r.share);
  assert.equal(x.app.call('trip', { ticket: r.ticket }).contacts, undefined, 'the ticket link does not show the contacts'); assert.equal(x.app.call('trip', { ticket: r.ticket }, r.pas).contacts.length, 1);
  const s = x.app.call('sos', { ticket: r.ticket }, r.pas); assert.equal(s.told, 1); assert.equal(got().length, 2);
});
test('no message to contacts on a day ride', () => { const x = make(), friend = [...x.db.users.values()].find(u => u.role === 'passenger' && u.phone !== '5555500001'); x.app.call('setContacts', { list: [{ name: 'Friend', phone: friend.phone }] }, x.as('passenger')); x.ride('started'); assert.equal([...x.db.notes.values()].filter(n => n.userId === friend.id).length, 0); });
test('the fare preview changes nothing and matches the fare once it is saved', () => {
  const x = make(), adm = x.as('admin'), f = { minFare: 45, minKm: 1.5, perKm: 22, nightTimes: 1.5, nightFrom: '22:00', nightTo: '05:30', luggage: 0 }, n = x.db.fares.size, p = x.app.call('farePreview', f, adm); assert.equal(x.db.fares.size, n);
  const t = p.trips.find(z => z.to.startsWith('JNN')); assert.equal(x.app.call('quote', { from: 'bus-stand', to: 'jnnce' }).fare.total, t.was); x.app.call('setFare', { ...f, note: 'Order' }, adm); assert.equal(x.app.call('quote', { from: 'bus-stand', to: 'jnnce' }).fare.total, t.now); assert.ok(p.percent > 0);
  assert.throws(() => x.app.call('farePreview', { ...f, perKm: '' }, adm), /rate per km/); assert.throws(() => x.app.call('farePreview', f, x.as('officer')), /not allowed/i);
});
test('stickers are only for verified autos with valid papers', () => { const x = make(), off = x.as('officer'), l = x.app.call('stickers', {}, off); assert.ok(l.list.length > 10); for (const s of l.list) assert.equal(x.app.call('record', { token: s.token }, off).status, 'active'); assert.ok(l.left >= 1); assert.throws(() => x.app.call('stickers', {}, x.as('driver')), /not allowed/i); });
test('closing an account removes the name and number from rides; sample accounts stay', () => {
  const x = make(); assert.throws(() => x.app.call('closeAccount', { password: 'demo123' }, x.as('passenger')), /sample account/);
  const code = x.app.call('otpSend', { phone: '9876543210', purpose: 'signup' }).demoCode, tok = x.app.call('register', { name: 'Ravi', phone: '9876543210', password: 'secret1', otp: code }).token;
  const k = x.app.call('book', { from: 'bus-stand', to: 'jnnce' }, tok); assert.throws(() => x.app.call('closeAccount', { password: 'secret1' }, tok), /ride first/); x.app.call('cancel', { ticket: k.ticket }, tok);
  const d = x.app.call('myData', {}, tok); assert.equal(d.rides.length, 1); assert.equal(d.rides[0].code, undefined); assert.throws(() => x.app.call('closeAccount', { password: 'no' }, tok), /password is wrong/);
  x.app.call('closeAccount', { password: 'secret1' }, tok); assert.equal(x.db.trips.get(k.ticket).phone, ''); assert.ok(![...x.db.users.values()].some(u => u.phone === '9876543210')); assert.throws(() => x.app.call('contacts', {}, tok), /log in/i);
});
test('an open police dashboard does not make every phone refresh again and again', () => { const x = make(), off = x.as('officer'); x.app.call('demoTraffic', {}, off); const v = x.revs(); for (let i = 0; i < 5; i++) x.app.call('demoTraffic', {}, off); assert.equal(x.revs(), v); x.app.call('complain', { cat: 'other', text: 'x', phone: '9876543210' }); assert.equal(x.revs(), v + 1); });
test('the demo driver sign-in is never a made-up ride from the police map', () => { const x = make(); x.app.call('demoTraffic', {}, x.as('officer')); const d = x.app.call('driver', {}, x.as('driver')); assert.equal(d.name, 'Manjunath K'); assert.equal(d.current, null); });
test('with a real driver there the demo waits for him, and alone it still plays by itself', () => {
  const x = make(), pas = x.as('passenger'), drv = x.as('driver'), book = () => x.app.call('book', { from: 'bus-stand', to: 'jnnce' }, pas); x.app.call('online', { on: true }, drv);
  let k = book(); assert.equal(x.app.call('trip', { ticket: k.ticket }, pas).human, false); x.app.call('cancel', { ticket: k.ticket }, pas);
  const y = make(), p2 = y.as('passenger'), d2 = y.as('driver'); y.app.call('online', { on: true }, d2); const v = y.revs(); y.app.call('here', { tab: 'a' }, p2); y.app.call('here', { tab: 'b' }, d2); assert.equal(y.revs(), v);
  assert.equal(y.app.call('demoRequest', {}, d2).wait, true); k = y.app.call('book', { from: 'bus-stand', to: 'jnnce' }, p2); assert.equal(y.app.call('trip', { ticket: k.ticket }, p2).human, true); assert.equal(y.app.call('driver', {}, d2).offer.ref, k.ref);
  y.app.call('here', { tab: 'b' }); assert.equal(y.app.call('trip', { ticket: k.ticket }, p2).human, false); y.app.call('here', { tab: 'b' }, d2); y.go(21000); assert.equal(y.app.call('trip', { ticket: k.ticket }, p2).human, false);
});
