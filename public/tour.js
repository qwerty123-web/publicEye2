/* Guided demos: one for each role, played step by step with a caption, on the real screens.
   Each step says what is shown, highlights it, and taps the buttons a person would tap. Pause, skip or close any time. */
'use strict';
const TOUR = { on: false, role: null, i: 0, playing: true, busy: false, steps: [], timer: null, run: 0 };
const ROLE_NAME = { passenger: 'Passenger', driver: 'Auto driver', officer: 'Traffic Police' };
const tourName = r => ROLE_NAME[r] || ({ share: 'Stops and Share auto', hire: 'Schedule an auto' }[r] || 'Phone booking');
const tw = ms => new Promise(ok => setTimeout(ok, ms));
const tq = s => document.querySelector(s);
const h1Is = re => () => re.test((tq('main h1') || {}).textContent || '');
async function waitFor(test, ms = 15000) { const t0 = Date.now(); while (Date.now() - t0 < ms && TOUR.on) { const v = typeof test === 'string' ? tq(test) : test(); if (v) return v; await tw(200); } return null; }
/* The highlight is remembered by selector, so it comes back when a live screen redraws itself. */
const selOf = el => { if (!el || !el.classList) return null; if (el.id) return '#' + el.id; const c = [...el.classList].filter(x => x !== 'tour-hi'); return c.length ? el.tagName.toLowerCase() + '.' + c.join('.') : null; };
function mark(target) { document.querySelectorAll('.tour-hi').forEach(e => e.classList.remove('tour-hi')); const el = typeof target === 'string' ? tq(target) : target; TOUR.hiSel = typeof target === 'string' ? target : selOf(el); if (el && el.classList) { el.classList.add('tour-hi'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } return el; }
setInterval(() => { if (!TOUR.on || !TOUR.hiSel || tq('.tour-hi')) return; try { const el = tq(TOUR.hiSel); if (el) el.classList.add('tour-hi'); } catch { } }, 600);
async function tap(sel, pause = 800) { const el = await waitFor(sel, 9000); if (!el || !TOUR.on) return null; mark(el); await tw(pause); if (TOUR.on) el.click(); return el; }
async function goto(hash) { if (location.hash !== '#' + hash) location.hash = hash; await tw(1300); }
async function demoAs(role) { const r = await api('demoLogin', { role }); setToken(r.token); B = await api('boot'); }

/* Start each demo from a clean state, so it always runs the same way. */
async function freshPassenger() { const l = await api('trips', { tickets: tickets() }).catch(() => []);
  for (const t of l) { if (t.status === 'started') await api('demoStep', { ticket: t.ticket, step: 'end' }).catch(() => { }); else if (['requested', 'accepted', 'far_ask', 'no_driver', 'pooling'].includes(t.status)) await api('cancel', { ticket: t.ticket }).catch(() => { }); }
  S.home = { from: 'bus-stand', to: '', pay: 'prepaid' }; S.reviewed = {}; }
async function freshDriver() { for (let n = 0; n < 8; n++) { const d = await api('driver'); if (d.current) { if (d.current.status === 'accepted') await api('demoGo', { ref: d.current.ref }); await api('end', { ref: d.current.ref, method: 'cash' }); continue; }
    if (d.offer) { await api('answer', { ref: d.offer.ref, yes: false }); continue; } if (d.lastDone) { await api('rateRider', { ref: d.lastDone.ref, stars: 5 }); continue; } if (!d.online && d.status === 'active') await api('online', { on: true }); break; }
  S.navDone = null; }

const TOURS = {
  passenger: () => [
    { title: 'Sign in as a passenger', text: 'Ananya wants an auto. Passengers can also book without an account.', run: async () => { await demoAs('passenger'); await freshPassenger(); await goto('home'); await show(true); await tw(900); mark('.where'); } },
    { title: 'Where are you going?', text: 'Search any place in Shivamogga, use your current location, or pick a saved, recent or popular place.', run: async () => { mark('.where'); await tw(1600); mark('.places'); } },
    { title: 'Choose the drop', text: 'Ananya taps JNN College of Engineering.', run: async () => { await tap('.place-row[data-arg=jnnce]'); mark(await waitFor('.ride-opt')); } },
    { title: 'A fixed fare, before booking', text: 'Base fare for the first km, then a charge per km, and 1.5 times at night. Every part is shown.', run: async () => { mark('.ride-opt'); }, hold: 5500 },
    { title: 'Choose how to pay', text: 'Tap Pay: card, UPI, cash or pay later.', run: async () => { await tap('.pay-btn'); mark(await waitFor('.ps-box')); await tw(1800); await tap('.ps-opt[data-k=cash]'); mark('.pay-btn'); } },
    { title: 'Book Auto', text: 'One tap. Ride updates go to the number on file, which can be changed.', run: async () => { await tap('.book-btn'); mark(await waitFor('.radar', 9000)); }, hold: 1200 },
    { title: 'Finding the nearest verified auto', text: 'Only drivers approved by the Traffic Police, with valid papers and within 5 km, are asked.', run: async () => { mark('.radar'); await waitFor(h1Is(/arrived/i), 15000); mark('.drv-row'); } },
    { title: 'The driver has arrived', text: 'The map, then the driver: photo, name, rating and rides, with call and message.', run: async () => { mark('.drv-row'); } },
    { title: 'Scan the QR on the auto', text: 'One scan checks that it is the right auto and that the driver is verified.', run: async () => { await tap('.qr-otp a[href="#scan"]'); const a = await waitFor(() => [...document.querySelectorAll('a[href^="#v-"]')].find(x => /My auto/.test(x.textContent))); if (a) { mark(a.closest('.band') || a); await tw(1400); mark(a); await tw(700); a.click(); } mark(await waitFor('.big-status')); } },
    { title: 'Every detail of the driver and the auto', text: 'Verified status, photo, auto number, permit area and validity, auto type, driver ID, and every document with its expiry.', run: async () => { mark('.verify-card'); await tw(2600); mark(tq('.verify-card .list') || '.verify-card'); }, hold: 5500 },
    { title: 'Start the ride', text: 'Full screen: you follow behind the auto along the real roads.', run: async () => { await tap('[data-do=startRide]'); mark(await waitFor('.pov-hud', 9000)); await waitFor(h1Is(/completed/i), 26000); }, hold: 1200 },
    { title: 'Journey completed', text: 'A digital receipt, and a quick check that only the fixed fare was paid.', run: async () => { mark(tq('details.card') || 'main h1'); await tw(1800); await tap('[data-do=paidOk]'); } },
    { title: 'Check the meter', text: 'Type what the meter showed. More than ₹10 too high, and a complaint with the proof goes to the police.', run: async () => { const c = await waitFor('.meter-card', 6000); if (c) { c.open = true; mark('.meter-card'); } } },
    { title: 'Rate and review', text: 'Stars and a short review help other passengers and the police.', run: async () => { const st = await waitFor(() => document.querySelectorAll('[data-do=rate]')[4]); if (st) { mark(st.closest('.band') || st); await tw(900); st.click(); }
      const f = await waitFor('#rv', 6000); if (f) { mark(f.closest('form')); f.value = 'Polite driver, clean auto, fixed fare.'; await tw(1400); f.closest('form').querySelector('button.btn').click(); } } },
    { title: 'Save as a favourite', text: 'Save the ride to book again in one tap, and the driver to be asked first next time.', run: async () => { await tap('[data-do=saveRide]'); await tw(700); await tap('[data-do=saveDriver]'); } },
    { title: 'Report a problem', text: 'Overcharging, refusal, unsafe driving: linked to this ride and driver, and sent to the officer of that stand.', run: async () => { await tap('a[href^="#report-"]'); mark(await waitFor('.tiles')); }, hold: 5000 },
    { title: 'Rides and receipts', text: 'Every ride with its receipt, any time.', run: async () => { await goto('rides'); mark('main .list'); } },
  ],
  driver: () => [
    { title: 'Sign in as an auto driver', text: 'Manjunath K, verified by the Traffic Police, at City Bus Stand.', run: async () => { await demoAs('driver'); await freshDriver(); await goto('drive'); await show(true); mark(await waitFor('main .stats')); } },
    { title: 'On duty', text: 'One switch to start or stop getting rides.', run: async () => { mark('.hdr-duty'); } },
    { title: 'Live location', text: 'One switch. The passenger, family with the shared link and the police see the auto move. It stops when the driver goes offline.', run: async () => { mark(await waitFor('#gps-card', 6000) || 'main .stats'); } },
    { title: 'A ride request arrives', text: 'Pickup, drop, distance and the fixed fare. Requests come only from within 5 km.', run: async () => { await api('demoRequest', { tour: 1 }).catch(() => { }); await show(true); mark(await waitFor('.offer', 10000)); } },
    { title: 'Accept or reject', text: 'Accept within 90 seconds, or the request goes to the next driver.', run: async () => { await tap('[data-do=answer][data-arg$=yes]'); mark(await waitFor('.nav-card')); } },
    { title: 'Pick up the passenger', text: 'Who to pick up, where, and the route on the map.', run: async () => { mark('.nav-banner'); } },
    { title: 'Directions to the drop', text: 'Full screen, following the auto, with turn-by-turn directions.', run: async () => { await tap('[data-do=drvStart]'); mark(await waitFor('.pov-hud', 9000)); await waitFor(() => /arrived at/i.test((tq('.nav-banner') || {}).textContent || ''), 26000); mark('.nav-foot'); }, hold: 1200 },
    { title: 'Collect the payment', text: 'Cash or UPI for the fixed fare, or already paid in the app.', run: async () => { mark('.nav-foot'); await tw(1800); await tap('[data-do=drvEnd][data-arg$=cash], [data-do=drvEnd]'); mark(await waitFor(() => (tq('[data-do=rateRider]') || {}).closest && tq('[data-do=rateRider]').closest('section'))); } },
    { title: 'Rate the passenger', text: 'Or report a problem with the ride to the Traffic Police.', run: async () => { const st = document.querySelectorAll('[data-do=rateRider]')[4]; if (st) { await tw(900); st.click(); } } },
    { title: 'My QR code', text: 'Passengers and the police scan this to check the driver and the auto.', run: async () => { await goto('drive-qr'); mark(await waitFor('.sticker')); } },
    { title: 'Rides and earnings', text: 'Every ride with its fare record.', run: async () => { await goto('drive-rides'); mark(await waitFor('main .list') || 'main .page'); } },
    { title: 'Driver score', text: 'From ratings, complaints, refusals and inspections. Between autos at the same distance, the better score is asked first.', run: async () => { await goto('drive-account'); mark(await waitFor('.score-card')); } },
    { title: 'Driver ranking', text: 'The best rated drivers of the last 30 days, the driver\'s own place, and what it takes to go one up. The top three get a mark that passengers see.', run: async () => { await goto('drive-board'); mark(await waitFor('.lb-me')); await tw(2200); mark('main .list'); }, hold: 5000 },
    { title: 'Papers and reminders', text: 'Licence, permit, insurance, fitness and pollution, with a reminder before each one expires.', run: async () => { await goto('drive-account'); await tw(300); mark(tq('main section:not(.card) .list') ? 'main section:not(.card) .list' : 'main .card'); } },
  ],
  officer: () => [
    { title: 'Sign in as Traffic Police', text: 'Officer Kavitha, in charge of three auto stands.', run: async () => { await demoAs('officer'); await goto('police'); await show(true); mark(await waitFor('.kgrid')); } },
    { title: 'Everything at a glance', text: 'Autos on the road, open complaints, bookings today, verified drivers. The dot shows the state: red, amber or green.', run: async () => { mark('.kgrid'); } },
    { title: 'Urgent complaints first', text: 'Unsafe driving, harassment and overcharging rise to the top.', run: async () => { mark(await waitFor('#dash-urgent', 3000) || '.kgrid'); } },
    { title: 'Live transport', text: 'Every auto on the road and the passenger it carries, moving on the map. A red dot means the driver has an open complaint.', run: async () => { mark('#dash-live'); }, hold: 6000 },
    { title: 'Open a complaint', text: 'The ride, the driver and the extra amount asked are already filled in.', run: async () => { await tap('#dash-urgent .pc, .dash .pgrid .pc'); mark(await waitFor('main .card')); }, hold: 5000 },
    { title: 'Take action', text: 'Warn, fine or suspend, with remarks. The passenger is told what was done.', run: async () => { const f = await waitFor('form[data-do=actIssue]', 6000); if (!f) return; mark(f); const w = f.querySelector('input[name=action][value=warning]'); if (w) w.click();
      const ta = f.querySelector('textarea[name=remarks]'); if (ta) ta.value = 'Warned at the stand. Charge only the fixed fare.'; await tw(2000); const b = f.querySelector('button.btn'); if (b) b.click(); await tw(1200); } },
    { title: 'Inspect an auto by its QR', text: 'Scan the QR on any auto: Authorised or not, the permit, and every document with its expiry.', run: async () => { const g = await api('demoGuide'); await goto('police-inspect-' + g.driver.id.toLowerCase()); mark(await waitFor('.big-status')); }, hold: 5500 },
    { title: 'An auto with expired papers', text: 'Shown as not allowed. A warning, fine or suspension can be recorded right here.', run: async () => { const g = await api('demoGuide'); if (g.expired) await goto('police-inspect-' + g.expired.id.toLowerCase()); mark(await waitFor('.big-status.red') || '.big-status'); }, hold: 5500 },
    { title: 'Approve new drivers', text: 'Check documents and photos, then approve or ask for a fix. The oldest waiting come first.', run: async () => { await goto('police-apps'); mark(await waitFor('main .pgrid')); } },
    { title: 'Driver records and history', text: 'Papers, complaints, violations, inspections and every action on the driver.', run: async () => { const g = await api('demoGuide'); await goto('police-driver-' + g.driver.id.toLowerCase()); mark(await waitFor('main .card')); } },
    { title: 'Search anything', text: 'Auto number, driver name, phone, ride number or complaint number.', run: async () => { await goto('police-search'); const i = await waitFor('#psq'); if (i) { i.value = 'KA 14 ZZ 01'; i.dispatchEvent(new Event('input', { bubbles: true })); await tw(1400); mark('#pres'); } } },
    { title: 'Complaint hotspots', text: 'Where and when overcharging and refusals happen, so officers know where to stand and at what time.', run: async () => { await goto('police-hotspots'); mark(await waitFor('.hs-top')); }, hold: 5000 },
    { title: 'Driver scorecard', text: 'The ten lowest scores first. An officer decides what to do.', run: async () => { await goto('police-scores'); mark(await waitFor('.sc-list')); } },
    { title: 'Reports', text: 'Rides, fares and complaints by day, hour, stand and type, with downloads for Excel.', run: async () => { await goto('police-reports'); mark(await waitFor('main .stats') || 'main .page'); } },
  ],
  hire: () => [
    { title: 'Schedule an auto', text: 'For school runs, hospital visits or a day of work: one verified driver at fixed times.', run: async () => { await demoAs('passenger'); await freshPassenger(); for (const x of await api('hires')) if (['open', 'booked'].includes(x.status)) { if (x.visits.some(v => v.status === 'started')) await api('hireDemo', { id: x.id, step: 'end' }).catch(() => { }); await api('hireCancel', { id: x.id }).catch(() => { }); } S.hire = null; await goto('home'); await show(true); await tap('a[href="#hire"]'); mark(await waitFor('.hp')); } },
    { title: 'An hour, a day, a week or a month', text: 'Here: one month, Monday to Saturday, two hours each morning.', run: async () => { await tap('.hp [data-arg=month]'); await waitFor('#hdays'); mark(tq('#hdays').closest('label')); } },
    { title: 'The price is fixed first', text: 'Hours, days and the lower rate for a longer booking. Days that do not happen are not charged.', run: async () => { mark(await waitFor('.ride-opt')); }, hold: 5000 },
    { title: 'Book it', text: 'Verified drivers who are free at all these times are asked.', run: async () => { await tap('.book-btn'); mark(await waitFor('main .band', 9000)); TOUR.hire = location.hash.slice(6); } },
    { title: 'On the driver\'s phone', text: 'Manjunath sees the hours, the days and the full amount before he says yes.', run: async () => { await demoAs('driver'); await goto('drive-work'); await show(true); await tw(400); const b = tq('[data-do=hireAnswer][data-arg="' + TOUR.hire + ' yes"]'); mark(b ? b.closest('.offer') : 'main h1'); }, hold: 5000 },
    { title: 'He accepts', text: 'The work is now in his list, with the first day and a button to call. Other work at the same time is blocked.', run: async () => { const b = tq('[data-do=hireAnswer][data-arg="' + TOUR.hire + ' yes"]'); if (b) b.click(); mark(await waitFor('main .card')); }, hold: 4500 },
    { title: 'Every day has a record', text: 'The passenger gives the code each day. Any day can be skipped, and the rest can be cancelled.', run: async () => { await demoAs('passenger'); await goto('hire-' + TOUR.hire); await show(true); mark(await waitFor('.qr-otp')); }, hold: 5000 },
  ],
  share: () => [
    { title: 'Choose where to go', text: 'City Bus Stand to JNN College of Engineering.', run: async () => { await demoAs('passenger'); await freshPassenger(); await goto('home'); await show(true); await tap('.place-row[data-arg=jnnce]'); mark(await waitFor('.route-sum')); } },
    { title: 'Add a stop on the way', text: 'Up to two stops: pick someone up, or drop something off.', run: async () => { await tap('.rs-add'); await waitFor('.finder'); await tw(700); /* the list is drawn again once the box has focus */ await tap('.finder [data-id="gandhi-bazar"]', 1200); mark(await waitFor('.rs-row.mid')); } },
    { title: 'One fixed fare for the whole road', text: 'The fare and the map now go through the stop. It is still fixed before booking.', run: async () => { mark(await waitFor('.ride-opt')); }, hold: 4500 },
    { title: 'Or share the auto', text: 'Without stops, two passengers going the same way can share one auto. Each one pays less.', run: async () => { await tap('.rs-x'); await waitFor('.rt[data-arg=pool]:not([disabled])'); await tap('.rt[data-arg=pool]'); mark(await waitFor('.rt[data-arg=pool][aria-pressed=true]')); }, hold: 4500 },
    { title: 'Book Share Auto', text: 'The app looks for one co-passenger for two minutes. An own auto is always one tap away.', run: async () => { await tap('.book-btn'); mark(await waitFor('[data-do=poolSolo]', 9000)); } },
    { title: 'A co-passenger is found', text: 'A sample passenger joins here. Only the first name is shown, never the phone number.', run: async () => { await tap('[data-do=demoMate]'); mark(await waitFor('.pool-card')); await waitFor(h1Is(/arrived/i), 15000); mark('.pool-card'); }, hold: 5000 },
    { title: 'One auto, two tickets', text: 'Each passenger has an own OTP and an own fixed fare. The driver sees both.', run: async () => { mark(tq('.ticket') || '.pool-card'); }, hold: 4500 },
  ],
  call: () => [
    { title: 'Ananya calls to book', text: 'No searching and no typing places. She only needs her mobile number.', run: async () => { callClose(); S.call = null; await demoAs('passenger'); await freshPassenger(); await goto('call'); await show(true); mark(await waitFor('form[data-do=callStart]')); } },
    { title: 'The call is ringing', text: 'It rings the Traffic Police desk.', run: async () => { await tap('form[data-do=callStart] button.btn'); await waitFor('#callbox'); }, hold: 3000 },
    { title: 'The police screen rings', text: 'On the officer\'s device, with the caller\'s name and number. It rings on any page.', run: async () => { await demoAs('officer'); await goto('police'); await show(true); mark(await waitFor('#ringbox')); } },
    { title: 'The officer answers', text: 'The number is already filled in. The officer asks: where are you now, and where do you want to go?', run: async () => { await tap('[data-do=callAnswer]'); mark(await waitFor('.callbar')); }, hold: 5000 },
    { title: 'Fill in the trip', text: 'City Bus Stand to JNN College of Engineering. The fixed fare appears, so the officer can tell her on the call.', run: async () => { const f = await waitFor('#counter-form'); if (!f) return; for (const [k, v] of [['from', 'bus-stand'], ['to', 'jnnce']]) { f[k].value = v; f[k].dispatchEvent(new Event('change', { bubbles: true })); await tw(700); } const q = mark(await waitFor('#cquote:not([hidden])')); if (q) q.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, hold: 5000 },
    { title: 'Issue the e-ticket', text: 'One tap. It has the ticket number, the fixed fare and the OTP for the driver.', run: async () => { await tap('#counter-form button.go'); mark(await waitFor('.ctk .ticket')); }, hold: 5000 },
    { title: 'Send it on WhatsApp', text: 'This opens WhatsApp with the ticket ready to send to her number.', run: async () => { await tw(2600); mark(await waitFor('.ctk .btn.wa')); } },
    { title: 'The ticket on her phone', text: 'It opens by itself when the officer issues it, with the auto and the driver.', run: async () => { const id = S.counterLast; callClose(); await demoAs('passenger'); if (id) { addTicket(id); await goto('trip-' + id); } await show(true); mark(await waitFor('main .ticket')); }, hold: 6000 },
  ],
};

function tourPanel() { let p = tq('#tour'); if (p) return p; p = document.createElement('div'); p.id = 'tour'; p.className = 'tour'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-live', 'polite'); document.body.append(p);
  p.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; const a = b.dataset.t;
    if (a === 'next') tourNext(); else if (a === 'exit') stopTour(); else if (a.startsWith('role:')) startTour(a.slice(5));
    else if (a === 'play') { TOUR.playing = !TOUR.playing; tourRender(); if (TOUR.playing) tourSchedule(); else clearTimeout(TOUR.timer); } });
  return p; }
function tourRender() { const p = tourPanel(), n = TOUR.steps.length, s = TOUR.steps[TOUR.i];
  p.innerHTML = h`<div class="tour-top"><span class="tour-role">${tourName(TOUR.role)} demo</span><span class="tour-n">Step ${TOUR.i + 1} of ${n}</span><button class="tour-x" data-t="exit" aria-label="Close the demo">×</button></div>
    <b class="tour-title">${s.title}</b><p>${s.text}</p><span class="tour-bar"><i style="width:${Math.round((TOUR.i + 1) / n * 100)}%"></i></span>
    <div class="tour-btns"><button data-t="play">${TOUR.playing ? 'Pause' : 'Play'}</button><button class="pri" data-t="next" ${TOUR.busy ? raw('disabled') : ''}>${TOUR.busy ? 'Showing…' : TOUR.i === n - 1 ? 'Finish' : 'Next'}</button></div>`.__h; }
async function tourStep() { const run = ++TOUR.run, s = TOUR.steps[TOUR.i]; TOUR.busy = true; tourRender();
  try { await s.run(); } catch (e) { console.warn('Demo step:', e); }
  if (run !== TOUR.run || !TOUR.on) return; TOUR.busy = false; tourRender(); tourSchedule(); }
function tourSchedule() { clearTimeout(TOUR.timer); if (!TOUR.on || !TOUR.playing || TOUR.busy) return; TOUR.timer = setTimeout(tourNext, TOUR.steps[TOUR.i].hold || 4200); }
function tourNext() { clearTimeout(TOUR.timer); if (!TOUR.on || TOUR.busy) return; if (TOUR.i >= TOUR.steps.length - 1) return tourDone(); TOUR.i++; tourStep(); }
function tourDone() { const p = tourPanel(), others = Object.keys(ROLE_NAME).filter(r => r !== TOUR.role); TOUR.on = false; mark(null);
  p.innerHTML = h`<div class="tour-top"><span class="tour-role">Demo finished</span><button class="tour-x" data-t="exit" aria-label="Close">×</button></div><b class="tour-title">${TOUR.role === 'call' ? 'That was booking by phone call.' : TOUR.role === 'share' ? 'That was Add stop and Share auto.' : TOUR.role === 'hire' ? 'That was Schedule an auto.' : `That was the ${ROLE_NAME[TOUR.role]} side of Public Eye.`}</b><p>Watch another demo, or carry on using the app.</p>
    <div class="tour-btns">${others.map(r => h`<button data-t="role:${r}">${ROLE_NAME[r]} demo</button>`)}<button class="pri" data-t="exit">Close</button></div>`.__h; }
function stopTour() { TOUR.hiSel = null; TOUR.on = false; TOUR.run++; clearTimeout(TOUR.timer); mark(null); const p = tq('#tour'); if (p) p.remove(); }
function startTour(role) { if (!B || !B.demo || !TOURS[role]) return; stopTour(); closeFinder && closeFinder(); Object.assign(TOUR, { on: true, role, i: 0, playing: true, busy: false, steps: TOURS[role]() }); tourStep(); }
DO.tour = r => startTour(r === 'admin' ? 'officer' : r);
