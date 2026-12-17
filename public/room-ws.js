// Live room over this site's WebSocket. Gives the game the same small API it uses on claude.ai:
// presence(patch), onPeers(fn), onConnection(fn), peers(), connected().
(function () {
  if (window.claude && window.claude.use) return;
  let roomP = null;
  window.claude = { use: name => name === 'room' ? (roomP || (roomP = connect())) : Promise.resolve(null) };

  function connect() {
    let pid = '';
    try { pid = sessionStorage.getItem('jt-pid') || ''; if (!pid) { pid = Math.random().toString(36).slice(2, 12); sessionStorage.setItem('jt-pid', pid); } } catch (e) {}
    const table = new URLSearchParams(location.search).get('table') || 'main';
    const peers = new Map(); // peer -> frozen Peer
    let me = null, mine = {}, ws = null, isConn = false, snapshot = Object.freeze([]), retry = 0;
    const peerFns = [], connFns = [];
    let pending = { joined: [], left: [], updated: [] }, scheduled = false;

    const mk = (peer, presence) => Object.freeze({ peer, by: null, isMe: peer === me, sameTab: peer === me, kind: 'viewer', guest: false, presence: Object.freeze(presence || {}), updatedAt: Date.now() });
    function flush() {
      scheduled = false;
      snapshot = Object.freeze([...peers.values()]);
      const ch = { peers: snapshot, joined: pending.joined, left: pending.left, updated: pending.updated };
      pending = { joined: [], left: [], updated: [] };
      peerFns.forEach(f => { try { f(ch); } catch (e) { console.error(e); } });
    }
    function queue(kind, p) { pending[kind].push(p); if (!scheduled) { scheduled = true; requestAnimationFrame ? setTimeout(flush, 16) : setTimeout(flush, 0); } }
    function setConn(c) { if (c === isConn) return; isConn = c; connFns.forEach(f => { try { f(c); } catch (e) {} }); }

    function open() {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${proto}//${location.host}/ws?table=${encodeURIComponent(table)}&pid=${encodeURIComponent(pid)}`);
      ws.onmessage = ev => {
        let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.t === 'hello') {
          retry = 0;
          for (const p of peers.values()) queue('left', p);
          peers.clear();
          me = m.you;
          for (const x of m.peers) { const p = mk(x.peer, x.peer === me ? mine : x.presence); peers.set(x.peer, p); queue('joined', p); }
          setConn(true);
          if (Object.keys(mine).length) ws.send(JSON.stringify({ t: 'pres', p: mine, full: true }));
        } else if (m.t === 'join') { if (m.peer === me) return; const p = mk(m.peer, m.presence); peers.set(m.peer, p); queue('joined', p); }
        else if (m.t === 'pres') {
          if (m.peer === me) return;
          const p = mk(m.peer, m.presence); const had = peers.has(m.peer); peers.set(m.peer, p); queue(had ? 'updated' : 'joined', p);
        } else if (m.t === 'leave') { const p = peers.get(m.peer); if (p) { peers.delete(m.peer); queue('left', p); } }
      };
      ws.onclose = () => {
        setConn(false);
        retry = Math.min(retry + 1, 6);
        setTimeout(open, 500 * retry);
      };
    }
    open();

    const api = {
      presence(patch) {
        const n = Object.assign({}, mine);
        for (const k in patch) { if (patch[k] === null) delete n[k]; else n[k] = JSON.parse(JSON.stringify(patch[k])); }
        mine = n;
        if (me) { const p = mk(me, mine); peers.set(me, p); queue('updated', p); }
        if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'pres', p: patch }));
        return Promise.resolve();
      },
      onPeers(fn) { peerFns.push(fn); if (snapshot.length) setTimeout(() => fn({ peers: snapshot, joined: snapshot, left: [], updated: [] }), 0); return () => { const i = peerFns.indexOf(fn); if (i >= 0) peerFns.splice(i, 1); }; },
      onConnection(fn) { connFns.push(fn); setTimeout(() => fn(isConn), 0); return () => { const i = connFns.indexOf(fn); if (i >= 0) connFns.splice(i, 1); }; },
      peers: () => snapshot,
      connected: () => isConn
    };
    return Promise.resolve(api);
  }
})();
