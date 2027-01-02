import proj4 from 'proj4';
import clipping from 'polygon-clipping';
import { photoFactor } from './factor.js';

proj4.defs('EPSG:2326', '+proj=tmerc +lat_0=22.3121333333333 +lon_0=114.178555555556 +k=1 +x_0=836694.05 +y_0=819069.8 +ellps=intl +towgs84=-162.619,-276.959,-161.764,0.067753,-2.243649,-1.158827,-1.094246 +units=m +no_defs');
const coordinateTransforms = new Map();

export function ringArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(a) / 2;
}
export function polygonArea(rings) {
  return Math.max(0, ringArea(rings[0] || []) - rings.slice(1).reduce((s, r) => s + ringArea(r), 0));
}
export function centroid(rings) {
  const ring = rings[0];
  let x = 0, y = 0, sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const c = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    x += (ring[j][0] + ring[i][0]) * c; y += (ring[j][1] + ring[i][1]) * c; sum += c;
  }
  if (Math.abs(sum) < 1e-8) return ring[0];
  return [x / (3 * sum), y / (3 * sum)];
}
export function pixelToWorld(meta, point) {
  if (!meta.affine) return null;
  const [a, b, c, d, e, f] = meta.affine;
  return [a * point[0] + b * point[1] + c, d * point[0] + e * point[1] + f];
}
export function location(meta, point) {
  const p = pixelToWorld(meta, point);
  if (!p || !meta.crs) return null;
  try {
    if (!coordinateTransforms.has(meta.crs)) {
      // Project files carry the EPSG code, so recreate UTM definitions after reload.
      const utm = /^EPSG:(326|327)(\d{2})$/.exec(meta.crs);
      if (utm && +utm[2] >= 1 && +utm[2] <= 60 && !proj4.defs(meta.crs)) proj4.defs(meta.crs, `+proj=utm +zone=${+utm[2]} ${utm[1] === '327' ? '+south' : ''} +datum=WGS84 +units=m +no_defs`);
      coordinateTransforms.set(meta.crs, proj4(meta.crs, 'EPSG:4326'));
    }
    const result = coordinateTransforms.get(meta.crs).forward(p);
    return result.every(Number.isFinite) ? result : null;
  } catch { return null; }
}
export function pixelAreaM2(meta) {
  if (!meta.affine || !meta.metric) return null;
  const [a, b, , d, e] = meta.affine;
  const area = Math.abs(a * e - b * d);
  return Number.isFinite(area) && area > 0 ? area : null;
}
function groundFactor(meta, factor, position) {
  if (factor == null || meta.crs !== 'EPSG:3857') return factor;
  return position ? factor * Math.cos(position[1] * Math.PI / 180) ** 2 : null;
}
export function centerPixelArea(meta) {
  const center = meta.crs === 'EPSG:3857' ? location(meta, [meta.width / 2, meta.height / 2]) : null;
  return groundFactor(meta, pixelAreaM2(meta), center);
}
// Length ÷ width of the rectangle with the same spread as the outline. Exact for rectangles, steady for ragged ones.
export function aspectRatio(rings) {
  const c = centroid(rings); let xx = 0, yy = 0, xy = 0;
  rings.forEach((ring, k) => {
    let a = 0, b = 0, d = 0, area = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x0, y0, x1, y1] = [ring[j][0] - c[0], ring[j][1] - c[1], ring[i][0] - c[0], ring[i][1] - c[1]], t = x0 * y1 - x1 * y0;
      area += t; a += (x0 * x0 + x0 * x1 + x1 * x1) * t; b += (y0 * y0 + y0 * y1 + y1 * y1) * t; d += (x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * t;
    }
    const sign = (area < 0 ? -1 : 1) * (k ? -1 : 1); xx += sign * a; yy += sign * b; xy += sign * d / 2;
  });
  const mean = (xx + yy) / 2, spread = Math.hypot((xx - yy) / 2, xy), low = mean - spread;
  return low > 0 && Number.isFinite(mean) ? Math.sqrt((mean + spread) / low) : 1;
}
// measured: area of the outline in the photo. plan: real panel area, measured × the location's Y.
export function measure(feature, image, settings) {
  const { meta } = image, position = location(meta, centroid(feature.rings));
  const m = dimensions(feature, settings, polygonArea(feature.rings), groundFactor(meta, pixelAreaM2(meta), position), position, photoFactor(image));
  const ratio = m.plan == null ? null : aspectRatio(feature.rings);
  // Length × width of the rectangle that has this shape's proportions and real area.
  return { ...m, length: ratio && Math.sqrt(m.plan * ratio), width: ratio && Math.sqrt(m.plan / ratio) };
}
function dimensions(feature, settings, pixels, factor, position, y) {
  const measured = factor == null ? null : pixels * factor;
  const plan = measured == null ? null : measured * y;
  const tiltValue = feature.tilt ?? settings.tilt;
  const tilt = tiltValue === '' || tiltValue == null ? null : Number(tiltValue);
  const face = plan == null || tilt == null ? null : plan / Math.cos(tilt * Math.PI / 180);
  const known = Number.isInteger(feature.count) && feature.count >= 0;
  const moduleArea = Number(feature.moduleArea ?? settings.moduleArea);
  const estimate = face != null && moduleArea > 0 ? Math.max(0, Math.round(face / moduleArea)) : null;
  return { measured, plan, face, count: known ? feature.count : estimate, estimated: !known, position, tilt, moduleArea };
}
export function summary(image, settings) {
  if (!image || !image.analyzed) return null;
  const { meta } = image;
  const factor = pixelAreaM2(meta), y = photoFactor(image);
  let arrays = 0, reviewed = 0, pixels = 0, real = 0, count = 0, estimated = false;
  let plan = factor == null ? null : 0, face = plan, measured = plan;
  for (const feature of image.features) {
    if (feature.excluded) continue;
    // Only Web Mercator needs a latitude to measure area. A summary doesn't
    // export coordinates, so skip all other reprojections and read each ring once.
    const area = polygonArea(feature.rings);
    const point = meta.crs === 'EPSG:3857' ? location(meta, centroid(feature.rings)) : null;
    const m = dimensions(feature, settings, area, groundFactor(meta, factor, point), point, y);
    arrays++;
    if (feature.reviewed) reviewed++;
    pixels += area; real += area * y;
    count = count == null || m.count == null ? null : count + m.count;
    plan = plan == null || m.plan == null ? null : plan + m.plan;
    measured = measured == null || m.measured == null ? null : measured + m.measured;
    face = face == null || m.face == null ? null : face + m.face;
    estimated ||= m.estimated;
  }
  if (!arrays && settings.tilt === '') face = null;
  const whole = meta.width * meta.height;
  return { arrays, coverage: 100 * pixels / whole, realCoverage: 100 * real / whole, y, count, estimated, measured, plan, face, reviewed };
}

// Zoom and pan repeatedly ask about the same immutable pair of image metadata.
const coverageCache = new WeakMap();
export function compareCoverage(a, b) {
  if (!a || !b) return { ok: false, message: 'Load both photographs to compare.' };
  if (!a.affine || !b.affine || !a.crs || !b.crs) return { ok: false, message: 'Georeference both photos to verify matching coverage.' };
  const cached = coverageCache.get(a);
  if (cached?.other === b) return cached.result;
  const result = compareFootprints(a, b);
  coverageCache.set(a, { other: b, result });
  return result;
}
function compareFootprints(a, b) {
  const corners = m => [[0, 0], [m.width, 0], [m.width, m.height], [0, m.height]].map(p => location(m, p));
  const first = corners(a), second = corners(b);
  if (first.includes(null) || second.includes(null)) return { ok: false, message: 'Unsupported coordinate system. Comparison is unverified.' };
  // Shift to a common local origin to avoid cancellation for small photos.
  const [lon, lat] = first[0];
  const relative = points => points.map(([x,y]) => [(x - lon) * Math.cos(lat * Math.PI / 180), y - lat]);
  const x = relative(first), y = relative(second);
  const area = Math.max(ringArea(x), ringArea(y));
  let overlap = 0;
  try {
    overlap = clipping.intersection([x], [y]).reduce((sum, polygon) => sum + polygonArea(polygon), 0);
  } catch { /* Invalid geometry is never a match. */ }
  if (!(area > 0 && overlap / area > 0.98)) return { ok: false, message: 'Coverage differs. Compare identical boundaries for valid changes.' };
  // Linked views assume corresponding pixel corners in the same order.
  const span = Math.hypot(...x[2]);
  if (x.some(([u,v], i) => Math.hypot(u - y[i][0], v - y[i][1]) > 0.02 * span))
    return { ok: false, message: 'Photo orientations differ. Align both images before linking views.' };
  return { ok: true, message: 'Matching geographic coverage. Check local roof alignment before interpreting change.' };
}
export function geojson(images, settings) {
  const missing = [];
  const features = [];
  images.forEach((image, index) => {
    if (!image?.analyzed) return;
    image.features.filter(f => !f.excluded).forEach(f => {
      const m = measure(f, image, settings);
      const rings = f.rings.map(r => r.map(p => location(image.meta, p)));
      if (rings.some(r => r.some(p => !p))) { missing.push(f.id); return; }
      features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: rings }, properties: {
        id: f.id, period: index % 2 ? 'newer' : 'older', image: image.name, date: image.date,
        count: m.count, count_method: m.estimated ? 'area-based estimate' : 'manual count',
        image_area_m2: m.measured, location: image.meta.factor?.location ?? null, factor_y: photoFactor(image), factor_source: image.meta.factor?.source ?? null, plan_area_m2: m.plan, real_length_m: m.length, real_width_m: m.width, face_area_m2: m.face,
        assumed_tilt_deg: m.tilt, module_face_area_m2: m.moduleArea,
        reviewed: f.reviewed, review_note: f.note || '', confidence: f.score ?? null, method: f.method || 'AI segmentation',
        scan_model: image.run?.model ?? null, threshold: image.run?.confidenceThreshold ?? null,
        image_source: image.run?.source || image.run?.inferenceEngine || null,
        working_gsd_m: image.run?.workingGsdM ?? null, scan_timestamp: image.run?.timestamp || null,
      } });
    });
  });
  return { type: 'FeatureCollection', features, skipped_unlocated_ids: missing, generated_at: new Date().toISOString(), note: 'AI candidates require review. Counts are estimates unless manually entered. plan_area_m2 = image_area_m2 × factor_y. factor_source: trained or yours = the station factor, meant for a whole photo and not one roof; panel = a panel of known size marked in this photo; modules = the solar modules in this photo. real_length_m × real_width_m is the rectangle with the same area and proportions.' };
}
export function csvCell(value) {
  let s = value == null ? '' : String(value);
  // Text starting with a formula character is quoted; real numbers (such as −18) cannot be formulas.
  if (!(typeof value === 'number' && Number.isFinite(value)) && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
