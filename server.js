// Jade Table Mahjong: static files + a small live "room" relay (presence per player) over WebSocket.
// The game logic runs in the browsers: one player's page keeps the table running and shares it.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const THREE = path.join(__dirname, 'node_modules', 'three', 'build', 'three.min.js');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
const MAX_PRESENCE = 16 * 1024, MAX_ROOM = 64, MAX_MSG_PER_SEC = 60;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); return; }
  let file = url.pathname === '/vendor/three.min.js' ? THREE : path.join(PUB, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
  if (file !== THREE && !file.startsWith(PUB + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': file.endsWith('.html') ? 'no-cache' : 'public, max-age=300' });
    res.end(buf);
  });
});

const rooms = new Map(); // name -> Map(peerId -> {ws, presence})
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function broadcast(room, msg, except) { for (const [id, p] of room) if (id !== except) send(p.ws, msg); }

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://x');
  const name = (url.searchParams.get('table') || 'main').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40) || 'main';
  let room = rooms.get(name);
  if (!room) { room = new Map(); rooms.set(name, room); }
  if (room.size >= MAX_ROOM) { send(ws, { t: 'full' }); ws.close(); return; }
  let id = (url.searchParams.get('pid') || '').replace(/[^a-z0-9]/gi, '').slice(0, 24);
  if (!id || room.has(id)) id = crypto.randomBytes(8).toString('hex');
  const me = { ws, presence: {} };
  room.set(id, me);
  send(ws, { t: 'hello', you: id, peers: [...room].map(([p, v]) => ({ peer: p, presence: v.presence })) });
  broadcast(room, { t: 'join', peer: id, presence: {} }, id);

  let count = 0, windowStart = Date.now();
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', data => {
    const now = Date.now();
    if (now - windowStart > 1000) { windowStart = now; count = 0; }
    if (++count > MAX_MSG_PER_SEC) return;
    let m; try { m = JSON.parse(data); } catch (e) { return; }
    if (!m || m.t !== 'pres' || typeof m.p !== 'object' || !m.p) return;
    const next = m.full ? {} : Object.assign({}, me.presence);
    for (const [k, v] of Object.entries(m.p)) { if (v === null) delete next[k]; else next[k] = v; }
    if (JSON.stringify(next).length > MAX_PRESENCE) { send(ws, { t: 'err', code: 'too_big' }); return; }
    me.presence = next;
    broadcast(room, { t: 'pres', peer: id, presence: next });
  });
  ws.on('close', () => {
    if (room.get(id) === me) room.delete(id);
    broadcast(room, { t: 'leave', peer: id });
    if (!room.size) rooms.delete(name);
  });
});

setInterval(() => {
  for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
}, 20000);

server.listen(PORT, () => console.log('Jade Table Mahjong on port ' + PORT));
