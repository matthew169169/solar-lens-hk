// Score the browser mask decoders on raw ONNX outputs saved by decode_check.py.
// Each frame is assembled like the app: 512-pixel tile cores, polygon union and
// a 100-pixel minimum region at 1,536 × 864. Masks are scored against the traces.
//   node research/hly/decode_check.mjs /tmp/hly-decode
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import clipping from 'polygon-clipping';
import { contours } from 'd3-contour';
import { decode, decodeDrone, iou } from '../../src/postprocess.js';
import { polygonArea } from '../../src/geometry.js';

const dir = process.argv[2];
if (!dir) throw new Error('Usage: node research/hly/decode_check.mjs <folder from decode_check.py>');
const { width, height, tiles } = JSON.parse(readFileSync(join(dir, 'index.json')));
const load = (file, dims) => ({ dims, data: new Float32Array(readFileSync(join(dir, file)).buffer.slice(0)) });

// v2.5 behaviour: threshold each prototype cell, then trace whole cells.
const binaryContour = (mask, w, h, scale) => contours().size([w, h]).smooth(false).thresholds([.5])(mask)[0]
  .coordinates.map(poly => poly.map(ring => ring.map(([x, y]) => [x * scale, y * scale])));
const binary = {
  decode(outputs, threshold) {
    const detection = outputs.find(t => t.dims.length === 3), proto = outputs.find(t => t.dims.length === 4);
    const [, channels, count] = detection.dims, [, masks, mh, mw] = proto.dims, classes = channels - 4 - masks;
    const d = detection.data, p = proto.data, boxes = [];
    for (let i = 0; i < count; i++) {
      let score = 0;
      for (let c = 0; c < classes; c++) score = Math.max(score, d[(4 + c) * count + i]);
      if (score < threshold) continue;
      const x = d[i], y = d[count + i], w = d[2 * count + i], h = d[3 * count + i];
      boxes.push({ i, score, x1: Math.max(0, x - w / 2), y1: Math.max(0, y - h / 2), x2: Math.min(640, x + w / 2), y2: Math.min(640, y + h / 2) });
    }
    boxes.sort((a, b) => b.score - a.score);
    const keep = [];
    for (const box of boxes) { if (keep.every(k => iou(k, box) < .45)) keep.push(box); if (keep.length >= 300) break; }
    const mask = new Uint8Array(mw * mh);
    for (const box of keep) {
      const x1 = Math.floor(box.x1 / 640 * mw), x2 = Math.min(mw, Math.ceil(box.x2 / 640 * mw));
      const y1 = Math.floor(box.y1 / 640 * mh), y2 = Math.min(mh, Math.ceil(box.y2 / 640 * mh));
      for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) {
        const at = y * mw + x;
        if (mask[at]) continue;
        let value = 0;
        for (let k = 0; k < masks; k++) value += d[(4 + classes + k) * count + box.i] * p[k * mw * mh + at];
        if (value > 0) mask[at] = 1;
      }
    }
    return { polygons: binaryContour(mask, mw, mh, 640 / mw) };
  },
  decodeDrone(output, threshold) {
    const cutoff = Math.log(threshold / (1 - threshold));
    return { polygons: binaryContour(Uint8Array.from(output.data, v => v > cutoff), 320, 320, 2) };
  },
};

function rasterize(polygons) {
  const mask = new Uint8Array(width * height);
  const edges = polygons.flatMap(poly => poly.flatMap(ring => ring.slice(1).map((p, i) => [ring[i], p])));
  for (let y = 0; y < height; y++) {
    const cy = y + .5, xs = [];
    for (const [[x0, y0], [x1, y1]] of edges) if ((y0 <= cy) !== (y1 <= cy)) xs.push(x0 + (cy - y0) / (y1 - y0) * (x1 - x0));
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2)
      for (let x = Math.max(0, Math.ceil(xs[i] - .5)); x <= Math.min(width - 1, Math.floor(xs[i + 1] - .5)); x++) mask[y * width + x] = 1;
  }
  return mask;
}

function assemble(frame, model, decoder, threshold) {
  const polys = [];
  for (const t of tiles.filter(t => t.frame === frame && t.model === model)) {
    const outputs = t.dims.map((dims, i) => load(`${t.file}-${i}.bin`, dims));
    const { polygons } = model === 'aerial' ? decoder.decode(outputs, threshold) : decoder.decodeDrone(outputs[0], threshold);
    const x1 = Math.min(width, t.x + 512), y1 = Math.min(height, t.y + 512);
    const core = [[[t.x, t.y], [x1, t.y], [x1, y1], [t.x, y1], [t.x, t.y]]];
    for (const poly of polygons)
      for (const p of clipping.intersection(poly.map(r => r.map(([x, y]) => [t.left + x, t.top + y])), core)) if (polygonArea(p) > 0) polys.push(p);
  }
  let merged = [];
  for (let i = 0; i < polys.length; i += 150) merged = clipping.union(merged, ...polys.slice(i, i + 150));
  return merged.filter(p => polygonArea(p) >= 100);
}

const pct = v => (100 * v).toFixed(1).padStart(5) + '%';
for (const [model, threshold] of [['aerial', .35], ['aerial', .5], ['holdout', .5]]) {
  const frames = [...new Set(tiles.filter(t => t.model === model).map(t => t.frame))];
  if (!frames.length) continue;
  for (const [label, decoder] of [['cell edges (v2.5)', binary], ['interpolated', { decode, decodeDrone }]]) {
    const rows = frames.map(frame => {
      const truth = readFileSync(join(dir, `${frame}-truth.bin`)), mask = rasterize(assemble(frame, model, decoder, threshold));
      let tp = 0, found = 0, traced = 0;
      for (let i = 0; i < mask.length; i++) { found += mask[i]; traced += truth[i]; tp += mask[i] & truth[i]; }
      return { frame, precision: tp / Math.max(found, 1), recall: tp / traced, iou: tp / (found + traced - tp), area: found / traced };
    });
    const mean = key => rows.reduce((sum, row) => sum + row[key], 0) / rows.length;
    console.log(`${model} @ ${threshold} · ${label.padEnd(17)} precision ${pct(mean('precision'))} · recall ${pct(mean('recall'))} · IoU ${pct(mean('iou'))} · area ÷ trace ${mean('area').toFixed(3)} | ${rows.map(r => `${r.frame} ${pct(r.iou)}`).join(' · ')}`);
  }
}
