// Solar modules come in a few standard sizes, so the grid they form in a photo is a ruler of its own.
// Every outlined panel group gives a repeating step along each side. The scale that makes most of those
// steps match real module sizes is the scale of the photo (research/known-panel).
export const GAP_M = .02;
export const MODULES = [[.992, 1.65], [1.002, 1.69], [1.038, 1.755], [1.134, 1.722], [.992, 1.96], [1.038, 2.094], [1.134, 2.278]];
const LOG = MODULES.map(s => s.map(v => Math.log(v + GAP_M))), SIGMA = .025, MIN_LAG = 5, MAX_SIDE = 1200, MAX_REGIONS = 60, ROWS = 160;
// A tilted module looks shorter from above and can match another standard size, which makes everything read too
// large. Only grids with the shape of a module seen flat are accepted. Of those, 43 of 44 in
// Hong Kong and 6 of 6 in China were within 10% in length, but only half of the French ones, so the app calls
// these sizes rough (research/outside-validation).
export const MIN_MATCHED = 5, MIN_MARGIN = 1.2, FLAT_SHAPE = [1.58, 1.76];

// Smallest rectangle around a ring: centre, sides (long first) and the long side's direction.
export function boundingRectangle(ring) {
  const pts = [...new Map(ring.map(p => [p.join(), p])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = list => { const h = []; for (const p of list) { while (h.length > 1 && turn(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const hull = pts.length < 3 ? pts : [...half(pts), ...half([...pts].reverse())];
  let best = null;
  hull.forEach((p, i) => {
    const q = hull[(i + 1) % hull.length], t = Math.atan2(q[1] - p[1], q[0] - p[0]), c = Math.cos(t), s = Math.sin(t), u = hull.map(v => v[0] * c + v[1] * s), v = hull.map(w => -w[0] * s + w[1] * c);
    const [u0, u1, v0, v1] = [Math.min(...u), Math.max(...u), Math.min(...v), Math.max(...v)], w = u1 - u0, h = v1 - v0;
    if (!best || w * h < best.area) { const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2; best = { area: w * h, centre: [cu * c - cv * s, cu * s + cv * c], long: Math.max(w, h), short: Math.min(w, h), angle: w >= h ? t : t + Math.PI / 2 }; }
  });
  return best;
}

// Mean brightness along and across the group, at the small turn that makes its grid lines sharpest.
export function profiles(gray, width, height, { centre: [cx, cy], long, short, angle }) {
  const W = Math.trunc(Math.min(MAX_SIDE, long * .94)), H = Math.trunc(Math.min(MAX_SIDE, short * .94));
  let best = null;
  for (let d = -3; d <= 3.01; d += .5) {
    const t = angle + d * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    const sample = (x, y) => {
      const u = Math.max(0, Math.min(width - 1.001, cx + (x - W / 2) * c - (y - H / 2) * s)), v = Math.max(0, Math.min(height - 1.001, cy + (x - W / 2) * s + (y - H / 2) * c)), i = u | 0, j = v | 0, a = u - i, b = v - j, p = j * width + i;
      return (gray[p] * (1 - a) + gray[p + 1] * a) * (1 - b) + (gray[p + width] * (1 - a) + gray[p + width + 1] * a) * b;
    };
    const line = (n, m, at) => {
      const k = Math.min(ROWS, m - 6), rows = new Float32Array((n - 6) * k), counts = new Uint32Array(256), out = new Float64Array(n - 6);
      for (let i = 0; i < n - 6; i++) for (let j = 0; j < k; j++) { const v = at(i + 3, 3 + (j + .5) * (m - 6) / k - .5); rows[i * k + j] = v; counts[Math.min(255, v | 0)]++; }
      let cap = 0; for (let sum = 0; cap < 255 && (sum += counts[cap]) < .97 * rows.length; cap++); // glints and white frames
      for (let i = 0; i < n - 6; i++) { let sum = 0; for (let j = 0; j < k; j++) sum += Math.min(cap, rows[i * k + j]); out[i] = sum / k; }
      return out;
    };
    const x = line(W, H, (a, b) => sample(a, b)), y = line(H, W, (a, b) => sample(b, a)), sharp = p => { let sum = 0; for (let i = 1; i < p.length; i++) sum += Math.abs(p[i] - p[i - 1]); return sum / (p.length - 1); }, score = sharp(x) + sharp(y);
    if (!best || score > best.score) best = { score, x, y };
  }
  return [best.x, best.y];
}
// Repeating steps of a profile: [pixels, strength 0–1], from its autocorrelation.
export function steps(profile) {
  const n = profile.length, sigma = Math.max(3, n / 6), r = Math.round(sigma * 4), kernel = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma ** 2))), total = kernel.reduce((a, b) => a + b, 0);
  const reflect = i => { const m = 2 * (n - 1); i = ((i % m) + m) % m; return i < n ? i : m - i; };
  const p = Float64Array.from(profile, (v, i) => { let s = 0; for (let k = -r; k <= r; k++) s += kernel[k + r] * profile[reflect(i + k)]; return v - s / total; }), mean = p.reduce((a, b) => a + b, 0) / n, a = [];
  for (let lag = 0; lag <= n >> 1; lag++) { let s = 0; for (let i = lag; i < n; i++) s += (p[i] - mean) * (p[i - lag] - mean); a.push(s / (n - lag)); }
  const zero = Math.max(a[0], 1e-9), out = [];
  for (let i = 0; i < a.length; i++) a[i] /= zero;
  for (let i = MIN_LAG; i < a.length - 1; i++) if (a[i] > a[i - 1] && a[i] >= a[i + 1] && a[i] > .15) { const d = a[i - 1] - 2 * a[i] + a[i + 1]; out.push([i + (d ? .5 * (a[i - 1] - a[i + 1]) / d : 0), a[i]]); }
  return out;
}
// One module's short and long side in pixels. Uses the smallest strong step, so two or three modules are not read as one.
export function modulePitch(along, across, share = .6) {
  const first = list => { if (!list.length) return []; const top = Math.max(...list.map(s => s[1])), a = list.find(s => s[1] >= share * top), twice = list.find(s => Math.abs(s[0] / a[0] - 2) < .12); return twice ? [a, twice] : [a]; };
  let best = null;
  for (const [A, B] of [[along, across], [across, along]]) for (const [a, va] of first(A).slice(0, 1)) for (const [b, vb] of first(B)) // half-cut modules repeat at half length too
    if (b / a >= 1.45 && b / a <= 2.12 && va > .25 && vb > .25 && (!best || va + vb > best.weight)) best = { weight: va + vb, short: a, long: b };
  return best;
}
// Metres per pixel that fits most groups. margin: how much better it is than the best different scale.
export function fitScale(pitches) {
  if (!pitches.length) return null;
  const logs = pitches.map(p => [Math.log(p.short), Math.log(p.long), Math.min(p.weight, 1.5)]), lo = Math.log(.002), hi = Math.log(.4), N = 2700, scores = new Float64Array(N);
  const near = (g, [a, b]) => { let d = Infinity; for (const [s, l] of LOG) d = Math.min(d, (a + g - s) ** 2 + (b + g - l) ** 2); return Math.exp(-d / (2 * SIGMA ** 2)); };
  const at = i => lo + (hi - lo) * i / (N - 1);
  for (let i = 0; i < N; i++) for (const p of logs) scores[i] += near(at(i), p) * p[2];
  let best = 0, second = 1e-6;
  scores.forEach((s, i) => { if (s > scores[best]) best = i; });
  scores.forEach((s, i) => { if (Math.abs(at(i) - at(best)) > .05) second = Math.max(second, s); });
  const shapes = pitches.map(p => p.long / p.short).sort((a, b) => a - b), mid = shapes.length >> 1;
  return { gsd: Math.exp(at(best)), shape: shapes.length % 2 ? shapes[mid] : (shapes[mid - 1] + shapes[mid]) / 2, matched: logs.filter(p => near(at(best), p) > .3).length, groups: pitches.length, margin: scores[best] / second };
}
export const trusted = check => !!check && check.matched >= MIN_MATCHED && check.margin >= MIN_MARGIN && check.shape >= FLAT_SHAPE[0] && check.shape <= FLAT_SHAPE[1];

// Measure the module grid in a photo's own pixels. image.read is the original photo's reader.
export async function measureModules(image, features, { cancelled = () => false, budgetMs = 20000 } = {}) {
  const started = performance.now();
  const { width, height } = image.meta, groups = features.filter(f => !f.excluded).map(f => boundingRectangle(f.rings[0])).filter(r => r && r.short >= 24).sort((a, b) => b.long * b.short - a.long * a.short).slice(0, MAX_REGIONS), pitches = [];
  for (const g of groups) {
    const reach = [Math.cos(g.angle), Math.sin(g.angle)].map(Math.abs), hx = (g.long * reach[0] + g.short * reach[1]) / 2 + 6, hy = (g.long * reach[1] + g.short * reach[0]) / 2 + 6;
    const box = [Math.max(0, Math.floor(g.centre[0] - hx)), Math.max(0, Math.floor(g.centre[1] - hy)), Math.min(width, Math.ceil(g.centre[0] + hx)), Math.min(height, Math.ceil(g.centre[1] + hy))];
    const shrink = Math.max(1, (box[2] - box[0]) / 2000, (box[3] - box[1]) / 2000), w = Math.round((box[2] - box[0]) / shrink), h = Math.round((box[3] - box[1]) / shrink);
    if (g.short / shrink < 24) continue;
    const c = await image.read(box, w, h), { data } = c.getContext('2d').getImageData(0, 0, w, h), gray = new Float32Array(w * h);
    c.width = 0; c.height = 0;
    for (let i = 0; i < gray.length; i++) gray[i] = .299 * data[i * 4] + .587 * data[i * 4 + 1] + .114 * data[i * 4 + 2];
    const [along, across] = profiles(gray, w, h, { centre: [(g.centre[0] - box[0]) / shrink, (g.centre[1] - box[1]) / shrink], long: g.long / shrink, short: g.short / shrink, angle: g.angle });
    const pitch = modulePitch(steps(along), steps(across));
    if (pitch) pitches.push({ weight: pitch.weight, short: pitch.short * shrink, long: pitch.long * shrink });
    await new Promise(resolve => setTimeout(resolve, 0));
    if (cancelled()) return null;
    if (performance.now() - started > budgetMs) break; // large surveys read slowly; the biggest groups came first
  }
  return fitScale(pitches);
}
