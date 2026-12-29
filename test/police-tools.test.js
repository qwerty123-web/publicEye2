/* Officer tools: search, ride register, case notes, passing a complaint, history. Run: node --test */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js');
function make() {
  let t = Date.parse('2026-12-29T12:00:00+05:30');
  const store = { load: () => ({}), put() {}, del() {}, begin() {}, commit() {}, rollback() {} };
  const app = core.createCore({ store, geo, seed, demo: true, now: () => t, hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x });
  const as = role => app.call('demoLogin', { role }).token;
  return { app, as, db: app._db };
}

test('only officers and admins can use the police tools', () => {
  const x = make(), pas = x.as('passenger'), drv = x.as('driver');
  for (const [name, args] of [['search', { q: 'KA' }], ['rides', {}], ['ride', { ref: 'x' }], ['note', { ref: 'x', text: 'y' }], ['assign', { ref: 'x', to: 'me' }], ['myActions', {}]]) {
    assert.throws(() => x.app.call(name, args), /log in|not allowed|Log in/i, name + ' without login');
    assert.throws(() => x.app.call(name, args, pas), /not allowed/i, name + ' as passenger');
    assert.throws(() => x.app.call(name, args, drv), /not allowed/i, name + ' as driver');
  }
  assert.throws(() => x.app.call('audit', {}, x.as('officer')), /not allowed/i, 'full audit trail stays admin only');
});

test('search finds drivers by auto number, name and phone, and rides and complaints by number', () => {
  const x = make(), off = x.as('officer'), d = [...x.db.drivers.values()].find(z => z.status === 'active'), v = x.db.vehicles.get(d.vehicleId);
  const kinds = q => x.app.call('search', { q }, off).map(r => r.kind + ':' + r.label);
  assert.ok(kinds(v.reg).includes('Driver:' + d.name), 'auto number');
  assert.ok(kinds(d.name.split(' ')[0]).includes('Driver:' + d.name), 'name');
  assert.ok(kinds(String(d.phone).slice(-6)).includes('Driver:' + d.name), 'phone');
  const t = [...x.db.trips.values()][0], c = [...x.db.complaints.values()][0];
  assert.ok(kinds(t.ref).includes('Ride:' + t.ref)); assert.ok(kinds(c.ref.toLowerCase()).includes('Complaint:' + c.ref));
  const unknown = x.app.call('search', { q: 'KA 14 QQ 9999' }, off); assert.equal(unknown[0].kind, 'Auto'); assert.match(unknown[0].link, /^police-inspect-/);
  assert.deepEqual(x.app.call('search', { q: 'a' }, off), [], 'needs 2 characters');
});

test('ride register filters, and a ride record has its timeline, masked passenger and audit', () => {
  const x = make(), off = x.as('officer');
  const t = x.app.call('book', { from: 'bus-stand', to: 'jnnce', phone: '5555598765', name: 'Rider', pay: 'driver' });
  const live = x.app.call('rides', { status: 'live' }, off); assert.ok(live.list.some(r => r.ref === t.ref));
  assert.ok(!x.app.call('rides', { status: 'completed', days: 1 }, off).list.some(r => r.ref === t.ref));
  const rec = x.app.call('ride', { ref: t.ref.toLowerCase() }, off);
  assert.equal(rec.steps[0][0], 'Booked'); assert.equal(rec.phone, '••••••8765'); assert.ok(rec.audit.some(a => a.action === 'Ride booked'));
  assert.throws(() => x.app.call('ride', { ref: 'SMG-0000-00000' }, off), /not found/);
});

test('case notes stay with the police and passing a complaint tells the new officer', () => {
  const x = make(), off = x.as('officer');
  const c = [...x.db.complaints.values()].find(z => z.status === 'new' || z.status === 'review');
  x.app.call('note', { ref: c.ref, text: 'Called the passenger, will meet the driver at the stand.' }, off);
  let i = x.app.call('issue', { ref: c.ref }, off); assert.equal(i.notes.at(-1).text, 'Called the passenger, will meet the driver at the stand.');
  const before = (c.history || []).length; assert.equal((x.db.complaints.get(c.id).history || []).length, before, 'passenger history unchanged');
  x.app.call('assign', { ref: c.ref, to: 'me' }, off); i = x.app.call('issue', { ref: c.ref }, off); assert.ok(i.officerId);
  assert.throws(() => x.app.call('assign', { ref: c.ref, to: 'me' }, off), /already/);
  const other = i.officers.find(o => o.id !== i.officerId); x.app.call('assign', { ref: c.ref, to: other.id, why: 'Night shift' }, off);
  i = x.app.call('issue', { ref: c.ref }, off); assert.equal(i.officerId, other.id); assert.match(i.notes.at(-1).text, /Passed to .*Night shift/);
  assert.ok([...x.db.notes.values()].some(n => n.userId === other.id && n.text.includes(c.ref)), 'new officer is told');
  const mine = x.app.call('myActions', {}, off).map(a => a.action); assert.ok(mine.includes('Case note added')); assert.ok(mine.includes('Complaint assigned'));
});

test('a driver record shows the history of actions on that driver', () => {
  const x = make(), off = x.as('officer'), d = [...x.db.drivers.values()].find(z => z.status === 'active');
  x.app.call('newQr', { id: d.id }, off);
  const h = x.app.call('record', { id: d.id }, off).history; assert.ok(h.some(a => a.action === 'New QR codes made'));
  assert.ok(!h.some(a => a.action === 'Ride booked'), 'routine ride steps are left out');
});

test('a women\'s safety SOS is urgent, linked to the ride and driver, and every officer is told', () => {
  const x = make(), app = x.app; const t = app.call('book', { from: 'bus-stand', to: 'jnnce', phone: '5555597777', name: 'Sahana', pay: 'driver' });
  app.call('demoStep', { ticket: t.ticket, step: 'accept' });
  const s = app.call('sos', { ticket: t.ticket, lat: 13.931, lng: 75.571 }); assert.match(s.ref, /^GRV-/); assert.ok(s.officer);
  const c = [...x.db.complaints.values()].find(z => z.ref === s.ref); assert.equal(c.sos, true); assert.equal(c.level, 'red'); assert.equal(c.cat, 'women'); assert.ok(c.driverId, 'linked to the driver'); assert.equal(c.tripRef, t.ref); assert.deepEqual(c.loc, { lat: 13.931, lng: 75.571 });
  const officers = [...x.db.users.values()].filter(u => u.role === 'officer' || u.role === 'admin');
  for (const o of officers) assert.ok([...x.db.notes.values()].some(n => n.userId === o.id && n.text.includes(s.ref)), 'told ' + o.name);
  const off = x.as('officer'); assert.equal(app.call('issues', { open: true }, off).find(z => z.ref === s.ref).sos, true);
  const alone = app.call('sos', { phone: '5555597778' }); assert.match(alone.ref, /^GRV-/);
});

test('a women\'s safety complaint from the report screen is an SOS that every officer sees', () => {
  const x = make(), app = x.app;
  const c = app.call('complain', { cat: 'women', text: 'The driver made me uncomfortable.', phone: '5555597779', place: 'gandhi-bazar' });
  const rec = [...x.db.complaints.values()].find(z => z.ref === c.ref); assert.equal(rec.sos, true); assert.equal(rec.level, 'red');
  const officers = [...x.db.users.values()].filter(u => (u.role === 'officer' || u.role === 'admin') && !u.off);
  for (const o of officers) assert.ok([...x.db.notes.values()].some(n => n.userId === o.id && n.text.includes(c.ref)), 'told ' + o.name);
  const first = app.call('issues', { open: true }, x.as('officer'))[0]; assert.equal(first.ref, c.ref, 'listed first');
});
