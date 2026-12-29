/* Sign in and sign up for passengers, drivers and Traffic Police, with one-time codes. Run: node --test */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../public/core.js'), seed = require('../public/seed.js'), geo = require('../public/places.js');
function make() {
  let t = Date.parse('2026-12-29T12:00:00+05:30');
  const store = { load: () => ({}), put() {}, del() {}, begin() {}, commit() {}, rollback() {} };
  const app = core.createCore({ store, geo, seed, demo: true, now: () => t, hash: x => 'h' + x, verify: (p, h) => h === 'h' + p, digest: x => x });
  return { app, db: app._db, go: ms => { t += ms; }, as: role => app.call('demoLogin', { role }).token };
}
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('a passenger signs up with a code, then signs in with a password or a code', () => {
  const x = make(), { app } = x;
  assert.throws(() => app.call('otpSend', { phone: '5555500001', purpose: 'signup' }), /already has an account/);
  const code = app.call('otpSend', { phone: '5555561111', purpose: 'signup' }).demoCode; assert.match(code, /^\d{6}$/);
  assert.throws(() => app.call('otpSend', { phone: '5555561111', purpose: 'signup' }), /30 seconds/);
  const r = app.call('register', { name: 'Kavya', phone: '5555561111', password: 'secret12', otp: code }); assert.equal(r.me.role, 'passenger');
  assert.throws(() => app.call('register', { name: 'Kavya', phone: '5555561112', password: 'secret12', otp: code }), /new code/, 'a code works once and for its number only');
  assert.equal(app.call('login', { phone: '5555561111', password: 'secret12' }).me.name, 'Kavya');
  x.go(31000); const lc = app.call('otpSend', { phone: '5555561111', purpose: 'login' }).demoCode;
  assert.equal(app.call('otpLogin', { phone: '5555561111', otp: lc }).me.name, 'Kavya');
});

test('codes expire, and five wrong tries cancel the code', () => {
  const x = make(), { app } = x; const c1 = app.call('otpSend', { phone: '5555500001', purpose: 'login' }).demoCode; x.go(6 * 60000);
  assert.throws(() => app.call('otpLogin', { phone: '5555500001', otp: c1 }), /expired/);
  const c2 = app.call('otpSend', { phone: '5555500001', purpose: 'login' }).demoCode;
  for (let i = 0; i < 5; i++) assert.throws(() => app.call('otpLogin', { phone: '5555500001', otp: '000000' }), /Wrong code/);
  assert.throws(() => app.call('otpLogin', { phone: '5555500001', otp: c2 }), /new code/);
  assert.throws(() => app.call('otpSend', { phone: '5555569999', purpose: 'login' }), /No account/);
});

test('forgot password: a code sets a new password and signs out other phones', () => {
  const x = make(), { app } = x, old = x.as('passenger');
  const c = app.call('otpSend', { phone: '5555500001', purpose: 'reset' }).demoCode; app.call('resetPassword', { phone: '5555500001', otp: c, password: 'newpass99' });
  assert.throws(() => app.call('login', { phone: '5555500001', password: 'demo123' }), /Wrong/); assert.equal(app.call('login', { phone: '5555500001', password: 'newpass99' }).me.role, 'passenger');
  assert.throws(() => app.call('favs', {}, old), /Log in/);
});

test('a Traffic Police officer signs up and can sign in only after an admin approves', () => {
  const x = make(), { app } = x, adm = x.as('admin');
  const base = { name: 'SI Rekha', phone: '5555562222', email: 'rekha@police.example.in', badge: 'SMG-TP-0412', rank: 'Sub-Inspector', station: 'Traffic Police, Shivamogga', stand: 'S2', password: 'secret12', idPhoto: PNG };
  assert.throws(() => app.call('officerApply', { ...base, rank: 'General' }), /rank/); assert.throws(() => app.call('officerApply', { ...base, email: 'nope' }), /email/); assert.throws(() => app.call('officerApply', { ...base, idPhoto: '' }), /ID card/);
  const code = app.call('otpSend', { phone: base.phone, purpose: 'signup' }).demoCode; assert.equal(app.call('officerApply', { ...base, otp: code }).pending, true);
  assert.throws(() => app.call('login', { phone: base.phone, password: 'secret12' }), /waiting for admin approval/);
  const u = app.call('users', {}, adm).find(z => z.phone === base.phone); assert.equal(u.pending, true); assert.equal(u.badge, 'SMG-TP-0412'); assert.ok(u.idPhoto);
  assert.ok([...x.db.notes.values()].some(n => n.text.includes('SI Rekha')), 'the admin is told');
  assert.throws(() => app.call('officerDecide', { id: u.id, yes: true }, x.as('officer')), /not allowed/);
  app.call('officerDecide', { id: u.id, yes: true }, adm); const s = app.call('login', { phone: base.phone, password: 'secret12' }); assert.equal(s.me.role, 'officer');
  assert.ok(app.call('police', {}, s.token).drivers > 0, 'can use the police dashboard');
});

test('an admin can refuse an officer sign-up with a reason', () => {
  const x = make(), { app } = x, adm = x.as('admin'), code = app.call('otpSend', { phone: '5555563333', purpose: 'signup' }).demoCode;
  app.call('officerApply', { name: 'Not Police', phone: '5555563333', email: 'x@y.in', badge: 'X1', rank: 'Inspector', station: 'Somewhere', password: 'secret12', idPhoto: PNG, otp: code });
  const u = app.call('users', {}, adm).find(z => z.phone === '5555563333');
  assert.throws(() => app.call('officerDecide', { id: u.id, yes: false }, adm), /Reason/); app.call('officerDecide', { id: u.id, yes: false, remarks: 'ID card does not match.' }, adm);
  assert.throws(() => app.call('login', { phone: '5555563333', password: 'secret12' }), /turned off/);
});
