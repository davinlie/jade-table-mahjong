{
const $ = id => document.getElementById(id);
const E = window.MJ;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WCH = ['東', '南', '西', '北'];
const BOTS = ['Lotus', 'Pine', 'Crane', 'Plum', 'Bamboo', 'Orchid'];
const store = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };

const S = { name: store.get('jt-name') || '', peer: 'me', room: null, roomDone: false, peers: [], g: null, host: false, hostPeer: null,
  actI: 0, lastAct: {}, view: 'name', sel: -1, known: new Map(), waiting: false, watch: false, pendV: -1, lastPg: null, firstPeers: true, conn: false };

/* ---------------- small UI helpers ---------------- */
function toast(text, kind) {
  const d = document.createElement('div'); d.className = 'toast';
  const dot = document.createElement('span'); dot.className = 'dot' + (kind === 'off' ? ' off' : kind === 'info' ? ' cpu' : '');
  const t = document.createElement('span'); t.textContent = text;
  d.append(dot, t); $('toasts').append(d);
  setTimeout(() => d.remove(), 4500);
  while ($('toasts').children.length > 4) $('toasts').firstChild.remove();
}
const online = p => !!p && (p === S.peer || S.peers.some(x => x.peer === p));
const peerName = p => { if (p === S.peer) return S.name; const x = S.peers.find(q => q.peer === p); return x && x.presence && typeof x.presence.n === 'string' ? x.presence.n.slice(0, 20) : ''; };
const mySeat = () => S.g ? S.g.seats.findIndex(s => s.h && s.p === S.peer) : -1;
const viewSeat = () => Math.max(0, mySeat());
function setPres(p) { if (S.room) S.room.presence(p).catch(() => {}); }

/* ---------------- room / presence ---------------- */
(async () => {
  let r = null;
  try {
    for (let i = 0; i < 30 && !(window.claude && window.claude.use); i++) await new Promise(z => setTimeout(z, 100));
    if (window.claude && window.claude.use) r = await Promise.race([window.claude.use('room'), new Promise(z => setTimeout(() => z(null), 15000))]);
  } catch (e) { r = null; }
  S.room = r; S.roomDone = true;
  if (r) {
    r.onPeers(onPeers, () => { S.room = null; renderAll(); });
    r.onConnection(c => { S.conn = c; renderAll(); });
    if (S.name && S.view !== 'name') setPres({ n: S.name, w: S.waiting });
  }
  renderAll();
})();

function onPeers(ch) {
  S.peers = ch.peers.filter(p => p.kind === 'viewer');
  const me = S.peers.find(p => p.sameTab);
  if (me && S.peer !== me.peer) {
    const old = S.peer; S.peer = me.peer;
    if (S.g) S.g.seats.forEach(s => { if (s.p === old) s.p = me.peer; });
    if (S.host && S.g) publish();
  }
  for (const p of ch.left) {
    if (p.sameTab) continue;
    const n = S.known.get(p.peer) || (p.presence && p.presence.n);
    S.known.delete(p.peer);
    if (n && !S.peers.some(q => q.presence && q.presence.n === n)) {
      const seated = S.g && S.g.seats.some(s => s.h && s.p === p.peer);
      toast(String(n).slice(0, 20) + ' went offline' + (seated ? ' (the computer plays for them)' : ''), 'off');
      sysChat(String(n).slice(0, 20) + ' went offline');
    }
  }
  for (const p of S.peers) {
    if (p.sameTab) continue;
    const n = p.presence && typeof p.presence.n === 'string' ? p.presence.n.slice(0, 20) : '';
    if (n && S.known.get(p.peer) !== n) {
      const was = S.known.get(p.peer); S.known.set(p.peer, n);
      if (!was) { toast(n + ' is online', 'on'); sysChat(n + ' is online'); }
    }
  }
  collectChat(S.firstPeers); S.firstPeers = false;
  sync();
}

function sync() {
  const now = Date.now();
  let cand = null;
  for (const p of S.peers) {
    if (p.sameTab) continue;
    const pg = p.presence && p.presence.g;
    if (!pg || typeof pg !== 'object' || !Array.isArray(pg.seats)) continue;
    if (!cand || pg.st < cand.g.st || (pg.st === cand.g.st && p.peer < cand.p)) cand = { p: p.peer, g: pg };
  }
  if (S.host && S.g && cand && (cand.g.st < S.g.st || (cand.g.st === S.g.st && cand.p < S.peer))) {
    S.host = false; setPres({ g: null });
  }
  if (!S.host) {
    if (cand) {
      if (cand.g !== S.lastPg) {
        try { S.g = E.unpack(cand.g, now); S.hostPeer = cand.p; S.lastPg = cand.g; } catch (e) { console.warn(e); }
      }
    } else if (S.g && S.hostPeer && !online(S.hostPeer)) migrate(now);
  }
  if (S.host) hostProcess(now);
  if (S.g && mySeat() >= 0 && S.view !== 'game') { S.view = 'game'; S.waiting = false; setPres({ w: false }); }
  renderAll();
}

function migrate(now) {
  const c = S.g.seats.filter(s => s.h && s.p && online(s.p)).map(s => s.p).sort();
  if (c[0] !== S.peer) return;
  S.host = true; S.g.hid = S.peer; S.g.dl = now + 8000; S.g.nx = now + 800;
  S.lastAct = {}; S.peers.forEach(p => { const a = p.presence && p.presence.a; if (a && typeof a.i === 'number') S.lastAct[p.peer] = a.i; });
  toast('You are now keeping the table running', 'info');
  publish();
}

function hostProcess(now) {
  const g = S.g; let ch = false;
  for (const p of S.peers) {
    if (p.sameTab || !p.presence) continue;
    const n = typeof p.presence.n === 'string' ? p.presence.n.slice(0, 20) : '';
    if (n) {
      const i = g.seats.findIndex(s => s.h && s.n === n && !online(s.p) && s.p !== p.peer);
      if (i >= 0 && !g.seats.some(s => s.p === p.peer)) { g.seats[i].p = p.peer; ch = true; g.log = n + ' is back at the table'; }
    }
    const a = p.presence.a;
    if (a && typeof a === 'object' && typeof a.i === 'number' && a.i > (S.lastAct[p.peer] ?? -1)) {
      S.lastAct[p.peer] = a.i;
      if (a.st === g.st && a.hn === g.hn) {
        const s = g.seats.findIndex(x => x.h && x.p === p.peer);
        if (s >= 0) {
          if (a.k === 'next') { if (g.ph === 'end') { E.nextRound(g, now, waitingList()); ch = true; } }
          else if (E.act(g, s, { k: a.k, t: a.t, c: a.c, a: a.a }, now)) ch = true;
        }
      }
    }
  }
  if (ch) publish();
}

function waitingList() {
  const seated = new Set((S.g ? S.g.seats : []).filter(s => s.h).map(s => s.p));
  return S.peers.filter(p => !p.sameTab && p.presence && p.presence.w && typeof p.presence.n === 'string' && p.presence.n && !seated.has(p.peer))
    .sort((a, b) => a.peer < b.peer ? -1 : 1).map(p => ({ n: p.presence.n.slice(0, 20), p: p.peer }));
}
const auto = s => { const st = S.g.seats[s]; return !st.h || !online(st.p); };

function publish() {
  const g = S.g; g.v = (g.v || 0) + 1; g.hid = S.peer;
  if (S.room) {
    const pk = E.pack(g, Date.now());
    if (JSON.stringify(pk).length + JSON.stringify(S.chat).length > 3700) { pk.log = ''; setPres({ g: pk, ch: chatPayload(Math.max(0, 3600 - JSON.stringify(pk).length)) }); }
    else setPres({ g: pk });
  }
  renderAll();
}

setInterval(() => {
  if (S.host && S.g) { if (E.tick(S.g, Date.now(), auto, waitingList)) publish(); }
  if (S.g && (S.g.ph === 'claim' || S.g.ph === 'discard' || S.g.ph === 'end')) renderBar();
}, 250);

function startGame(withWaiting) {
  const now = Date.now();
  const humans = [{ n: S.name, p: S.peer, h: true }];
  if (withWaiting) waitingList().slice(0, 3).forEach(w => humans.push({ n: w.n, p: w.p, h: true }));
  const others = humans.slice(1).sort(() => Math.random() - 0.5);
  const seats = [humans[0], ...others];
  const bots = BOTS.slice().sort(() => Math.random() - 0.5);
  while (seats.length < 4) seats.push({ n: bots.pop() + ' (computer)', p: null, h: false });
  S.g = E.newGame(seats, now);
  E.startRound(S.g, now);
  S.host = true; S.lastAct = {};
  S.peers.forEach(p => { const a = p.presence && p.presence.a; if (a && typeof a.i === 'number') S.lastAct[p.peer] = a.i; });
  S.view = 'game'; S.waiting = false; setPres({ w: false });
  publish();
}

function myAct(a) {
  const g = S.g, s = mySeat(); if (!g || s < 0) return;
  S.sel = -1;
  if (S.host) {
    const now = Date.now();
    if (a.k === 'next') { if (E.nextRound(g, now, waitingList())) publish(); return; }
    if (E.act(g, s, a, now)) publish();
    return;
  }
  S.actI = Math.max(S.actI + 1, Date.now() % 1e9);
  S.pendV = g.v;
  setPres({ a: Object.assign({ i: S.actI, st: g.st, hn: g.hn }, a) });
  renderAll();
}


/* ---------------- chat ---------------- */
// Each person keeps their last few messages in their own presence (ch); everyone merges what they see.
S.chat = []; S.clog = new Map(); S.unread = 0; S.chatOpen = matchMedia('(min-width: 641px)').matches;
function collectChat(initial) {
  let fresh = 0;
  for (const p of S.peers) {
    const ch = p.presence && p.presence.ch, n = p.presence && typeof p.presence.n === 'string' ? p.presence.n.slice(0, 20) : '';
    if (!Array.isArray(ch)) continue;
    for (const c of ch.slice(-12)) {
      if (!c || typeof c.m !== 'string' || typeof c.i !== 'number') continue;
      const key = p.peer + ':' + c.i;
      if (S.clog.has(key)) continue;
      S.clog.set(key, { n: n || 'Someone', m: c.m.slice(0, 160), t: +c.t || Date.now(), me: !!p.sameTab });
      if (!p.sameTab && !initial) fresh++;
    }
  }
  if (S.clog.size > 120) [...S.clog.keys()].slice(0, S.clog.size - 120).forEach(k => S.clog.delete(k));
  if (fresh && !S.chatOpen) S.unread += fresh;
  renderChat();
}
function sysChat(text) { S.clog.set('sys:' + Date.now() + Math.random(), { sys: true, m: text, t: Date.now() }); renderChat(); }
function renderChat() {
  const box = $('chat');
  box.classList.toggle('closed', !S.chatOpen);
  $('chatToggle').setAttribute('aria-expanded', S.chatOpen);
  $('chatLbl').textContent = S.chatOpen ? 'Hide' : 'Chat';
  $('badge').textContent = S.unread; $('badge').classList.toggle('hidden', !S.unread || S.chatOpen);
  const list = [...S.clog.values()].sort((a, b) => a.t - b.t);
  const ul = $('clog'), atEnd = ul.scrollHeight - ul.scrollTop - ul.clientHeight < 30;
  const html = list.length ? list.map(c => c.sys ? `<li class="sys">${esc(c.m)}</li>` : `<li class="${c.me ? 'me' : ''}"><b>${esc(c.n)}${c.me ? ' (you)' : ''}</b>${esc(c.m)}</li>`).join('')
    : `<li class="sys">${S.room ? 'Say hi to the table. Everyone here sees your messages.' : S.roomDone ? 'Chat needs the live table, which is not available in this view.' : 'Connecting…'}</li>`;
  if (ul.dataset.h !== html) { ul.innerHTML = html; ul.dataset.h = html; if (atEnd || list.length && list[list.length - 1].me) ul.scrollTop = ul.scrollHeight; }
}
function chatPayload(max) { let ch = S.chat.slice(-8); while (ch.length && JSON.stringify(ch).length > max) ch = ch.slice(1); return ch; }
$('chatToggle').onclick = () => { S.chatOpen = !S.chatOpen; if (S.chatOpen) S.unread = 0; renderChat(); if (S.chatOpen) { const ul = $('clog'); ul.scrollTop = ul.scrollHeight; } };
$('cf').onsubmit = e => {
  e.preventDefault();
  const v = $('cin').value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '').trim().slice(0, 160);
  if (!v) return;
  if (!S.name) { sysChat('Enter your name first.'); return; }
  $('cin').value = '';
  S.chat.push({ i: Date.now(), t: Date.now(), m: v });
  S.chat = S.chat.slice(-8);
  if (S.room) setPres({ n: S.name, ch: chatPayload(S.host && S.g ? 1600 : 3000) });
  else { S.clog.set('me:' + Date.now(), { n: S.name, m: v, t: Date.now(), me: true }); renderChat(); }
};

/* ---------------- screens ---------------- */
function renderScreen() {
  const sc = $('screen'), c = $('scard');
  if (S.view === 'game') { sc.classList.add('hidden'); return; }
  sc.classList.remove('hidden');
  const roomOK = !!S.room;
  const others = S.peers.filter(p => !p.sameTab && p.presence && p.presence.n);
  const gameOn = S.g && S.g.seats && mySeat() < 0;
  if (S.view === 'name') {
    c.innerHTML = `<h2>Take a seat</h2><p>Enter the name other players will see.</p>
      <form id="nf"><input id="nameIn" maxlength="20" autocomplete="nickname" placeholder="Your name" aria-label="Your name">
      <div class="row"><button class="p" type="submit">Continue</button></div></form>`;
    const inp = $('nameIn'); inp.value = S.name; setTimeout(() => inp.focus(), 50);
    $('nf').onsubmit = e => {
      e.preventDefault(); const v = inp.value.trim().replace(/\s+/g, ' ').slice(0, 20);
      if (!v) { inp.focus(); return; }
      S.name = v; store.set('jt-name', v); setPres({ n: v, w: false }); S.view = 'mode'; renderAll();
    };
    return;
  }
  if (S.view === 'mode') {
    const ppl = others.length ? `<ul class="list">${others.map(p => `<li><span class="dot"></span>${esc(p.presence.n.slice(0, 20))}<span style="margin-left:auto;color:var(--mut);font-size:13px">${p.presence.w ? 'waiting' : statusOf(p)}</span></li>`).join('')}</ul>` : '';
    c.innerHTML = `<h2>Hi ${esc(S.name)}</h2>
      ${gameOn ? `<p>A game is already running with ${esc(S.g.seats.filter(s => s.h).map(s => s.n).join(', '))}. Watch it, and you'll get a computer player's seat when the next hand starts.</p>` : '<p>How do you want to play?</p>'}
      <div class="big">
        ${gameOn ? `<button class="p" id="bWatch">Watch and join next hand<span>You take a computer seat at the next deal</span></button>` : ''}
        <button class="${gameOn ? '' : 'p'}" id="bCpu">Play with computer<span>Start now, computer players fill the other seats</span></button>
        <button id="bWait" ${roomOK ? '' : 'disabled'}>Wait for other players<span>${roomOK ? 'Friends who open this link join you, up to 4' : S.roomDone ? 'Live play is not available in this view' : 'Connecting to the live table…'}</span></button>
      </div>
      ${others.length ? '<p class="note">Online now</p>' + ppl : roomOK ? '<p class="note">Nobody else is here yet. Share this page and friends who open it appear here.</p>' : ''}
      <div class="row"><button class="g" id="bName">Change name</button></div>`;
    $('bCpu').onclick = () => startGame(false);
    $('bWait').onclick = () => { S.waiting = true; setPres({ n: S.name, w: true }); S.view = 'lobby'; renderAll(); };
    $('bName').onclick = () => { S.view = 'name'; renderAll(); };
    if ($('bWatch')) $('bWatch').onclick = () => { S.waiting = true; S.watch = true; setPres({ n: S.name, w: true }); S.view = 'watch'; renderAll(); };
    return;
  }
  if (S.view === 'watch') { sc.classList.add('hidden'); return; }
  if (S.view === 'lobby') {
    const w = waitingList();
    const all = [{ n: S.name + ' (you)' }, ...w];
    const free = Math.max(0, 4 - all.length);
    c.innerHTML = `<h2>Waiting for players</h2><p>Anyone who opens this page, enters a name and chooses to wait joins this list. The game starts by itself when four are here.</p>
      <ul class="list">${all.slice(0, 4).map(p => `<li><span class="dot"></span>${esc(p.n)}</li>`).join('')}
      ${Array.from({ length: free }, () => '<li style="opacity:.6"><span class="dot cpu"></span>Open seat</li>').join('')}</ul>
      ${all.length > 4 ? `<p class="note">${all.length - 4} more waiting for the next game.</p>` : ''}
      <div class="row"><button class="p" id="bStart">${free ? `Start now (${free} computer player${free > 1 ? 's' : ''})` : 'Start now'}</button><button class="g" id="bBack">Back</button></div>`;
    $('bStart').onclick = () => startGame(true);
    $('bBack').onclick = () => { S.waiting = false; setPres({ w: false }); S.view = 'mode'; renderAll(); };
    if (all.length >= 4 && !S.g) {
      const lowest = [S.peer, ...w.map(x => x.p)].sort()[0];
      if (lowest === S.peer && !S.autoStarting) { S.autoStarting = true; setTimeout(() => { S.autoStarting = false; if (S.view === 'lobby' && !S.g) startGame(true); }, 1500); }
    }
  }
}
function statusOf(p) {
  if (!S.g) return p.presence.w ? 'waiting' : 'in the lobby';
  return S.g.seats.some(s => s.h && s.p === p.peer) ? 'playing' : p.presence.w ? 'waiting' : 'watching';
}

/* ---------------- people panel ---------------- */
function renderPeople() {
  const rows = [];
  rows.push({ n: S.name ? S.name + ' (you)' : 'You', st: S.g && mySeat() >= 0 ? 'playing' : S.waiting ? 'waiting' : '', cls: '' });
  for (const p of S.peers) {
    if (p.sameTab || !p.presence || !p.presence.n) continue;
    rows.push({ n: String(p.presence.n).slice(0, 20), st: statusOf(p), cls: '' });
  }
  if (S.g) S.g.seats.forEach(s => { if (s.h && !online(s.p)) rows.push({ n: s.n, st: 'offline', cls: 'off' }); });
  $('plist').innerHTML = rows.map(r => `<li><span class="dot ${r.cls}"></span><span>${esc(r.n)}</span><span>${esc(r.st)}</span></li>`).join('') +
    (S.room ? '' : `<li><span class="dot off"></span><span>${S.roomDone ? 'Live table not available here' : 'Connecting…'}</span></li>`);
  $('pc').textContent = rows.filter(r => r.cls !== 'off').length;
}
$('peopleBtn').onclick = () => $('people').classList.toggle('open');
$('rulesBtn').onclick = () => $('rules').classList.remove('hidden');
$('rulesClose').onclick = () => $('rules').classList.add('hidden');
$('rules').onclick = e => { if (e.target.id === 'rules') $('rules').classList.add('hidden'); };

/* ---------------- action bar ---------------- */
function secsLeft(dl) { return Math.max(0, Math.ceil((dl - Date.now()) / 1000)); }
function renderBar() {
  const msg = $('msg'), b = $('btns'), g = S.g;
  const set = (html, buttons) => {
    if (msg.dataset.h !== html) { msg.innerHTML = html; msg.dataset.h = html; }
    const key = JSON.stringify(buttons.map(x => [x.t, x.cls, x.dis]));
    if (b.dataset.k !== key) {
      b.dataset.k = key; b.innerHTML = '';
      buttons.forEach(x => { const el = document.createElement('button'); el.textContent = x.t; if (x.cls) el.className = x.cls; if (x.dis) el.disabled = true; el.onclick = x.f; b.append(el); });
    }
  };
  if (!g || !g.wall) { set(S.view === 'game' ? 'Dealing…' : 'Choose how to play to start.', []); return; }
  const s = mySeat(), pend = !S.host && S.pendV === g.v;
  $('info').textContent = `Hand ${g.hn} · Prevailing wind ${E.WIND[E.rwind(g)]} · Wall ${g.wall.length}`;
  if (s < 0) {
    set(`<b>You're watching.</b><small>${esc(g.log || '')}${S.waiting ? ' · You will get a seat at the next deal if one is free.' : ''}</small>`,
      [{ t: S.waiting ? 'Leave the queue' : 'Join next hand', cls: S.waiting ? 'g' : 'p', f: () => { S.waiting = !S.waiting; setPres({ n: S.name, w: S.waiting }); renderAll(); } }]);
    return;
  }
  if (g.ph === 'end') { set(`<b>${esc(g.log || 'Hand over')}</b><small>Next hand in ${secsLeft(g.dl)}s</small>`, [{ t: 'Show result', cls: 'g', f: () => { S.hideEnd = false; renderEnd(); } }, { t: 'Next hand', cls: 'p', dis: pend, f: () => myAct({ k: 'next' }) }]); return; }
  if (g.ph === 'claim' && g.cl && g.cl.e[s] && !g.cl.r[s]) {
    const e = g.cl.e[s], k = g.last.k, bs = [];
    if (e.win) bs.push({ t: `Mahjong (${e.win} fan)`, cls: 'p', dis: pend, f: () => myAct({ k: 'claim', c: 'win' }) });
    if (e.kong) bs.push({ t: 'Kong', dis: pend, f: () => myAct({ k: 'claim', c: 'kong' }) });
    if (e.pung) bs.push({ t: 'Pung', dis: pend, f: () => myAct({ k: 'claim', c: 'pung' }) });
    (e.chow || []).forEach(a => bs.push({ t: `Sequence ${E.num(a)}-${E.num(a) + 1}-${E.num(a) + 2}`, dis: pend, f: () => myAct({ k: 'claim', c: 'chow', a }) }));
    bs.push({ t: 'Pass', cls: 'g', dis: pend, f: () => myAct({ k: 'claim', c: 'pass' }) });
    set(`<b>${esc(g.seats[g.last.s].n)} discarded ${esc(E.tileName(k))}</b><small>Claim it? ${secsLeft(g.dl)}s</small>`, bs);
    return;
  }
  if (g.ph === 'discard' && g.turn === s) {
    const o = E.selfOptions(g, s), bs = [];
    if (o.tsumo && o.tsumo.fan > 0) bs.push({ t: `Mahjong (${o.tsumo.fan} fan)`, cls: 'p', dis: pend, f: () => myAct({ k: 'tsumo' }) });
    o.kongs.forEach(kg => bs.push({ t: 'Kong ' + E.tileName(kg.k), dis: pend, f: () => myAct({ k: 'kong', t: kg.k }) }));
    const h = g.hands[s];
    if (S.sel >= 0 && S.sel < h.length) bs.push({ t: 'Discard ' + E.tileName(h[S.sel]), cls: bs.length ? '' : 'p', dis: pend, f: () => myAct({ k: 'd', t: h[S.sel] }) });
    let hint = '';
    if (o.tsumo && o.tsumo.fan === 0) hint = o.tsumo.why === 'sequence' ? ' Your tiles are complete, but the sequences do not match (house rule 2).' : ' Your tiles are complete, but there is no scoring pattern: chicken hands do not count.';
    set(`<b>Your turn.</b><small>Tap a tile to lift it, tap it again to discard. ${secsLeft(g.dl)}s.${esc(hint)}</small>`, bs);
    return;
  }
  const ts = g.seats[g.turn];
  const who = g.ph === 'claim' ? 'Waiting for claims…' : ts.h && !online(ts.p) ? `The computer is playing for ${esc(ts.n)} (offline)…` : `${esc(ts.n)} is playing…`;
  set(`<b>${who}</b><small>${esc(g.log || '')}</small>`, []);
}

/* ---------------- end of hand ---------------- */
function renderEnd() {
  const g = S.g, p = $('endp');
  if (!g || g.ph !== 'end' || !g.res || S.hideEnd === g.hn) { p.classList.add('hidden'); return; }
  p.classList.remove('hidden');
  const r = g.res, vs = viewSeat();
  let h = '';
  if (r.draw) h = `<h2>Draw</h2><p>The wall ran out before anyone completed a scoring hand.</p>`;
  else {
    const w = g.seats[r.w];
    h = `<h2>${esc(w.n)} wins</h2><p>${r.f < 0 ? 'Self-drawn' : 'On ' + esc(g.seats[r.f].n) + "'s discard"}, winning tile ${esc(E.tileName(r.k))}.</p>
      <ul class="pats">${(r.pats || []).map(x => `<li><span>${esc(x[0])}</span><b>${+x[1]} fan</b></li>`).join('')}<li><span><b style="color:var(--ink)">Total</b></span><b>${+r.fan} fan</b></li></ul>`;
  }
  const pay = r.pay || [0, 0, 0, 0];
  h += `<div class="pay">${g.seats.map((s, i) => `<div>${esc(s.n.replace(' (computer)', ''))}${i === vs && mySeat() >= 0 ? ' (you)' : ''}<b class="${pay[i] > 0 ? 'plus' : pay[i] < 0 ? 'minus' : ''}">${pay[i] > 0 ? '+' : ''}${pay[i]}</b>${s.sc} total</div>`).join('')}</div>
    <div class="row"><button class="g" id="eHide">See the table</button>${mySeat() >= 0 ? '<button class="p" id="eNext">Next hand</button>' : ''}</div>`;
  if ($('ecard').dataset.h !== h) {
    $('ecard').innerHTML = h; $('ecard').dataset.h = h;
    $('eHide').onclick = () => { S.hideEnd = g.hn; renderEnd(); };
    if ($('eNext')) $('eNext').onclick = () => { S.hideEnd = g.hn; myAct({ k: 'next' }); renderEnd(); };
  }
}

function renderAll() {
  if (S.g && S.pendV >= 0 && S.g.v !== S.pendV) S.pendV = -1;
  if (S.g && (S.g.ph !== 'discard' || S.g.turn !== mySeat())) S.sel = -1;
  renderScreen(); renderPeople(); renderBar(); renderEnd(); layout(); renderChat();
}

/* ---------------- 3D ---------------- */
const TW = 0.92, TH = 1.24, TD = 0.66;
const stage = $('stage');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a1f18);
scene.fog = new THREE.Fog(0x0a1f18, 40, 80);
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
scene.add(new THREE.HemisphereLight(0xfff6e6, 0x0b2a20, 0.75));
const sun = new THREE.DirectionalLight(0xffffff, 0.85);
sun.position.set(-8, 22, 12); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 60 });
scene.add(sun);
const fill = new THREE.PointLight(0xffe3c2, 0.35, 60); fill.position.set(10, 14, -6); scene.add(fill);

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
}
// table
const feltTex = canvasTex(512, 512, (x, w, h) => {
  x.fillStyle = '#0f5a43'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${Math.random() < .5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.05})`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
});
feltTex.wrapS = feltTex.wrapT = THREE.RepeatWrapping; feltTex.repeat.set(4, 4);
const felt = new THREE.Mesh(new THREE.BoxGeometry(24, 0.4, 24), new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.95 }));
felt.position.y = -0.2; felt.receiveShadow = true; scene.add(felt);
const woodMat = new THREE.MeshStandardMaterial({ color: 0x3a2116, roughness: 0.55, metalness: 0.1 });
for (let i = 0; i < 4; i++) {
  const r = new THREE.Mesh(new THREE.BoxGeometry(25.6, 0.9, 0.8), woodMat);
  const a = i * Math.PI / 2; r.position.set(Math.sin(a) * 12.4, 0.05, Math.cos(a) * 12.4); r.rotation.y = a; r.castShadow = r.receiveShadow = true; scene.add(r);
}
const base = new THREE.Mesh(new THREE.BoxGeometry(25.6, 1.2, 25.6), woodMat); base.position.y = -1; scene.add(base);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x0a1f18, roughness: 1 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = -6; scene.add(floor);

// center plate with wind markers
const plate = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 3.4), new THREE.MeshStandardMaterial({ color: 0x13382b, roughness: 0.6 }));
plate.position.y = 0.06; plate.receiveShadow = true; scene.add(plate);
const windMarks = [];
function windTex(ch, on) {
  return canvasTex(128, 128, (x, w, h) => {
    x.fillStyle = on ? '#c8372b' : '#f6f0e1'; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill();
    x.fillStyle = on ? '#fff' : '#13241d'; x.font = '700 74px "Noto Serif SC", serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(ch, 64, 70);
  });
}
const windTexCache = {};
const wtex = (i, on) => windTexCache[i + '' + on] || (windTexCache[i + '' + on] = windTex(WCH[i], on));
for (let r = 0; r < 4; r++) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(0.55, 40), new THREE.MeshBasicMaterial({ map: null, transparent: true }));
  const a = r * Math.PI / 2; m.rotation.set(-Math.PI / 2, a, 0, 'YXZ');
  m.position.set(Math.sin(a) * 1.05, 0.13, Math.cos(a) * 1.05); scene.add(m); windMarks.push(m);
}

// tiles
const tileGeo = (() => { const g = new THREE.BoxGeometry(TW, TH, TD, 1, 1, 1); return g; })();
const sideMat = new THREE.MeshStandardMaterial({ color: 0xf1ead8, roughness: 0.45 });
const backMat = new THREE.MeshStandardMaterial({ color: 0x6a140f, roughness: 0.5 });
const blankMat = new THREE.MeshStandardMaterial({ color: 0xf6f0e1, roughness: 0.4 });
const faceMats = [];
const DOTS = { 1: [[.5, .5]], 2: [[.5, .27], [.5, .73]], 3: [[.26, .2], [.5, .5], [.74, .8]], 4: [[.3, .27], [.7, .27], [.3, .73], [.7, .73]],
  5: [[.28, .22], [.72, .22], [.5, .5], [.28, .78], [.72, .78]], 6: [[.3, .2], [.7, .2], [.3, .5], [.7, .5], [.3, .8], [.7, .8]],
  7: [[.22, .14], [.5, .26], [.78, .38], [.3, .6], [.7, .6], [.3, .84], [.7, .84]], 8: [[.3, .14], [.7, .14], [.3, .38], [.7, .38], [.3, .62], [.7, .62], [.3, .86], [.7, .86]],
  9: [[.22, .18], [.5, .18], [.78, .18], [.22, .5], [.5, .5], [.78, .5], [.22, .82], [.5, .82], [.78, .82]] };
const STICKS = { 2: [[.5, .27], [.5, .73]], 3: [[.5, .27], [.3, .73], [.7, .73]], 4: [[.3, .27], [.7, .27], [.3, .73], [.7, .73]],
  5: [[.25, .27], [.75, .27], [.5, .5], [.25, .73], [.75, .73]], 6: [[.24, .27], [.5, .27], [.76, .27], [.24, .73], [.5, .73], [.76, .73]],
  7: [[.5, .16], [.24, .5], [.5, .5], [.76, .5], [.24, .84], [.5, .84], [.76, .84]], 8: [[.2, .27], [.4, .27], [.6, .27], [.8, .27], [.2, .73], [.4, .73], [.6, .73], [.8, .73]],
  9: [[.24, .18], [.5, .18], [.76, .18], [.24, .5], [.5, .5], [.76, .5], [.24, .82], [.5, .82], [.76, .82]] };
const NUMCH = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
function drawFace(x, k, w, h) {
  const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#fffaf0'); gr.addColorStop(1, '#efe6d2');
  x.fillStyle = gr; x.fillRect(0, 0, w, h);
  x.strokeStyle = 'rgba(120,100,70,.25)'; x.lineWidth = 3; x.strokeRect(5, 5, w - 10, h - 10);
  const P = 14, iw = w - 2 * P, ih = h - 2 * P - 10, oy = P + 10;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const s = E.suit(k), n = E.num(k);
  let corner = '';
  if (s === 0) {
    corner = n;
    const cols = ['#1f4e9c', '#2c7a3f', '#c0392b'];
    const r = n === 1 ? 40 : n <= 2 ? 24 : n <= 4 ? 21 : n <= 6 ? 17 : 15;
    DOTS[n].forEach(([u, v], i) => {
      const cx = P + u * iw, cy = oy + v * ih, c = n === 1 ? '#c0392b' : cols[(i + n) % 3];
      x.fillStyle = c; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
      x.fillStyle = '#fffaf0'; x.beginPath(); x.arc(cx, cy, r * 0.62, 0, 7); x.fill();
      x.fillStyle = c; x.beginPath(); x.arc(cx, cy, r * 0.36, 0, 7); x.fill();
      if (n === 1) { x.strokeStyle = '#1f4e9c'; x.lineWidth = 4; x.beginPath(); x.arc(cx, cy, r * 0.8, 0, 7); x.stroke(); }
    });
  } else if (s === 1) {
    corner = n;
    if (n === 1) {
      x.fillStyle = '#2c7a3f'; x.beginPath(); x.ellipse(w / 2, oy + ih * 0.55, 26, 38, 0, 0, 7); x.fill();
      x.fillStyle = '#c0392b'; x.beginPath(); x.arc(w / 2, oy + ih * 0.22, 16, 0, 7); x.fill();
      x.fillStyle = '#1f4e9c'; x.beginPath(); x.moveTo(w / 2 + 10, oy + ih * 0.2); x.lineTo(w / 2 + 30, oy + ih * 0.26); x.lineTo(w / 2 + 12, oy + ih * 0.3); x.fill();
      x.fillStyle = '#fffaf0'; x.beginPath(); x.arc(w / 2 + 4, oy + ih * 0.2, 4, 0, 7); x.fill();
    } else {
      const sh = n <= 4 ? ih * 0.36 : n <= 6 ? ih * 0.34 : ih * 0.26, sw = n === 8 ? 12 : 15;
      STICKS[n].forEach(([u, v], i) => {
        const cx = P + u * iw, cy = oy + v * ih;
        x.fillStyle = (n === 5 || n === 7 || n === 9) && i === (n === 7 ? 0 : (n === 5 ? 2 : 4)) ? '#c0392b' : '#2c7a3f';
        x.beginPath(); x.roundRect ? x.roundRect(cx - sw / 2, cy - sh / 2, sw, sh, 6) : x.rect(cx - sw / 2, cy - sh / 2, sw, sh); x.fill();
        x.fillStyle = 'rgba(255,250,240,.75)'; x.fillRect(cx - sw / 2, cy - 1.5, sw, 3); x.fillRect(cx - 1.5, cy - sh / 2 + 4, 3, sh - 8);
      });
    }
  } else if (s === 2) {
    corner = n;
    x.fillStyle = '#1a2a5a'; x.font = '700 58px "Noto Serif SC", serif'; x.fillText(NUMCH[n - 1], w / 2, oy + ih * 0.27);
    x.fillStyle = '#c0392b'; x.font = '700 60px "Noto Serif SC", serif'; x.fillText('萬', w / 2, oy + ih * 0.72);
  } else if (k < 31) {
    corner = 'ESWN'[k - 27];
    x.fillStyle = '#1a2a5a'; x.font = '700 84px "Noto Serif SC", serif'; x.fillText(WCH[k - 27], w / 2, oy + ih / 2 + 4);
  } else if (k === 31) { corner = 'R'; x.fillStyle = '#c0392b'; x.font = '700 88px "Noto Serif SC", serif'; x.fillText('中', w / 2, oy + ih / 2 + 4); }
  else if (k === 32) { corner = 'G'; x.fillStyle = '#2c7a3f'; x.font = '700 84px "Noto Serif SC", serif'; x.fillText('發', w / 2, oy + ih / 2 + 4); }
  else { corner = 'W'; x.strokeStyle = '#1f4e9c'; x.lineWidth = 6; x.strokeRect(P + 12, oy + 8, iw - 24, ih - 16); x.lineWidth = 3; x.strokeRect(P + 22, oy + 18, iw - 44, ih - 36); }
  x.fillStyle = 'rgba(40,40,40,.62)'; x.font = '600 19px Sora, sans-serif'; x.textAlign = 'left'; x.textBaseline = 'top'; x.fillText(String(corner), 10, 8);
}
function buildFaces() {
  for (let k = 0; k < 34; k++) {
    const t = canvasTex(128, 172, (x, w, h) => drawFace(x, k, w, h));
    if (faceMats[k]) { faceMats[k].map = t; faceMats[k].needsUpdate = true; }
    else faceMats[k] = new THREE.MeshStandardMaterial({ map: t, roughness: 0.35 });
  }
  for (const k in windTexCache) delete windTexCache[k];
}
buildFaces();
Promise.race([Promise.all([document.fonts.load('700 60px "Noto Serif SC"', '萬中發東'), document.fonts.load('600 19px Sora')]), new Promise(r => setTimeout(r, 4000))])
  .then(() => { buildFaces(); layout(); });

const meshes = new Map();
const hlMat = new THREE.MeshStandardMaterial({ color: 0xffe2a8, roughness: 0.4, emissive: 0x5a3a00, emissiveIntensity: 0.6 });
function getMesh(key, spawn) {
  let m = meshes.get(key);
  if (!m) {
    m = new THREE.Mesh(tileGeo, [sideMat, sideMat, sideMat, sideMat, blankMat, backMat]);
    m.castShadow = true; m.receiveShadow = true; m.userData = { tp: new THREE.Vector3(), tq: new THREE.Quaternion() };
    if (spawn) { m.position.copy(spawn.p); m.quaternion.copy(spawn.q); m.userData.fresh = false; } else m.userData.fresh = true;
    scene.add(m); meshes.set(key, m);
  }
  return m;
}
const eul = new THREE.Euler(0, 0, 0, 'YXZ');
function place(key, k, r, lx, ly, lz, rx, opts) {
  opts = opts || {};
  const a = r * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
  const wx = lx * ca + lz * sa, wz = -lx * sa + lz * ca;
  let spawn = null;
  if (opts.from) { const f = opts.from; spawn = { p: new THREE.Vector3(f[0] * ca + f[2] * sa, f[1], -f[0] * sa + f[2] * ca), q: new THREE.Quaternion().setFromEuler(eul.set(0, a, 0, 'YXZ')) }; }
  const m = getMesh(key, spawn);
  m.material[4] = k >= 0 ? faceMats[k] : blankMat;
  m.material[0] = m.material[1] = m.material[2] = m.material[3] = opts.glow ? hlMat : sideMat;
  m.userData.tp.set(wx, ly, wz);
  m.userData.tq.setFromEuler(eul.set(rx, a + (opts.ry || 0), 0, 'YXZ'));
  m.userData.hi = opts.hi; m.userData.seen = true;
  if (m.userData.fresh) { m.position.copy(m.userData.tp); m.quaternion.copy(m.userData.tq); m.userData.fresh = false; }
  return m;
}
const UP = -Math.PI / 2, DOWN = Math.PI / 2;
const HAND_Z = 10.0, MELD_Z = 8.45, DISC_Z = 4.0;
let handMeshes = [];

function layout() {
  for (const m of meshes.values()) m.userData.seen = false;
  handMeshes = [];
  const g = S.g;
  if (g && g.wall) {
    const vs = viewSeat(), me = mySeat(), end = g.ph === 'end';
    for (let s = 0; s < 4; s++) {
      const r = (s - vs + 4) % 4, mine = s === me, h = g.hands[s];
      // melds
      let mx = 6.9;
      const ms = g.melds[s];
      for (let j = ms.length - 1; j >= 0; j--) {
        const m = ms[j], tiles = m.t === 'c' ? [m.k, m.k + 1, m.k + 2] : Array(m.t === 'k' ? 4 : 3).fill(m.k);
        for (let i = tiles.length - 1; i >= 0; i--) {
          const hidden = m.t === 'k' && m.c && (i === 0 || i === 3) && !end;
          place(`m${s}_${j}_${i}`, tiles[i], r, mx - TW / 2, TD / 2, MELD_Z, hidden ? DOWN : UP, { from: [0, 1, HAND_Z] });
          mx -= TW;
        }
        mx -= 0.2;
      }
      // hand
      const n = h.length, sep = g.ph === 'discard' && g.turn === s && g.dr && n % 3 === 2;
      const x0 = -((n + (sep ? 0.4 : 0)) * TW) / 2 + TW / 2 - (ms.length ? 1.2 : 0);
      const occ = {};
      for (let i = 0; i < n; i++) {
        const k = h[i];
        occ[k] = (occ[k] || 0) + 1;
        let x = x0 + i * TW;
        let key = `h${s}_${k}_${occ[k]}`;
        let isDrawn = false;
        if (sep && i === n - 1) { x += 0.4 * TW; }
        if (end) { place(key, k, r, x, TD / 2, HAND_Z - 0.3, UP); continue; }
        if (mine) {
          const lift = S.sel === i ? 0.42 : 0;
          const m = place(key, k, r, x, TH / 2 + lift, HAND_Z + (S.sel === i ? -0.15 : 0), -0.42, { hi: i, glow: S.sel === i });
          handMeshes.push(m);
        } else {
          place(key, -1, r, x, TH / 2, HAND_Z, 0, {});
        }
      }
      // discards
      const d = g.disc[s];
      d.forEach((k, i) => {
        const row = Math.floor(i / 7), col = i % 7;
        const last = g.last && g.last.s === s && i === d.length - 1 && g.ph === 'claim';
        place(`d${s}_${i}`, k, r, (col - 3) * TW, TD / 2, DISC_Z + row * (TH + 0.05), UP, { from: [0, 1.2, HAND_Z], glow: last });
      });
    }
    // wall: 24 stacks (6 per side, pinwheel) face down
    const R = 2.75, wl = g.wall.length, per = 6, stacks = 24;
    for (let i = 0; i < Math.min(wl, stacks * 2); i++) {
      const st = i % stacks, layer = Math.floor(i / stacks), q = Math.floor(st / per), idx = st % per;
      const x = -R - TH / 2 + TW / 2 + idx * TW + 0.35;
      place(`w${i}`, -1, q, x, TD / 2 + layer * TD, R, DOWN, {});
    }
    // wind markers
    for (let r = 0; r < 4; r++) {
      const s = (vs + r) % 4, w = E.swind(g, s), on = g.ph !== 'end' && g.turn === s;
      const m = windMarks[r]; const t = wtex(w, on);
      if (m.material.map !== t) { m.material.map = t; m.material.needsUpdate = true; }
      m.visible = true;
    }
  } else windMarks.forEach(m => m.visible = false);
  for (const [k, m] of meshes) if (!m.userData.seen) { scene.remove(m); meshes.delete(k); }
  renderTags();
}

// name tags
const tagEls = [0, 1, 2, 3].map(() => { const d = document.createElement('div'); d.className = 'tag'; $('tags').append(d); return d; });
const tv = new THREE.Vector3();
function renderTags() {
  const g = S.g;
  tagEls.forEach((el, r) => {
    if (!g || !g.wall) { el.style.display = 'none'; return; }
    const vs = viewSeat(), s = (vs + r) % 4, st = g.seats[s];
    const status = !st.h ? 'computer' : online(st.p) ? '' : 'offline';
    const html = `<i>${WCH[E.swind(g, s)]}</i><span>${esc(st.n.replace(' (computer)', ''))}${s === mySeat() ? ' (you)' : ''}</span><em>${st.sc} pts${status ? ' · ' + status : ''}</em>`;
    if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
    el.style.display = '';
    el.classList.toggle('turn', g.ph !== 'end' && g.turn === s);
    el.classList.toggle('me', r === 0);
    el.dataset.r = r;
  });
}
function placeTags() {
  const w = stage.clientWidth, h = stage.clientHeight;
  tagEls.forEach((el, r) => {
    if (el.style.display === 'none' || r === 0) return;
    const a = r * Math.PI / 2, lz = HAND_Z + 0.6;
    tv.set(lz * Math.sin(a), 2.1, lz * Math.cos(a)).project(camera);
    const ew = el.offsetWidth / 2 + 6;
    el.style.left = Math.round(Math.min(w - ew, Math.max(ew, (tv.x * 0.5 + 0.5) * w))) + 'px';
    el.style.top = Math.round(Math.min(h - 40, Math.max(el.offsetHeight + 60, (-tv.y * 0.5 + 0.5) * h))) + 'px';
  });
}

// camera fit
function resize() {
  const w = stage.clientWidth, h = Math.max(1, stage.clientHeight);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const vf = camera.fov * Math.PI / 180, hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
  const port = camera.aspect < 0.85;
  const need = port ? 7.3 / Math.tan(hf / 2) : Math.max(11.2 / Math.tan(vf / 2), 10.6 / Math.tan(hf / 2));
  const dir = port ? new THREE.Vector3(0, 0.88, 0.48).normalize() : new THREE.Vector3(0, 0.8, 0.6).normalize();
  const look = new THREE.Vector3(0, 0, port ? 4.6 : 2.2);
  camera.position.copy(look).addScaledVector(dir, need);
  camera.lookAt(look);
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);
resize();

// picking
const ray = new THREE.Raycaster(), pv = new THREE.Vector2();
renderer.domElement.addEventListener('pointerdown', ev => {
  const g = S.g, s = mySeat();
  if (!g || s < 0 || g.ph !== 'discard' || g.turn !== s) return;
  const rc = renderer.domElement.getBoundingClientRect();
  pv.set(((ev.clientX - rc.left) / rc.width) * 2 - 1, -((ev.clientY - rc.top) / rc.height) * 2 + 1);
  ray.setFromCamera(pv, camera);
  const hit = ray.intersectObjects(handMeshes, false)[0];
  if (!hit) { if (S.sel >= 0) { S.sel = -1; renderAll(); } return; }
  const i = hit.object.userData.hi;
  if (S.sel === i) { if (!(S.pendV === g.v && !S.host)) myAct({ k: 'd', t: g.hands[s][i] }); }
  else S.sel = i;
  renderAll();
});
renderer.domElement.addEventListener('pointermove', ev => {
  const rc = renderer.domElement.getBoundingClientRect();
  pv.set(((ev.clientX - rc.left) / rc.width) * 2 - 1, -((ev.clientY - rc.top) / rc.height) * 2 + 1);
  ray.setFromCamera(pv, camera);
  renderer.domElement.style.cursor = handMeshes.length && ray.intersectObjects(handMeshes, false).length && S.g && S.g.turn === mySeat() && S.g.ph === 'discard' ? 'pointer' : '';
});
addEventListener('keydown', e => {
  if (e.key === 'Escape') { $('rules').classList.add('hidden'); }
});

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastG = null;
function frame() {
  requestAnimationFrame(frame);
  const f = reduce ? 1 : 0.22;
  for (const m of meshes.values()) { m.position.lerp(m.userData.tp, f); m.quaternion.slerp(m.userData.tq, f); }
  if (S.g !== lastG) { lastG = S.g; }
  placeTags();
  renderer.render(scene, camera);
}
$('loading').remove();
frame();
renderAll();
// expose for testing
window.__jt = S;
}
