import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minimumRegionPixels, MIN_REGION_M2 } from '../src/detector.js';

test('scaled aerial regions below 1 m² are dropped; drone and unscaled floors stay in pixels', () => {
  assert.equal(MIN_REGION_M2, 1);
  // 0.1 m pixels: 1 m² is 100 native pixels. A coarser 0.2 m scan keeps the same ground area.
  assert.ok(Math.abs(minimumRegionPixels('aerial', 1, .1) - 100) < 1e-9);
  assert.ok(Math.abs(minimumRegionPixels('aerial', 2, .1) - 100) < 1e-9);
  assert.equal(minimumRegionPixels('aerial', 1, null), 12);
  // Drone regions keep the 100 working-pixel rule, converted to native pixels.
  assert.equal(minimumRegionPixels('drone', 2.6, null), 100 * 2.6 * 2.6);
});
