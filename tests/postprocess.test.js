import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeField, fieldPolygons, iou } from '../src/postprocess.js';
const decode = (outputs, threshold) => { const f = decodeField(outputs, threshold); return { ...f, polygons: fieldPolygons(f) }; };
import { polygonArea } from '../src/geometry.js';
test('IoU handles duplicates and disjoint boxes', () => {
  const a = { x1: 0, y1: 0, x2: 10, y2: 10 };
  assert.equal(iou(a, a), 1); assert.equal(iou(a, { x1: 20, y1: 20, x2: 30, y2: 30 }), 0);
});
test('YOLO masks reject low scores and NMS suppresses duplicates', () => {
  const n = 16, d = new Float32Array(6 * n);
  for (let i = 0; i < n; i++) { d[i] = 320; d[n + i] = 320; d[2 * n + i] = 320; d[3 * n + i] = 320; d[4 * n + i] = i < 2 ? .9 : .1; d[5 * n + i] = 2; }
  const outputs = [{ dims: [1, 6, n], data: d }, { dims: [1, 1, 8, 8], data: new Float32Array(64).fill(1) }];
  const r = decode(outputs, .35); assert.equal(r.rawInstances, 1); assert.equal(r.polygons.length, 1);
  // The kept box spans cells 2-5 of the 8-cell prototype (160-480 px). Its interpolated edge stays inside them.
  const xs = r.polygons[0][0].map(p => p[0]); assert.ok(Math.min(...xs) >= 160 && Math.max(...xs) <= 480);
  assert.ok(polygonArea(r.polygons[0]) > 60000 && polygonArea(r.polygons[0]) < 320 * 320);
  assert.equal(decode(outputs, .95).polygons.length, 0);
});
test('Unsupported model outputs fail clearly', () => { assert.throws(() => decode([]), /Expected YOLO/); });

test('interpolated YOLO edges follow the half-probability crossing and overlapping boxes merge', () => {
  // Two overlapping instances over a 16-cell prototype with a horizontal logit ramp.
  const n = 8, masks = 1, d = new Float32Array((4 + 1 + masks) * n), proto = new Float32Array(16 * 16);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) proto[y * 16 + x] = x - 7.25; // crosses zero at cell 7.25
  const boxes = [[200, 320, 400, 640], [440, 320, 400, 640]]; // IoU 0.25, so NMS keeps both
  boxes.forEach(([cx, cy, w, h], i) => { d[i] = cx; d[n + i] = cy; d[2 * n + i] = w; d[3 * n + i] = h; d[4 * n + i] = .9 - i * .1; d[5 * n + i] = 1; });
  const r = decode([{ dims: [1, 6, n], data: d }, { dims: [1, masks, 16, 16], data: proto }], .35);
  assert.equal(r.rawInstances, 2);
  assert.equal(r.polygons.length, 1);
  // Cell centres sit at (i + 0.5) × 40 px, so the zero crossing is at 7.75 × 40 = 310 px.
  const xs = r.polygons[0][0].map(p => p[0]);
  // Interpolating probabilities instead of logits moves it by under a tenth of a cell.
  assert.ok(Math.abs(Math.min(...xs) - 310) < 4);
  assert.ok(Math.abs(polygonArea(r.polygons[0]) - 330 * 640) < 2 * 40 * 40);
});

test('flipped views mirror each plane and average back to the original orientation', async () => {
  const { FLIP_VIEWS, flipPlanes, averageViews } = await import('../src/postprocess.js');
  const data = Float32Array.from({ length: 2 * 3 * 4 }, (_, i) => i); // 2 planes of 3 rows × 4 columns
  assert.deepEqual([...flipPlanes(data, 2, 3, 4, true, false).slice(0, 4)], [3, 2, 1, 0]);
  assert.deepEqual([...flipPlanes(data, 2, 3, 4, false, true).slice(12, 16)], [20, 21, 22, 23]);
  for (const [h, v] of FLIP_VIEWS) assert.deepEqual([...flipPlanes(flipPlanes(data, 2, 3, 4, h, v), 2, 3, 4, h, v)], [...data]);
  // A model that returns its input unchanged must average back to the input.
  const field = Float32Array.from({ length: 12 }, (_, i) => (i * 7) % 5 - 2);
  const views = FLIP_VIEWS.map(([horizontal, vertical]) => ({ data: flipPlanes(field, 1, 3, 4, horizontal, vertical), horizontal, vertical }));
  assert.deepEqual([...averageViews(views, 3, 4)], [...field]);
  assert.throws(() => averageViews([{ data: new Float32Array(5), horizontal: false, vertical: false }], 3, 4));
});
