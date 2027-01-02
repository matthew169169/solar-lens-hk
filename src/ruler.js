// A panel of known real size, marked by its 4 corners, is the ruler for the rest of the photo.
//
// Straight down: metres per pixel = √(real area ÷ marked pixel area), the same everywhere.
// At an angle: the 4 corners and the lens give the camera's position over the roof plane. The photo is
// then straightened into a top-down picture and scanned like any other (research/known-panel).
// Everything measured this way lies on the marked panel's plane: higher roofs read larger, lower ones smaller.
export const PRESETS = [
  { id: 'panel', title: 'Solar panel group' },
  { id: 'parking', title: 'Parking space', size: [5, 2.5] },
  { id: 'tennis', title: 'Tennis court (outer lines)', size: [23.77, 10.97] },
  { id: 'module', title: 'One solar module', size: [1.722, 1.134] },
  { id: 'other', title: 'Something else' },
];
export const DEFAULT_LENS = 26; // mm equivalent, a typical phone main camera
export const MARK_ERROR_PX = 1.5; // photo pixels, when zoomed in
const MAX_GROUND_GSD = .3, MAX_OUTPUT = 4000;
const finite = v => typeof v === 'number' && Number.isFinite(v);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = v => Math.hypot(...v);

// Clockwise on screen (y down), from any click order.
export function orderCorners(points) {
  const c = [0, 1].map(i => points.reduce((s, p) => s + p[i], 0) / points.length);
  return [...points].sort((a, b) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0]));
}
export function quadArea(q) { return Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2; }
export function checkCorners(points) {
  if (points?.length !== 4 || points.some(p => p.length !== 2 || !p.every(finite))) throw new Error('Mark the 4 corners of the panel.');
  const q = orderCorners(points);
  const turns = q.map((p, i) => { const a = sub(q[(i + 1) % 4], p), b = sub(q[(i + 2) % 4], q[(i + 1) % 4]); return a[0] * b[1] - a[1] * b[0]; });
  if (turns.some(t => t <= 0) || quadArea(q) < 16) throw new Error('Those 4 points do not form a panel. Mark each corner once.');
  return q;
}
export function checkSize(size) {
  const v = size.map(Number);
  if (v.length !== 2 || v.some(s => !(s >= .1 && s <= 500))) throw new Error('Enter the real length and width in metres.');
  return v;
}
const rectangle = ([a, b]) => [[0, 0], [a, 0], [a, b], [0, b]];

// Least-squares turn, shift and single scale from a real rectangle to the corners. residual: share of the panel's size.
function similarity(q, size) {
  const r = rectangle(size), mean = p => [0, 1].map(i => p.reduce((s, v) => s + v[i], 0) / 4), mr = mean(r), mq = mean(q);
  let a = 0, b = 0, n = 0;
  r.forEach((p, i) => { const u = sub(p, mr), v = sub(q[i], mq); a += u[0] * v[0] + u[1] * v[1]; b += u[0] * v[1] - u[1] * v[0]; n += u[0] ** 2 + u[1] ** 2; });
  a /= n; b /= n;
  const errors = r.map((p, i) => { const u = sub(p, mr), v = sub(q[i], mq); return (a * u[0] - b * u[1] - v[0]) ** 2 + (b * u[0] + a * u[1] - v[1]) ** 2; });
  return Math.sqrt(errors.reduce((s, e) => s + e, 0) / 4 / (quadArea(q) || 1));
}

const mul = (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
export function invert3([[a, b, c], [d, e, f], [g, h, i]]) {
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  return [[A, c * h - b * i, b * f - c * e], [B, a * i - c * g, c * d - a * f], [C, b * g - a * h, a * e - b * d]].map(r => r.map(v => v / det));
}
export const project = (H, [x, y]) => { const w = H[2][0] * x + H[2][1] * y + H[2][2]; return [(H[0][0] * x + H[0][1] * y + H[0][2]) / w, (H[1][0] * x + H[1][1] * y + H[1][2]) / w]; };
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
export function homography(from, to) {
  const A = [], b = [];
  from.forEach(([x, y], i) => { const [u, v] = to[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(u, v); });
  const h = solve(A, b); return h && [h.slice(0, 3), h.slice(3, 6), [h[6], h[7], 1]];
}
// Rotation from a rotation vector (Rodrigues) and back to a 3 × 3 plane-to-image matrix.
function rotation([x, y, z]) {
  const t = Math.hypot(x, y, z); if (t < 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const c = Math.cos(t), s = Math.sin(t) / t, k = (1 - c) / t ** 2;
  return [[c + k * x * x, k * x * y - s * z, k * x * z + s * y], [k * x * y + s * z, c + k * y * y, k * y * z - s * x], [k * x * z - s * y, k * y * z + s * x, c + k * z * z]];
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => { const n = Math.hypot(...v); return v.map(x => x / n); };
const columns = (a, b, c) => [0, 1, 2].map(i => [a[i], b[i], c[i]]);

// Camera over the panel's plane, for a lens of f pixels with its centre at [cx, cy].
export function pose(corners, size, f, [cx, cy]) {
  const scale = Math.sqrt(size[0] * size[1]), object = rectangle(size).map(p => [(p[0] - size[0] / 2) / scale, (p[1] - size[1] / 2) / scale]);
  const image = corners.map(p => [(p[0] - cx) / f, (p[1] - cy) / f]), H = homography(object, image);
  if (!H) return null;
  const h = [0, 1, 2].map(j => H.map(r => r[j])), s = 2 / (Math.hypot(...h[0]) + Math.hypot(...h[1])), t0 = h[2].map(v => v * s);
  if (t0[2] <= 0) return null;
  const r1 = unit(h[0]), side = h[1].map(v => v * s), r3 = unit(cross(r1, side)), first = columns(r1, cross(r3, r1), r3);
  // Small or distant panels fit two tilts almost equally well, mirrored about the line of sight. Try both.
  const ray = unit(t0), n = r3, d = 2 * (n[0] * ray[0] + n[1] * ray[1] + n[2] * ray[2]), mirrored = ray.map((v, i) => d * v - n[i]);
  const axis = cross(n, mirrored), sin = Math.hypot(...axis), angle = Math.atan2(sin, n[0] * mirrored[0] + n[1] * mirrored[1] + n[2] * mirrored[2]);
  const flipped = sin > 1e-9 ? mul(rotation(unit(axis).map(v => v * angle)), first) : first;
  const residuals = (R, t) => object.flatMap(([x, y], i) => { const p = [0, 1, 2].map(k => R[k][0] * x + R[k][1] * y + t[k]); return p[2] > 1e-6 ? [(p[0] / p[2] - image[i][0]) * f, (p[1] / p[2] - image[i][1]) * f] : [1e6, 1e6]; });
  const refine = R => {
    let t = [...t0], r = residuals(R, t), cost = r.reduce((a, v) => a + v * v, 0), damping = 1e-3;
    for (let n = 0; n < 60; n++) {
      const J = [0, 1, 2, 3, 4, 5].map(k => { const e = 1e-6, d = [0, 0, 0, 0, 0, 0]; d[k] = e; return residuals(mul(rotation(d.slice(0, 3)), R), t.map((v, i) => v + d[i + 3])).map((v, i) => (v - r[i]) / e); });
      const A = J.map((a, i) => J.map((b, j) => a.reduce((s, v, k) => s + v * b[k], 0) * (i === j ? 1 + damping : 1))), g = J.map(a => -a.reduce((s, v, k) => s + v * r[k], 0)), d = solve(A, g);
      if (!d) break;
      const R2 = mul(rotation(d.slice(0, 3)), R), t2 = t.map((v, i) => v + d[i + 3]), r2 = residuals(R2, t2), c2 = r2.reduce((a, v) => a + v * v, 0);
      if (c2 < cost) { const gain = cost - c2; R = R2; t = t2; r = r2; cost = c2; damping = Math.max(1e-9, damping / 5); if (gain < 1e-12 * (1 + cost)) break; } else { damping *= 8; if (damping > 1e9) break; }
    }
    // Plane (metres from the panel centre) to photo pixels.
    const M = [0, 1, 2].map(k => [R[k][0] / scale, R[k][1] / scale, t[k]]);
    const G = [0, 1, 2].map(j => [f * M[0][j] + cx * M[2][j], f * M[1][j] + cy * M[2][j], M[2][j]]), plane = [0, 1, 2].map(i => G.map(c => c[i]));
    return { H: plane, error: Math.sqrt(cost / 4), tilt: Math.acos(Math.min(1, Math.abs(R[2][2]))) * 180 / Math.PI };
  };
  const found = [refine(first), refine(flipped)].sort((a, b) => a.error - b.error), [best, other] = found;
  // When both fit, people and drones hold the camera upright: lower in the photo is nearer.
  const upright = s => { const inv = invert3(s.H), c = project(s.H, [0, 0]); return inv[2][1] / depth(inv, c) > 0; };
  return other.error < best.error + 1 && !upright(best) && upright(other) ? other : best;
}
// Proportional to 1 ÷ distance from the camera, for a photo pixel on the plane.
const depth = (inv, p) => inv[2][0] * p[0] + inv[2][1] * p[1] + inv[2][2];

// 35 mm-equivalent focal length to pixels. 4:3 sensors (phones, drones and their 16:9 crops) or 3:2 cameras.
export function focalPixels(lens35, width, height) {
  const long = Math.max(width, height), ratio = long / Math.min(width, height);
  return lens35 * long / (Math.abs(ratio - 1.5) < .03 ? 36 : 43.267 * .8);
}

// Work out the ruler from 4 corners and the real size. view: 'auto', 'down' or 'angle'.
export function rulerFrom(meta, points, realSize, { view = 'auto', lens35 = null, swap = false, markError = MARK_ERROR_PX } = {}) {
  const corners = checkCorners(points), sides = checkSize(realSize), size = [Math.max(...sides), Math.min(...sides)], area = size[0] * size[1];
  const edges = corners.map((p, i) => len(sub(corners[(i + 1) % 4], p))), px = [(edges[0] + edges[2]) / 2, (edges[1] + edges[3]) / 2];
  const gsd = Math.sqrt(area / quadArea(corners)), flatSize = px[0] >= px[1] ? size : [size[1], size[0]], residual = similarity(corners, flatSize);
  const spread = 1.6 * markError * Math.hypot(1 / px[0], 1 / px[1]);
  const known = !!(meta.affine && meta.metric) || (meta.drone && !meta.drone.oblique);
  const flat = { view: 'down', corners, size, gsd, tilt: 0, residual, spread, auto: view === 'auto' };
  if (view === 'down' || (view === 'auto' && (known || residual < Math.max(.02, 2 * markError / Math.min(...px))))) return flat;
  const lens = lens35 || meta.lens35 || DEFAULT_LENS, f = focalPixels(lens, meta.width, meta.height), centre = [meta.width / 2, meta.height / 2];
  // Foreshortening can make the long side look shorter, so let the lens decide which way the panel lies.
  const fits = [[size[0], size[1]], [size[1], size[0]]].map(s => ({ s, fit: pose(corners, s, f, centre) })).filter(v => v.fit).sort((a, b) => a.fit.error - b.fit.error);
  if (!fits.length) throw new Error('The corners do not fit a flat panel. Mark them again, one click on each corner.');
  const { s, fit } = (swap && fits[1]) || fits[0];
  // A camera angle has to explain the corners clearly better than a wrong length or width would.
  if (view === 'auto' && (fit.tilt < 10 || fit.error > .5 * residual * Math.sqrt(quadArea(corners)))) return flat;
  return { view: 'angle', corners, size, gsd, tilt: fit.tilt, H: fit.H, error: fit.error, lens, lensAssumed: !(lens35 || meta.lens35), spread: Math.max(spread, spread * (1 + fit.tilt / 30)), residual, auto: view === 'auto', along: s, swapped: !!(swap && fits[1]) };
}

// Part of the roof plane the photo shows in enough detail, as a top-down picture with the photo's "up" at the top.
export function groundView(ruler, width, height) {
  const inv = invert3(ruler.H), centre = project(ruler.H, [0, 0]), front = depth(inv, centre), a = project(inv, centre), b = project(inv, [centre[0], centre[1] - 2]);
  const up = unit([b[0] - a[0], b[1] - a[1]]), turn = [[-up[1], up[0]], [-up[0], -up[1]]]; // plane → picture axes
  const ground = p => { const g = project(inv, p); return depth(inv, p) / front > 1e-3 ? [turn[0][0] * g[0] + turn[0][1] * g[1], turn[1][0] * g[0] + turn[1][1] * g[1]] : null; };
  const local = p => { const o = ground(p), x = ground([p[0] + 1, p[1]]), y = ground([p[0], p[1] + 1]); if (!o || !x || !y) return null; const [j1, j2] = [sub(x, o), sub(y, o)], s = j1[0] ** 2 + j1[1] ** 2 + j2[0] ** 2 + j2[1] ** 2, d = j1[0] * j2[1] - j1[1] * j2[0]; return { o, worst: Math.sqrt((s + Math.sqrt(Math.max(0, s * s - 4 * d * d))) / 2) }; };
  const atPanel = local(centre), limit = Math.max(MAX_GROUND_GSD, 2 * atPanel.worst), box = [Infinity, Infinity, -Infinity, -Infinity], N = 80;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const g = local([i / N * (width - 2) + .5, j / N * (height - 2) + .5]);
    if (!g || g.worst > limit) continue;
    box[0] = Math.min(box[0], g.o[0]); box[1] = Math.min(box[1], g.o[1]); box[2] = Math.max(box[2], g.o[0]); box[3] = Math.max(box[3], g.o[1]);
  }
  const gsd = Math.max(ruler.gsd, (box[2] - box[0]) / MAX_OUTPUT, (box[3] - box[1]) / MAX_OUTPUT), w = Math.max(32, Math.round((box[2] - box[0]) / gsd)), h = Math.max(32, Math.round((box[3] - box[1]) / gsd));
  // Picture pixel → plane metres → photo pixel.
  const toPlane = [[turn[0][0] * gsd, turn[1][0] * gsd, turn[0][0] * box[0] + turn[1][0] * box[1]], [turn[0][1] * gsd, turn[1][1] * gsd, turn[0][1] * box[0] + turn[1][1] * box[1]], [0, 0, 1]];
  return { width: w, height: h, gsd, M: mul(ruler.H, toPlane), limit };
}

// Fill rows [y0, y1) of the top-down picture, 2 × 2 samples per pixel, bilinear. src is RGBA at `reduce` of the photo's size.
export function straightenRows(src, sw, sh, reduce, { M, width }, y0, y1) {
  const out = new Uint8ClampedArray(width * (y1 - y0) * 4), m = M.flat();
  for (let y = y0, o = 0; y < y1; y++) for (let x = 0; x < width; x++, o += 4) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let k = 0; k < 4; k++) {
      const px = x + (k & 1 ? .75 : .25), py = y + (k & 2 ? .75 : .25), w = m[6] * px + m[7] * py + m[8]; if (w <= 0) continue;
      const u = (m[0] * px + m[1] * py + m[2]) / w * reduce - .5, v = (m[3] * px + m[4] * py + m[5]) / w * reduce - .5;
      if (u < 0 || v < 0 || u >= sw - 1 || v >= sh - 1) continue;
      const i = u | 0, j = v | 0, fx = u - i, fy = v - j, p = (j * sw + i) * 4, q = p + sw * 4, A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, D = fx * fy;
      r += A * src[p] + B * src[p + 4] + C * src[q] + D * src[q + 4]; g += A * src[p + 1] + B * src[p + 5] + C * src[q + 1] + D * src[q + 5]; b += A * src[p + 2] + B * src[p + 6] + C * src[q + 2] + D * src[q + 6]; n++;
    }
    if (n) { out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; } else out[o] = out[o + 1] = out[o + 2] = 114;
    out[o + 3] = 255;
  }
  return out;
}

// What a saved photo remembers. sets: 'scale' (the photo had none) or 'y' (it had its own scale).
export function validRuler(r) {
  return !!r && typeof r === 'object' && ['panel', 'modules'].includes(r.kind) && ['scale', 'y'].includes(r.sets) && finite(r.gsd) && r.gsd > 0 && r.gsd <= 1000 &&
    (r.kind === 'modules' ? Number.isSafeInteger(r.matched) && r.matched > 0 : Array.isArray(r.size) && r.size.length === 2 && r.size.every(v => finite(v) && v >= .1 && v <= 500)) &&
    (r.corners == null || (Array.isArray(r.corners) && r.corners.length === 4 && r.corners.every(p => Array.isArray(p) && p.length === 2 && p.every(v => finite(v) && Math.abs(v) <= 1e7)))) &&
    (r.spread == null || finite(r.spread)) && (r.straightened == null || (typeof r.straightened === 'object' && r.corners != null && [r.straightened.width, r.straightened.height].every(v => Number.isSafeInteger(v) && v > 0 && v <= 500000) &&
      [r.straightened.tilt, r.straightened.lens].every(finite) && r.straightened.lens > 0 && typeof r.straightened.swap === 'boolean'));
}
