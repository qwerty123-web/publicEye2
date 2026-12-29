/* Makes public/roadnet.js: the drivable roads of Shivamogga, so routes follow real roads and road distances
   can be worked out for any two points, without internet and without sending passengers' places anywhere.
   Run again to refresh:   node tools/fetch-roads.js            (downloads from the Overpass API)
   Or from a saved file:   node tools/fetch-roads.js saved.json
   Data © OpenStreetMap contributors, ODbL. */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const BOX = '13.868,75.462,14.002,75.628';
const KINDS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';
const QUERY = `[out:json][timeout:150];way["highway"~"^(${KINDS})$"](${BOX})->.w;.w out body qt;node(w.w);out skel qt;`;

/* Same compact number code as Google's encoded polylines: small signed numbers become 1 to 3 characters. */
const enc = n => { let v = n < 0 ? ~(n << 1) : n << 1, s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };

async function main() {
  const file = process.argv[2];
  const data = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : await (await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'public-eye-demo/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(QUERY) })).json();
  const pos = new Map(); for (const e of data.elements) if (e.type === 'node') pos.set(e.id, [Math.round(e.lat * 1e5), Math.round(e.lon * 1e5)]);
  const ways = data.elements.filter(e => e.type === 'way' && e.nodes && e.nodes.length > 1).map(w => ({ nodes: w.nodes.filter(n => pos.has(n)), dir: w.tags.oneway === 'yes' || w.tags.oneway === 'true' || w.tags.junction === 'roundabout' ? 1 : w.tags.oneway === '-1' ? -1 : 0 })).filter(w => w.nodes.length > 1);
  // keep only the big connected road network, so every point can reach every other
  const parent = new Map(), find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (const w of ways) for (const n of w.nodes) if (!parent.has(n)) parent.set(n, n);
  for (const w of ways) for (let i = 1; i < w.nodes.length; i++) { const a = find(w.nodes[0]), b = find(w.nodes[i]); if (a !== b) parent.set(a, b); }
  const size = new Map(); for (const n of parent.keys()) { const r = find(n); size.set(r, (size.get(r) || 0) + 1); }
  const main = [...size.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const keep = ways.filter(w => find(w.nodes[0]) === main);
  // number the points in the order the streets use them, so most steps between neighbours are tiny
  const index = new Map(), order = []; for (const w of keep) for (const n of w.nodes) if (!index.has(n)) { index.set(n, order.length); order.push(n); }
  let nodes = '', py = 0, px = 0; for (const n of order) { const [y, x] = pos.get(n); nodes += enc(y - py) + enc(x - px); py = y; px = x; }
  let wayStr = ''; for (const w of keep) { wayStr += enc(w.nodes.length) + enc(w.dir); let p = 0; for (const n of w.nodes) { const i = index.get(n); wayStr += enc(i - p); p = i; } }
  const out = `/* Drivable roads of Shivamogga for routing: ${order.length} points on ${keep.length} roads (${keep.filter(w => w.dir).length} one-way).
   Made by tools/fetch-roads.js on ${new Date().toISOString().slice(0, 10)}. Data © OpenStreetMap contributors, ODbL. */
(function (g) { const net = { nodes: ${JSON.stringify(nodes)}, ways: ${JSON.stringify(wayStr)} }; if (typeof module === 'object' && module.exports) module.exports = net; else g.ROADNET = net; })(this);
`;
  fs.writeFileSync(path.join(__dirname, '../public/roadnet.js'), out);
  console.log('Wrote', order.length, 'points on', keep.length, 'roads to public/roadnet.js (' + Math.round(out.length / 1024) + ' KB). Dropped', ways.length - keep.length, 'roads not joined to the main network.');
}
main().catch(e => { console.error('Could not make the road network:', e.message); process.exit(1); });
