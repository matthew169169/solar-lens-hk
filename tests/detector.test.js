import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minimumRegionPixels, MIN_REGION_M2 } from '../src/detector.js';

test('regions below 1 m² are dropped, with the same floor at the working resolution when scale is unknown', () => {
  assert.equal(MIN_REGION_M2, 1);
  // 0.1 m pixels: 1 m² is 100 native pixels at any working scale.
  assert.ok(Math.abs(minimumRegionPixels(1, .1) - 100) < 1e-9);
  assert.ok(Math.abs(minimumRegionPixels(1.5, .1) - 100) < 1e-9);
  // Unknown scale: 1 m² at 0.15 m per working pixel, converted to native pixels.
  assert.ok(Math.abs(minimumRegionPixels(1, null) - 1 / .15 ** 2) < 1e-9);
  assert.ok(Math.abs(minimumRegionPixels(2.6, null) - (2.6 / .15) ** 2) < 1e-6);
});
