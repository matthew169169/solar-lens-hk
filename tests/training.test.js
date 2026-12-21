import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { currentRows } from '../src/flight-screen.js';
import { MODELS } from '../src/models.js';

const read = name => readFileSync('research/hly/' + name, 'utf8');
const json = name => JSON.parse(read(name));
const screen = currentRows(read('v2-screen.csv'));
const manifest = JSON.parse(readFileSync('public/models/manifest.json', 'utf8')).drone;

test('v2 report accounts for both flights and keeps skipped photos distinct from measured zeros', () => {
  assert.equal(screen.length, 182);
  assert.equal(screen.filter(r => r.flight === 'HLY').length, 114);
  assert.equal(screen.filter(r => r.flight === 'TMT').length, 68);
  for (const [role, count] of Object.entries({traced:8, screened:106, pseudo:46, oblique:18, 'low pass':3, 'close-up':1})) {
    assert.equal(screen.filter(r => r.role === role).length, count);
  }
  assert.deepEqual(screen.filter(r => r.role === 'pseudo').map(r => '0'+r.frame),
    Object.keys(json('hly-v2.json').pseudo_coverage));
  assert.deepEqual(screen.filter(r => r.role === 'traced').map(r => r.frame), Object.keys(json('labels.json').frames));
  assert.equal(screen.filter(r => r.fit).length, 54);
  for (const row of screen) {
    assert.equal(row.percent === null, row.skipped);
    assert.equal(row.regions === null, row.skipped);
  }
  const input = read('v2-screen.csv');
  assert.throws(() => currentRows(input.replace('oblique,,', 'oblique,0,0')));
  assert.throws(() => currentRows(input.replace('0465,', '0464,')));
  assert.throws(() => currentRows(input.replace('traced,', 'wrong,')));
});

test('all eight v2 overlays match their validation fold, live settings and screening report', () => {
  const metrics = json('v2-scores.json'), paths = json('v2-overlays.json');
  const flip = json('v2-flip-evaluation.json');
  assert.equal(manifest.testTimeFlips, MODELS.drone.flips);
  assert.equal(Object.keys(paths).length, 8);
  for (const row of screen.filter(r => r.role === 'traced')) {
    const { validation, deployed } = metrics[row.frame];
    const reference = flip.rows.find(r => r.frame === row.frame && r.kind === 'pseudo').flip4;
    for (const m of ['precision', 'recall', 'iou']) assert.ok(Math.abs(validation[m] - reference[m]) < .000051);
    assert.equal(deployed.coverage, row.percent);
    assert.equal(deployed.regions, row.regions);
    for (const kind of ['validation','deployed']) {
      const polygons = paths[row.frame][kind];
      assert.ok(polygons.length > 0);
      for (const coords of polygons) {
        assert.ok(coords.length >= 6 && coords.length % 2 === 0);
        assert.ok(coords.every((n, i) => Number.isInteger(n) && n >= 0 && n < (i % 2 ? 864 : 1536)));
      }
    }
  }
});
test('replaying v2 matched the published weights and each fit received the recorded photos', () => {
  const fit = json('fit.json');
  const meta = json('hly-v2.json');
  // v2 is no longer the live model (2.11); it is recorded under the manifest's experiments.
  assert.equal(fit.original, manifest.experiments.find(m => m.model === 'solar-lens/hly-v2').sha256);
  assert.equal(fit.replay, fit.original);
  assert.notEqual(fit.candidate, fit.original);
  for (const key of ['steps', 'seed', 'band', 'share']) assert.equal(fit[key], meta[key]);
  const records = read('training-usage.csv').trim().split('\n').slice(1);
  assert.equal(records.length, screen.length);
  let v2 = 0, candidate = 0;
  for (const [i, line] of records.entries()) {
    const [frame, flight, role, percent, replay, expanded] = line.split(',');
    const row = screen[i];
    assert.equal(frame, '0' + row.frame);
    assert.equal(flight, row.flight);
    assert.equal(role, row.role === 'screened' ? 'pseudo' : row.role);
    assert.equal(+replay > 0, row.fit);
    assert.equal(+expanded > 0, !row.skipped);
    assert.equal(percent !== '', role === 'pseudo');
    if (row.role === 'pseudo') assert.equal(+percent, meta.pseudo_coverage[frame]);
    v2 += +replay;
    candidate += +expanded;
  }
  assert.equal(v2, fit.steps * 8);
  assert.equal(candidate, fit.steps * 8);
});
test('the expanded trial uses every eligible photo and applies the release rule to held-out scores', () => {
  const report = json('expanded-validation.json');
  const folds = report.folds;
  assert.deepEqual(folds.map(f => f.frame).sort(), Object.keys(json('labels.json').frames));
  const mean = key => folds.reduce((sum, r) => sum + r[key].iou, 0) / folds.length;
  const wins = folds.filter(r => r.expanded.iou > r.current.iou).length;
  assert.equal(report.improved, wins);
  assert.ok(Math.abs(report.gain - (mean('expanded') - mean('current'))) < 1e-10);
  assert.equal(report.meets_release_rule, report.gain >= .01 && wins >= 5);
  for (const key of ['expanded', 'current']) assert.ok(Math.abs(report.mean[key].iou - mean(key)) < 1e-10);
  const baseline = json('v2-flip-evaluation.json');
  for (const row of folds) {
    assert.equal(row.current.iou, baseline.rows.find(r => r.kind === 'pseudo' && r.frame === row.frame).flip4.iou);
    assert.ok(row.pseudo_frames < 152 && row.pseudo_frames > 46);
  }
  const drift = read('coverage-check.csv').trim().split('\n').slice(1);
  const scanned = screen.filter(r => !r.skipped);
  assert.equal(drift.length, scanned.length);
  for (const [i, line] of drift.entries()) {
    const [frame, flight, regions, coverage, nextRegions, nextCoverage] = line.split(',');
    const record = scanned[i];
    assert.deepEqual([frame,flight,+regions,+coverage], ['0'+record.frame,record.flight,record.regions,record.percent]);
    assert.ok(+nextRegions > 0 && +nextCoverage > 0 && +nextCoverage <= 100);
  }
});

test('v1 report screens both flights, and its held-out scores match the four-view evaluation', async () => {
  const { screenModel } = await import('../src/flight-screen.js');
  const input = read('v1-screen.csv');
  assert.equal(screenModel(input), 'v1');
  const rows = currentRows(input);
  assert.equal(rows.length, 182);
  for (const [role, count] of Object.entries({ traced: 8, screened: 152, oblique: 18, 'low pass': 3, 'close-up': 1 }))
    assert.equal(rows.filter(r => r.role === role).length, count);
  assert.equal(rows.filter(r => r.fit).length, 8, 'v1 trained on the eight traces only');
  assert.deepEqual(rows.filter(r => !r.skipped).map(r => r.frame), screen.filter(r => !r.skipped).map(r => r.frame));
  const scores = json('v1-scores.json'), paths = json('v1-overlays.json');
  const reference = json('v2-flip-evaluation.json').rows.filter(r => r.kind === 'traced');
  for (const row of rows.filter(r => r.role === 'traced')) {
    const { validation, deployed } = scores[row.frame];
    const flip4 = reference.find(r => r.frame === row.frame).flip4;
    for (const m of ['precision', 'recall', 'iou']) assert.ok(Math.abs(validation[m] - flip4[m]) < .000051);
    assert.equal(deployed.coverage, row.percent);
    assert.equal(deployed.regions, row.regions);
    for (const kind of ['validation', 'deployed']) assert.ok(paths[row.frame][kind].length > 0);
  }
  assert.throws(() => screenModel(input.replace('v1_role', 'v5_role')));
});

test('v3 report trains on every eligible photo, and its held-out scores match the YOLO-label run', async () => {
  const { screenModel } = await import('../src/flight-screen.js');
  const input = read('v3-screen.csv');
  assert.equal(screenModel(input), 'v3');
  const rows = currentRows(input);
  assert.equal(rows.length, 182);
  for (const [role, count] of Object.entries({ traced: 8, yolo: 152, oblique: 18, 'low pass': 3, 'close-up': 1 }))
    assert.equal(rows.filter(r => r.role === role).length, count);
  assert.equal(rows.filter(r => r.fit).length, 160);
  assert.equal(Object.keys(json('hly-v3.json').crops).length, 160);
  const scores = json('v3-scores.json'), paths = json('v3-overlays.json');
  const trial = Object.fromEntries(json('yolo-label-validation.json').folds.map(r => [r.frame, r.yolo_labels]));
  for (const row of rows.filter(r => r.role === 'traced')) {
    const { validation, deployed } = scores[row.frame];
    for (const m of ['precision', 'recall', 'iou']) assert.ok(Math.abs(validation[m] - trial[row.frame][m]) < .000051);
    assert.equal(deployed.coverage, row.percent);
    assert.equal(deployed.regions, row.regions);
    for (const kind of ['validation', 'deployed']) assert.ok(paths[row.frame][kind].length > 0);
  }
});

test('live v4 report trains on every eligible photo, and its held-out scores match the reviewed-label run', async () => {
  const { screenModel } = await import('../src/flight-screen.js');
  const input = read('v4-screen.csv');
  assert.equal(screenModel(input), 'v4');
  const rows = currentRows(input);
  assert.equal(rows.length, 182);
  for (const [role, count] of Object.entries({ traced: 8, reviewed: 152, oblique: 18, 'low pass': 3, 'close-up': 1 }))
    assert.equal(rows.filter(r => r.role === role).length, count);
  assert.equal(rows.filter(r => r.fit).length, 160);
  assert.equal(Object.keys(json('hly-v4.json').crops).length, 160);
  const scores = json('v4-scores.json'), paths = json('v4-overlays.json');
  const trial = Object.fromEntries(json('claude-label-validation.json').folds.map(r => [r.frame, r.reviewed]));
  for (const row of rows.filter(r => r.role === 'traced')) {
    const { validation, deployed } = scores[row.frame];
    for (const m of ['precision', 'recall', 'iou']) assert.ok(Math.abs(validation[m] - trial[row.frame][m]) < .000051);
    assert.equal(deployed.coverage, row.percent);
    assert.equal(deployed.regions, row.regions);
    for (const kind of ['validation', 'deployed']) assert.ok(paths[row.frame][kind].length > 0);
  }
  assert.throws(() => screenModel(input.replace('v4_role', 'v5_role')));
});
