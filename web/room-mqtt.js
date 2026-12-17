// Live room through a free public MQTT broker, for the static (GitHub Pages) version.
// Each player keeps one retained message with their state; the broker clears it when they disconnect.
// Gives the game the same small API it uses elsewhere: presence(patch), onPeers(fn), onConnection(fn), peers(), connected().
(function () {
  if (window.claude && window.claude.use) return;
  const BROKER = window.JT_BROKER || 'wss://broker.emqx.io:8084/mqtt';
  const ROOT = 'jade-table-mahjong/v1/';
  const STALE_MS = 75000, BEAT_MS = 20000;
  let roomP = null;
  window.claude = { use: name => name === 'room' ? (roomP || (roomP = connect())) : Promise.resolve(null) };

  function connect() {
    if (!window.mqtt) return Promise.resolve(null);
    let pid = '';
    try { pid = sessionStorage.getItem('jt-pid') || ''; } catch (e) {}
    if (!pid) { pid = Math.random().toString(36).slice(2, 12); try { sessionStorage.setItem('jt-pid', pid); } catch (e) {} }
    const table = ((new URLSearchParams(location.search).get('table') || 'main').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40)) || 'main';
    const base = ROOT + table + '/p/', myTopic = base + pid;
    const peers = new Map(), seen = new Map();
    let mine = {}, isConn = false, snapshot = Object.freeze([]);
    const peerFns = [], connFns = [];
    let pending = { joined: [], left: [], updated: [] }, scheduled = false, pubTimer = null;

    const mk = (peer, presence) => Object.freeze({ peer, by: null, isMe: peer === pid, sameTab: peer === pid, kind: 'viewer', guest: false, presence: Object.freeze(presence || {}), updatedAt: Date.now() });
    function flush() {
      scheduled = false;
      snapshot = Object.freeze([...peers.values()]);
      const ch = { peers: snapshot, joined: pending.joined, left: pending.left, updated: pending.updated };
      pending = { joined: [], left: [], updated: [] };
      peerFns.forEach(f => { try { f(ch); } catch (e) { console.error(e); } });
    }
    function queue(kind, p) { pending[kind].push(p); if (!scheduled) { scheduled = true; setTimeout(flush, 16); } }
    function setConn(c) { if (c === isConn) return; isConn = c; connFns.forEach(f => { try { f(c); } catch (e) {} }); }
    function drop(peer) { const p = peers.get(peer); seen.delete(peer); if (p && peer !== pid) { peers.delete(peer); queue('left', p); } }

    const me0 = mk(pid, mine); peers.set(pid, me0); queue('joined', me0);

    const client = window.mqtt.connect(BROKER, {
      clientId: 'jtm_' + pid + '_' + Math.random().toString(36).slice(2, 6),
      keepalive: 20, reconnectPeriod: 2500, connectTimeout: 15000, clean: true,
      will: { topic: myTopic, payload: '', retain: true, qos: 1 }
    });
    function publishNow() { pubTimer = null; if (client.connected) client.publish(myTopic, JSON.stringify({ p: mine, ts: Date.now() }), { retain: true, qos: 0 }); }
    function publishSoon() { if (!pubTimer) pubTimer = setTimeout(publishNow, 60); }
    client.on('connect', () => {
      client.subscribe(base + '+', { qos: 0 });
      publishNow();
      setConn(true);
    });
    client.on('close', () => setConn(false));
    client.on('offline', () => setConn(false));
    client.on('error', () => {});
    client.on('message', (topic, buf) => {
      if (!topic.startsWith(base)) return;
      const peer = topic.slice(base.length).replace(/[^a-z0-9]/gi, '').slice(0, 24);
      if (!peer || peer === pid) return;
      const s = buf && buf.length ? buf.toString() : '';
      if (!s) { drop(peer); return; }
      let m; try { m = JSON.parse(s); } catch (e) { return; }
      if (!m || typeof m.p !== 'object' || !m.p) return;
      const age = Date.now() - (+m.ts || 0);
      if (age > STALE_MS) return; // leftover from someone who left long ago
      seen.set(peer, Date.now());
      const p = mk(peer, m.p), had = peers.has(peer);
      peers.set(peer, p); queue(had ? 'updated' : 'joined', p);
    });
    setInterval(publishNow, BEAT_MS);
    setInterval(() => { const now = Date.now(); for (const [peer, t] of seen) if (now - t > STALE_MS) drop(peer); }, 10000);
    addEventListener('pagehide', () => { try { client.publish(myTopic, '', { retain: true, qos: 0 }); client.end(true); } catch (e) {} });

    return Promise.resolve({
      presence(patch) {
        const n = Object.assign({}, mine);
        for (const k in patch) { if (patch[k] === null) delete n[k]; else n[k] = JSON.parse(JSON.stringify(patch[k])); }
        mine = n;
        const p = mk(pid, mine); peers.set(pid, p); queue('updated', p);
        publishSoon();
        return Promise.resolve();
      },
      onPeers(fn) { peerFns.push(fn); setTimeout(() => fn({ peers: snapshot, joined: snapshot, left: [], updated: [] }), 0); return () => { const i = peerFns.indexOf(fn); if (i >= 0) peerFns.splice(i, 1); }; },
      onConnection(fn) { connFns.push(fn); setTimeout(() => fn(isConn), 0); return () => { const i = connFns.indexOf(fn); if (i >= 0) connFns.splice(i, 1); }; },
      peers: () => snapshot,
      connected: () => isConn
    });
  }
})();
