// Evidence for the retired drone models (HLY v1-v4). The app stopped using them in 3.0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = name => readFileSync(name, 'utf8');
const json = name => JSON.parse(read(name));
const report = json('research/hly/results.json');
const overlay = json('research/hly/overlays.json');

test('all four retired weights are kept with matching checksums and training records', () => {
  const { models } = json('research/hly/models/manifest.json');
  assert.deepEqual(models.map(m => m.model), [1, 2, 3, 4].map(v => `solar-lens/hly-v${v}`));
  for (const m of models) assert.equal(createHash('sha256').update(readFileSync('research/hly/models/' + m.file)).digest('hex'), m.sha256);
  assert.equal(models[0].sha256, report.modelSha256);
  for (const v of [2, 3, 4]) assert.equal(models[v - 1].sha256, json(`research/hly/hly-v${v}.json`).sha256);
  const trial = json('research/hly/claude-label-validation.json');
  assert.equal(trial.reviewed.accepted + trial.reviewed.rejected + trial.reviewed.unsure, 7283);
  assert.equal(trial.improved_vs_v1, trial.folds.filter(r => r.reviewed.iou > r.v1.iou).length);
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
