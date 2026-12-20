import clipping from 'polygon-clipping';

// polygon-clipping can fail on floating-point geometry ("Unable to complete
// output ring"), which used to fail a whole photo. Snapping to a fine grid
// avoids most failures; the fallbacks below make sure none reach the user.
export const GRID = 64; // 1/64 pixel

export function snap(polygon, grid = GRID) {
  return polygon.map(ring => ring.map(([x, y]) => [Math.round(x * grid) / grid, Math.round(y * grid) / grid]));
}

// Sutherland–Hodgman against an axis-aligned rectangle. It cannot throw and keeps
// net area (holes stay holes), though a concave ring may gain zero-width seams.
export function clipRings(polygon, [left, top, right, bottom]) {
  const edges = [
    [p => p[0] >= left, (a, b) => [left, a[1] + (b[1] - a[1]) * (left - a[0]) / (b[0] - a[0])]],
    [p => p[0] <= right, (a, b) => [right, a[1] + (b[1] - a[1]) * (right - a[0]) / (b[0] - a[0])]],
    [p => p[1] >= top, (a, b) => [a[0] + (b[0] - a[0]) * (top - a[1]) / (b[1] - a[1]), top]],
    [p => p[1] <= bottom, (a, b) => [a[0] + (b[0] - a[0]) * (bottom - a[1]) / (b[1] - a[1]), bottom]],
  ];
  const rings = [];
  for (const ring of polygon) {
    let points = ring.slice(0, -1);
    for (const [inside, cross] of edges) {
      const out = [];
      for (let i = 0; i < points.length; i++) {
        const a = points[(i + points.length - 1) % points.length], b = points[i];
        if (inside(b)) { if (!inside(a)) out.push(cross(a, b)); out.push(b); }
        else if (inside(a)) out.push(cross(a, b));
      }
      points = out;
    }
    if (points.length >= 3) rings.push([...points, points[0]]);
  }
  return rings;
}

// Intersect with a tile core. Returns a list of polygons and whether a fallback was used.
export function clipToRect(polygon, rect, ops = clipping) {
  const [left, top, right, bottom] = rect;
  const core = [[[left, top], [right, top], [right, bottom], [left, bottom], [left, top]]];
  for (const grid of [GRID, 8]) {
    try { return { polygons: ops.intersection(snap(polygon, grid), core), fallback: grid !== GRID }; } catch { /* try a coarser grid */ }
  }
  const rings = clipRings(polygon, rect);
  return { polygons: rings.length ? [rings] : [], fallback: true };
}

// Union in bounded batches. A failing batch is merged one polygon at a time; a
// polygon that still fails is kept as its own outline and counted.
export async function unionAll(polygons, { ops = clipping, batch = 150, pause = async () => {} } = {}) {
  let merged = [];
  const unmerged = [];
  for (let i = 0; i < polygons.length; i += batch) {
    const group = polygons.slice(i, i + batch);
    try { merged = ops.union(merged, ...group); }
    catch {
      for (const polygon of group) {
        try { merged = ops.union(merged, polygon); }
        catch {
          try { merged = ops.union(merged.map(p => snap(p, 8)), snap(polygon, 8)); }
          catch { unmerged.push(polygon); }
        }
      }
    }
    await pause();
  }
  return { merged, unmerged };
}
