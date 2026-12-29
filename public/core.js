/* All the rules of the app live here: fares, matching, QR checks, complaints, permissions, audit.
   server.js runs this file with a SQLite store. The browser-only demo runs the same file in the page. */
(function (g) {
  'use strict';
  const DAY = 864e5, MIN = 6e4, IST = 330 * MIN;
  const COLLS = ['meta', 'users', 'sessions', 'drivers', 'vehicles', 'files', 'applications', 'fares', 'trips',
    'complaints', 'inspections', 'violations', 'notes', 'audit', 'settings'];
  const DOCS = { licence: 'Driving licence', permit: 'Permit', insurance: 'Insurance', fitness: 'Fitness certificate', puc: 'Pollution certificate' };
  const CATS = {
    overcharge: { en: 'Asked for extra money', level: 'yellow' },
    refusal: { en: 'Refused the ride', level: 'yellow' },
    harassment: { en: 'Harassment or bad behaviour', level: 'red' },
    dangerous: { en: 'Dangerous or drunk driving', level: 'red' },
    mismatch: { en: 'Driver or auto does not match', level: 'red' },
    lost: { en: 'Lost item', level: 'green' },
    other: { en: 'Something else', level: 'green' },
  };
  const VIOL = { overcharge: 'Overcharging', unauthorised: 'Unauthorised operation', permit: 'Permit condition broken', refusal: 'Refusal of service', conduct: 'Misconduct', driving: 'Unsafe driving', papers: 'Papers missing or expired' };
  const LIVE = ['requested', 'accepted', 'started'];
  class Err extends Error { constructor(m, code) { super(m); this.code = code || 400; } }
  const need = (ok, m, code) => { if (!ok) throw new Err(m, code); };
  const str = (v, max, what) => { v = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim(); need(v.length <= max, (what || 'Text') + ' is too long.'); return v; };
  const must = (v, max, what) => { v = str(v, max, what); need(v, what + ' is needed.'); return v; };
  const phoneOf = v => { v = String(v || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').replace(/^0(?=\d{10}$)/, ''); need(/^[5-9]\d{9}$/.test(v), 'Enter a 10-digit mobile number.'); return v; };
  const regKey = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const regShow = k => k.replace(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})$/, (_, a, b, c, d) => [a, b, c, d].filter(Boolean).join(' '));
  const hex = n => { const a = new Uint8Array(n); globalThis.crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); };
  const code4 = () => { const a = new Uint16Array(1); globalThis.crypto.getRandomValues(a); return String(1000 + a[0] % 9000); };
  const ist = t => new Date(t + IST);
  const dayKey = t => ist(t).toISOString().slice(0, 10);
  const endOf = d => Date.parse(d + 'T23:59:59+05:30');
  const isDate = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v));
  const km = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2), y = Math.sin((b.lng - a.lng) * r / 2);
    return 12742 * Math.asin(Math.sqrt(x * x + Math.cos(a.lat * r) * Math.cos(b.lat * r) * y * y)); };
  const mask = p => p ? '••••••' + String(p).slice(-4) : '';

  function fareFor(dist, at, f, extra) {
    const m = ist(at).getUTCHours() * 60 + ist(at).getUTCMinutes(), t = s => { const [h, i] = s.split(':'); return h * 60 + +i; };
    const a = t(f.nightFrom), b = t(f.nightTo), night = f.nightTimes > 1 && (a > b ? m >= a || m < b : m >= a && m < b);
    const more = Math.max(0, Math.round((dist - f.minKm) * 10) / 10), add = Math.round(more * f.perKm);
    const day = f.minFare + add, nightAdd = night ? Math.round(day * f.nightTimes) - day : 0;
    const bag = extra && extra.luggage ? f.luggage : 0;
    return { km: dist, minFare: f.minFare, minKm: f.minKm, perKm: f.perKm, moreKm: more, more: add, night, nightTimes: f.nightTimes, nightAdd, luggage: bag, total: day + nightAdd + bag, fareId: f.id };
  }
  const WORDS = [
    ['harassment', /harass|touch|abus|threat|misbehav|rude|shout|follow(ed|ing) me|ಕಿರುಕುಳ|ಬೆದರ|ಅಸಭ್ಯ/i],
    ['dangerous', /drunk|alcohol|speed|rash|danger|accident|phone while|ಕುಡಿ|ಅಪಾಯ|ವೇಗ/i],
    ['mismatch', /different (driver|auto|person)|not match|fake|wrong (driver|auto)|ಬೇರೆ ಚಾಲಕ|ನಕಲಿ/i],
    ['overcharge', /extra|over ?charg|more money|too much|double|demand|₹|rs\.?|rupee|ಹೆಚ್ಚು|ಹಣ|ರೂ/i],
    ['refusal', /refus|did ?n.t come|would not|denied|ನಿರಾಕ|ಬರಲಿಲ್ಲ/i],
    ['lost', /lost|left my|forgot|bag|wallet|umbrella|ಕಳೆದು|ಮರೆತ/i],
  ];
  const guess = text => (WORDS.find(w => w[1].test(text)) || ['other'])[0];

  function createCore(opt) {
    const { store, geo } = opt, now = opt.now || Date.now, demo = !!opt.demo;
    const db = {}; let undo = null, rev = 1;
    const fails = new Map();
    const loadAll = () => { const d = store.load(); for (const c of COLLS) db[c] = new Map((d[c] || []).map(o => [o.id, o])); };
    const put = (c, o) => { if (undo) undo.push([c, o.id, db[c].get(o.id)]); db[c].set(o.id, o); store.put(c, o); return o; };
    const del = (c, id) => { if (undo) undo.push([c, id, db[c].get(id)]); db[c].delete(id); store.del(c, id); };
    const upd = (c, id, ch) => put(c, { ...db[c].get(id), ...ch });
    const all = c => [...db[c].values()];
    const seq = n => { const m = db.meta.get('seq') || { id: 'seq' }; const v = (m[n] || 0) + 1; put('meta', { ...m, [n]: v }); return v; };
    const pad = (n, w) => String(n).padStart(w, '0');
    const yr = () => ist(now()).getUTCFullYear();
    const fare = () => all('fares').reduce((a, b) => (b.from <= now() && (!a || b.from >= a.from) ? b : a), null);
    const setting = () => ({ id: 'main', helpline: '112', maxKm: 10, ...db.settings.get('main') });
    const audit = (who, action, target, detail) => put('audit', { id: 'A' + pad(seq('audit'), 7), at: now(), by: who ? who.name : 'System', role: who ? who.role : 'system', action, target: target || '', detail: detail || '' });
    const note = (userId, text, link, kind) => { if (userId) put('notes', { id: 'N' + pad(seq('note'), 7), userId, at: now(), text, link: link || '', kind: kind || 'info', read: false }); };
    const driverOfUser = u => all('drivers').find(d => d.userId === u.id);
    const vehOf = d => db.vehicles.get(d.vehicleId);
    const place = id => geo.places.find(p => p.id === id);
    const standOf = id => geo.stands.find(s => s.id === id);

    /* ---------- validity ---------- */
    const papers = d => { const v = vehOf(d) || {}; return { licence: d.licenceExpiry, permit: v.permitExpiry, insurance: v.insuranceExpiry, fitness: v.fitnessExpiry, puc: v.pucExpiry }; };
    const paperList = d => Object.entries(papers(d)).map(([k, till]) => { const left = till ? Math.floor((endOf(till) - now()) / DAY) : -1; return { key: k, name: DOCS[k], till, left, state: left < 0 ? 'red' : left <= 30 ? 'yellow' : 'green' }; });
    const statusOf = d => { const v = vehOf(d); if (d.status !== 'active') return d.status; if (!v || v.status === 'suspended') return 'suspended'; return paperList(d).some(p => p.left < 0) ? 'expired' : 'active'; };
    const busy = id => all('trips').some(t => (t.driverId === id && (t.status === 'accepted' || t.status === 'started')) || (t.offer === id && t.status === 'requested'));
    const rate = id => { const r = all('trips').filter(t => t.driverId === id && t.rating); return { stars: r.length ? Math.round(r.reduce((s, t) => s + t.rating, 0) / r.length * 10) / 10 : null, count: r.length }; };
    const doneTrips = id => all('trips').filter(t => t.driverId === id && t.status === 'completed');

    /* ---------- what each person is allowed to see ---------- */
    const publicDriver = d => { const v = vehOf(d), s = statusOf(d), r = rate(d.id), st = standOf(d.standId);
      return { id: d.id, name: d.name, photo: d.photo, status: s, reg: regShow(v.reg), vehicleType: v.type, stars: r.stars, ratings: r.count, trips: doneTrips(d.id).length, stand: st ? { en: st.en, kn: st.kn } : null,
        permitTill: v.permitExpiry, zone: v.zone, bad: s === 'expired' ? paperList(d).filter(p => p.left < 0).map(p => ({ name: p.name, till: p.till })) : [] }; };
    const tripBase = t => ({ ref: t.ref, from: t.from, to: t.to, fare: t.fare, estimated: t.estimated, status: t.status, pay: t.pay, at: t.at, acceptedAt: t.acceptedAt, startedAt: t.startedAt, endedAt: t.endedAt, cancelledAt: t.cancelledAt, cancelReason: t.cancelReason, rating: t.rating, comment: t.comment, asked: t.asked, people: t.people });
    const forPassenger = t => ({ ...tripBase(t), ticket: t.id, code: t.code, share: t.share, seen: !!t.seen, tried: (t.declined || []).length, hail: !!t.only, offerEnds: t.offerEnds, name: t.name, favourite: !!t.favourite,
      driver: t.driverId ? { ...publicDriver(db.drivers.get(t.driverId)), phone: t.status === 'accepted' || t.status === 'started' ? db.drivers.get(t.driverId).phone : undefined } : null });
    const forDriver = t => { const near = t.status === 'accepted' || t.status === 'started'; return { ...tripBase(t), name: t.name, phone: near ? t.phone : undefined, seen: !!t.seen, hail: !!t.only, offerEnds: t.offerEnds }; };
    const forOfficer = t => ({ ...tripBase(t), name: t.name, phone: mask(t.phone), driverId: t.driverId, driver: t.driverId ? db.drivers.get(t.driverId).name : '', reg: t.vehicleId ? regShow(db.vehicles.get(t.vehicleId).reg) : '' });
    const mineComplaint = c => ({ ref: c.ref, key: c.id, cat: c.cat, text: c.text, at: c.at, status: c.status, level: c.level, tripRef: c.tripRef, reg: c.reg, history: c.history.map(h => ({ at: h.at, text: h.text, status: h.status })) });
    const complaintsOf = d => all('complaints').filter(c => c.driverId === d.id || (c.vehicleId && c.vehicleId === d.vehicleId));
    const repeat = d => complaintsOf(d).filter(c => c.cat === 'overcharge' && c.status !== 'dismissed' && now() - c.at < 30 * DAY).length;
    const rowDriver = d => { const v = vehOf(d), p = paperList(d), st = standOf(d.standId), cs = complaintsOf(d); const worst = p.reduce((a, b) => b.left < a.left ? b : a);
      return { id: d.id, vehicleId: v.id, name: d.name, photo: d.photo, phone: d.phone, status: statusOf(d), online: !!d.online, busy: busy(d.id), reg: regShow(v.reg), zone: v.zone, stand: st ? st.en : '', next: worst, complaints: cs.length, open: cs.filter(c => c.status === 'new' || c.status === 'review').length, trips: doneTrips(d.id).length, stars: rate(d.id).stars, since: d.since }; };
    const rowComplaint = c => { const d = c.driverId && db.drivers.get(c.driverId); return { ref: c.ref, cat: c.cat, level: c.level, status: c.status, at: c.at, text: c.text, reg: c.reg, tripRef: c.tripRef, driverId: c.driverId, driver: d ? d.name : '', officer: c.officerId ? db.users.get(c.officerId).name : '', place: c.place }; };

    /* ---------- matching ---------- */
    const okZone = (d, t) => vehOf(d).zone === 'district' || !(t.from.outside || t.to.outside);
    function candidates(t) {
      const pos = d => standOf(d.standId) || geo.stands[0];
      return all('drivers').filter(d => d.online && statusOf(d) === 'active' && !(t.declined || []).some(x => x.id === d.id) && (!t.only || t.only === d.id) && okZone(d, t) && !busy(d.id))
        .sort((a, b) => ((t.favourite === b.id) - (t.favourite === a.id)) || Math.round(km(pos(a), t.from) * 2) - Math.round(km(pos(b), t.from) * 2) || (a.lastRide || 0) - (b.lastRide || 0));
    }
    function offerNext(t) {
      const d = candidates({ ...t, status: 'x' })[0];
      if (!d) { return put('trips', { ...t, status: 'no_driver', offer: null, offerEnds: null }); }
      note(d.userId, 'New ride request: ' + t.from.en + ' to ' + t.to.en, 'drive', 'ride');
      return put('trips', { ...t, status: 'requested', offer: d.id, offerEnds: now() + 90000 });
    }
    const pass = (t, d, why) => { audit(null, why === 'timeout' ? 'Ride request not answered' : 'Ride request declined', t.ref, d.name + (why && why !== 'timeout' ? ': ' + why : '')); return offerNext({ ...t, declined: [...(t.declined || []), { id: d.id, at: now(), why }] }); };
    function tick() {
      let hit = false;
      for (const t of all('trips')) if (t.status === 'requested' && t.offerEnds < now()) { hit = true; run(() => pass(t, db.drivers.get(t.offer), 'timeout')); }
      const today = dayKey(now()), m = db.meta.get('alerts') || { id: 'alerts' };
      if (m.day !== today) { hit = true; run(() => { put('meta', { ...m, day: today });
        for (const d of all('drivers')) if (d.status === 'active') { for (const p of paperList(d)) if ([30, 15, 7, 3, 1, 0].includes(p.left) || p.left === -1) note(d.userId, p.left < 0 ? p.name + ' has expired. Renew it to take rides.' : p.name + ' expires in ' + p.left + ' days.', 'drive-account', 'alert'); if (d.online && statusOf(d) === 'expired') upd('drivers', d.id, { online: false }); } }); }
      if (hit) bump();
    }
    const release = d => { for (const t of all('trips')) { if (t.offer === d.id && t.status === 'requested') pass(t, d, 'driver unavailable'); else if (t.driverId === d.id && t.status === 'accepted') offerNext({ ...t, driverId: null, vehicleId: null, seen: null, declined: [...(t.declined || []), { id: d.id, at: now(), why: 'suspended' }] }); } };

    const spot = v => { if (typeof v === 'string') { const p = place(v); need(p, 'Choose a place from the list.'); return p; }
      need(v && isFinite(v.lat) && isFinite(v.lng), 'Choose a place from the list.'); const p = { id: null, en: 'My location', kn: 'ನನ್ನ ಸ್ಥಳ', lat: +v.lat, lng: +v.lng };
      const c = geo.places[0], far = km(c, p); need(far < 10, 'You seem to be outside Shivamogga. Choose a pickup place from the list.'); p.outside = far > 9; return p; };
    function route(a, b) { need(!(a.id && a.id === b.id), 'Pickup and drop are the same place.');
      const r = a.id && b.id && (geo.roads[a.id + '|' + b.id] || geo.roads[b.id + '|' + a.id]); return r ? { km: r, est: (geo.rough || []).some(x => x === a.id || x === b.id) } : { km: Math.max(0.3, Math.round(km(a, b) * 13.5) / 10), est: true }; }
    const quote = a => { const from = spot(a.from), to = spot(a.to), r = route(from, to); const maxKm = setting().maxKm; return { from, to, est: r.est, maxKm, tooFar: r.km > maxKm, outside: !!(from.outside || to.outside), fare: fareFor(r.km, now(), fare(), a) }; };

    const findAuto = a => { if (a.token) { const t = String(a.token).toLowerCase(); const d = all('drivers').find(x => x.token === t) || (v => v && db.drivers.get(v.driverId))(all('vehicles').find(x => x.token === t)); return d && d.status !== 'pending' && d.status !== 'rejected' ? d : null; }
      const k = regKey(a.reg), v = k && all('vehicles').find(x => x.reg === k); const d = v && db.drivers.get(v.driverId); return d && d.status !== 'pending' && d.status !== 'rejected' ? d : null; };
    const tripOf = a => { const t = db.trips.get(String(a.ticket || '')); need(t, 'Ticket not found.', 404); return t; };
    const img = (v, what) => { if (!v) return null; need(typeof v === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v), what + ' must be a photo.'); need(v.length < 15e5, what + ' is too large.'); return v; };
    const saveFile = (v, what, owner) => { v = img(v, what); return v ? put('files', { id: 'F' + hex(8), data: v, what, owner, at: now() }).id : null; };
    const newSession = u => { const tok = hex(24); put('sessions', { id: opt.digest(tok), userId: u.id, at: now() }); return tok; };
    const meOf = u => u && { id: u.id, name: u.name, phone: u.phone, role: u.role };
    const pwd = v => { v = String(v || ''); need(v.length >= 6 && v.length <= 100, 'Use a password with at least 6 characters.'); return opt.hash(v); };
    const freePhone = p => need(!all('users').some(u => u.phone === p), 'This mobile number already has an account. Log in instead.');
    const addUser = (a, role) => { const phone = phoneOf(a.phone); freePhone(phone); return put('users', { id: 'U' + pad(seq('user'), 5), role, name: must(a.name, 60, 'Name'), phone, pass: pwd(a.password), at: now() }); };
    const lastTripWith = (u, a) => { const ids = new Set((a.tickets || []).slice(0, 60).map(String)); return all('trips').filter(t => ids.has(t.id) || (u && t.userId === u.id)); };

    /* ---------- complaints and enforcement ---------- */
    function fileComplaint(a, u) {
      const t = a.ticket ? tripOf(a) : null, text = must(a.text, 1000, 'What happened');
      let cat = CATS[a.cat] ? a.cat : 'other'; const auto = cat === 'other' ? guess(text) : null; if (auto) cat = auto;
      let d = t && t.driverId ? db.drivers.get(t.driverId) : null; const reg = t && t.vehicleId ? db.vehicles.get(t.vehicleId).reg : regKey(a.reg);
      if (!d && reg) d = findAuto({ reg });
      const phone = a.phone ? phoneOf(a.phone) : t ? t.phone : u ? u.phone : ''; need(phone, 'Enter your mobile number so the police can reply.');
      const photo = saveFile(a.photo, 'Photo', 'complaint'), placeId = t ? t.from.id : a.place && place(a.place) ? a.place : null;
      const stand = geo.stands.find(s => s.place === placeId) || (d && standOf(d.standId));
      const officers = all('users').filter(x => x.role === 'officer' && !x.off), off = officers.find(o => stand && (o.stands || []).includes(stand.id)) || officers[0];
      const n = d ? repeat(d) + (cat === 'overcharge' ? 1 : 0) : 0, asked = a.asked ? Math.max(0, Math.min(1e5, Math.round(+a.asked) || 0)) : null;
      const c = put('complaints', { id: hex(10), ref: 'GRV-' + yr() + '-' + pad(seq('complaint'), 4), cat, auto: !!auto, level: n >= 3 ? 'red' : CATS[cat].level, text, asked, photo, tripId: t && t.id, tripRef: t && t.ref, driverId: d && d.id, vehicleId: d && d.vehicleId, reg: d ? regShow(vehOf(d).reg) : regShow(reg), name: str(a.name, 60, 'Name') || (t && t.name) || (u && u.name) || '', phone, userId: u ? u.id : t && t.userId, place: placeId ? place(placeId).en : t ? t.from.en : str(a.where, 100, 'Place'), at: now(), status: 'new', officerId: off && off.id,
        history: [{ at: now(), status: 'new', text: 'Complaint received' + (off ? ' and sent to ' + off.name : '') }] });
      if (off) note(off.id, 'New complaint ' + c.ref + ': ' + CATS[cat].en, 'police-issue-' + c.ref.toLowerCase(), c.level === 'red' ? 'alert' : 'info');
      if (u || t) audit(u, 'Complaint filed', c.ref, CATS[cat].en + (c.reg ? ', ' + c.reg : '')); else audit(null, 'Complaint filed', c.ref, CATS[cat].en + (c.reg ? ', ' + c.reg : ''));
      return c;
    }
    function enforce(u, d, a, src) {
      const act = a.action; need(['warning', 'fine', 'suspend'].includes(act), 'Choose an action.');
      const amount = act === 'fine' ? Math.round(+a.amount) : 0; if (act === 'fine') need(amount > 0 && amount <= 1e5, 'Enter the fine amount.');
      const x = put('violations', { id: 'VIO-' + yr() + '-' + pad(seq('violation'), 4), type: VIOL[a.type] ? a.type : 'conduct', driverId: d.id, vehicleId: d.vehicleId, action: act, amount, remarks: must(a.remarks, 1000, 'Remarks'), src, by: u.name, at: now() });
      if (act === 'suspend') { upd('drivers', d.id, { status: 'suspended', online: false, reason: x.remarks }); release(d); }
      note(d.userId, act === 'warning' ? 'Warning from Traffic Police: ' + x.remarks : act === 'fine' ? 'Fine of ₹' + amount + ' recorded: ' + x.remarks : 'Your registration is suspended: ' + x.remarks, 'drive-account', 'alert');
      audit(u, act === 'warning' ? 'Warning given' : act === 'fine' ? 'Fine recorded' : 'Driver suspended', d.name + ' (' + regShow(vehOf(d).reg) + ')', x.id + ': ' + x.remarks); return x;
    }
    const findC = ref => { const c = all('complaints').find(x => x.ref.toLowerCase() === String(ref).toLowerCase()); need(c, 'Complaint not found.', 404); return c; };
    const getD = id => { const d = db.drivers.get(String(id || '').toUpperCase()); need(d, 'Driver not found.', 404); return d; };

    /* ---------- reports ---------- */
    function report(a) {
      const days = [7, 14, 30, 90].includes(+a.days) ? +a.days : 14, since = Date.parse(dayKey(now() - (days - 1) * DAY) + 'T00:00:00+05:30');
      const ts = all('trips').filter(t => t.at >= since), done = ts.filter(t => t.status === 'completed'), cs = all('complaints').filter(c => c.at >= since);
      const by = (list, f) => { const m = {}; for (const x of list) { const k = f(x); if (k != null) m[k] = (m[k] || 0) + 1; } return m; };
      const daily = []; const dm = by(done, t => dayKey(t.at)); for (let i = 0; i < days; i++) { const k = dayKey(since + i * DAY + 3600e3); daily.push([k, dm[k] || 0]); }
      const hm = by(ts, t => ist(t.at).getUTCHours()), hours = Array.from({ length: 24 }, (_, h) => [h, hm[h] || 0]);
      const sorted = m => Object.entries(m).sort((x, y) => y[1] - x[1]);
      const total = done.reduce((s, t) => s + t.fare.total, 0);
      return { days, since, trips: ts.length, done: done.length, cancelled: ts.filter(t => t.status === 'cancelled').length, unserved: ts.filter(t => t.status === 'no_driver').length, total, avg: done.length ? Math.round(total / done.length) : 0, avgKm: done.length ? Math.round(done.reduce((s, t) => s + t.fare.km, 0) / done.length * 10) / 10 : 0, daily, hours,
        pickups: sorted(by(ts, t => t.from.en)).slice(0, 8), routes: sorted(by(done, t => t.from.en + ' to ' + t.to.en)).slice(0, 6), cats: sorted(by(cs, c => c.cat)).map(([k, n]) => [CATS[k].en, n]), complaints: cs.length, solved: cs.filter(c => c.status === 'resolved' || c.status === 'dismissed').length };
    }
    function rows(kind, days) {
      const since = now() - (+days || 14) * DAY, when = t => t ? ist(t).toISOString().slice(0, 16).replace('T', ' ') : '';
      if (kind === 'trips') return [['Ride', 'Booked', 'From', 'To', 'Km', 'Fare', 'Night', 'Payment', 'Status', 'Driver', 'Auto', 'Rating'], ...all('trips').filter(t => t.at >= since).sort((a, b) => b.at - a.at).map(forOfficer).map(t => [t.ref, when(t.at), t.from.en, t.to.en, t.fare.km, t.fare.total, t.fare.night ? 'Yes' : 'No', t.pay.how, t.status, t.driver, t.reg, t.rating || ''])];
      if (kind === 'drivers') return [['Driver ID', 'Name', 'Auto', 'Status', 'Stand', 'Rides', 'Earnings', 'Rating', 'Complaints', 'Next expiry', 'Expires on'], ...all('drivers').map(d => { const r = rowDriver(d); return [r.id, r.name, r.reg, r.status, r.stand, r.trips, doneTrips(d.id).reduce((s, t) => s + t.fare.total, 0), r.stars || '', r.complaints, r.next.name, r.next.till]; })];
      if (kind === 'fares') { const m = {}; for (const t of all('trips')) if (t.at >= since && t.status === 'completed') { const k = dayKey(t.at); (m[k] = m[k] || [0, 0, 0, 0]); m[k][0]++; m[k][1] += t.fare.total; m[k][2] += t.fare.km; m[k][3] += t.fare.nightAdd; } return [['Date', 'Rides', 'Total fare', 'Average fare', 'Total km', 'Night charges'], ...Object.keys(m).sort().reverse().map(k => [k, m[k][0], m[k][1], Math.round(m[k][1] / m[k][0]), Math.round(m[k][2] * 10) / 10, m[k][3]])]; }
      if (kind === 'complaints') return [['Complaint', 'Date', 'Type', 'Urgency', 'Status', 'Auto', 'Driver', 'Ride', 'Officer'], ...all('complaints').filter(c => c.at >= since).sort((a, b) => b.at - a.at).map(rowComplaint).map(c => [c.ref, when(c.at), CATS[c.cat].en, c.level, c.status, c.reg, c.driver, c.tripRef || '', c.officer])];
      if (kind === 'compliance') return [['Record', 'Date', 'Kind', 'Driver', 'Auto', 'Result', 'Officer', 'Remarks'], ...[...all('inspections').map(i => [i.id, i.at, 'Inspection', i, i.result === 'pass' ? 'Passed' : 'Problems found']), ...all('violations').map(v => [v.id, v.at, VIOL[v.type], v, v.action + (v.amount ? ' ₹' + v.amount : '')])].filter(x => x[1] >= since).sort((a, b) => b[1] - a[1]).map(([id, at, k, o, r]) => [id, when(at), k, o.driverId ? db.drivers.get(o.driverId).name : '', o.reg || (o.vehicleId ? regShow(db.vehicles.get(o.vehicleId).reg) : ''), r, o.by, o.remarks])];
      throw new Err('Unknown report.');
    }

    /* ---------- actions: [who may call, what it does] ---------- */
    const ANY = null, DRV = ['driver'], POL = ['officer', 'admin'], ADM = ['admin'];
    const A = {
      boot: [ANY, (a, u) => { const f = fare(), d = u && u.role === 'driver' && driverOfUser(u); return { me: meOf(u), driverStatus: d ? statusOf(d) : null, demo, places: geo.places, stands: geo.stands.map(s => { const near = all('drivers').filter(d => d.standId === s.id && d.online && statusOf(d) === 'active'); return { ...s, free: near.filter(d => !busy(d.id)).length, total: all('drivers').filter(d => d.standId === s.id && d.status === 'active').length }; }), fare: f, cats: CATS, viol: VIOL, docs: DOCS, helpline: setting().helpline, maxKm: setting().maxKm, approx: !geo.checked, unread: u ? all('notes').filter(n => n.userId === u.id && !n.read).length : 0 }; }],
      login: [ANY, a => { const phone = phoneOf(a.phone), f = fails.get(phone) || { n: 0, till: 0 }; need(!(f.n >= 5 && f.till > now()), 'Too many wrong tries. Wait 10 minutes and try again.', 429);
        const u = all('users').find(x => x.phone === phone); if (!u || u.off || !opt.verify(String(a.password || ''), u.pass)) { fails.set(phone, { n: f.till > now() ? f.n + 1 : 1, till: now() + 10 * MIN }); throw new Err('Wrong mobile number or password.', 401); }
        fails.delete(phone); audit(u, 'Logged in', u.name); return { token: newSession(u), me: meOf(u) }; }],
      demoLogin: [ANY, a => { need(demo, 'Demo accounts are turned off.', 403); need(['passenger', 'driver', 'officer', 'admin'].includes(a.role), 'Unknown role.'); let u;
        if (a.role === 'driver') { const live = all('trips').filter(t => LIVE.includes(t.status)).sort((x, y) => y.at - x.at)[0]; const id = live && (live.driverId || live.offer); if (id) u = db.users.get(db.drivers.get(id).userId); }
        u = u || all('users').find(x => x.role === a.role); return { token: newSession(u), me: meOf(u) }; }],
      demoStickers: [ANY, a => { need(demo, 'Only in demo mode.', 403); const t = tripOf(a); need(t.driverId, 'No auto yet.'); const other = all('drivers').find(d => d.id !== t.driverId && statusOf(d) === 'active'); return [{ right: true, token: vehOf(db.drivers.get(t.driverId)).token }, { right: false, token: vehOf(other).token }]; }],
      logout: [ANY, (a, u, sid) => { if (sid) del('sessions', sid); return {}; }],
      register: [ANY, a => { const u = addUser(a, 'passenger'); for (const t of lastTripWith(null, a)) if (!t.userId && t.phone === u.phone) upd('trips', t.id, { userId: u.id }); audit(u, 'Passenger registered', u.name); return { token: newSession(u), me: meOf(u) }; }],
      profile: [['passenger', 'driver', 'officer', 'admin'], (a, u) => { const ch = { name: must(a.name, 60, 'Name') }; if (a.password) { need(opt.verify(String(a.old || ''), u.pass), 'The current password is wrong.'); ch.pass = pwd(a.password); } if (u.role === 'driver') delete ch.name; const n = upd('users', u.id, ch); audit(u, 'Profile changed', u.name); return meOf(n); }],
      notes: [['passenger', 'driver', 'officer', 'admin'], (a, u) => { const l = all('notes').filter(n => n.userId === u.id).sort((x, y) => y.at - x.at).slice(0, 40); if (a.read) for (const n of l) if (!n.read) upd('notes', n.id, { read: true }); return l; }],

      quote: [ANY, a => quote(a)],
      book: [ANY, (a, u) => { const q = quote(a); need(!q.tooFar, 'This trip is too far for an auto. Choose a nearer place.'); const phone = a.phone ? phoneOf(a.phone) : u ? u.phone : phoneOf(''); need(!u || u.role === 'passenger', 'Log out of this account to book a ride as a passenger.');
        need(!all('trips').some(t => t.phone === phone && LIVE.includes(t.status)), 'This mobile number already has a ride in progress. Finish or cancel it first.', 409);
        let only = null; if (a.auto) { const d = findAuto({ token: a.auto }); need(d && statusOf(d) === 'active', 'This auto is not allowed to take rides.'); need(okZone(d, q), 'This auto has a permit only inside the city. Book another auto for this trip.'); need(d.online && !busy(d.id), 'This auto is not free right now. The driver must be online.'); only = d.id; }
        const pre = a.pay === 'prepaid'; const people = Math.min(3, Math.max(1, +a.people || 1));
        const t = { id: hex(12), share: hex(8), code: code4(), tries: 0, ref: 'SMG-' + yr() + '-' + pad(seq('trip'), 5), userId: u ? u.id : null, name: str(a.name, 60, 'Name') || (u ? u.name : 'Passenger'), phone, people, from: q.from, to: q.to, estimated: q.est, fare: q.fare, pay: { how: pre ? 'prepaid' : 'driver', state: pre ? 'paid' : 'due' }, at: now(), only, seen: only ? now() : null, declined: [], favourite: u && u.favourite || null };
        audit(u, 'Ride booked', t.ref, t.from.en + ' to ' + t.to.en + ', ₹' + t.fare.total); return forPassenger(offerNext(t)); }],
      trip: [ANY, a => { const t = tripOf(a); const c = all('complaints').filter(x => x.tripId === t.id).map(mineComplaint); return { ...forPassenger(t), complaints: c, now: now() }; }],
      shared: [ANY, a => { const t = all('trips').find(x => x.share === String(a.id)); need(t, 'Ride not found.', 404); const d = t.driverId && publicDriver(db.drivers.get(t.driverId)); return { ref: t.ref, from: t.from, to: t.to, status: t.status, startedAt: t.startedAt, endedAt: t.endedAt, driver: d && { name: d.name, photo: d.photo, reg: d.reg, status: d.status } }; }],
      retry: [ANY, a => { const t = tripOf(a); need(t.status === 'no_driver', 'This ride is not waiting.'); return forPassenger(offerNext({ ...t, declined: [], only: null, seen: null })); }],
      cancel: [ANY, (a, u) => { const t = tripOf(a); need(['requested', 'accepted', 'no_driver'].includes(t.status), 'This ride can no longer be cancelled.'); if (t.status === 'accepted') note(db.drivers.get(t.driverId).userId, 'Ride ' + t.ref + ' was cancelled by the passenger.', 'drive'); audit(u, 'Ride cancelled by passenger', t.ref); return forPassenger(put('trips', { ...t, status: 'cancelled', cancelledAt: now(), offer: null, cancelReason: 'passenger', pay: t.pay.how === 'prepaid' ? { ...t.pay, state: 'refunded' } : { ...t.pay, state: 'none' } })); }],
      trips: [ANY, (a, u) => lastTripWith(u && u.role === 'passenger' ? u : null, a).sort((x, y) => y.at - x.at).slice(0, 60).map(forPassenger)],
      verify: [ANY, (a, u) => { const d = findAuto(a); const t = a.ticket && db.trips.get(String(a.ticket)); if (!d) return { status: 'unknown', reg: regShow(regKey(a.reg)) }; const p = publicDriver(d); const out = { ...p, token: vehOf(d).token, free: !!d.online && !busy(d.id) };
        if (t && ['requested', 'accepted', 'no_driver'].includes(t.status)) out.match = t.status === 'accepted' ? t.driverId === d.id : null; if (u && POL.includes(u.role)) out.officer = true; return out; }],
      start: [ANY, (a, u) => { const t = tripOf(a), d = findAuto(a); need(t.status === 'accepted', 'This ride is not ready to start.'); need(d, 'This auto is not registered. Do not board.'); need(d.id === t.driverId, 'This is not your auto. Yours is ' + regShow(db.vehicles.get(t.vehicleId).reg) + '.', 409); need(statusOf(d) === 'active', 'This auto is not allowed to take rides. Do not board.'); audit(u, 'Ride started', t.ref, a.token ? 'QR scan' : 'Auto number'); return forPassenger(put('trips', { ...t, status: 'started', startedAt: now(), startBy: a.token ? 'qr' : 'number' })); }],
      rate: [ANY, a => { const t = tripOf(a); need(t.status === 'completed', 'Rate the ride after it ends.'); const n = Math.round(+a.stars); need(n >= 1 && n <= 5, 'Choose 1 to 5 stars.'); return forPassenger(put('trips', { ...t, rating: n, comment: str(a.comment, 300, 'Comment') })); }],
      paid: [ANY, a => { const t = tripOf(a); need(t.status === 'completed', 'The ride has not ended.'); const n = Math.round(+a.amount); need(n >= 0 && n <= 1e5, 'Enter the amount.'); return forPassenger(put('trips', { ...t, asked: n })); }],
      favourite: [['passenger'], (a, u) => { const t = tripOf(a); need(t.driverId, 'No driver yet.'); upd('users', u.id, { favourite: a.off ? null : t.driverId }); return { ok: 1 }; }],
      myFavourite: [['passenger'], (a, u) => u.favourite && db.drivers.get(u.favourite) ? publicDriver(db.drivers.get(u.favourite)) : null],
      complain: [ANY, (a, u) => mineComplaint(fileComplaint(a, u && u.role === 'passenger' ? u : null))],
      myComplaints: [ANY, (a, u) => { const k = new Set((a.keys || []).slice(0, 60).map(String)); return all('complaints').filter(c => k.has(c.id) || (u && c.userId === u.id)).sort((x, y) => y.at - x.at).map(mineComplaint); }],
      track: [ANY, a => { const c = all('complaints').find(x => x.ref === String(a.ref || '').trim().toUpperCase()); const f = fails.get('t' + a.ref) || { n: 0, till: 0 }; need(!(f.n >= 5 && f.till > now()), 'Too many tries. Wait 10 minutes.', 429); if (!c || c.phone.slice(-4) !== String(a.last4 || '')) { fails.set('t' + a.ref, { n: f.till > now() ? f.n + 1 : 1, till: now() + 10 * MIN }); throw new Err('No complaint found with this number and mobile.', 404); } return mineComplaint(c); }],

      registerDriver: [ANY, a => { const reg = regKey(a.reg); need(/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(reg), 'Enter the auto number like KA 14 A 1234.'); need(!all('vehicles').some(v => v.reg === reg && v.status !== 'rejected'), 'This auto is already registered.');
        const lic = regKey(a.licenceNo); need(lic.length >= 8 && lic.length <= 20, 'Check the driving licence number.'); need(!all('drivers').some(d => d.licenceNo === lic && d.status !== 'rejected'), 'This driving licence is already registered.');
        for (const k of ['licenceExpiry', 'permitExpiry', 'insuranceExpiry', 'fitnessExpiry', 'pucExpiry']) { need(isDate(a[k]), 'Enter the expiry date of every document.'); need(endOf(a[k]) > now(), 'A document has already expired. Renew it first.'); }
        need(a.photo, 'Add your photo.'); need(a.licencePhoto && a.rcPhoto, 'Add photos of your licence and RC.'); need(standOf(a.stand), 'Choose your auto stand.');
        const u = addUser(a, 'driver'), did = 'SMG-D-' + pad(seq('driver'), 4), vid = 'SMG-V-' + pad(seq('vehicle'), 4);
        put('vehicles', { id: vid, driverId: did, reg, type: must(a.type || 'Passenger auto', 40, 'Type'), fuel: str(a.fuel, 20, 'Fuel'), year: +a.year || null, owner: str(a.owner, 60, 'Owner') || u.name, permitNo: must(a.permitNo, 40, 'Permit number'), zone: 'city', permitExpiry: a.permitExpiry, insuranceExpiry: a.insuranceExpiry, fitnessExpiry: a.fitnessExpiry, pucExpiry: a.pucExpiry, token: hex(12), status: 'pending' });
        const docs = [['photo', 'Driver photo'], ['licencePhoto', 'Driving licence'], ['rcPhoto', 'RC'], ['permitPhoto', 'Permit'], ['insurancePhoto', 'Insurance']].map(([k, n]) => ({ name: n, file: saveFile(a[k], n, did) })).filter(x => x.file);
        put('drivers', { id: did, userId: u.id, vehicleId: vid, name: u.name, phone: u.phone, photo: img(a.photo, 'Photo'), address: str(a.address, 200, 'Address'), licenceNo: lic, licenceExpiry: a.licenceExpiry, badgeNo: str(a.badgeNo, 30, 'Badge number'), standId: a.stand, status: 'pending', online: false, token: hex(12), at: now(), docs });
        const ap = put('applications', { id: 'APP-' + pad(seq('app'), 4), kind: 'new', driverId: did, docs, status: 'pending', at: now() });
        for (const o of all('users')) if (o.role === 'officer') note(o.id, 'New driver to check: ' + u.name, 'police-app-' + ap.id.toLowerCase()); audit(u, 'Driver applied', did, u.name + ', ' + regShow(reg)); return { token: newSession(u), me: meOf(u), app: ap.id }; }],

      driver: [DRV, (a, u) => { const d = driverOfUser(u), v = vehOf(d), mine = all('trips').filter(t => t.driverId === d.id), cur = mine.find(t => t.status === 'accepted' || t.status === 'started'), off = all('trips').find(t => t.offer === d.id && t.status === 'requested'); const today = dayKey(now()), td = mine.filter(t => t.status === 'completed' && dayKey(t.endedAt) === today), wk = mine.filter(t => t.status === 'completed' && now() - t.endedAt < 7 * DAY); const sum = l => l.reduce((s, t) => s + t.fare.total, 0);
        return { id: d.id, name: d.name, photo: d.photo, status: statusOf(d), reason: d.reason, online: !!d.online, standId: d.standId, reg: regShow(v.reg), vehicleId: v.id, zone: v.zone, type: v.type, token: d.status === 'active' ? v.token : null, cardToken: d.status === 'active' ? d.token : null, papers: paperList(d), licenceNo: d.licenceNo, permitNo: v.permitNo, rating: rate(d.id), offer: off ? forDriver(off) : null, current: cur ? forDriver(cur) : null, today: { rides: td.length, money: sum(td) }, week: { rides: wk.length, money: sum(wk) }, renewals: all('applications').filter(x => x.driverId === d.id && x.kind !== 'new').sort((x, y) => y.at - x.at).slice(0, 5), warnings: all('violations').filter(x => x.driverId === d.id).sort((x, y) => y.at - x.at).slice(0, 5), now: now() }; }],
      online: [DRV, (a, u) => { const d = driverOfUser(u), s = statusOf(d); if (a.on) need(s === 'active', s === 'expired' ? 'A document has expired. Renew it before taking rides.' : s === 'pending' ? 'Your registration is still being checked.' : 'Your registration is not active.'); const st = a.stand ? standOf(a.stand) : null; const n = upd('drivers', d.id, { online: !!a.on, ...(st ? { standId: st.id } : {}) }); if (!a.on) { const t = all('trips').find(x => x.offer === d.id && x.status === 'requested'); if (t) pass(t, n, 'went offline'); } return { ok: 1 }; }],
      answer: [DRV, (a, u) => { const d = driverOfUser(u), t = all('trips').find(x => x.offer === d.id && x.status === 'requested' && x.ref === a.ref); need(t, 'This request is no longer available.', 409); need(statusOf(d) === 'active', 'Your registration is not active.');
        if (!a.yes) { pass(t, d, str(a.why, 60, 'Reason') || 'declined'); return { ok: 1 }; } audit(u, 'Ride accepted', t.ref, regShow(vehOf(d).reg)); if (t.userId) note(t.userId, d.name + ' is coming in ' + regShow(vehOf(d).reg), 'trip-' + t.id); return forDriver(put('trips', { ...t, status: 'accepted', offer: null, driverId: d.id, vehicleId: d.vehicleId, acceptedAt: now() })); }],
      startCode: [DRV, (a, u) => { const d = driverOfUser(u), t = all('trips').find(x => x.driverId === d.id && x.status === 'accepted' && x.ref === a.ref); need(t, 'No ride to start.'); need(t.tries < 5, 'Too many wrong codes. Ask the passenger to scan the QR.', 429); if (String(a.code) !== t.code) { put('trips', { ...t, tries: t.tries + 1 }); return { wrong: true }; } audit(u, 'Ride started', t.ref, 'Passenger code'); return forDriver(put('trips', { ...t, status: 'started', startedAt: now(), startBy: 'code' })); }],
      end: [DRV, (a, u) => { const d = driverOfUser(u), t = all('trips').find(x => x.driverId === d.id && x.status === 'started' && x.ref === a.ref); need(t, 'No ride to end.'); upd('drivers', d.id, { lastRide: now() }); if (t.userId) note(t.userId, 'Ride ' + t.ref + ' ended. Your receipt is ready.', 'trip-' + t.id); audit(u, 'Ride ended', t.ref, '₹' + t.fare.total); return forDriver(put('trips', { ...t, status: 'completed', endedAt: now(), pay: { ...t.pay, state: 'paid' } })); }],
      dropRide: [DRV, (a, u) => { const d = driverOfUser(u), t = all('trips').find(x => x.driverId === d.id && x.status === 'accepted' && x.ref === a.ref); need(t, 'This ride cannot be cancelled now.'); const why = must(a.why, 100, 'Reason'); pass({ ...t, driverId: null, vehicleId: null, acceptedAt: null, only: null, seen: null }, d, 'cancelled after accepting, ' + why); return { ok: 1 }; }],
      driverTrips: [DRV, (a, u) => { const d = driverOfUser(u); return all('trips').filter(t => t.driverId === d.id).sort((x, y) => y.at - x.at).slice(0, 60).map(forDriver); }],
      renew: [DRV, (a, u) => { const d = driverOfUser(u); need(['active', 'suspended'].includes(d.status), 'Your registration is not approved yet.'); const ch = {}; if (DOCS[a.doc]) { need(isDate(a.till) && endOf(a.till) > now(), 'Enter the new expiry date.'); ch[a.doc + 'Expiry'] = a.till; } else if (a.doc === 'stand') { need(standOf(a.stand), 'Choose a stand.'); ch.standId = a.stand; } else if (a.doc === 'zone') ch.zone = 'district'; else if (a.doc === 'phone') { ch.phone = phoneOf(a.phone); freePhone(ch.phone); } else throw new Err('Choose what to change.');
        need(!all('applications').some(x => x.driverId === d.id && x.status === 'pending' && x.what === a.doc), 'You already sent this. The police are checking it.', 409); const f = saveFile(a.photo, 'Document photo', d.id); if (DOCS[a.doc] || a.doc === 'zone') need(f, 'Add a photo of the new document.');
        const name = DOCS[a.doc] || { stand: 'Auto stand', zone: 'District permit', phone: 'Mobile number' }[a.doc]; const ap = put('applications', { id: 'APP-' + pad(seq('app'), 4), kind: DOCS[a.doc] ? 'renewal' : 'change', what: a.doc, name, driverId: d.id, change: ch, docs: f ? [{ name, file: f }] : [], status: 'pending', at: now() }); audit(u, 'Driver asked to update ' + name, d.id, d.name); for (const o of all('users')) if (o.role === 'officer') note(o.id, d.name + ' sent a new ' + name, 'police-app-' + ap.id.toLowerCase()); return { ok: 1 }; }],
      driverIssue: [DRV, (a, u) => { const d = driverOfUser(u), text = must(a.text, 1000, 'What happened'), t = a.ref && all('trips').find(x => x.ref === a.ref && x.driverId === d.id), off = all('users').find(o => o.role === 'officer' && !o.off && (o.stands || []).includes(d.standId)) || all('users').find(o => o.role === 'officer' && !o.off); const c = put('complaints', { id: hex(10), ref: 'GRV-' + yr() + '-' + pad(seq('complaint'), 4), cat: 'other', fromDriver: true, level: a.urgent ? 'red' : 'green', text, tripId: t && t.id, tripRef: t && t.ref, driverId: null, reportedBy: d.id, reg: '', name: d.name + ' (driver)', phone: d.phone, userId: u.id, place: standOf(d.standId).en, at: now(), status: 'new', officerId: off && off.id, history: [{ at: now(), status: 'new', text: 'Report received' }] }); if (off) note(off.id, 'Report from driver ' + d.name, 'police-issue-' + c.ref.toLowerCase()); audit(u, 'Driver report filed', c.ref); return mineComplaint(c); }],

      police: [POL, () => { const ds = all('drivers'), rowsD = ds.map(rowDriver), cs = all('complaints'), open = cs.filter(c => c.status === 'new' || c.status === 'review'), today = dayKey(now()), td = all('trips').filter(t => dayKey(t.at) === today), done = all('trips').filter(t => t.status === 'completed'); const ap = all('applications').filter(x => x.status === 'pending'); const lv = l => ({ red: l.filter(x => x === 'red').length, yellow: l.filter(x => x === 'yellow').length, green: l.filter(x => x === 'green').length }); const ex = rowsD.filter(r => (r.status === 'active' || r.status === 'expired') && r.next.left <= 30); const rp = ds.map(d => ({ d, n: repeat(d) })).filter(x => x.n >= 2 && x.d.status !== 'suspended'); const total = done.reduce((s, t) => s + t.fare.total, 0);
        const age = x => now() - x.at > 3 * DAY ? 'red' : now() - x.at > DAY ? 'yellow' : 'green';
        return { drivers: ds.filter(d => d.status !== 'pending' && d.status !== 'rejected').length, vehicles: all('vehicles').filter(v => v.status !== 'pending' && v.status !== 'rejected').length, active: rowsD.filter(r => r.status === 'active').length, online: rowsD.filter(r => r.online && r.status === 'active').length, free: rowsD.filter(r => r.online && !r.busy && r.status === 'active').length, suspended: rowsD.filter(r => r.status === 'suspended').length, expired: rowsD.filter(r => r.status === 'expired').length, bookings: all('trips').length, prepaid: all('trips').filter(t => t.pay.how === 'prepaid').length, today: td.length, doneToday: td.filter(t => t.status === 'completed').length, running: all('trips').filter(t => LIVE.includes(t.status)).length, completed: done.length, total, avg: done.length ? Math.round(total / done.length) : 0, openCount: open.length, solved: cs.length - open.length,
          review: { issues: lv(open.map(c => c.level)), approvals: lv(ap.map(age)), papers: { red: ex.filter(r => r.next.left < 0).length, yellow: ex.filter(r => r.next.left >= 0 && r.next.left <= 30).length, green: rowsD.filter(r => r.status === 'active' && r.next.left > 30).length }, repeat: { red: rp.filter(x => x.n >= 3).length, yellow: rp.filter(x => x.n === 2).length, green: 0 } },
          urgent: open.sort((x, y) => ['red', 'yellow', 'green'].indexOf(x.level) - ['red', 'yellow', 'green'].indexOf(y.level) || x.at - y.at).slice(0, 6).map(rowComplaint), repeat: rp.sort((x, y) => y.n - x.n).map(x => ({ id: x.d.id, name: x.d.name, reg: regShow(vehOf(x.d).reg), n: x.n })), stands: geo.stands.map(s => ({ name: s.en, online: rowsD.filter(r => r.stand === s.en && r.online && r.status === 'active').length, total: rowsD.filter(r => r.stand === s.en && r.status === 'active').length, rides: done.filter(t => t.from.id === s.place && now() - t.at < 7 * DAY).length })), live: all('trips').filter(t => LIVE.includes(t.status)).sort((x, y) => y.at - x.at).map(forOfficer) }; }],
      apps: [POL, () => all('applications').sort((x, y) => (y.status === 'pending') - (x.status === 'pending') || y.at - x.at).slice(0, 80).map(x => { const r = rowDriver(db.drivers.get(x.driverId)); return { id: x.id, kind: x.kind, name: x.name, status: x.status, at: x.at, driver: r.name, photo: r.photo, reg: r.reg, driverId: r.id }; })],
      app: [POL, a => { const x = db.applications.get(String(a.id).toUpperCase()); need(x, 'Application not found.', 404); const d = db.drivers.get(x.driverId), v = vehOf(d); return { ...x, driver: { ...rowDriver(d), licenceNo: d.licenceNo, badgeNo: d.badgeNo, address: d.address, papers: paperList(d) }, vehicle: { ...v, reg: regShow(v.reg), token: undefined } }; }],
      decide: [POL, (a, u) => { const x = db.applications.get(String(a.id).toUpperCase()); need(x && x.status === 'pending', 'This was already decided.', 409); const d = db.drivers.get(x.driverId), remarks = str(a.remarks, 500, 'Remarks'); if (!a.yes) need(remarks, 'Write the reason so the driver can fix it.'); else need(a.checked, 'Tick every check before approving.');
        put('applications', { ...x, status: a.yes ? 'approved' : 'rejected', remarks, by: u.name, decidedAt: now() }); if (x.kind === 'new') { upd('drivers', d.id, { status: a.yes ? 'active' : 'rejected', reason: remarks, since: now() }); upd('vehicles', d.vehicleId, { status: a.yes ? 'active' : 'rejected', ...(a.yes && a.zone === 'district' ? { zone: 'district' } : {}) }); } else if (a.yes) { const c = x.change; if (c.licenceExpiry || c.standId || c.phone) upd('drivers', d.id, c); else upd('vehicles', d.vehicleId, c); if (c.phone) { need(!all('users').some(z => z.phone === c.phone), 'That mobile number is now used by another account.'); upd('users', d.userId, { phone: c.phone }); } }
        note(d.userId, a.yes ? (x.kind === 'new' ? 'Approved. You can go online and take rides.' : x.name + ' was approved.') : (x.kind === 'new' ? 'Your registration' : x.name) + ' was not approved: ' + remarks, 'drive-account', a.yes ? 'good' : 'alert'); audit(u, a.yes ? 'Approved' : 'Rejected', x.id + ', ' + d.name, (x.kind === 'new' ? 'New registration' : x.name) + (remarks ? ': ' + remarks : '')); return { ok: 1 }; }],
      issues: [POL, a => all('complaints').filter(c => !a.open || c.status === 'new' || c.status === 'review').sort((x, y) => (['new', 'review'].includes(y.status)) - (['new', 'review'].includes(x.status)) || ['red', 'yellow', 'green'].indexOf(x.level) - ['red', 'yellow', 'green'].indexOf(y.level) || y.at - x.at).map(rowComplaint)],
      issue: [POL, a => { const c = findC(a.ref), d = c.driverId && db.drivers.get(c.driverId), t = c.tripId && db.trips.get(c.tripId); return { ...rowComplaint(c), auto: c.auto, asked: c.asked, name: c.name, phone: c.phone, photo: c.photo, history: c.history, fromDriver: c.fromDriver, trip: t ? forOfficer(t) : null, who: d ? rowDriver(d) : null, before: d ? complaintsOf(d).filter(x => x.id !== c.id).sort((x, y) => y.at - x.at).slice(0, 6).map(rowComplaint) : [], repeat: d ? repeat(d) : 0, violations: d ? all('violations').filter(v => v.driverId === d.id) : [] }; }],
      act: [POL, (a, u) => { const c = findC(a.ref), text = must(a.remarks, 1000, 'Remarks'); need(c.status === 'new' || c.status === 'review', 'This complaint is closed.', 409); need(['review', 'warning', 'fine', 'suspend', 'resolved', 'dismissed'].includes(a.action), 'Choose an action.'); let done = 'review', line = 'An officer is checking this: ' + text;
        if (['warning', 'fine', 'suspend'].includes(a.action)) { const d = c.driverId && db.drivers.get(c.driverId); need(d, 'No driver is linked to this complaint.'); enforce(u, d, { ...a, type: { overcharge: 'overcharge', refusal: 'refusal', dangerous: 'driving', mismatch: 'unauthorised' }[c.cat] || 'conduct' }, c.ref); done = 'resolved'; line = { warning: 'The driver was warned. ', fine: 'A fine was recorded against the driver. ', suspend: 'The driver was suspended. ' }[a.action] + text; } else if (a.action === 'resolved') { done = 'resolved'; line = 'Solved. ' + text; } else if (a.action === 'dismissed') { done = 'dismissed'; line = 'Closed without action. ' + text; }
        const level = ['red', 'yellow', 'green'].includes(a.level) ? a.level : c.level; put('complaints', { ...c, status: done, level, officerId: u.role === 'officer' ? u.id : c.officerId, history: [...c.history, { at: now(), status: done, text: line, by: u.name }] }); if (c.userId) note(c.userId, 'Complaint ' + c.ref + ': ' + line, 'complaints'); audit(u, 'Complaint ' + (done === 'review' ? 'reviewed' : done), c.ref, a.action + ': ' + text); return { ok: 1 }; }],
      drivers: [POL, a => { const q = String(a.q || '').toLowerCase().trim(), k = regKey(q); return all('drivers').filter(d => d.status !== 'rejected' && d.status !== 'pending').map(rowDriver).filter(r => (!a.status || (a.status === 'soon' ? r.status === 'active' && r.next.left <= 30 : r.status === a.status)) && (!q || r.name.toLowerCase().includes(q) || (k && regKey(r.reg).includes(k)) || r.id.toLowerCase().includes(q) || r.phone.includes(q))).sort((x, y) => x.next.left - y.next.left); }],
      record: [POL, (a, u) => { const d = a.token || a.reg ? findAuto(a) : getD(a.id); if (!d) return { unknown: true, reg: regShow(regKey(a.reg)) }; const v = vehOf(d); return { ...rowDriver(d), reason: d.reason, address: d.address, licenceNo: d.licenceNo, badgeNo: d.badgeNo, papers: paperList(d), docs: d.docs || [], vehicle: { id: v.id, type: v.type, fuel: v.fuel, year: v.year, owner: v.owner, permitNo: v.permitNo, zone: v.zone, status: v.status, token: v.token }, cardToken: d.token, repeat: repeat(d), rating: rate(d.id), earnings: doneTrips(d.id).reduce((s, t) => s + t.fare.total, 0), complaintList: complaintsOf(d).sort((x, y) => y.at - x.at).map(rowComplaint), violations: all('violations').filter(x => x.driverId === d.id).sort((x, y) => y.at - x.at), inspections: all('inspections').filter(x => x.driverId === d.id).sort((x, y) => y.at - x.at), rides: all('trips').filter(t => t.driverId === d.id).sort((x, y) => y.at - x.at).slice(0, 10).map(forOfficer) }; }],
      setStatus: [POL, (a, u) => { const d = getD(a.id); if (a.to === 'suspended') { need(d.status === 'active', 'This driver is not active.'); enforce(u, d, { action: 'suspend', type: a.type || 'conduct', remarks: a.remarks }, 'Officer'); } else { need(d.status === 'suspended', 'This driver is not suspended.'); const r = must(a.remarks, 500, 'Remarks'); upd('drivers', d.id, { status: 'active', reason: '' }); note(d.userId, 'Your registration is active again.', 'drive-account', 'good'); audit(u, 'Suspension ended', d.name, r); } return { ok: 1 }; }],
      permit: [POL, (a, u) => { const d = getD(a.id); need(isDate(a.till), 'Enter the permit expiry date.'); need(['city', 'district'].includes(a.zone), 'Choose the permit area.'); const v = vehOf(d); upd('vehicles', v.id, { permitExpiry: a.till, zone: a.zone, permitNo: must(a.no, 40, 'Permit number') }); audit(u, 'Permit changed', regShow(v.reg), v.permitExpiry + ' to ' + a.till + ', ' + v.zone + ' to ' + a.zone); note(d.userId, 'Your permit was updated. Valid till ' + a.till + '.', 'drive-account'); return { ok: 1 }; }],
      newQr: [POL, (a, u) => { const d = getD(a.id); upd('vehicles', d.vehicleId, { token: hex(12) }); upd('drivers', d.id, { token: hex(12) }); audit(u, 'New QR codes made', d.name, 'Old codes stopped working'); note(d.userId, 'New QR codes were made. Replace your old sticker.', 'drive-account', 'alert'); return { ok: 1 }; }],
      inspect: [POL, (a, u) => { const d = a.id ? getD(a.id) : null, reg = d ? regShow(vehOf(d).reg) : regShow(regKey(a.reg)); need(reg, 'Enter the auto number.'); const checks = {}; for (const k of ['photo', 'number', 'papers', 'meter', 'card', 'condition']) checks[k] = !!(a.checks || {})[k]; const pass = !!d && Object.values(checks).every(Boolean); const i = put('inspections', { id: 'INS-' + yr() + '-' + pad(seq('inspection'), 4), driverId: d && d.id, vehicleId: d && d.vehicleId, reg, checks, result: pass ? 'pass' : 'fail', remarks: pass ? str(a.remarks, 500, 'Remarks') : must(a.remarks, 500, 'Remarks'), place: str(a.place, 100, 'Place'), by: u.name, at: now() }); audit(u, 'Inspection ' + (pass ? 'passed' : 'found problems'), reg, i.id); if (d && !pass && a.action && a.action !== 'none') enforce(u, d, a, i.id); else if (d) note(d.userId, 'Inspection ' + i.id + (pass ? ' passed.' : ' found problems: ' + i.remarks), 'drive-account', pass ? 'good' : 'alert'); return i; }],
      records: [POL, () => ({ inspections: all('inspections').sort((x, y) => y.at - x.at).slice(0, 60).map(i => ({ ...i, driver: i.driverId ? db.drivers.get(i.driverId).name : 'Not registered' })), violations: all('violations').sort((x, y) => y.at - x.at).slice(0, 60).map(v => ({ ...v, driver: db.drivers.get(v.driverId).name, reg: regShow(db.vehicles.get(v.vehicleId).reg) })) })],
      report: [POL, a => report(a)],
      rows: [POL, (a, u) => { audit(u, 'Report taken out', a.kind); return rows(a.kind, a.days); }],
      file: [['officer', 'admin', 'driver'], (a, u) => { const f = db.files.get(String(a.id)); need(f, 'File not found.', 404); if (u.role === 'driver') need(driverOfUser(u).id === f.owner, 'Not allowed.', 403); return { data: f.data, what: f.what }; }],

      fares: [ADM, () => ({ list: all('fares').sort((x, y) => y.from - x.from), helpline: setting().helpline, maxKm: setting().maxKm })],
      setFare: [ADM, (a, u) => { const n = (k, lo, hi, what) => { const v = +a[k]; need(a[k] !== '' && a[k] != null && isFinite(v) && v >= lo && v <= hi, 'Check ' + what + '.'); return v; }; const tm = v => { need(/^([01]\d|2[0-3]):[0-5]\d$/.test(v), 'Check the night times.'); return v; }; const old = fare(); const f = put('fares', { id: 'FARE-' + pad(seq('fare'), 3), minFare: n('minFare', 1, 1000, 'the minimum fare'), minKm: n('minKm', 0.1, 20, 'the minimum distance'), perKm: n('perKm', 1, 500, 'the rate per km'), nightTimes: n('nightTimes', 1, 3, 'the night rate'), nightFrom: tm(a.nightFrom), nightTo: tm(a.nightTo), luggage: n('luggage', 0, 500, 'the luggage charge'), note: must(a.note, 200, 'Reason or order number'), from: now(), by: u.name }); audit(u, 'Fare changed', f.id, '₹' + old.minFare + ' + ₹' + old.perKm + '/km to ₹' + f.minFare + ' + ₹' + f.perKm + '/km. ' + f.note); return f; }],
      setMaxKm: [ADM, (a, u) => { const v = Math.round(+a.maxKm * 10) / 10, old = setting().maxKm; need(v >= 1 && v <= 50, 'Check the longest trip.'); put('settings', { ...setting(), maxKm: v }); audit(u, 'Longest trip changed', v + ' km', old + ' km to ' + v + ' km'); return { ok: 1 }; }],
      setHelpline: [ADM, (a, u) => { const v = String(a.helpline || '').replace(/[^\d+]/g, ''); need(v.length >= 3 && v.length <= 14, 'Check the helpline number.'); put('settings', { ...setting(), helpline: v }); audit(u, 'Helpline changed', v); return { ok: 1 }; }],
      users: [ADM, () => all('users').map(u => ({ ...meOf(u), off: !!u.off, stands: u.stands, at: u.at })).sort((x, y) => ['admin', 'officer', 'driver', 'passenger'].indexOf(x.role) - ['admin', 'officer', 'driver', 'passenger'].indexOf(y.role))],
      addOfficer: [ADM, (a, u) => { const role = a.role === 'admin' ? 'admin' : 'officer', n = addUser(a, role); if (standOf(a.stand)) upd('users', n.id, { stands: [a.stand] }); audit(u, 'Account created', n.name, role); return { ok: 1 }; }],
      userOff: [ADM, (a, u) => { const x = db.users.get(a.id); need(x, 'User not found.', 404); need(x.id !== u.id, 'You cannot turn off your own account.'); upd('users', x.id, { off: !!a.off }); if (a.off) { for (const s of all('sessions')) if (s.userId === x.id) del('sessions', s.id); if (x.role === 'driver') { const d = driverOfUser(x); if (d) { upd('drivers', d.id, { online: false }); release(d); } } } audit(u, a.off ? 'Account turned off' : 'Account turned on', x.name, x.role); return { ok: 1 }; }],
      audit: [ADM, a => { const q = String(a.q || '').toLowerCase(); return all('audit').filter(x => !q || (x.by + x.action + x.target + x.detail).toLowerCase().includes(q)).reverse().slice(0, 150); }],
      reset: [ADM, () => { need(demo, 'Only in demo mode.', 403); fill(); return { ok: 1 }; }],
    };

    const watchers = new Set(); const bump = () => { rev++; for (const w of watchers) w(rev); };
    function run(fn) { undo = []; store.begin(); try { const r = fn(); store.commit(); undo = null; return r; } catch (e) { const u = undo; undo = null; store.rollback(); for (const [c, id, old] of u.reverse()) old ? db[c].set(id, old) : db[c].delete(id); throw e; } }
    const READ = new Set(['boot', 'demoStickers', 'verify', 'quote', 'trip', 'shared', 'trips', 'myFavourite', 'myComplaints', 'track', 'driver', 'driverTrips', 'police', 'apps', 'app', 'issues', 'issue', 'drivers', 'record', 'records', 'report', 'file', 'fares', 'users', 'audit']);
    function call(name, args, token) {
      const act = Object.prototype.hasOwnProperty.call(A, name) && A[name]; need(act, 'Unknown request.', 404); args = args && typeof args === 'object' ? args : {};
      const sid = token ? opt.digest(String(token)) : null, s = sid && db.sessions.get(sid), u = s && now() - s.at < 14 * DAY ? db.users.get(s.userId) : null;
      if (act[0]) { need(u && !u.off, 'Log in first.', 401); need(act[0].includes(u.role), 'You are not allowed to do this.', 403); }
      if (READ.has(name)) return act[1](args, u, sid);
      const r = run(() => act[1](args, u, sid)); if (name !== 'notes' || args.read) bump(); return r;
    }
    function fill() { for (const c of COLLS) for (const id of [...db[c].keys()]) if (c !== 'sessions') del(c, id); const d = opt.seed({ now: now(), geo, hash: opt.hash, fareFor, hex, km, CATS }); for (const c of Object.keys(d)) for (const o of d[c]) put(c, o); }
    loadAll(); if (!db.users.size) run(fill);
    return { call, tick, watch: f => { watchers.add(f); return () => watchers.delete(f); }, get rev() { return rev; }, reload: () => { loadAll(); bump(); }, _db: db };
  }
  const api = { createCore, fareFor, Err, COLLS, DOCS, CATS, guess, km };
  if (typeof module === 'object' && module.exports) module.exports = api; else g.CORE = api;
})(typeof self !== 'undefined' ? self : this);
