import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaAverage, averageBands } from '../src/area-average.js';

const grey = (values, w) => { const d = new Uint8Array(values.length * 3); values.forEach((v, i) => d.fill(v, i * 3, i * 3 + 3)); return [d, w, values.length / w, 3]; };
const reds = out => [...out].filter((_, i) => i % 4 === 0);

test('every source pixel counts: a fine stripe pattern averages to grey instead of aliasing', () => {
  // One bright column in four. Point or bilinear sampling at 4x would return all bright or all dark.
  const w = 16, data = Array.from({ length: w * 8 }, (_, i) => i % 4 === 1 ? 200 : 0);
  const out = areaAverage(...grey(data, w), [0, 0, 16, 8], 4, 2);
  assert.deepEqual(reds(out), Array(8).fill(50));
  assert.ok([...out].every((v, i) => i % 4 !== 3 || v === 255), 'opaque');
});

test('fractional reductions weight partly covered pixels by area', () => {
  // 3 pixels into 2: the middle one is split evenly.
  assert.deepEqual(reds(areaAverage(...grey([90, 30, 150], 3), [0, 0, 3, 1], 2, 1)), [70, 110]);
  // A window that starts inside a pixel.
  assert.deepEqual(reds(areaAverage(...grey([100, 200], 2), [.5, 0, 1.5, 1], 1, 1)), [150]);
});

test('RGBA sources and one-to-one windows keep their colours', () => {
  const rgba = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]);
  assert.deepEqual([...areaAverage(rgba, 2, 1, 4, [0, 0, 2, 1], 2, 1)], [...rgba]);
});

test('large windows are read in bands that cover every output row once', () => {
  const window = [0, 100, 8000, 6100], bands = averageBands(window, 471, 12e6);
  assert.ok(bands.length > 1);
  assert.equal(bands.reduce((n, b) => n + b.height, 0), 471);
  bands.forEach((b, i) => {
    assert.ok(Math.abs(b.top - (i ? bands[i - 1].bottom : 100)) < 1e-6);
    assert.ok((b.bottom - b.top) * 8000 <= 12e6 + 1);
  });
  assert.ok(Math.abs(bands.at(-1).bottom - 6100) < 1e-6);
});
