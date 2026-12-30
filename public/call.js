/* Book by phone call: the passenger rings the Traffic Police desk, an officer answers, asks for the pickup and the drop,
   and issues the e-ticket, which opens on the passenger's phone. The ringing and the ticket are real; no voice line is
   connected in this demo, so the two people speak directly or over a normal phone call. */
'use strict';
const secsText = n => Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');

/* ---------- the passenger's side ---------- */
VIEWS.call = { title: 'Book by phone call', narrow: true, load: async () => ({}), html: () => h`<div class="page narrow"><h1>${T('Book by phone call')}</h1><p class="mute">${T('Tell the Traffic Police desk where you are going. They book the auto and send your e-ticket.')}</p>
  <form class="card stack" data-do="callStart"><label class="f">${T('Your WhatsApp number')}<span class="phone-in"><span aria-hidden="true">+91</span><input id="call-ph" name="phone" type="tel" inputmode="numeric" maxlength="14" autocomplete="tel-national" placeholder="${T('10 digits')}" value="${B.me ? B.me.phone : ''}" required></span></label>
    <label class="f">${T('Your name (optional)')}<input name="name" maxlength="60" autocomplete="name" value="${B.me ? B.me.name : ''}"></label>
    <p class="err"></p><button class="btn go wide">${ic('phone')}${T('Call the police desk')}</button></form>
  <p class="hint">${T('Demo: this rings the police screen in this app, not a real police number. In danger, call 112.')}</p>
  ${B.demo ? h`<button type="button" class="btn line wide" data-do="tour" data-arg="call">${T('Watch how it works')}</button>` : ''}</div>` };
const CALL = { id: null, timer: null, last: null, failed: 0 };
const callBox = () => { let e = document.getElementById('callbox'); if (!e) { e = document.createElement('div'); e.id = 'callbox'; e.setAttribute('role', 'dialog'); e.setAttribute('aria-live', 'polite'); document.body.append(e); } return e; };
const callClose = () => { clearTimeout(CALL.timer); CALL.id = null; const e = document.getElementById('callbox'); if (e) e.remove(); };
const callDraw = s => { const on = s.state === 'talk', over = s.state === 'over'; callBox().innerHTML = h`<div class="cb-in"><span class="cb-pic ${s.state === 'ring' ? 'ring' : ''}">${LOGO}</span><b class="cb-name">${T('Traffic Police desk')}</b>
    <span class="cb-state">${over ? T('The call has ended.') : on ? h`${s.by} · <span class="num">${secsText(s.secs)}</span>` : T('Calling…')}</span>
    <p>${over ? T('No ticket was issued. Call again, or book in the app.') : on ? T('Say your pickup place and your drop place. Your e-ticket opens here.') : s.secs > 20 ? T('All officers are busy. Please hold, or book in the app.') : T('An officer will answer soon.')}</p>
    <button type="button" class="cb-end" data-do="callEnd">${over ? T('Close') : h`${ic('phone')}${T('End call')}`}</button></div>`.__h; };
async function callPoll() { const id = CALL.id; if (!id) return; clearTimeout(CALL.timer);
  try { const s = await api('callState', { id }); if (CALL.id !== id) return; CALL.failed = 0; const pol = B && B.me && ['officer', 'admin'].includes(B.me.role);
    if (s.state === 'done') { if (pol) return callClose(); callClose(); addTicket(s.ticket); navigator.vibrate && navigator.vibrate(200); toast(T('Your e-ticket is ready.')); return go((B.me ? 'trip-' : 'tk-') + s.ticket); }
    /* on one device the officer can sign in while the call is ringing: keep it alive, but out of the way */
    if (pol) { const e = document.getElementById('callbox'); if (e) e.remove(); if (s.state === 'over') return callClose(); } else callDraw(s);
    if (s.state === 'over') return;
  } catch (e) { if (CALL.id !== id) return; if (++CALL.failed > 5) { callClose(); return toast(e.message, true); } }
  CALL.timer = setTimeout(callPoll, 1000); }
DO.callStart = async v => { const r = await api('callStart', { phone: v.phone, name: v.name }); CALL.id = r.id; CALL.failed = 0; callDraw({ state: 'ring', secs: 0 }); callPoll(); };
DO.callEnd = async () => { const id = CALL.id; callClose(); if (id) await api('callState', { id, end: 1 }).catch(() => { }); };

/* ---------- the officer's side: the screen rings on any police page ---------- */
const DESK = { timer: null, skip: {}, beeped: 0, busy: false };
async function callTick() { clearTimeout(DESK.timer); const box = () => document.getElementById('ringbox'), pol = B && B.me && ['officer', 'admin'].includes(B.me.role); if (!pol) { if (box()) box().remove(); S.call = null; return; }
  if (DESK.busy) return; DESK.busy = true;
  try { const l = await api('calls'), c = !S.call && l.find(x => x.state === 'ring' && !DESK.skip[x.id]);
    if (S.call) { const mine = l.find(x => x.id === S.call.id), t = document.getElementById('call-time'); if (!mine) { S.call = { ...S.call, over: true }; } if (t) t.textContent = mine ? secsText(mine.secs) : 'The caller hung up. You can still issue the ticket.'; }
    if (!c) { if (box()) box().remove(); } else { let e = box(); if (!e) { e = document.createElement('div'); e.id = 'ringbox'; e.setAttribute('role', 'alertdialog'); e.setAttribute('aria-label', 'Incoming call'); document.body.append(e); }
      if (e.dataset.id !== c.id) { e.dataset.id = c.id; e.innerHTML = h`<span class="rb-ic">${ic('phone')}</span><span class="grow"><b>Incoming call</b><br><span>${c.name || 'Passenger'} · <span class="num">+91 ${c.phone}</span></span></span><span class="rb-btns"><button type="button" class="btn line sm" data-do="callSkip" data-arg="${c.id}">Not now</button><button type="button" class="btn sm" data-do="callAnswer" data-arg="${c.id}">Answer</button></span>`.__h; }
      if (Date.now() - DESK.beeped > 1800) { DESK.beeped = Date.now(); beep(); navigator.vibrate && navigator.vibrate([300, 150, 300]); } }
    if (c || (S.call && !S.call.over)) DESK.timer = setTimeout(callTick, c ? 2000 : 1000);
  } catch { DESK.timer = setTimeout(callTick, 5000); } finally { DESK.busy = false; } }
DO.callSkip = id => { DESK.skip[id] = 1; const e = document.getElementById('ringbox'); if (e) e.remove(); callTick(); };
DO.callAnswer = async id => { const e = document.getElementById('ringbox'); try { S.call = await api('callAnswer', { id }); } finally { if (e) e.remove(); } S.counterLast = null; S.counterTo = ''; if (location.hash === '#police-counter') await show(true); else go('police-counter'); callTick(); };
DO.callHang = async () => { const c = S.call; S.call = null; if (c) await api('callHang', { id: c.id }).catch(() => { }); show(true); };
const callBar = () => S.call ? h`<section class="callbar ${S.call.over ? 'over' : ''}">${ic('phone')}<span class="grow"><b>On call with ${S.call.name || '+91 ' + S.call.phone}</b><br><span id="call-time" class="small num">${S.call.over ? 'The caller hung up. You can still issue the ticket.' : '0:00'}</span></span><button type="button" class="btn bad sm" data-do="callHang">${S.call.over ? 'Close' : 'End call'}</button></section><p class="call-ask"><b>Ask:</b> Where are you now? Where do you want to go?</p>` : '';
