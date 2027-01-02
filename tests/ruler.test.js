import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderCorners, checkCorners, quadArea, rulerFrom, groundView, straightenRows, project, invert3, focalPixels, validRuler } from '../src/ruler.js';
import { withRuler, withoutRuler } from '../src/real-size.js';
import { withLocation, factorOf, validFactor, currentFactor, OTHER } from '../src/factor.js';
import { measure, summary, aspectRatio, pixelAreaM2, geojson } from '../src/geometry.js';
import { validateProject, isOriginalReattachment } from '../src/project-data.js';
import { scanWorkload } from '../src/scan-plan.js';
import { boundingRectangle, profiles, steps, modulePitch, fitScale, trusted, measureModules, GAP_M } from '../src/module-ruler.js';

const W = 4000, H = 3000, LENS = 24, near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m ?? ''} ${a} ≈ ${b}`);
// A camera `height` metres above a flat roof, tilted from straight down, looking at the origin. Ground y points away.
function camera(tilt, height, f = focalPixels(LENS, W, H)) {
  const t = tilt * Math.PI / 180, d = height / Math.cos(t);
  return ([x, y]) => { const z = d + y * Math.sin(t); return [W / 2 + f * x / z, H / 2 - f * y * Math.cos(t) / z]; };
}
const rect = (cx, cy, l, w, a) => [[-l / 2, -w / 2], [l / 2, -w / 2], [l / 2, w / 2], [-l / 2, w / 2]].map(([x, y]) => [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)]);
const meta = { width: W, height: H, affine: null, metric: false, lens35: LENS };

test('corners can be clicked in any order, and bad ones are refused', () => {
  const q = [[0, 0], [10, 0], [10, 6], [0, 6]];
  for (const order of [[0, 1, 2, 3], [2, 0, 3, 1], [3, 2, 1, 0]]) near(quadArea(orderCorners(order.map(i => q[i]))), 60, 1e-9);
  assert.throws(() => checkCorners(q.slice(0, 3)), /4 corners/);
  assert.throws(() => checkCorners([[0, 0], [10, 0], [5, 3], [5, 9]]), /do not form a panel/);
  assert.throws(() => checkCorners([[0, 0], [0, 0], [9, 9], [0, 9]]), /do not form a panel/);
  assert.throws(() => rulerFrom(meta, q.map(p => p.map(v => v * 20)), [0, 8]), /length and width/);
});

test('straight down: a marked 13 × 8 m panel sets the scale of the photo', () => {
  const see = camera(0, 100), r = rulerFrom(meta, rect(5, 8, 13, 8, .4).map(see), [8, 13]);
  assert.equal(r.view, 'down'); near(r.gsd, 100 / focalPixels(LENS, W, H), 1e-4);
  near(quadArea(rect(-20, 10, 9, 6, 1).map(see)) * r.gsd ** 2, 54, .1);
});

test('at an angle: the lens and one panel measure the others, whichever side is long', () => {
  for (const tilt of [20, 35, 50]) for (const turn of [0, .5, 1.2, Math.PI / 2, 2.4]) {
    const see = camera(tilt, 45), r = rulerFrom(meta, rect(0, 0, 13, 8, turn).map(see), [13, 8]);
    assert.equal(r.view, 'angle', `${tilt} ${turn}`); const inv = invert3(r.H); near(r.tilt, tilt, .1);
    for (const [x, y] of [[12, 4], [-10, 15], [6, -9]]) near(quadArea(rect(x, y, 9, 5, .7).map(see).map(p => project(inv, p))), 45, .05, `${tilt} ${turn} ${x}`);
  }
});

test('marking errors of a pixel or two stay small near the panel', () => {
  let seed = 1; const noise = () => { seed = seed * 16807 % 2147483647; return (seed / 2147483647 - .5) * 4; }, errors = [];
  for (let i = 0; i < 40; i++) {
    const see = camera(40, 60), r = rulerFrom(meta, rect(0, 0, 13, 8, i / 7).map(see).map(p => p.map(v => v + noise())), [13, 8], { view: 'angle' }), inv = invert3(r.H);
    errors.push(Math.abs(quadArea(rect(18, 10, 9, 6, i).map(see).map(p => project(inv, p))) / 54 - 1));
  }
  errors.sort((a, b) => a - b); assert.ok(errors[20] < .03 && errors[36] < .08, `${errors[20]} ${errors[36]}`);
});

test('a straightened photo is top-down, upright and to scale', () => {
  const see = camera(45, 30), small = { width: 800, height: 600, lens35: LENS }, k = 800 / W, corners = rect(0, 0, 13, 8, .3).map(see).map(p => p.map(v => v * k));
  const r = rulerFrom(small, corners, [13, 8]), view = groundView(r, 800, 600), back = invert3(view.M);
  assert.equal(r.view, 'angle');
  near(quadArea(corners.map(p => project(back, p))) * view.gsd ** 2, 104, .01);
  const at = g => project(back, see(g).map(v => v * k)), a = at([0, 0]), right = at([5, 0]), far = at([0, 5]);
  near(Math.hypot(right[0] - a[0], right[1] - a[1]) * view.gsd, 5, .01); assert.ok(right[0] > a[0] && far[1] < a[1], 'not mirrored, far side at the top');
  near(right[1], a[1], .1);
  // A bright square painted on the roof comes out square.
  const src = new Uint8ClampedArray(800 * 600 * 4), inv = invert3(r.H), origin = project(inv, see([8, 6]).map(v => v * k));
  for (let y = 0; y < 600; y++) for (let x = 0; x < 800; x++) { const g = project(inv, [x + .5, y + .5]); if (Math.hypot(g[0] - origin[0], g[1] - origin[1]) < 3) src[(y * 800 + x) * 4] = 255; }
  const out = straightenRows(src, 800, 600, 1, view, 0, view.height); let lit = 0, x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0;
  for (let i = 0; i < view.width * view.height; i++) { const grey = out[i * 4 + 1] === 114; if (!grey) { lit += out[i * 4] / 255; if (out[i * 4] > 127) { const x = i % view.width, y = i / view.width | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } } }
  near(lit * view.gsd ** 2, Math.PI * 9, .6); near((x1 - x0 + 1) / (y1 - y0 + 1), 1, .05);
});

test('photos with their own scale and straight-down drone photos are never straightened automatically', () => {
  const q = rect(0, 0, 13, 8, .3).map(camera(40, 45));
  assert.equal(rulerFrom({ ...meta, metric: true, affine: [1, 0, 0, 0, -1, 0] }, q, [13, 8]).view, 'down');
  assert.equal(rulerFrom({ ...meta, drone: { oblique: false } }, q, [13, 8]).view, 'down');
  assert.equal(rulerFrom({ ...meta, drone: { oblique: true } }, q, [13, 8]).view, 'angle');
  const guessed = rulerFrom({ ...meta, lens35: null }, q, [13, 8]); assert.ok(guessed.lensAssumed && guessed.view === 'angle');
});

test('saved rulers are checked', () => {
  const good = { kind: 'panel', sets: 'scale', gsd: .03, size: [13, 8], corners: [[0, 0], [1, 0], [1, 1], [0, 1]] };
  assert.ok(validRuler(good) && validRuler({ ...good, straightened: { width: 10, height: 10, tilt: 30, lens: 24, swap: false } }) && validRuler({ kind: 'modules', sets: 'y', gsd: .03, matched: 9 }));
  for (const bad of [null, {}, { ...good, gsd: 0 }, { ...good, size: ['13', 8] }, { ...good, corners: [[0, 0]] }, { ...good, sets: 'x' }, { ...good, straightened: { width: 10 } }, { kind: 'modules', sets: 'y', gsd: .03 }]) assert.ok(!validRuler(bad));
});

// Draw a roof of module grids: dark modules with light gaps, optionally half-cut, at a given scale.
function roof(gsd, groups, size = 1400) {
  const gray = new Float32Array(size * size).fill(150);
  for (const { x, y, a, cols, rows, module: [s, l], half } of groups) for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const dx = (i - x) * gsd, dy = (j - y) * gsd, u = dx * Math.cos(a) + dy * Math.sin(a) + cols * (s + GAP_M) / 2, v = -dx * Math.sin(a) + dy * Math.cos(a) + rows * (l + GAP_M) / 2;
    if (u < 0 || v < 0 || u >= cols * (s + GAP_M) || v >= rows * (l + GAP_M)) continue;
    const e = gsd * .8, line = (w, p) => { const r = w % p; return Math.min(r, p - r) < e; };
    gray[j * size + i] = line(u, s + GAP_M) || line(v, l + GAP_M) ? 130 : half && line(v, (l + GAP_M) / 2) ? 70 : 45;
  }
  return gray;
}
const outline = (gsd, { x, y, a, cols, rows, module: [s, l] }) => { const q = rect(0, 0, cols * (s + GAP_M) / gsd, rows * (l + GAP_M) / gsd, a).map(p => [p[0] + x, p[1] + y]); return [...q, q[0]]; };

test('the smallest rectangle around an outline is found at any angle', () => {
  for (const a of [0, .3, 1, 2]) { const b = boundingRectangle([...rect(50, 40, 30, 12, a), rect(50, 40, 30, 12, a)[0]]); near(b.long, 30, 1e-6); near(b.short, 12, 1e-6); near(b.centre[0], 50, 1e-6); near(Math.abs(Math.cos(b.angle - a)), 1, 1e-6); }
});

test('the solar-module grid gives the scale of a photo that has none', async () => {
  const gsd = .05, groups = [[250, 250, .2, 8, 4, [1.134, 1.722]], [700, 300, 1.1, 7, 5, [1.002, 1.69], true], [1100, 300, .6, 9, 4, [1.134, 2.278], true], [300, 750, 2, 6, 5, [1.038, 1.755]], [750, 800, .9, 8, 4, [1.134, 1.722]], [1100, 900, .1, 7, 4, [1.038, 2.094], true]]
    .map(([x, y, a, cols, rows, module, half]) => ({ x, y, a, cols, rows, module, half })), size = 1400, gray = roof(gsd, groups, size);
  const image = { meta: { width: size, height: size }, read: async ([x0, y0], w, h) => ({ getContext: () => ({ getImageData: () => { const data = new Uint8ClampedArray(w * h * 4); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data.fill(gray[(j + y0) * size + i + x0], (j * w + i) * 4, (j * w + i) * 4 + 3); return { data }; } }) }) };
  const features = groups.map((g, i) => ({ id: String(i), rings: [outline(gsd, g)] })), check = await measureModules(image, features);
  assert.ok(trusted(check), JSON.stringify(check)); near(check.gsd / gsd, 1, .03, JSON.stringify(check));
  assert.ok(!trusted(await measureModules(image, features.slice(0, 2))), 'two groups are not enough');
  assert.equal(await measureModules(image, features, { cancelled: () => true }), null);
  assert.equal(fitScale([]), null);
  // Modules of 0.99 × 1.65 m tilted 23° look 1.52 m long and match a 1.13 × 1.72 m module very well, 14% too large. Their shape gives them away.
  const seen = tilt => fitScale(Array.from({ length: 12 }, (_, i) => ({ short: (.992 + GAP_M) / gsd * (1 + (i % 3 - 1) * .005), long: (1.65 + GAP_M) * Math.cos(tilt * Math.PI / 180) / gsd, weight: 1 })));
  const tilted = seen(23); assert.ok(tilted.gsd / gsd > 1.08 && tilted.matched === 12 && tilted.margin > 1.2, JSON.stringify(tilted)); assert.ok(!trusted(tilted));
  const flat = seen(0); near(flat.gsd / gsd, 1, .02); near(flat.shape, 1.65, .01);
});

test('two or three modules side by side are not read as one', () => {
  const p = modulePitch([[20, .5], [40, .55], [60, .6]], [[34, .6], [68, .5]]); near(p.short, 20, 1e-9); near(p.long, 34, 1e-9);
  const halfCut = modulePitch([[21, .6]], [[20.5, .5], [41, .7]]); near(halfCut.long, 41, 1e-9);
  assert.equal(modulePitch([[20, .6]], [[25, .6]]), null);
  const wave = Float64Array.from({ length: 200 }, (_, i) => Math.cos(2 * Math.PI * i / 23.4)); near(steps(wave)[0][0], 23.4, .3);
  assert.ok(profiles(new Float32Array(100 * 100), 100, 100, { centre: [50, 50], long: 60, short: 40, angle: 0 })[0].every(v => v === 0));
});

const settings = { tilt: '0', moduleArea: '2.2' }, closed = q => [[...q, q[0]]];
const plain = withLocation({ width: 1000, height: 800, affine: null, crs: null, metric: false, georefSource: 'missing' }, OTHER.id);

test('a photo with no scale gets one from the known panel, and Y is 1', () => {
  const image = { name: 'p.jpg', analyzed: true, meta: plain, features: [{ id: 'a', rings: closed(rect(300, 300, 130, 80, .4)) }, { id: 'b', rings: closed(rect(600, 300, 60, 50, 1)) }] };
  assert.equal(summary(image, settings).plan, null, 'unknown until a ruler is set');
  const r = rulerFrom(image.meta, rect(300, 300, 130, 80, .4), [13, 8]), meta = withRuler(image.meta, { kind: 'panel', gsd: r.gsd, size: r.size, corners: r.corners, spread: r.spread });
  const a = measure(image.features[0], { ...image, meta }, settings), b = measure(image.features[1], { ...image, meta }, settings);
  near(a.plan, 104, 1e-6); near(a.length, 13, 1e-6); near(a.width, 8, 1e-6); near(b.plan, 30, 1e-6); near(b.length, 6, 1e-6); near(b.width, 5, 1e-6);
  assert.deepEqual([meta.factor.y, meta.factor.source, meta.ruler.sets], [1, 'panel', 'scale']);
  near(scanWorkload(meta).workingGsdM, .15, 1e-9, 'then scanned at the normal working resolution');
  // Naming the place keeps the ruler; removing the ruler brings back "no scale" and the station's Y.
  const placed = withLocation(meta, 'tmt'); assert.deepEqual([placed.factor.y, placed.factor.location, placed.ruler], [1, 'tmt', meta.ruler]);
  const removed = withoutRuler(placed); assert.equal(pixelAreaM2(removed), null); assert.deepEqual(removed.factor, factorOf('tmt')); assert.equal(removed.ruler, undefined);
  assert.equal(withoutRuler(plain), plain);
});

test('a photo with its own scale keeps it, and the panel gives that photo its own Y', () => {
  const own = withLocation({ ...plain, affine: [.1, 0, 0, 0, -.1, 0], metric: true }, 'tmt'), q = rect(300, 300, 80, 60, 0); // 8 × 6 m by the photo's scale
  const r = rulerFrom(own, q, [13, 8]), meta = withRuler(own, { kind: 'panel', gsd: r.gsd, size: r.size, corners: r.corners });
  near(meta.factor.y, 104 / 48, 1e-9); assert.deepEqual([meta.factor.source, meta.factor.location, meta.ruler.sets, meta.affine[0]], ['panel', 'tmt', 'y', .1]);
  near(measure({ rings: closed(q) }, { meta }, settings).plan, 104, 1e-9);
  assert.ok(validFactor(meta.factor)); assert.equal(currentFactor({ meta }).meta, meta, 'not replaced by the station Y on reopening');
  const station = withLocation(meta, 'tmt'); assert.deepEqual([station.factor, station.ruler], [factorOf('tmt'), undefined], 'choosing a location goes back to its Y');
  assert.deepEqual(withoutRuler(meta).factor, factorOf('tmt')); assert.equal(withoutRuler(meta).affine[0], .1);
  const modules = withRuler(meta, { kind: 'modules', gsd: .098, matched: 12 }); near(modules.factor.y, .9604, 1e-9); assert.equal(modules.factor.source, 'modules');
});

test('length × width has the outline’s proportions and its real area', () => {
  for (const a of [0, .7, 2]) near(aspectRatio(closed(rect(5000, 4000, 130, 80, a))), 13 / 8, 1e-6);
  near(aspectRatio([...closed(rect(0, 0, 100, 100, 0)), ...closed(rect(0, 0, 40, 40, 0))]), 1, 1e-9, 'a hole in the middle changes nothing');
  near(aspectRatio(closed([...rect(50, 50, 120, 60, .3)].reverse())), 2, 1e-6, 'either drawing direction');
  const file = geojson([null, { name: 'x', analyzed: true, meta: withLocation({ width: 100, height: 100, metric: true, crs: 'EPSG:2326', affine: [.1, 0, 836000, 0, -.1, 820000] }, 'tmt'), features: [{ id: 'a', rings: closed(rect(50, 50, 40, 20, 0)) }] }], settings).features[0].properties;
  near(file.real_length_m * file.real_width_m, file.plan_area_m2, 1e-9); near(file.real_length_m / file.real_width_m, 2, 1e-6); assert.equal(file.factor_source, 'trained');
});

test('projects keep a valid ruler, refuse a broken one, and match a straightened photo to its original', () => {
  const corners = rect(300, 300, 130, 80, .4), meta = { ...withRuler(plain, { kind: 'panel', gsd: .1, size: [13, 8], corners, straightened: { width: 4000, height: 3000, tilt: 40, lens: 26, swap: false } }), lens35: 26 };
  const project = m => ({ version: 1, images: [null, { name: 'p.jpg', sizeBytes: 9, meta: m, preview: 'data:image/png;base64,AA==', features: [] }] });
  assert.ok(validateProject(project(meta)));
  assert.throws(() => validateProject(project({ ...meta, ruler: { ...meta.ruler, gsd: -1 } })), /known-panel/);
  assert.throws(() => validateProject(project({ ...meta, lens35: 'wide' })), /lens/);
  const saved = project(meta).images[1], file = (width, height) => ({ name: 'p.jpg', sizeBytes: 9, meta: { width, height } });
  assert.ok(isOriginalReattachment(saved, file(4000, 3000))); assert.ok(!isOriginalReattachment(saved, file(1000, 800)));
});
