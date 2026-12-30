import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOCATIONS, OTHER, KNOWN_PANEL, nearestLocation, yFromKnown, checkY, factorOf, setCustomY, customY, withLocation,
  photoFactor, usesFactor, validFactor, datedWarning } from '../src/factor.js';
import { MODEL } from '../src/models.js';
import { measure, summary } from '../src/geometry.js';
import { batchArea, batchCsv } from '../src/batch-data.js';
import { validateProject } from '../src/project-data.js';

const memory = new Map();
globalThis.localStorage = { getItem: k => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)) };
beforeEach(() => memory.clear());

const read = name => JSON.parse(readFileSync('public/' + name));
const run = { model: MODEL.id, testTimeFlips: 4, confidenceThreshold: .35 };
const meta = { width: 100, height: 100, metric: true, crs: null, affine: [1, 0, 0, 0, -1, 0] };
const square = (id, extra) => ({ id, rings: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]], count: null, ...extra });
const photo = (features, extra = {}) => ({ name: 'a.jpg', analyzed: true, meta: withLocation(meta, 'honglokyuen'), run, features, ...extra });
const settings = { tilt: '0', moduleArea: '2' };

test('each of the eleven supplied places has one trained Y inside its own range', () => {
  const ids = read('demo/manifest.json').pairs.map(p => p.id);
  assert.deepEqual(LOCATIONS.map(l => l.id).sort(), [...ids].sort());
  for (const l of [...LOCATIONS, OTHER]) assert.ok(l.low <= l.y && l.y <= l.high && l.y > .05, l.id);
});

test('real area = Y × the sum of outlined area in the photo', () => {
  const y = factorOf('honglokyuen').y, s = summary(photo([square('A1'), square('A2'), square('A3', { excluded: true })]), settings);
  assert.equal(s.measured, 200);
  assert.equal(s.y, y);
  assert.ok(Math.abs(s.plan - 200 * y) < 1e-9);
  assert.ok(Math.abs(s.realCoverage - 2 * y) < 1e-9);
});

test('regions a person checked or traced count at their own size, not × Y', () => {
  const y = factorOf('honglokyuen').y;
  const image = photo([square('A1'), square('A2', { reviewed: true }), square('M1', { method: 'Manual outline' })]);
  assert.ok(Math.abs(summary(image, settings).plan - (100 * y + 200)) < 1e-9);
  assert.equal(measure(image.features[1], image, settings).plan, 100);
});

test('scans from another detector or an earlier version keep their measured area until rescanned', () => {
  for (const old of [{ model: 'solar-lens/hly-v4' }, { ...run, testTimeFlips: 1 }, { ...run, confidenceThreshold: .5 }]) {
    const image = photo([square('A1')], { run: old });
    assert.equal(usesFactor(image), false);
    assert.equal(photoFactor(image), 1);
    assert.equal(summary(image, settings).plan, 100);
  }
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
  for (const y of ['', null, 0, -1, 21, NaN]) assert.throws(() => checkY(y), /between 0\.05 and 20/);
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

test('supplied newer photos × Y land inside the reviewed range for their place', () => {
  for (const { id, path } of read('demo/manifest.json').pairs) {
    const image = read(path).images[1], place = LOCATIONS.find(l => l.id === id), s = summary(image, settings);
    assert.equal(image.meta.factor.y, place.y);
    assert.ok(Math.abs(s.plan - s.measured * place.y) < 1e-6, id);
    // The outlines shipped with the site reproduce the area Y was trained on, plus what could not be judged.
    assert.ok(Math.abs(s.measured / (place.yolo + place.unsure) - 1) < .015, `${id}: ${s.measured} against ${place.yolo} + ${place.unsure}`);
    // Whether all or none of the unclear regions are panels, Y stays inside its stated range.
    for (const real of [place.real, place.real + place.unsure]) {
      const y = real / (place.yolo + place.unsure);
      assert.ok(y > place.low - .005 && y < place.high + .005, `${id}: ${y}`);
    }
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
