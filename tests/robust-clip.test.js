import { test } from 'node:test';
import assert from 'node:assert/strict';
import clipping from 'polygon-clipping';
import { snap, clipRings, clipToRect, unionAll, GRID } from '../src/robust-clip.js';
import { polygonArea } from '../src/geometry.js';

const square = (x, y, s) => [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]];
const area = polygons => polygons.reduce((sum, p) => sum + polygonArea(p), 0);

test('snapping rounds to the grid without moving points more than half a cell', () => {
  const [[p]] = snap([[[1.23456, 9.87654]]]);
  assert.ok(Math.abs(p[0] - 1.23456) <= .5 / GRID && Math.abs(p[1] - 9.87654) <= .5 / GRID);
  assert.equal(p[0] * GRID % 1, 0);
});

test('the rectangle fallback keeps the same net area as the geometry library, holes included', () => {
  const ring = [[0, 0], [100, 0], [100, 60], [40, 60], [40, 100], [0, 100], [0, 0]]; // L shape
  const hole = [[10, 10], [20, 10], [20, 20], [10, 20], [10, 10]];
  const rect = [5, 5, 70, 80];
  const library = clipping.intersection([ring, hole], [[[5, 5], [70, 5], [70, 80], [5, 80], [5, 5]]]);
  assert.ok(Math.abs(polygonArea(clipRings([ring, hole], rect)) - area(library)) < 1e-9);
  assert.deepEqual(clipRings(square(200, 200, 10), rect), []);
});

test('a failing intersection falls back without losing the clipped area', () => {
  const failing = { intersection() { throw new Error('Unable to complete output ring'); } };
  const result = clipToRect(square(0, 0, 100), [50, 50, 150, 150], failing);
  assert.equal(result.fallback, true);
  assert.ok(Math.abs(area(result.polygons) - 2500) < 1e-9);
  const normal = clipToRect(square(0, 0, 100), [50, 50, 150, 150]);
  assert.equal(normal.fallback, false);
  assert.ok(Math.abs(area(normal.polygons) - 2500) < 1e-9);
});

test('union merges overlaps, and a polygon that cannot merge is kept rather than lost', async () => {
  const shapes = [square(0, 0, 10), square(5, 0, 10), square(100, 100, 10)];
  const { merged, unmerged } = await unionAll(shapes, { batch: 2 });
  assert.equal(unmerged.length, 0);
  assert.ok(Math.abs(area(merged) - 250) < 1e-9);
  // The third square always fails, even snapped; the others still merge.
  const bad = shapes[2];
  // A polygon (rings of points) whose first point is at x = 100, snapped or not.
  const isBad = a => a === bad || a?.[0]?.[0]?.[0] === 100;
  const ops = { union: (...args) => { if (args.some(isBad)) throw new Error('Unable to complete output ring'); return clipping.union(...args); } };
  const result = await unionAll(shapes, { ops, batch: 150 });
  assert.equal(result.unmerged.length, 1);
  assert.ok(Math.abs(area(result.merged) - 150) < 1e-9);
});
