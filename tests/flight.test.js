import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { captureDate } from '../src/photo-date.js';
import { modelFor, comparisonWarning, MODELS } from '../src/models.js';
import { decodeDrone } from '../src/postprocess.js';
import { normalizeSettings } from '../src/project-data.js';
import { scanWorkload, comparisonQuality } from '../src/scan-plan.js';
import { summary, geojson, polygonArea } from '../src/geometry.js';

const read = name => readFileSync(name, 'utf8');
const json = name => JSON.parse(read(name));
const report = json('research/hly/results.json');
const overlay = json('research/hly/overlays.json');

test('the app drone model is v4 with four views, and v1, v2 and v3 stay recorded', () => {
  const manifest = json('public/models/manifest.json').drone;
  const model = readFileSync('public/models/' + MODELS.drone.file);
  const sha = data => createHash('sha256').update(data).digest('hex');
  assert.equal(MODELS.drone.id, 'solar-lens/hly-v4');
  assert.equal(model.length, manifest.bytes);
  assert.equal(sha(model), manifest.sha256);
  assert.equal(manifest.sha256, json('research/hly/hly-v4.json').sha256);
  assert.equal(manifest.model, MODELS.drone.id);
  assert.equal(manifest.threshold, Number(MODELS.drone.threshold));
  assert.equal(manifest.testTimeFlips, MODELS.drone.flips);
  assert.deepEqual(manifest.output_shape, [1,1,320,320]);
  const [v1, v2, v3] = manifest.experiments;
  assert.equal(v1.model, 'solar-lens/hly-v1');
  assert.equal(sha(readFileSync('public/models/' + v1.file)), v1.sha256);
  assert.equal(v1.sha256, report.modelSha256, 'v1 matches its published evaluation record');
  assert.equal(v2.model, 'solar-lens/hly-v2');
  assert.equal(sha(readFileSync('public/models/' + v2.file)), v2.sha256);
  assert.equal(v2.sha256, json('research/hly/hly-v2.json').sha256);
  assert.equal(v3.model, 'solar-lens/hly-v3');
  assert.equal(sha(readFileSync('public/models/' + v3.file)), v3.sha256);
  assert.equal(v3.sha256, json('research/hly/hly-v3.json').sha256);
  // v4's evidence: every candidate reviewed, and its held-out scores against v1 and v3 kept exact.
  const trial = json('research/hly/claude-label-validation.json');
  const { accepted, rejected, unsure, photos } = trial.reviewed;
  assert.equal(photos, 152);
  assert.equal(accepted + rejected + unsure, 7283);
  assert.equal(trial.folds.length, 8);
  assert.ok(Math.abs(trial.mean.v1.iou - .6489) < .0001);
  assert.ok(Math.abs(trial.mean.v3.iou - .5931) < .0001);
  assert.equal(trial.improved_vs_v1, trial.folds.filter(r => r.reviewed.iou > r.v1.iou).length);
  assert.equal(trial.village_b.frames.length, 21);
});

test('marked frames distinguish held-out scores, training scores and manual roof groups', () => {
  const labels = json('research/hly/labels.json').frames;
  assert.deepEqual(report.frames.filter(row => row.holdout).map(row => row.frame), ['501','510']);
  assert.deepEqual(report.frames.map(row => row.groups), [3,11,27,21,13,13,52,53]);
  for (const row of report.frames) {
    const key = row.frame;
    assert.equal(row.groups, labels[key].groups);
    assert.match(overlay[key].sha256, /^[a-f0-9]{64}$/);
    for (const name of ['baseline', 'matched', 'holdout', 'refit']) {
      assert.equal(Boolean(overlay[key][name]), Boolean(row[name]));
      if (!row[name]) continue;
      const { iou, precision, recall } = row[name];
      assert.ok(iou > 0 && iou <= 1);
      assert.ok(Math.abs(iou - 1 / (1/precision + 1/recall - 1)) < .0002);
      for (const poly of overlay[key][name]) {
        assert.ok(poly.length >= 6 && poly.length % 2 === 0);
        assert.ok(poly.every((v,i) => v >= 0 && v < (i % 2 ? 864 : 1536)));
      }
    }
  }
});

test('flight CSV lists individual frames once and refers to the published model', () => {
  const rows = read('research/hly/flight.csv').trim().split('\n').slice(1).map(line => line.split(','));
  assert.equal(rows.length, 114);
  assert.equal(new Set(rows.map(row => row[0])).size, report.scanned);
  assert.equal(rows.filter(row => row[3] === 'True').length, 8);
  for (const result of report.frames) {
    const [, regions, percent, training] = rows.find(row => row[0] === result.frame);
    assert.equal(training, 'True');
    assert.equal(+regions, result.refit.regions);
    assert.equal(+percent, result.refit.coverage);
  }
});

test('all 31 aerial rasters were screened, missing scale stays blank', () => {
  const rows = read('research/hly/aerial.csv').trim().split('\n').slice(1).map(line => line.split(','));
  assert.equal(rows.length, 31);
  assert.equal(new Set(rows.map(row => row[1])).size, 31);
  assert.equal(rows.filter(row => !row[4]).length, 2);
  for (const row of rows) {
    assert.equal(row.length, 11);
    assert.equal(Boolean(row[4]), Boolean(row[10]));
    assert.ok(+row[9] >= 0 && +row[9] <= 100);
  }
});

test('drone logit contours scale to 640 pixels and respect the probability cutoff', () => {
  const output = { dims: [1,1,320,320], data: new Float32Array(320*320).fill(-8) };
  for (let y = 40; y < 65; y++) output.data.fill(8, y*320+7, y*320+32);
  // Symmetric logits cross the cutoff halfway between cells: the old cell edges.
  let {polygons} = decodeDrone(output, .5);
  assert.equal(polygons.length, 1);
  let xs = polygons[0][0].map(p => p[0]);
  assert.ok(Math.abs(Math.min(...xs) - 14) < 1e-9);
  assert.ok(Math.abs(Math.max(...xs) - 64) < 1e-9);
  assert.ok(Math.abs(polygonArea(polygons[0])-2500) <= 2);
  // A weaker inside logit moves each edge inward by linear interpolation.
  for (let y = 40; y < 65; y++) output.data.fill(1, y*320+7, y*320+32);
  ({polygons} = decodeDrone(output, .5));
  xs = polygons[0][0].map(p => p[0]);
  assert.ok(Math.abs(Math.min(...xs) - 2 * (7 - .5 + 8 / 9)) < 1e-6);
  assert.ok(Math.abs(Math.max(...xs) - 2 * (31.5 + 1 / 9)) < 1e-6);
  assert.ok(Math.abs(polygonArea(polygons[0]) - (2 * (24 + 1 / 9 - 8 / 9 + 1)) ** 2) <= 2);
  assert.equal(decodeDrone(output, .8).polygons.length, 0);
  assert.throws(() => decodeDrone({ ...output, dims:[1,2,320,320] }, .5));
  assert.throws(() => decodeDrone(output, 1));
});

test('model selection survives export and rejects unrecognized IDs', () => {
  assert.equal(modelFor(normalizeSettings()), MODELS.aerial);
  const persisted = JSON.parse(JSON.stringify(normalizeSettings({detector:'drone', threshold:'.5'})));
  assert.equal(modelFor(normalizeSettings(persisted)), MODELS.drone);
  assert.throws(() => normalizeSettings({detector:'constructor'}));
  assert.throws(() => normalizeSettings({detector:null}));
});

test('drone scan uses six tiles for the original, never upsamples previews', () => {
  const meta = {width:4000, height:2250};
  const settings = {detector:'drone'};
  const workload = scanWorkload(meta, settings);
  assert.equal(workload.tiles, 6);
  assert.equal(meta.width/workload.scale, 1536);
  assert.equal(workload.workingGsdM, null);
  assert.equal(scanWorkload(meta, settings, 4).scale, 4);
  assert.equal(scanWorkload({width:360,height:640}, settings).scale, 1);
  assert.equal(scanWorkload(meta, {}).tiles, 40);
});

test('mixing thresholds or models suppresses change comparisons', () => {
  const scan = (model, confidenceThreshold) => ({run:{model, confidenceThreshold}});
  assert.match(comparisonWarning([scan('a',.5), scan('b',.5)]), /detectors/);
  assert.match(comparisonWarning([scan('a',.35), scan('a',.5)]), /thresholds/);
  assert.equal(comparisonWarning([scan('a',.5), scan('a','0.50')]), '');
  assert.equal(comparisonWarning([null, scan('a',.5)]), '');
  // v2.7 drone scans used one view; v2.8 averages four flips. Older scans have no flip count.
  const flips = n => ({run:{...scan('a',.5).run, testTimeFlips:n}});
  assert.match(comparisonWarning([scan('a',.5), flips(4)]), /flipped views/);
  assert.equal(comparisonWarning([flips(1), scan('a',.5)]), '');
  assert.equal(comparisonWarning([flips(4), flips(4)]), '');
  assert.equal(MODELS.drone.flips, 4);
  const dates = (a,b) => comparisonQuality([{date:a}, {date:b}]).reversed;
  assert.equal(dates('2026-11-12','2026-10-13'), true);
  assert.equal(dates('2026-11-12','2026'), false);
});

test('pixel coverage excludes holes and rejected regions without inventing metric area', () => {
  const ring = n => [[0,0],[0,n],[n,n],[n,0],[0,0]];
  const area = {id:'a',rings:[ring(20),ring(10)]};
  const image = {meta:{width:100,height:100}, run:{model:'solar-lens/hly-v1',confidenceThreshold:.5},
    analyzed:true,features:[area,{...area,excluded:true}]};
  const settings = normalizeSettings();
  const measured = summary(image,settings);
  assert.equal(measured.coverage,3);
  assert.equal(measured.count,null);
  assert.equal(measured.plan,null);
  image.meta = {...image.meta, metric:true,crs:'EPSG:2326',affine:[.1,0,833750,0,-.1,836000]};
  const { properties } = geojson([image],settings).features[0];
  assert.equal(properties.scan_model, image.run.model);
  assert.equal(properties.threshold, .5);
});

function jpeg(date, little) {
  const data = new ArrayBuffer(76), view = new DataView(data);
  const u16 = (offset, n) => view.setUint16(offset,n,little);
  const u32 = (offset, n) => view.setUint32(offset,n,little);
  view.setUint16(0,0xffd8); view.setUint16(2,0xffe1); view.setUint16(4,72);
  view.setUint32(6,0x45786966);
  u16(12,little ? 0x4949 : 0x4d4d); u16(14,42); u32(16,8);
  u16(20,1); u16(22,0x8769); u16(24,4); u32(26,1); u32(30,26);
  u16(38,1); u16(40,0x9003); u16(42,2); u32(44,20); u32(48,44);
  new Uint8Array(data,56).set(new TextEncoder().encode(date+' 09:08:02'));
  return data;
}

test('EXIF capture dates work in both byte orders and tolerate truncated files', () => {
  for (const little of [true,false]) {
    const data = jpeg('2026:11:12',little);
    assert.equal(captureDate(data),'2026-11-12');
    for (let end=0;end<data.byteLength;end++) assert.equal(captureDate(data.slice(0,end)), '');
    assert.equal(captureDate(jpeg('2026:02:30',little)), '');
    new DataView(data).setUint32(30,0xffffffff,little);
    assert.equal(captureDate(data), '');
  }
});
