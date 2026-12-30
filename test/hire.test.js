/* Scheduled autos: by the hour, day, week and month. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js');
const H = 36e5, DAY = 864e5;
function make() { let t = Date.parse('2026-12-29T12:00:00+05:30'); /* a Tuesday */ const store = { load: () => ({}), put() { }, del() { }, begin() { }, commit() { }, rollback() { } }, app = core.createCore({ store, geo, seed, demo: true, demoDriverFirst: true, now: () => t, hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x }), call = app.call.bind(app);
  const login = phone => call('login', { phone, password: 'demo123' }).token, x = { call, db: app._db, tick: app.tick, go: ms => t += ms, to: iso => t = Date.parse(iso), pas: login('5555500001'), drv: login('5555500002'), as: role => call('demoLogin', { role }).token };
  x.id = call('driver', {}, x.drv).id; x.book = a => call('hireBook', { plan: 'hours', hours: 2, date: '2026-12-30', time: '08:00', from: 'bus-stand', pay: 'driver', ...a }, x.pas); x.get = h => call('hire', { id: h.id }, x.pas); return x; }
test('prices: every plan is fixed before booking, and longer plans cost less for a day', () => {
  const x = make(), q = a => x.call('hireQuote', { hours: 2, date: '2026-12-30', time: '08:00', ...a });
  const h = q({ plan: 'hours' }), d = q({ plan: 'day' }), w = q({ plan: 'week' }), m = q({ plan: 'month', days: 'fri' }); assert.equal(h.total, 360); assert.equal(d.hours, 8); assert.equal(d.total, 1296); assert.equal(w.days, 7); assert.equal(w.perDay, 306); assert.equal(m.perDay, 270); assert.equal(m.total, 270 * m.days); assert.equal(m.days, 22, 'weekdays in 30 days from Wednesday');
  for (const [a, re] of [[{ hours: 7 }, /1 to 6/], [{ plan: 'week', hours: 9 }, /1 to 8/], [{ time: '05:00' }, /night/], [{ time: '21:00' }, /night/], [{ date: '2026-12-29', time: '12:10' }, /30 minutes/], [{ date: '2027-04-01' }, /60 days/], [{ date: 'x' }, /date and time/]]) assert.throws(() => q({ plan: 'hours', ...a }), re);
});
test('one driver takes it; phone numbers and the code are shown only to the right people', () => {
  const x = make(), h = x.book({ plan: 'week' }), w = x.call('hireWork', {}, x.drv).open[0]; assert.equal(w.id, h.id); assert.equal(w.phone, undefined); assert.ok(!('code' in w)); assert.equal(h.driver, null);
  assert.throws(() => x.call('hire', { id: h.id }, x.drv), /not allowed/i); x.call('hireAnswer', { id: h.id, yes: true }, x.drv); const other = x.call('login', { phone: x.db.drivers.get('SMG-D-0002').phone, password: 'demo123' }).token; assert.throws(() => x.call('hireAnswer', { id: h.id, yes: true }, other), /Another driver/);
  assert.equal(x.get(h).status, 'booked'); assert.ok(x.get(h).driver.phone); assert.ok(x.call('hireWork', {}, x.drv).mine[0].phone); assert.match(x.call('policeHires', {}, x.as('officer'))[0].phone, /•/); assert.throws(() => x.call('hireEnd', { id: h.id }, other), /not found/);
});
test('each day starts with the code, not early, and only days that happened are charged', () => {
  const x = make(), h = x.book({ plan: 'week' }), code = h.code; x.call('hireAnswer', { id: h.id, yes: true }, x.drv); assert.throws(() => x.call('hireStart', { id: h.id, code }, x.drv), /30 minutes/);
  x.to('2026-12-30T07:45:00+05:30'); assert.ok(x.call('hireStart', { id: h.id, code: 'x' }, x.drv).wrong); x.call('hireStart', { id: h.id, code }, x.drv); assert.throws(() => x.call('hireCancel', { id: h.id }, x.pas), /End the day/); x.call('hireEnd', { id: h.id }, x.drv); assert.equal(x.call('driver', {}, x.drv).today.money >= h.perDay, true);
  x.to('2026-12-31T11:00:00+05:30'); x.tick(); let v = x.get(h); assert.equal(v.visits[1].status, 'missed'); assert.equal(v.due, h.perDay * 6); x.call('hireSkip', { id: h.id, day: 3 }, x.pas); v = x.get(h); assert.equal(v.due, h.perDay * 5);
  x.call('hireCancel', { id: h.id }, x.pas); v = x.get(h); assert.equal(v.status, 'cancelled'); assert.equal(v.due, h.perDay); assert.equal(v.pay.state, 'paid');
});
test('a driver cannot be in two places: clashing work is refused and rides stop around the hours', () => {
  const x = make(), a = x.book({ plan: 'hours' }); x.call('hireAnswer', { id: a.id, yes: true }, x.drv); const b = x.book({ time: '09:30' }); assert.ok(!x.call('hireWork', {}, x.drv).open.some(h => h.id === b.id)); assert.throws(() => x.call('hireAnswer', { id: b.id, yes: true }, x.drv), /already have work/); assert.throws(() => x.book({ time: '09:00', only: x.id }), /not free/);
  x.call('online', { on: true }, x.drv); const busy = () => x.call('demoGuide', {}).driver.busy; assert.equal(busy(), false); x.to('2026-12-30T07:40:00+05:30'); assert.equal(busy(), true); x.to('2026-12-30T10:01:00+05:30'); x.tick(); assert.equal(busy(), false); assert.equal(x.get(a).status, 'missed');
});
test('a chosen driver is asked first; if the driver says no, drops it or is suspended, others are asked', () => {
  const x = make(), h = x.book({ plan: 'week', only: x.id }); const other = x.call('login', { phone: x.db.drivers.get('SMG-D-0002').phone, password: 'demo123' }).token, sees = () => x.call('hireWork', {}, other).open.some(z => z.id === h.id); assert.equal(sees(), false); x.call('hireAnswer', { id: h.id, yes: false }, x.drv); assert.equal(sees(), true);
  x.call('hireAnswer', { id: h.id, yes: true }, other); x.call('hireDrop', { id: h.id, why: 'Auto problem' }, other); assert.equal(x.get(h).status, 'open'); assert.equal(sees(), false);
  const k = x.book({ plan: 'day', date: '2027-01-15' }); x.call('hireAnswer', { id: k.id, yes: true }, other); x.call('setStatus', { id: 'SMG-D-0002', to: 'suspended', remarks: 'Test' }, x.as('officer')); assert.equal(x.get(k).status, 'open'); assert.equal(x.get(k).driver, null);
});
test('nobody accepts: nothing is charged; reminders go out once; prepaid money goes back', () => {
  const x = make(), h = x.book({ pay: 'prepaid' }); x.go(21 * H); x.tick(); assert.equal(x.get(h).status, 'expired'); assert.equal(x.get(h).pay.state, 'refunded'); assert.equal(x.get(h).due, 0);
  const k = x.book({ date: '2026-12-31', time: '10:00' }); x.call('hireAnswer', { id: k.id, yes: true }, x.drv); x.to('2026-12-31T09:10:00+05:30'); const n = () => x.call('notes', {}, x.pas).filter(z => /comes at/.test(z.text)).length; x.tick(); x.tick(); assert.equal(n(), 1);
});
test('demo steps, the sample request and admin prices', () => {
  const x = make(), h = x.book({ plan: 'month', days: 'sat' }); for (const step of ['accept', 'start', 'end']) x.call('hireDemo', { id: h.id, step }, x.pas); assert.equal(x.get(h).done, 1); assert.equal(x.get(h).status, 'booked');
  const s = x.call('hireSample', {}, x.drv); assert.ok(s.id); assert.throws(() => x.call('setHire', { hireRate: 0, hireKm: 10, hireDay: 0, hireWeek: 0, hireMonth: 0 }, x.as('admin')), /prices/); x.call('setHire', { hireRate: 200, hireKm: 10, hireDay: 0, hireWeek: 0, hireMonth: 0 }, x.as('admin')); assert.equal(x.call('hireQuote', { plan: 'hours', hours: 1, date: '2026-12-30', time: '08:00' }).total, 200); assert.equal(x.get(h).perDay, h.perDay, 'old bookings keep the price');
});
