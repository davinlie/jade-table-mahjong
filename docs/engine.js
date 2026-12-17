/* Jade Table mahjong: rules engine, game flow and computer players.
   Tile kinds: 0-8 circles 1-9, 9-17 bamboo 1-9, 18-26 characters 1-9,
   27-30 winds E S W N, 31-33 dragons red green white. */
(function (root) {
'use strict';
const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefgh';
const enc = a => a.map(k => A[k]).join('');
const dec = s => [...(s || '')].map(c => A.indexOf(c)).filter(k => k >= 0);
const suit = k => k < 27 ? (k / 9 | 0) : -1;
const num = k => k < 27 ? k % 9 + 1 : 0;
const isH = k => k >= 27, isD = k => k >= 31, isW = k => k >= 27 && k < 31;
const SUITS = ['Circles', 'Bamboo', 'Characters'];
const HON = ['East wind', 'South wind', 'West wind', 'North wind', 'Red dragon', 'Green dragon', 'White dragon'];
const WIND = ['East', 'South', 'West', 'North'];
const tileName = k => k < 27 ? num(k) + ' ' + SUITS[suit(k)] : HON[k - 27];
const TURN_MS = 30000, CLAIM_MS = 9000, AI_MS = 750, END_MS = 45000;

function counts(h) { const c = new Array(34).fill(0); for (const k of h) c[k]++; return c; }
const sortH = h => h.sort((a, b) => a - b);
function removeN(h, k, n) { for (let i = 0; i < n; i++) { const j = h.indexOf(k); if (j < 0) return false; h.splice(j, 1); } return true; }

/* Sequence rule: any two sequences in a hand must share a suit (circles 1-2-3 with circles 4-5-6)
   or share the same numbers (circles 1-2-3 with bamboo 1-2-3). Circles 1-2-3 with bamboo 4-5-6 is not allowed. */
function chowsOK(starts) {
  for (let i = 0; i < starts.length; i++) for (let j = i + 1; j < starts.length; j++) {
    const a = starts[i], b = starts[j];
    if (suit(a) !== suit(b) && num(a) !== num(b)) return false;
  }
  return true;
}

function sets(cnt, i, acc, cb) {
  while (i < 34 && cnt[i] === 0) i++;
  if (i === 34) { cb(acc.slice()); return; }
  if (cnt[i] >= 3) { cnt[i] -= 3; acc.push({ t: 'p', k: i, c: true }); sets(cnt, i, acc, cb); acc.pop(); cnt[i] += 3; }
  if (i < 27 && i % 9 <= 6 && cnt[i + 1] && cnt[i + 2]) {
    cnt[i]--; cnt[i + 1]--; cnt[i + 2]--; acc.push({ t: 'c', k: i, c: true });
    sets(cnt, i, acc, cb);
    acc.pop(); cnt[i]++; cnt[i + 1]++; cnt[i + 2]++;
  }
}

function suitPats(kinds) {
  const s = new Set(); let hon = false;
  for (const k of kinds) { if (isH(k)) hon = true; else s.add(suit(k)); }
  if (s.size === 0) return [['All honors', 10]];
  if (s.size === 1 && !hon) return [['Pure one suit', 7]];
  if (s.size === 1) return [['Mixed one suit', 3]];
  return [];
}

function stdPats(all, pair, ctx) {
  const pats = [];
  const kinds = all.map(m => m.k).concat([pair]);
  pats.push(...suitPats(kinds));
  const chows = all.filter(m => m.t === 'c'), pungs = all.filter(m => m.t !== 'c');
  if (pungs.length === 4) pats.push(['All pungs', 3]);
  const valuePair = isD(pair) || pair === 27 + ctx.sw || pair === 27 + ctx.rw;
  if (chows.length === 4 && !valuePair) pats.push(['All sequences', 1]);
  for (const m of pungs) {
    if (isD(m.k)) pats.push([HON[m.k - 27] + ' pung', 1]);
    if (m.k === 27 + ctx.sw) pats.push(['Seat wind pung', 1]);
    if (m.k === 27 + ctx.rw) pats.push(['Prevailing wind pung', 1]);
  }
  const dp = pungs.filter(m => isD(m.k)).length, wp = pungs.filter(m => isW(m.k)).length;
  if (dp === 3) pats.push(['Big three dragons', 8]); else if (dp === 2 && isD(pair)) pats.push(['Small three dragons', 5]);
  if (wp === 4) pats.push(['Big four winds', 13]); else if (wp === 3 && isW(pair)) pats.push(['Small four winds', 10]);
  return pats;
}

/* Returns {fan, pats} for the best legal win, {fan:0, why} for a complete hand that is not allowed,
   or null when the tiles do not form a complete hand. */
function evaluate(hand, melds, ctx) {
  const cnt = counts(hand);
  let best = null, complete = false, seqBlocked = false;
  const consider = pats => {
    complete = true;
    const q = pats.reduce((s, p) => s + p[1], 0);
    if (q < 1) return;
    const bonus = [];
    if (ctx.self) bonus.push(['Self-drawn', 1]);
    if (melds.every(m => m.c)) bonus.push(['Concealed hand', 1]);
    if (ctx.last) bonus.push([ctx.self ? 'Last tile of the wall' : 'Last discard', 1]);
    if (ctx.kr) bonus.push(['Win on kong replacement', 1]);
    const all = pats.concat(bonus);
    const fan = Math.min(13, all.reduce((s, p) => s + p[1], 0));
    if (!best || fan > best.fan) best = { fan, pats: all };
  };
  if (hand.length % 3 === 2) {
    for (let p = 0; p < 34; p++) if (cnt[p] >= 2) {
      cnt[p] -= 2;
      sets(cnt, 0, [], S => {
        const all = melds.concat(S);
        if (!chowsOK(all.filter(m => m.t === 'c').map(m => m.k))) { seqBlocked = true; return; }
        consider(stdPats(all, p, ctx));
      });
      cnt[p] += 2;
    }
  }
  if (melds.length === 0 && hand.length === 14) {
    if (cnt.every(c => c === 0 || c === 2)) consider([['Seven pairs', 4], ...suitPats(hand)]);
    const orph = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    if (orph.every(k => cnt[k] >= 1) && orph.reduce((s, k) => s + cnt[k], 0) === 14) consider([['Thirteen orphans', 13]]);
  }
  if (best) return best;
  if (complete) return { fan: 0, why: 'chicken' };
  if (seqBlocked) return { fan: 0, why: 'sequence' };
  return null;
}

/* ---------------- game flow (run by the host) ---------------- */
const rwind = g => (g.rot >> 2) & 3;
const swind = (g, s) => (s - g.dealer + 4) & 3;
const ctxFor = (g, s, extra) => Object.assign({ sw: swind(g, s), rw: rwind(g) }, extra);

function newGame(seats, now) {
  return { st: now, v: 0, rot: 0, dealer: 0, hn: 0, nx: 0, dl: 0, ph: 'idle',
    seats: seats.map(s => ({ n: s.n, p: s.p || null, h: !!s.h, sc: 0 })) };
}

function startRound(g, now, rng) {
  rng = rng || Math.random;
  const w = [];
  for (let k = 0; k < 34; k++) for (let i = 0; i < 4; i++) w.push(k);
  for (let i = w.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [w[i], w[j]] = [w[j], w[i]]; }
  g.wall = w; g.hands = [[], [], [], []]; g.melds = [[], [], [], []]; g.disc = [[], [], [], []];
  for (let r = 0; r < 13; r++) for (let s = 0; s < 4; s++) g.hands[(g.dealer + s) % 4].push(w.shift());
  g.hands[g.dealer].push(w.shift());
  g.hands.forEach(sortH);
  Object.assign(g, { turn: g.dealer, ph: 'discard', dr: true, kr: false, last: null, cl: null, res: null,
    dl: now + TURN_MS, nx: now + 1400, hn: g.hn + 1, log: g.seats[g.dealer].n + ' deals as East' });
}

function selfOptions(g, s) {
  if (g.ph !== 'discard' || g.turn !== s) return null;
  const o = { discard: true, tsumo: null, kongs: [] };
  if (g.dr) {
    o.tsumo = evaluate(g.hands[s], g.melds[s], ctxFor(g, s, { self: true, last: g.wall.length === 0, kr: g.kr }));
    if (g.wall.length) {
      const c = counts(g.hands[s]);
      for (let k = 0; k < 34; k++) if (c[k] === 4) o.kongs.push({ k, add: false });
      for (const m of g.melds[s]) if (m.t === 'p' && c[m.k]) o.kongs.push({ k: m.k, add: true });
    }
  }
  return o;
}

function claimOptions(g, s, d, k) {
  const h = g.hands[s], c = counts(h), o = { win: 0, pung: false, kong: false, chow: [] };
  const r = evaluate(h.concat([k]), g.melds[s], ctxFor(g, s, { last: g.wall.length === 0 }));
  if (r && r.fan > 0) o.win = r.fan;
  if (g.wall.length) {
    o.pung = c[k] >= 2; o.kong = c[k] >= 3;
    if (s === (d + 1) % 4 && k < 27) {
      const have = g.melds[s].filter(m => m.t === 'c').map(m => m.k);
      for (const a of [k - 2, k - 1, k]) {
        if (a < 0 || suit(a) !== suit(k) || suit(a + 2) !== suit(k)) continue;
        const need = [a, a + 1, a + 2].filter(x => x !== k);
        const cc = c.slice(); if (!need.every(x => cc[x]-- > 0)) continue;
        if (chowsOK(have.concat([a]))) o.chow.push(a);
      }
    }
  }
  return (o.win || o.pung || o.kong || o.chow.length) ? o : null;
}

function nextDraw(g, s, now) {
  if (!g.wall.length) { g.ph = 'end'; g.res = { draw: true }; g.dl = now + END_MS; g.log = 'The wall is empty: this hand is a draw'; return; }
  g.hands[s].push(g.wall.shift()); sortH(g.hands[s]);
  Object.assign(g, { turn: s, ph: 'discard', dr: true, kr: false, cl: null, dl: now + TURN_MS, nx: now + AI_MS });
}

function win(g, s, from, r, k, now) {
  const fan = r.fan, pay = [0, 0, 0, 0];
  if (from < 0) { for (let i = 0; i < 4; i++) if (i !== s) { pay[i] = -fan; pay[s] += fan; } }
  else { pay[from] = -3 * fan; pay[s] = 3 * fan; }
  pay.forEach((p, i) => g.seats[i].sc += p);
  g.ph = 'end'; g.cl = null;
  g.res = { w: s, f: from, fan, pats: r.pats, k, pay };
  g.dl = now + END_MS;
  g.log = g.seats[s].n + (from < 0 ? ' wins by self-draw' : ' wins on ' + g.seats[from].n + "'s discard");
}

function act(g, s, a, now) {
  if (!a || s < 0) return false;
  if (a.k === 'next') { return false; } // handled by host (needs waiting list)
  if (a.k === 'd' || a.k === 'tsumo' || a.k === 'kong') {
    const o = selfOptions(g, s); if (!o) return false;
    const h = g.hands[s];
    if (a.k === 'tsumo') {
      if (!o.tsumo || !(o.tsumo.fan > 0)) return false;
      win(g, s, -1, o.tsumo, h[h.length - 1], now); return true;
    }
    if (a.k === 'kong') {
      const kg = o.kongs.find(x => x.k === a.t); if (!kg) return false;
      if (kg.add) { removeN(h, a.t, 1); g.melds[s].find(m => m.t === 'p' && m.k === a.t).t = 'k'; }
      else { removeN(h, a.t, 4); g.melds[s].push({ t: 'k', k: a.t, c: true }); }
      h.push(g.wall.pop()); sortH(h);
      Object.assign(g, { dr: true, kr: true, dl: now + TURN_MS, nx: now + AI_MS, log: g.seats[s].n + ' declares a kong of ' + tileName(a.t) });
      return true;
    }
    if (!h.includes(a.t)) return false;
    removeN(h, a.t, 1); sortH(h); g.disc[s].push(a.t);
    g.last = { s, k: a.t }; g.dr = false; g.kr = false;
    g.log = g.seats[s].n + ' discards ' + tileName(a.t);
    const e = {};
    for (let i = 1; i < 4; i++) { const t = (s + i) % 4, o2 = claimOptions(g, t, s, a.t); if (o2) e[t] = o2; }
    if (Object.keys(e).length) { g.ph = 'claim'; g.cl = { e, r: {} }; g.dl = now + CLAIM_MS; g.nx = now + AI_MS; }
    else nextDraw(g, (s + 1) % 4, now);
    return true;
  }
  if (a.k === 'claim') {
    if (g.ph !== 'claim' || !g.cl) return false;
    const e = g.cl.e[s]; if (!e || g.cl.r[s]) return false;
    const c = a.c;
    if (c === 'win' && !e.win) return false;
    if ((c === 'pung' && !e.pung) || (c === 'kong' && !e.kong)) return false;
    if (c === 'chow' && !e.chow.includes(a.a)) return false;
    if (!['win', 'pung', 'kong', 'chow', 'pass'].includes(c)) return false;
    g.cl.r[s] = { c, a: a.a };
    resolve(g, now, false);
    return true;
  }
  return false;
}

function resolve(g, now, force) {
  const cl = g.cl, seatsE = Object.keys(cl.e).map(Number);
  if (!force && !seatsE.every(s => cl.r[s])) {
    // Resolve early if the best answered claim already beats everything still open.
    return false;
  }
  const d = g.last.s, k = g.last.k, order = [1, 2, 3].map(i => (d + i) % 4);
  const R = s => cl.r[s] || { c: 'pass' };
  let s = order.find(x => R(x).c === 'win');
  if (s !== undefined) {
    g.disc[d].pop();
    const h = g.hands[s].concat([k]); sortH(h);
    const r = evaluate(h, g.melds[s], ctxFor(g, s, { last: g.wall.length === 0 }));
    g.hands[s] = h; win(g, s, d, r, k, now); return true;
  }
  s = order.find(x => R(x).c === 'pung' || R(x).c === 'kong');
  if (s !== undefined) {
    const kong = R(s).c === 'kong', h = g.hands[s];
    g.disc[d].pop(); removeN(h, k, kong ? 3 : 2);
    g.melds[s].push({ t: kong ? 'k' : 'p', k, c: false, f: d });
    Object.assign(g, { turn: s, ph: 'discard', dr: false, kr: false, cl: null, dl: now + TURN_MS, nx: now + AI_MS,
      log: g.seats[s].n + (kong ? ' kongs ' : ' pungs ') + tileName(k) });
    if (kong) { h.push(g.wall.pop()); sortH(h); g.dr = true; g.kr = true; }
    return true;
  }
  s = order.find(x => R(x).c === 'chow');
  if (s !== undefined) {
    const a = R(s).a, h = g.hands[s];
    g.disc[d].pop();
    [a, a + 1, a + 2].filter(x => x !== k).forEach(x => removeN(h, x, 1));
    g.melds[s].push({ t: 'c', k: a, c: false, f: d });
    Object.assign(g, { turn: s, ph: 'discard', dr: false, kr: false, cl: null, dl: now + TURN_MS, nx: now + AI_MS,
      log: g.seats[s].n + ' takes a sequence ' + num(a) + '-' + (num(a) + 2) + ' ' + SUITS[suit(a)] });
    return true;
  }
  nextDraw(g, (d + 1) % 4, now);
  return true;
}

function nextRound(g, now, waiting, rng) {
  if (g.ph !== 'end') return false;
  if (!g.res || g.res.draw || g.res.w !== g.dealer) { if (!(g.res && g.res.draw)) { g.dealer = (g.dealer + 1) % 4; g.rot++; } }
  const wq = (waiting || []).slice();
  g.seats.forEach(st => { if (!st.h && wq.length) { const w = wq.shift(); st.n = w.n; st.p = w.p; st.h = true; } });
  startRound(g, now, rng);
  return true;
}

/* ---------------- computer players ---------------- */
function seenCounts(g) {
  const c = new Array(34).fill(0);
  g.disc.forEach(d => d.forEach(k => c[k]++));
  g.melds.forEach(ms => ms.forEach(m => { if (m.t === 'c') { c[m.k]++; c[m.k + 1]++; c[m.k + 2]++; } else c[m.k] += m.t === 'k' ? 4 : 3; }));
  return c;
}
function targetSuit(h, melds) {
  const ex = new Set(melds.filter(m => m.k < 27).map(m => suit(m.k)));
  if (ex.size > 1) return -1;
  if (ex.size === 1) return [...ex][0];
  const n = [0, 0, 0]; h.forEach(k => { if (k < 27) n[suit(k)]++; });
  return n.indexOf(Math.max(...n));
}
function tileValue(k, cnt, ts, ctx, seen, pairy) {
  let v = 0; const c = cnt[k];
  if (c >= 3) v += 7; else if (c === 2) v += pairy ? 5 : 4;
  if (k < 27) {
    const n = k % 9, w = pairy ? 0.5 : 1;
    if (n > 0 && cnt[k - 1]) v += 1.6 * w; if (n < 8 && cnt[k + 1]) v += 1.6 * w;
    if (n > 1 && cnt[k - 2]) v += 0.7 * w; if (n < 7 && cnt[k + 2]) v += 0.7 * w;
    if (ts >= 0 && suit(k) !== ts) v -= 3;
    if (n === 0 || n === 8) v -= 0.3;
  } else {
    v += isD(k) ? 1.4 : (k === 27 + ctx.sw || k === 27 + ctx.rw) ? 1.1 : 0.4;
    if (c === 1 && seen[k] >= 2) v -= 1.5;
  }
  return v;
}
function aiDiscard(g, s) {
  const h = g.hands[s], cnt = counts(h), ts = targetSuit(h, g.melds[s]), seen = seenCounts(g), ctx = ctxFor(g, s, {});
  const pairy = cnt.filter(c => c >= 2).length >= 4;
  let best = h[h.length - 1], bv = Infinity;
  for (const k of new Set(h)) { const v = tileValue(k, cnt, ts, ctx, seen, pairy) + Math.random() * 0.05; if (v < bv) { bv = v; best = k; } }
  return best;
}
function aiTurn(g, s, now) {
  const o = selfOptions(g, s); if (!o) return false;
  if (o.tsumo && o.tsumo.fan > 0) return act(g, s, { k: 'tsumo' }, now);
  const ts = targetSuit(g.hands[s], g.melds[s]);
  const kg = o.kongs.find(x => isH(x.k) || suit(x.k) === ts);
  if (kg) return act(g, s, { k: 'kong', t: kg.k }, now);
  return act(g, s, { k: 'd', t: aiDiscard(g, s) }, now);
}
function aiClaim(g, s) {
  const e = g.cl.e[s], k = g.last.k;
  if (e.win) return { c: 'win' };
  const ts = targetSuit(g.hands[s], g.melds[s]);
  const good = isD(k) || k === 27 + swind(g, s) || k === 27 + rwind(g) || (isW(k) && ts >= 0) || suit(k) === ts;
  if (e.kong && good) return { c: 'kong' };
  if (e.pung && good) return { c: 'pung' };
  if (e.chow.length && ts >= 0 && suit(k) === ts && Math.random() < 0.8) return { c: 'chow', a: e.chow[0] };
  return { c: 'pass' };
}

/* One host step: computer moves, offline players, timeouts. auto(s) says whether seat s is played by the computer. */
function tick(g, now, auto, waitingFn) {
  if (g.ph === 'discard') {
    const s = g.turn;
    if ((auto(s) && now >= g.nx) || now >= g.dl) return aiTurn(g, s, now);
    return false;
  }
  if (g.ph === 'claim') {
    let ch = false;
    if (now >= g.nx) for (const s of Object.keys(g.cl.e).map(Number)) {
      if (!g.cl.r[s] && auto(s)) { g.cl.r[s] = aiClaim(g, s); ch = true; }
    }
    if (now >= g.dl) return resolve(g, now, true) || ch;
    if (ch) { resolve(g, now, false); return true; }
    return false;
  }
  if (g.ph === 'end' && now >= g.dl) {
    const anyHuman = g.seats.some((st, i) => !auto(i));
    if (!anyHuman && !waitingFn) return false;
    return nextRound(g, now, waitingFn ? waitingFn() : []);
  }
  return false;
}

/* ---------------- wire format ---------------- */
const encM = m => (m.t === 'k' && m.c ? 'K' : m.t) + A[m.k] + (m.f !== undefined ? m.f : '');
const decM = s => ({ t: s[0] === 'K' ? 'k' : s[0], k: A.indexOf(s[1]), c: s[0] === 'K', f: s.length > 2 ? +s[2] : undefined });
function pack(g, now) {
  const o = Object.assign({}, g);
  o.now = now;
  if (g.wall) {
    o.wall = enc(g.wall); o.hands = g.hands.map(enc); o.disc = g.disc.map(enc);
    o.melds = g.melds.map(ms => ms.map(encM).join(','));
  }
  o.seats = g.seats.map(s => [s.n, s.p, s.h ? 1 : 0, s.sc]);
  return o;
}
function unpack(o, localNow) {
  const g = Object.assign({}, o), off = localNow - (o.now || localNow);
  g.seats = o.seats.map(a => ({ n: String(a[0] || '').slice(0, 20), p: a[1], h: !!a[2], sc: +a[3] || 0 }));
  if (typeof o.wall === 'string') {
    g.wall = dec(o.wall); g.hands = o.hands.map(dec); g.disc = o.disc.map(dec);
    g.melds = o.melds.map(s => s ? s.split(',').map(decM) : []);
  }
  g.dl = (o.dl || 0) + off; g.nx = (o.nx || 0) + off;
  delete g.now;
  return g;
}

const api = { A, enc, dec, suit, num, isH, isD, isW, tileName, SUITS, WIND, counts, chowsOK, evaluate,
  newGame, startRound, selfOptions, claimOptions, act, resolve, nextRound, tick, aiTurn, aiClaim, aiDiscard,
  swind, rwind, pack, unpack, TURN_MS, CLAIM_MS };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MJ = api;
})(typeof self !== 'undefined' ? self : this);
