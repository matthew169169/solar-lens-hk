// Rebuild the supplied studies from the exported probability maps with the app's own contouring.
// node research/location-factor/build_studies.mjs <fields-dir>
import { readFileSync, writeFileSync } from 'node:fs';
import { contourField } from '../../src/postprocess.js';
import { polygonArea } from '../../src/geometry.js';
import { LOCATIONS } from '../../src/locations.js';
import { MODEL } from '../../src/models.js';
import { factorOf } from '../../src/factor.js';
const dir = process.argv[2], W = 5000, H = 4000, G = MODEL.workingGsd;
const index = JSON.parse(readFileSync(`${dir}/index.json`)), demo = new URL('../../public/demo/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', demo)));
for (const pair of manifest.pairs) {
  const file = new URL(`${pair.id}.json`, demo), study = JSON.parse(readFileSync(file)), place = LOCATIONS.find(l => l.id === pair.id);
  study.title = pair.title = place.title;
  study.images.forEach((image, i) => {
    const field = Float32Array.from(readFileSync(`${dir}/${pair.id}-${i ? 'newer' : 'older'}.u8`));
    const labels = i ? null : new Uint16Array(readFileSync(`${dir}/${pair.id}-older.lab`).buffer.slice(0));
    const sx = image.meta.width / W, sy = image.meta.height / H, features = [];
    for (const rings of contourField(field, W, H, 127.5, 1)) {
      if (polygonArea(rings) * G * G < 1) continue;
      const feature = { id: `A${String(features.length + 1).padStart(3, '0')}`, rings: rings.map(r => {
        const line = r.map(([x, y]) => [+Math.min(image.meta.width, x * sx).toFixed(1), +Math.min(image.meta.height, y * sy).toFixed(1)]);
        line[line.length - 1] = [...line[0]]; return line;
      }), score: null, count: null, reviewed: false, excluded: false, method: MODEL.method };
      if (labels) {
        // The older photo has few panels, so each region was checked by eye instead of using Y.
        const votes = new Map(), xs = rings[0].map(p => p[0]), ys = rings[0].map(p => p[1]);
        for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(H, Math.max(...ys)); y++) for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(W, Math.max(...xs)); x++) {
          const l = labels[y * W + x]; if (l && field[y * W + x] > 127) votes.set(l, (votes.get(l) || 0) + 1);
        }
        const label = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0], decision = index[pair.id];
        if (label && !decision.unsure.includes(label)) Object.assign(feature, { reviewed: true, excluded: !decision.solar.includes(label), note: decision.solar.includes(label) ? 'Checked by eye: solar panels.' : 'Checked by eye: not solar panels.' });
      }
      features.push(feature);
    }
    image.features = features;
    image.meta.factor = factorOf(pair.id);
    image.run = { model: MODEL.id, image: image.name, source: 'original photograph', confidenceThreshold: MODEL.threshold, maskEdges: 'interpolated', testTimeFlips: MODEL.flips, minRegionM2: 1, workingGsdM: G, tiles: 80, timestamp: '2026-12-30T16:00:00.000Z', inferenceEngine: 'Supplied YOLO scan', reviewRequired: true };
  });
  writeFileSync(file, JSON.stringify(study));
  const y = study.images[1].meta.factor.y, area = (im, keep) => im.features.filter(keep).reduce((n, f) => n + polygonArea(f.rings), 0) * (750 / im.meta.width) * (600 / im.meta.height);
  console.log(pair.id, study.images.map(im => `${im.features.length} regions ${Math.round(area(im, () => true))} m²`).join(' | '), `older kept ${Math.round(area(study.images[0], f => !f.excluded))} m², newer × ${y} = ${Math.round(area(study.images[1], () => true) * y)} m² real`);
}
manifest.notice = 'YOLO outlines. On the newer photo, real area = outlined area × the location factor Y. On the older photo every region was checked by eye. Previews are reduced copies; originals are not published.';
writeFileSync(new URL('manifest.json', demo), JSON.stringify(manifest, null, 2));
