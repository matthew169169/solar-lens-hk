import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOCATIONS, OTHER, KNOWN_PANEL, nearestLocation, yFromKnown, checkY, factorOf, setCustomY, customY, withLocation,
  photoFactor, currentFactor, panelSize, setPanelSize, placeY, placeRange, validFactor, datedWarning } from '../src/factor.js';
import { MODEL } from '../src/models.js';
import { measure, summary } from '../src/geometry.js';
import { batchArea, batchCsv } from '../src/batch-data.js';
import { validateProject } from '../src/project-data.js';

const memory = new Map();
globalThis.localStorage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: k => memory.delete(k) };
beforeEach(() => memory.clear());

const read = name => JSON.parse(readFileSync('public/' + name));
const run = { model: MODEL.id, testTimeFlips: 4, confidenceThreshold: .35 };
const meta = { width: 100, height: 100, metric: true, crs: null, affine: [1, 0, 0, 0, -1, 0] };
const square = (id, extra) => ({ id, rings: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]], count: null, ...extra });
const photo = (features, extra = {}) => ({ name: 'a.jpg', analyzed: true, meta: withLocation(meta, 'honglokyuen'), run, features, ...extra });
const settings = { tilt: '0', moduleArea: '2' };

test('every supplied station has a Y trained on known panels ÷ outlined area', () => {
  const ids = read('demo/manifest.json').pairs.map(p => p.id);
  assert.deepEqual(LOCATIONS.map(l => l.id).sort(), [...ids].sort());
  for (const l of LOCATIONS) {
    const sources = l.train.map(([panels, arrays, outlined]) => (panels * 104 + arrays) / outlined);
    const y = sources.length === 2 ? Math.sqrt(sources[0] * sources[1]) : sources[0];
    assert.ok(Math.abs(factorOf(l.id).y - y) <= .0051, `${l.id}: ${factorOf(l.id).y} ${y}`);
    const [low, high] = placeRange(l);
    assert.ok(low < placeY(l) && placeY(l) < high, l.id);
    assert.ok(l.error > 0 && l.error < 1 && l.train[0][2] > 1000, l.id);
  }
  // Another place uses the median of the ten stations that are not weak.
  const ys = LOCATIONS.filter(l => !l.weak).map(placeY).sort((a, b) => a - b);
  assert.equal(ys.length, 10);
  assert.ok(Math.abs(factorOf('other').y - (ys[4] + ys[5]) / 2) <= .011);
});

test('a panel that is 1 m² in the image and 13 × 8 m in reality gives Y = 104 and scales the whole sum', () => {
  const y = yFromKnown([{ width: 13, length: 8, measured: 1 }]);
  assert.equal(y, 104);
  setCustomY('honglokyuen', y);
  assert.equal(summary(photo([square('A1'), square('A2')]), settings).plan, 20800);
});

test('changing the real panel size retrains every built-in Y but not a personal one', () => {
  const before = factorOf('taipo').y, hangar = factorOf('haeco').y;
  setCustomY('yl', 3);
  setPanelSize(6, 6);
  assert.deepEqual(panelSize(), [6, 6]);
  // Fairview Park: 222 panels and 680 m² of continuous arrays over 13,646 m² outlined.
  assert.equal(factorOf('fairviewpark').y, Math.round((222 * 36 + 680) / 13646 * 100) / 100);
  assert.equal(factorOf('yl').y, 3);
  assert.ok(factorOf('taipo').y < before / 2);
  assert.ok(factorOf('haeco').y > hangar * .95, 'continuous arrays keep their own size');
  setPanelSize('13', '8');
  assert.equal(factorOf('taipo').y, before);
  for (const bad of [[0, 8], [13, ''], ['x', 8], [13, 900]]) assert.throws(() => setPanelSize(...bad), /width and length/);
  memory.set('solar-lens-panel-size', '[13,null]');
  assert.deepEqual(panelSize(), KNOWN_PANEL);
});

test('saved photos follow the current built-in Y but keep a Y the user chose', () => {
  const saved = photo([square('A1')], { meta: { ...meta, factor: { location: 'taipo', y: 1, source: 'trained' } } });
  assert.equal(currentFactor(saved).meta.factor.y, factorOf('taipo').y);
  assert.equal(saved.meta.factor.y, 1, 'the original record is not changed in place');
  const own = { ...saved, meta: { ...meta, factor: { location: 'taipo', y: 1.4, source: 'yours' } } };
  assert.equal(currentFactor(own), own);
  const fresh = currentFactor(saved);
  assert.equal(currentFactor(fresh), fresh);
  assert.equal(currentFactor(null), null);
});

test('real area = Y × the sum of outlined area in the photo', () => {
  const y = factorOf('honglokyuen').y, s = summary(photo([square('A1'), square('A2'), square('A3', { excluded: true })]), settings);
  assert.equal(s.measured, 200);
  assert.equal(s.y, y);
  assert.ok(Math.abs(s.plan - 200 * y) < 1e-9);
  assert.ok(Math.abs(s.realCoverage - 2 * y) < 1e-9);
});

test('Y is a scale, so reviewed and hand-traced areas are multiplied too', () => {
  const y = factorOf('honglokyuen').y;
  const image = photo([square('A1'), square('A2', { reviewed: true }), square('M1', { method: 'Manual outline' })]);
  assert.ok(Math.abs(summary(image, settings).plan - 300 * y) < 1e-9);
  assert.ok(Math.abs(measure(image.features[1], image, settings).plan - 100 * y) < 1e-9);
  assert.equal(photoFactor({ meta }), 1, 'no location, no scaling');
});

test('a known 13 × 8 m panel trains Y as real area over outlined area', () => {
  const [width, length] = KNOWN_PANEL;
  assert.equal(width * length, 104);
  assert.equal(yFromKnown([{ width, length, measured: 80 }]), 1.3);
  // Several panels are pooled: 208 m² real over 160 + 100 m² outlined.
  assert.ok(Math.abs(yFromKnown([{ width, length, measured: 160 }, { width, length, measured: 100 }]) - .8) < 1e-12);
  assert.throws(() => yFromKnown([]), /at least one/);
  assert.throws(() => yFromKnown([{ width: 0, length, measured: 80 }]), /width and length/);
  assert.throws(() => yFromKnown([{ width, length, measured: null }]), /photo scale/);
});

test('a Y the user trains replaces the built-in one for that place only, and can be removed', () => {
  const builtIn = factorOf('taipo').y;
  setCustomY('taipo', 1.25);
  assert.deepEqual(factorOf('taipo'), { location: 'taipo', y: 1.25, source: 'yours' });
  assert.equal(factorOf('yuenlong').source, 'trained');
  setCustomY('taipo', null);
  assert.equal(customY('taipo'), null);
  assert.equal(factorOf('taipo').y, builtIn);
  for (const y of ['', null, 0, -1, 1e6, NaN]) assert.throws(() => checkY(y), /between 0\.01 and 100,000/);
  memory.set('solar-lens-location-y', '{"taipo":"9"'); // damaged storage falls back to the trained value
  assert.equal(factorOf('taipo').y, builtIn);
});

test('photo coordinates pick the nearest trained place, or the general Y when none is close', () => {
  for (const l of LOCATIONS) assert.equal(nearestLocation(l.lat, l.lon).id, l.id);
  assert.equal(nearestLocation(22.35, 114.05), null);
  assert.equal(nearestLocation(NaN, 114), null);
  assert.equal(factorOf('nowhere').location, OTHER.id);
});

test('saved projects accept a valid factor and reject a damaged one', () => {
  const project = factor => ({ version: 1, images: [null, { name: 'a.jpg', preview: 'data:image/jpeg;base64,AA==', features: [], meta: { ...meta, factor } }] });
  assert.doesNotThrow(() => validateProject(project(factorOf('taipo'))));
  assert.doesNotThrow(() => validateProject(project(undefined)));
  for (const bad of [{ location: 'taipo', y: 0, source: 'trained' }, { location: 'taipo', y: '1', source: 'trained' }, { location: 7, y: 1, source: 'trained' }, { location: 'taipo', y: 1, source: 'other' }]) {
    assert.equal(validFactor(bad), false);
    assert.throws(() => validateProject(project(bad)), /location factor/);
  }
});

test('photos much older than the training photo carry a warning until reviewed', () => {
  const l = LOCATIONS.find(x => x.id === 'honglokyuen');
  const image = { ...photo([square('A1')]), date: '2017' };
  assert.match(datedWarning(image), new RegExp(`trained on ${l.year}`));
  assert.equal(datedWarning({ ...image, date: String(l.year) }), '');
  assert.equal(datedWarning({ ...image, features: [square('A1', { reviewed: true })] }), '');
});

test('supplied newer photos × Y give the known panel area Y was trained on', () => {
  for (const { id, path } of read('demo/manifest.json').pairs) {
    const image = read(path).images[1], place = LOCATIONS.find(l => l.id === id), s = summary(image, settings);
    const [panels, arrays, outlined] = place.train[0];
    assert.equal(image.meta.factor.y, placeY(place), id);
    assert.ok(Math.abs(s.plan - s.measured * placeY(place)) < 1e-6, id);
    // Yau Ma Tei also shows 242 m² of regions that were too unclear to train on.
    assert.ok(Math.abs(s.measured / outlined - 1) < (id === 'ymt' ? .12 : .02), `${id}: ${s.measured}`);
    if (place.train.length === 1 && id !== 'ymt') assert.ok(Math.abs(s.plan / (panels * 104 + arrays) - 1) < .02, `${id}: ${s.plan}`);
  }
});

test('a batch adds image area and real area over scanned photos only, and its CSV carries both', () => {
  const y = factorOf('tmt').y;
  const rows = [
    { name: 'DJI_0591.JPG', status: 'scanned', regions: 3, coverage: 5, realCoverage: 5 * y, measured: 2000, plan: 2000 * y, meta: { factor: factorOf('tmt') } },
    { name: 'DJI_0592.JPG', status: 'scanned', regions: 1, coverage: 1, realCoverage: y, measured: null, plan: null },
    { name: 'DJI_0612.JPG', status: 'oblique' },
  ];
  assert.deepEqual(batchArea(rows), { photos: 1, real: 2000 * y, measured: 2000 });
  assert.deepEqual(batchArea([rows[2]]), { photos: 0, real: null, measured: null });
  const csv = batchCsv(rows).split('\r\n');
  for (const name of ['image_area_m2', 'location', 'factor_y', 'real_area_m2']) assert.ok(csv[0].includes(`"${name}"`), name);
  assert.ok(csv[1].includes('"2000"') && csv[1].includes('Tai Mei Tuk') && csv[1].includes(`"${y}"`), csv[1]);
});
