/* Checks the rules of the app without a browser. Run: node --test */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js');
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
function make() {
  let t = Date.parse('2026-12-29T12:00:00+05:30');
  const store = { load: () => ({}), put() {}, del() {}, begin() {}, commit() {}, rollback() {} };
  const app = core.createCore({ store, geo, seed, demo: true, now: () => t, hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x });
  const as = role => app.call('demoLogin', { role }).token;
  return { app, as, go: ms => { t += ms; }, db: app._db, soon: d => new Date(t + d * 864e5).toISOString().slice(0, 10) };
}
const ride = (x, a) => x.app.call('book', { from: 'bus-stand', to: 'jnnce', phone: '5555599999', name: 'Test', pay: 'prepaid', ...a });
const F = { minFare: 40, minKm: 1.5, perKm: 20, nightTimes: 1.5, nightFrom: '22:00', nightTo: '05:30', luggage: 10 };
const at = h => Date.parse('2026-12-29T' + h + ':00+05:30');

test('fares match the published examples', () => {
  for (const [km, day, night] of [[1.5, 40, 60], [3, 70, 105], [5, 110, 165], [8, 170, 255], [10, 210, 315]]) { assert.equal(core.fareFor(km, at('14:00'), F).total, day); assert.equal(core.fareFor(km, at('23:00'), F).total, night); }
  assert.equal(core.fareFor(3, at('05:29'), F).night, true); assert.equal(core.fareFor(3, at('05:30'), F).night, false); assert.equal(core.fareFor(3, at('22:00'), F).night, true); assert.equal(core.fareFor(3, at('21:59'), F).night, false);
  assert.equal(core.fareFor(3, at('14:00'), F, { luggage: true }).total, 80);
});
test('whole ride: book, accept, scan, end, receipt, complaint, police action, notice', () => {
  const x = make(), { app } = x; let t = ride(x); assert.equal(t.status, 'requested'); assert.equal(t.fare.km > 5, true);
  const d = x.as('driver'), me = app.call('driver', {}, d); assert.ok(me.offer); assert.equal(me.offer.phone, undefined, 'phone is hidden before accepting'); assert.equal(me.offer.code, undefined);
  assert.equal(me.zone, 'district'); app.call('answer', { ref: me.offer.ref, yes: true }, d); t = app.call('trip', { ticket: t.ticket }); assert.equal(t.status, 'accepted');
  const mine = app.call('driver', {}, d).token, other = [...x.db.vehicles.values()].find(v => v.driverId !== me.id && v.status === 'active');
  assert.throws(() => app.call('start', { ticket: t.ticket, token: other.token }), /not your auto/); assert.throws(() => app.call('start', { ticket: t.ticket, token: 'ffff' }), /not registered/);
  assert.equal(app.call('verify', { token: mine, ticket: t.ticket }).match, true); assert.equal(app.call('verify', { token: other.token, ticket: t.ticket }).match, false);
  assert.equal(app.call('start', { ticket: t.ticket, token: mine }).status, 'started'); assert.throws(() => app.call('cancel', { ticket: t.ticket }), /no longer/);
  app.call('end', { ref: t.ref }, d); t = app.call('trip', { ticket: t.ticket }); assert.equal(t.status, 'completed'); assert.equal(t.driver.phone, undefined);
  app.call('rate', { ticket: t.ticket, stars: 4 }); const c = app.call('complain', { ticket: t.ticket, cat: 'overcharge', text: 'Asked 50 more', asked: t.fare.total + 50 });
  const o = x.as('officer'), i = app.call('issue', { ref: c.ref }, o); assert.equal(i.who.id, me.id); assert.equal(i.trip.ref, t.ref);
  app.call('act', { ref: c.ref, action: 'fine', amount: 500, remarks: 'Confirmed by call' }, o);
  assert.equal(app.call('track', { ref: c.ref, last4: '9999' }).status, 'resolved'); assert.ok(app.call('driver', {}, d).warnings.some(w => w.amount === 500)); assert.ok(app.call('notes', {}, d).some(n => /500/.test(n.text)));
  assert.ok(app.call('audit', {}, x.as('admin')).some(a => a.target === c.ref && /resolved/.test(a.action)));
});
test('a declined or ignored request goes to the next driver', () => {
  const x = make(), t = ride(x, { to: 'vinobanagar' }), first = x.db.trips.get(t.ticket).offer; let d = x.as('driver'); x.app.call('answer', { ref: t.ref, yes: false }, d); const second = x.db.trips.get(t.ticket).offer; assert.ok(second && second !== first);
  x.go(91000); x.app.tick(); assert.notEqual(x.db.trips.get(t.ticket).offer, second);
  for (let i = 0; i < 40 && x.db.trips.get(t.ticket).status === 'requested'; i++) { x.go(91000); x.app.tick(); } assert.equal(x.db.trips.get(t.ticket).status, 'no_driver'); assert.equal(x.app.call('retry', { ticket: t.ticket }).status, 'requested');
});
test('city-only permits never get trips outside the city', () => { const x = make(); for (let i = 0; i < 4; i++) { const t = ride(x, { from: 'gopala', to: 'lion-safari', phone: '555559990' + i }), id = x.db.trips.get(t.ticket).offer; if (id) assert.equal(x.db.vehicles.get(x.db.drivers.get(id).vehicleId).zone, 'district'); } });
test('driver can start with the passenger code, with limited tries', () => {
  const x = make(), t = ride(x), d = x.as('driver'); x.app.call('answer', { ref: t.ref, yes: true }, d); const bad = t.code === '1000' ? '1001' : '1000'; assert.equal(x.app.call('startCode', { ref: t.ref, code: bad }, d).wrong, true); assert.equal(x.app.call('startCode', { ref: t.ref, code: t.code }, d).status, 'started');
  const y = make(), u = ride(y), e = y.as('driver'); y.app.call('answer', { ref: u.ref, yes: true }, e); for (let i = 0; i < 5; i++) y.app.call('startCode', { ref: u.ref, code: 'x' }, e); assert.throws(() => y.app.call('startCode', { ref: u.ref, code: u.code }, e), /Too many/);
});
test('roles are enforced', () => {
  const x = make(), { app } = x, p = x.as('passenger'), d = x.as('driver'), o = x.as('officer');
  for (const n of ['police', 'drivers', 'record', 'issues', 'issue', 'act', 'decide', 'inspect', 'report', 'rows', 'permit', 'newQr', 'setStatus']) { assert.throws(() => app.call(n, {}), /Log in/); assert.throws(() => app.call(n, {}, p), /not allowed/); assert.throws(() => app.call(n, {}, d), /not allowed/); }
  for (const n of ['setFare', 'users', 'addOfficer', 'audit', 'userOff', 'reset', 'fares']) assert.throws(() => app.call(n, {}, o), /not allowed/);
  assert.throws(() => app.call('constructor', {}), /Unknown/); assert.throws(() => app.call('register', { name: 'A', phone: '5555512345', password: '12' }), /6 characters/);
  const code = app.call('otpSend', { phone: '5555512345', purpose: 'signup' }).demoCode; assert.throws(() => app.call('register', { name: 'A', phone: '5555512345', password: 'secret1', otp: '000000' }), /Wrong code/);
  const r = app.call('register', { name: 'A', phone: '5555512345', password: 'secret1', role: 'admin', otp: code }); assert.equal(r.me.role, 'passenger');
});
test('public check hides private details; pending and expired autos are flagged', () => {
  const x = make(), v = id => x.db.vehicles.get(id), ok = x.app.call('verify', { token: v('SMG-V-0001').token }), s = JSON.stringify(ok); assert.equal(ok.status, 'active'); assert.ok(!/5555|SAMPLE50|address/.test(s));
  assert.equal(x.app.call('verify', { token: v('SMG-V-0016').token }).status, 'expired'); assert.equal(x.app.call('verify', { token: v('SMG-V-0018').token }).status, 'suspended'); assert.equal(x.app.call('verify', { token: v('SMG-V-0022').token }).status, 'unknown'); assert.equal(x.app.call('verify', { reg: 'KA 99 X 1' }).status, 'unknown');
});
test('driver registers, officer approves, QR works, suspension frees the ride', () => {
  const x = make(), { app } = x, a = { name: 'New Driver', phone: '5555577777', password: 'secret1', reg: 'KA 14 ZZ 9999', licenceNo: 'KA1420200001234', permitNo: 'P1', stand: 'S1', photo: PNG, licencePhoto: PNG, rcPhoto: PNG };
  for (const k of ['licence', 'permit', 'insurance', 'fitness', 'puc']) a[k + 'Expiry'] = x.soon(200); assert.throws(() => app.call('registerDriver', { ...a, pucExpiry: x.soon(-2) }), /expired/); const users = x.db.users.size; a.otp = app.call('otpSend', { phone: a.phone, purpose: 'signup' }).demoCode; const r = app.call('registerDriver', a); assert.equal(x.db.users.size, users + 1);
  assert.throws(() => app.call('registerDriver', { ...a, phone: '5555577778' }), /already registered/); assert.throws(() => app.call('online', { on: true }, r.token), /checked/); const o = x.as('officer');
  assert.throws(() => app.call('decide', { id: r.app, yes: true }, o), /Tick/); assert.throws(() => app.call('decide', { id: r.app, yes: false }, o), /reason/); app.call('decide', { id: r.app, yes: true, checked: true }, o); app.call('online', { on: true }, r.token);
  const me = app.call('driver', {}, r.token); assert.equal(app.call('verify', { token: me.token }).status, 'active'); const t = ride(x, { auto: me.token, to: 'vinobanagar' }); assert.equal(x.db.trips.get(t.ticket).offer, me.id); app.call('answer', { ref: t.ref, yes: true }, r.token);
  app.call('setStatus', { id: me.id, to: 'suspended', remarks: 'Test' }, o); assert.equal(app.call('verify', { token: me.token }).status, 'suspended'); assert.notEqual(x.db.trips.get(t.ticket).driverId, me.id);
  assert.throws(() => app.call('file', { id: me.id }, x.as('passenger')), /not allowed/); const f = [...x.db.files.values()].find(f => f.owner === 'SMG-D-0002'); assert.throws(() => app.call('file', { id: f.id }, r.token), /Not allowed/);
});
test('third overcharging complaint in 30 days becomes urgent, and never punishes by itself', () => { const x = make(), t = [...x.db.trips.values()].find(t => t.driverId === 'SMG-D-0009'); const c = x.app.call('complain', { ticket: t.id, cat: 'overcharge', text: 'Extra money' }); assert.equal(c.level, 'red'); assert.equal(x.db.drivers.get('SMG-D-0009').status, 'active'); });
test('complaints are sorted by their words', () => { assert.equal(core.guess('The driver was drunk'), 'dangerous'); assert.equal(core.guess('He asked ₹50 extra'), 'overcharge'); assert.equal(core.guess('I forgot my bag'), 'lost'); assert.equal(core.guess('hello'), 'other'); });
test('a failed action changes nothing', () => { const x = make(), n = x.db.users.size, s = JSON.stringify(x.db.meta.get('seq')); assert.throws(() => x.app.call('registerDriver', { name: 'X', phone: '5555588888', password: 'secret1' })); assert.equal(x.db.users.size, n); assert.equal(JSON.stringify(x.db.meta.get('seq')), s); });
test('new fares apply only to new rides, old rate is kept', () => { const x = make(), ad = x.as('admin'), a = x.app.call('quote', { from: 'bus-stand', to: 'gopala' }).fare.total; x.go(1000); x.app.call('setFare', { minFare: 50, minKm: 1.5, perKm: 25, nightTimes: 1.5, nightFrom: '22:00', nightTo: '05:30', luggage: 0, note: 'Order 1' }, ad); assert.ok(x.app.call('quote', { from: 'bus-stand', to: 'gopala' }).fare.total > a); assert.equal(x.app.call('fares', {}, ad).list.length, 3); });
test('sample data is believable', () => { const x = make(), p = x.app.call('police', {}, x.as('officer')); assert.ok(p.bookings > 250); assert.ok(p.review.issues.red >= 2); assert.ok(p.repeat.length); for (const t of x.db.trips.values()) assert.ok((t.endedAt || t.at) < Date.parse('2026-12-29T12:00:00+05:30'), t.ref); const r = x.app.call('report', { days: 14 }, x.as('officer')); assert.equal(r.daily.length, 14); assert.equal(r.daily.reduce((s, d) => s + d[1], 0), r.done); });
test('no auto trip can be longer than the limit', () => {
  const x = make(), q = a => x.app.call('quote', a); assert.equal(q({ from: 'bus-stand', to: 'kuvempu' }).tooFar, true); assert.equal(q({ from: 'bus-stand', to: 'jnnce' }).tooFar, false);
  assert.throws(() => ride(x, { to: 'kuvempu' }), /too far/); assert.throws(() => ride(x, { from: { lat: 13.75, lng: 75.62 } }), /outside Shivamogga/); assert.ok([...x.db.trips.values()].every(t => t.fare.km <= 10));
  const ad = x.as('admin'); assert.throws(() => x.app.call('setMaxKm', { maxKm: 5 }, x.as('officer'))); assert.throws(() => x.app.call('setMaxKm', { maxKm: 0 }, ad), /longest/); x.app.call('setMaxKm', { maxKm: 5 }, ad); assert.throws(() => ride(x), /too far/); assert.equal(x.app.call('boot', {}).maxKm, 5);
});
