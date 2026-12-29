/* Makes public/pois.js: hotels, shops, hospitals, temples, banks, areas and other named spots in Shivamogga,
   taken once from OpenStreetMap so that searching them needs no internet and sends nothing anywhere.
   Run again to refresh:   node tools/fetch-places.js            (downloads from the Overpass API)
   Or from a saved file:   node tools/fetch-places.js saved.json
   Data © OpenStreetMap contributors, ODbL. */
'use strict';
const fs = require('node:fs'), path = require('node:path');
const BOX = '13.868,75.462,14.002,75.628';
const QUERY = `[out:json][timeout:90];(${['amenity', 'shop', 'tourism', 'leisure', 'office', 'healthcare', 'historic'].map(k => `nwr["name"]["${k}"](${BOX});`).join('')}nwr["name"]["place"~"suburb|neighbourhood|quarter|village|hamlet|locality"](${BOX}););out center tags;`;

/* One short kind per place. The app shows it in English or Kannada. */
function kindOf(t) {
  const a = t.amenity, to = t.tourism, l = t.leisure;
  if (['hotel', 'guest_house', 'hostel', 'motel'].includes(to)) return 'hotel';
  if (['restaurant', 'fast_food', 'cafe', 'bar', 'food_court'].includes(a) || to === 'restaurant') return 'food';
  if (['hospital'].includes(a)) return 'hospital';
  if (['clinic', 'doctors', 'dentist', 'blood_bank'].includes(a) || t.healthcare) return 'clinic';
  if (a === 'pharmacy' || t.shop === 'chemist') return 'pharmacy';
  if (a === 'bank') return 'bank';
  if (a === 'atm') return 'atm';
  if (a === 'place_of_worship') return { hindu: 'temple', muslim: 'mosque', christian: 'church', jain: 'jain' }[t.religion] || 'worship';
  if (['college', 'university'].includes(a)) return 'college';
  if (['school', 'kindergarten'].includes(a)) return 'school';
  if (a === 'fuel') return 'fuel';
  if (['bus_station'].includes(a)) return 'bus';
  if (a === 'marketplace') return 'market';
  if (['cinema', 'theatre'].includes(a)) return 'cinema';
  if (['park', 'garden', 'playground', 'nature_reserve'].includes(l) || to === 'zoo') return 'park';
  if (['pitch', 'stadium', 'sports_centre'].includes(l)) return 'sports';
  if (['townhall', 'police', 'fire_station', 'public_building', 'courthouse', 'post_office', 'library'].includes(a) || t.office === 'government') return 'govt';
  if (t.office) return 'office';
  if (t.shop) return 'shop';
  if (['village', 'hamlet'].includes(t.place)) return 'village';
  if (t.place) return 'area';
  if (to === 'museum' || t.historic) return 'sight';
  if (['recycling', 'car_wash', 'taxi', 'parking', 'toilets', 'prison', 'waste_disposal'].includes(a)) return null;
  return 'place';
}
const kmBetween = (a, b) => { const R = 6371, r = x => x * Math.PI / 180, dLa = r(b[0] - a[0]), dLo = r(b[1] - a[1]); return 2 * R * Math.asin(Math.sqrt(Math.sin(dLa / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dLo / 2) ** 2)); };
const clean = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60);

async function main() {
  const file = process.argv[2];
  const data = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : await (await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'public-eye-demo/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(QUERY) })).json();
  const out = [];
  for (const e of data.elements) {
    const t = e.tags || {}, lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon, kind = kindOf(t); if (!kind || !isFinite(lat)) continue;
    let en = clean(t['name:en'] || t.name), kn = clean(t['name:kn']);
    if (/[ಀ-೿]/.test(en)) { kn = kn || en; en = clean(t['name:en'] || t['int_name'] || en); }
    const p = [en, kn && kn !== en ? kn : '', +lat.toFixed(5), +lng.toFixed(5), kind];
    if (out.some(q => q[0].toLowerCase() === en.toLowerCase() && kmBetween([q[2], q[3]], [p[2], p[3]]) < 0.15)) continue;
    out.push(p);
  }
  out.sort((a, b) => a[0].localeCompare(b[0]));
  const js = `/* Named spots in Shivamogga for place search: [English name, Kannada name, lat, lng, kind].\n   Made by tools/fetch-places.js on ${new Date().toISOString().slice(0, 10)}. Data © OpenStreetMap contributors, ODbL. */\nself.POIS = ${JSON.stringify(out)};\n`;
  fs.writeFileSync(path.join(__dirname, '../public/pois.js'), js);
  console.log('Wrote', out.length, 'places to public/pois.js');
}
main().catch(e => { console.error('Could not make the place list:', e.message); process.exit(1); });
