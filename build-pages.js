// Builds docs/ (the GitHub Pages version) from public/: same game, live room through a public MQTT broker.
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, 'docs');
fs.mkdirSync(out, { recursive: true });
for (const f of ['engine.js', 'app.js']) fs.copyFileSync(path.join(__dirname, 'public', f), path.join(out, f));
fs.copyFileSync(path.join(__dirname, 'web', 'room-mqtt.js'), path.join(out, 'room-mqtt.js'));
let html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
html = html.replace('<script src="/vendor/three.min.js"></script>', '<script src="https://cdn.jsdelivr.net/npm/three@0.149.0/build/three.min.js"></script>')
  .replace('<script src="room-ws.js"></script>', '<script src="https://cdn.jsdelivr.net/npm/mqtt@5.16.1/dist/mqtt.min.js"></script>\n<script src="room-mqtt.js"></script>');
if (!html.includes('room-mqtt.js') || !html.includes('three@0.149.0')) throw new Error('index.html markers not found');
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log('docs/ built');
