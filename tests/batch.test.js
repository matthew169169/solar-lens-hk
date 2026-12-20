import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skyShare, looksOblique, OBLIQUE_SKY_SHARE, batchFiles, sortRows, batchTotals, batchCsv, trainingLabels, modelFailure } from '../src/batch-data.js';

function photo(width, height, top, rest) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...(y < height * .12 ? top : rest), 255], (y * width + x) * 4);
  return data;
}

test('sky across the top marks an oblique view; roofs, trees and dark ground do not', () => {
  assert.equal(OBLIQUE_SKY_SHARE, .5);
  const blueSky = photo(50, 50, [120, 170, 230], [60, 90, 60]);
  const cloud = photo(50, 50, [235, 238, 242], [60, 90, 60]);
  const canopy = photo(50, 50, [40, 80, 45], [40, 80, 45]);
  const redRoofs = photo(50, 50, [190, 80, 70], [120, 110, 100]);
  assert.equal(skyShare(blueSky, 50, 50), 1);
  assert.equal(skyShare(cloud, 50, 50), 1);
  assert.equal(skyShare(canopy, 50, 50), 0);
  assert.equal(skyShare(redRoofs, 50, 50), 0);
  assert.ok(looksOblique(skyShare(blueSky, 50, 50)));
  assert.ok(!looksOblique(skyShare(canopy, 50, 50)));
  assert.ok(!looksOblique(NaN));
});

test('batch files keep supported photos once, in natural flight order', () => {
  const file = (name, size = 1, path = '') => ({ name, size, webkitRelativePath: path });
  const chosen = batchFiles([file('DJI_0100.JPG'), file('notes.txt'), file('._DJI_0099.JPG'), file('DJI_0099.JPG'),
    file('DJI_0100.JPG'), file('track.kml'), file('Survey.TIF'), file('clip.MP4')]);
  assert.deepEqual(chosen.map(f => f.name), ['DJI_0099.JPG', 'DJI_0100.JPG', 'Survey.TIF']);
});

test('ordering, totals and CSV keep skipped and failed photos visible', () => {
  const rows = [
    { name: 'a.JPG', status: 'scanned', regions: 4, coverage: 1.5, sky: .2, run: { model: 'solar-lens/hly-v1', confidenceThreshold: .5 } },
    { name: 'b.JPG', status: 'oblique', sky: .9 },
    { name: '=c.JPG', status: 'scanned', regions: 9, coverage: 3.25, sky: .1 },
    { name: 'd.JPG', status: 'failed', note: 'Could not decode' },
  ];
  assert.deepEqual(sortRows(rows, 'flight').map(r => r.name), ['a.JPG', 'b.JPG', '=c.JPG', 'd.JPG']);
  assert.deepEqual(sortRows(rows, 'coverage').map(r => r.name), ['=c.JPG', 'a.JPG', 'b.JPG', 'd.JPG']);
  assert.deepEqual(batchTotals(rows), { photos: 4, scanned: 2, skipped: 1, failed: 1, regions: 13, meanCoverage: 2.375 });
  const csv = batchCsv(rows).split('\r\n');
  assert.equal(csv.length, 5);
  assert.ok(csv[0].startsWith('"photo","capture_date"'));
  assert.ok(csv[2].includes('"oblique"') && csv[2].includes('"0.9"'));
  assert.ok(csv[3].startsWith(`"'=c.JPG"`), 'formula-like names are escaped');
  assert.ok(csv[4].includes('"Could not decode"'));
});

test('training labels separate reviewed positives, excluded false positives and unknown candidates', () => {
  const ring = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const image = { name: 'DJI_0598.JPG', date: '2026-11-16', sizeBytes: 4, sampleFingerprint: 'abc', meta: { width: 4000, height: 2250 }, analyzed: true,
    run: { model: 'solar-lens/hly-v1', confidenceThreshold: .5 },
    features: [
      { id: 'A001', rings: [ring], reviewed: true, excluded: false },
      { id: 'A002', rings: [ring], reviewed: true, excluded: true },
      { id: 'A003', rings: [ring], reviewed: false, excluded: false },
      { id: 'M1', rings: [ring], reviewed: true, excluded: false, method: 'Manual outline, overlap removed' },
    ] };
  const data = trainingLabels([null, image], 'TMT test', '2026-12-20T00:00:00.000Z');
  assert.equal(data.kind, 'solar-lens-training-labels');
  assert.equal(data.images.length, 1);
  const [labelled] = data.images;
  assert.equal(labelled.period, 'newer');
  assert.deepEqual(labelled.positives.map(f => f.id), ['A001', 'M1']);
  assert.deepEqual(labelled.excluded.map(f => f.id), ['A002']);
  assert.deepEqual(labelled.unreviewed.map(f => f.id), ['A003']);
  assert.equal(labelled.complete, false);
  assert.equal(labelled.positives[0].pixels, 100);
  image.features[2].reviewed = true;
  assert.equal(trainingLabels([image, null], 't').images[0].complete, true);
  assert.equal(trainingLabels([{ ...image, analyzed: false }, null], 't').images.length, 0);
});

test('a detector that cannot load stops the batch; a bad photo does not', () => {
  assert.ok(modelFailure("Can't create a session. ERROR_CODE: 7, ERROR_MESSAGE: Failed to load model because protobuf parsing failed."));
  assert.ok(modelFailure('The selected solar detector is not loaded.'));
  assert.ok(modelFailure('Browser inference failed. Reload and try a smaller image.'));
  assert.ok(!modelFailure('Could not decode image'));
  assert.ok(!modelFailure('This image is too large for a browser preview.'));
});
test('excluding a candidate without reviewing it leaves its training status unknown', () => {
  const ring = [[0, 0], [12, 0], [12, 12], [0, 12], [0, 0]];
  const image = { analyzed:true, name:'photo.jpg', meta:{width:4000, height:2250},
    features:[{id:'A1', rings:[ring], excluded:true, reviewed:false}] };
  const [label] = trainingLabels([image], 'Review').images;
  assert.equal(label.complete, false);
  assert.deepEqual(label.positives, []);
  assert.deepEqual(label.excluded, []);
  assert.equal(label.unreviewed[0].reviewed, false);
  image.features[0].reviewed = true;
  const [corrected] = trainingLabels([image], 'Review').images;
  assert.equal(corrected.complete, true);
  assert.equal(corrected.excluded[0].reviewed, true);
  assert.deepEqual(corrected.unreviewed, []);
});

test('field density follows the field sheet, and the village estimate reproduces its worked example', async () => {
  const { fieldDensity, fieldSummary, villageEstimate } = await import('../src/batch-data.js');
  // Frame 585: 47 groups of 6 × 6 m in a 32,500 m² photo.
  assert.ok(Math.abs(fieldDensity(47, [6, 6], 32500) - .05206) < 1e-5);
  assert.equal(fieldDensity(47, [6, 6], 0), null);
  assert.equal(fieldDensity(NaN, [6, 6], 32500), null);
  const rows = [
    { status: 'scanned', coverage: 5.6, regions: 46, fieldGroups: 47 },
    { status: 'scanned', coverage: 4.43, regions: 34, fieldGroups: 35 },
    { status: 'scanned', coverage: 4.44, regions: 42, fieldGroups: 42 },
    { status: 'scanned', coverage: 3.0, regions: 20 },
    { status: 'oblique', fieldGroups: 10 },
  ];
  const s = fieldSummary(rows, { groupSize: [6, 6], photoArea: 32500 });
  assert.equal(s.photos, 4);
  assert.equal(s.checked, 3);
  assert.ok(Math.abs(s.modelDensity - (5.6 + 4.43 + 4.44 + 3) / 400) < 1e-12);
  assert.ok(Math.abs(s.regionsPerGroup - 122 / 124) < 1e-12);
  assert.ok(s.correlation > .5 && s.correlation <= 1);
  assert.equal(fieldSummary(rows, {}).checked, 0, 'no group size or photo area: no field density');
  // The sheet: mean density 0.047 over 140,000 m²; 1,300 m² of ten-year-old panels at 1.5 m², 10% replaced, 15 kg each.
  const v = villageEstimate({ density: .047, villageArea: 140000, moduleArea: 1.5, olderArea: 1300, replaceShare: 10, panelMass: 15 });
  assert.ok(Math.abs(v.solarArea - 6580) < 1e-9);
  assert.ok(Math.abs(v.olderPanels - 866.67) < .01);
  assert.ok(Math.abs(v.replaced - 86.667) < .001);
  assert.ok(Math.abs(v.wasteKg - 1300) < 1e-9);
  assert.equal(villageEstimate({ density: .047, villageArea: 0 }), null);
  assert.equal(villageEstimate({ density: .047, villageArea: 140000, moduleArea: 1.5 }).wasteKg, null);
});
