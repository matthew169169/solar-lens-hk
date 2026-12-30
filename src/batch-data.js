import { csvCell, polygonArea } from './geometry.js';
import { locationById } from './factor.js';

// Share of the top 12% of a photo that looks like sky: blue-dominant and bright,
// or bright and nearly neutral (cloud). On the 68 TMT/Tai Po and 114 HLY frames,
// every oblique view scored at least 0.59 and every overhead view at most 0.39.
// DJI gimbal pitch is not usable: this camera records 0° for every frame.
export const OBLIQUE_SKY_SHARE = .5;
export function skyShare(rgba, width, height) {
  const rows = Math.max(1, Math.round(height * .12));
  let sky = 0;
  for (let y = 0; y < rows; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const bright = (r + g + b) / 3;
    if ((b > r + 8 && bright > 120) || (bright > 200 && Math.abs(b - r) < 25)) sky++;
  }
  return sky / (rows * width);
}
export const looksOblique = share => Number.isFinite(share) && share >= OBLIQUE_SKY_SHARE;

// Errors that mean the detector itself is unusable, not just one photo.
export const modelFailure = message => /create a session|protobuf|not loaded|Browser inference failed|Unknown solar detector/i.test(String(message));

const PHOTO = /\.(jpe?g|png|webp|tiff?)$/i;
// Keep supported photos once each, in natural filename order (DJI_0099 before DJI_0100).
export function batchFiles(files) {
  const seen = new Set();
  return [...files].filter(file => PHOTO.test(file.name) && !file.name.startsWith('._'))
    .filter(file => { const key = `${file.webkitRelativePath || file.name}|${file.size}`; if (seen.has(key)) return false; seen.add(key); return true; })
    .sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, undefined, { numeric: true }));
}

export function sortRows(rows, order) {
  const value = row => order === 'coverage' ? row.coverage : order === 'regions' ? row.regions : null;
  const sorted = rows.map((row, index) => ({ row, index }));
  if (order !== 'flight') sorted.sort((a, b) => (value(b.row) ?? -1) - (value(a.row) ?? -1) || a.index - b.index);
  return sorted.map(item => item.row);
}

// Real area and measured area of the scanned photos that have a scale.
export function batchArea(rows) {
  const sized = rows.filter(row => row.status === 'scanned' && Number.isFinite(row.plan));
  const sum = key => sized.reduce((n, row) => n + row[key], 0);
  return { photos: sized.length, real: sized.length ? sum('plan') : null, measured: sized.length ? sum('measured') : null };
}

export function batchTotals(rows) {
  const scanned = rows.filter(row => row.status === 'scanned');
  const mean = scanned.length ? scanned.reduce((sum, row) => sum + row.coverage, 0) / scanned.length : null;
  return { photos: rows.length, scanned: scanned.length, skipped: rows.filter(row => row.status === 'oblique').length,
    failed: rows.filter(row => row.status === 'failed').length, regions: scanned.reduce((sum, row) => sum + row.regions, 0), meanCoverage: mean };
}

export function batchCsv(rows, field = {}) {
  const header = ['photo', 'capture_date', 'width_px', 'height_px', 'status', 'sky_share_top', 'regions', 'coverage_pct', 'image_area_m2', 'location', 'factor_y', 'real_area_m2', 'model', 'working_gsd_m', 'elapsed_s', 'note', 'field_groups', 'field_density_pct', 'drone_takeoff_m', 'metres_per_pixel'];
  const round = (n, d) => Number.isFinite(n) ? +n.toFixed(d) : null;
  const lines = rows.map(row => [row.name, row.date, row.width, row.height, row.status, round(row.sky, 3), row.status === 'scanned' ? row.regions : null,
    round(row.coverage, 4), round(row.measured, 2), locationById(row.meta?.factor?.location)?.title, row.meta?.factor?.y, round(row.plan, 2), row.run?.model, round(row.run?.workingGsdM, 4), row.run?.elapsedSeconds, row.note || '',
    Number.isFinite(row.fieldGroups) ? row.fieldGroups : null, round(100 * fieldDensity(row.fieldGroups, field.groupSize, field.photoArea), 3),
    row.meta?.drone?.scaled ? row.meta.drone.takeoff : null, round(row.gsd, 5)]);
  return [header, ...lines].map(line => line.map(csvCell).join(',')).join('\r\n');
}

// The field-sheet method: count roof groups with panels in a photo, multiply by an
// assumed group size, and divide by the photo's ground area. A model's coverage
// (solar pixels ÷ photo pixels, times Y) estimates the same ratio without needing a scale.
export function fieldDensity(groups, groupSize, photoArea) {
  const [w, h] = groupSize || [];
  if (!Number.isFinite(groups) || groups < 0 || !(w > 0) || !(h > 0) || !(photoArea > 0)) return null;
  return groups * w * h / photoArea;
}

const average = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
function correlation(xs, ys) {
  if (xs.length < 3) return null;
  const mx = average(xs), my = average(ys);
  let sxy = 0, sxx = 0, syy = 0;
  xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; });
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

// Mean model density over scanned photos, and the comparison with any field counts.
export function fieldSummary(rows, { groupSize, photoArea } = {}) {
  const share = r => (r.realCoverage ?? r.coverage) / 100; // coverage with the location factor Y applied
  const scanned = rows.filter(r => r.status === 'scanned' && Number.isFinite(r.coverage));
  const checked = scanned.filter(r => Number.isFinite(r.fieldGroups))
    .map(r => ({ model: share(r), field: fieldDensity(r.fieldGroups, groupSize, photoArea), regions: r.regions, groups: r.fieldGroups }))
    .filter(r => r.field != null);
  const groups = checked.reduce((n, r) => n + r.groups, 0);
  return {
    photos: scanned.length,
    modelDensity: average(scanned.map(share)),
    checked: checked.length,
    fieldDensity: average(checked.map(r => r.field)),
    checkedModelDensity: average(checked.map(r => r.model)),
    meanAbsError: average(checked.map(r => Math.abs(r.model - r.field))),
    correlation: correlation(checked.map(r => r.model), checked.map(r => r.field)),
    regionsPerGroup: groups > 0 ? checked.reduce((n, r) => n + r.regions, 0) / groups : null,
  };
}

// Scale a solar density up to a whole village, then to panels and replacement waste.
// Every input is a user assumption; anything missing leaves its outputs unknown.
export function villageEstimate({ density, villageArea, moduleArea, olderArea, replaceShare, panelMass }) {
  const positive = n => Number.isFinite(n) && n > 0;
  if (!positive(density) || density > 1 || !positive(villageArea)) return null;
  const solarArea = density * villageArea;
  const panels = positive(moduleArea) ? solarArea / moduleArea : null;
  const olderPanels = positive(olderArea) && positive(moduleArea) ? olderArea / moduleArea : null;
  const replaced = olderPanels != null && Number.isFinite(replaceShare) && replaceShare >= 0 && replaceShare <= 100 ? olderPanels * replaceShare / 100 : null;
  const wasteKg = replaced != null && positive(panelMass) ? replaced * panelMass : null;
  return { solarArea, panels, olderPanels, replaced, wasteKg };
}

// Reviewed outlines in original-photo pixels, for model training. Excluded areas
// are reviewed false positives. Unreviewed candidates are unknown, never negatives.
export function trainingLabels(images, title, createdAt = new Date().toISOString()) {
  const outline = feature => ({ id: feature.id, reviewed: feature.reviewed === true, rings: feature.rings, method: feature.method || null, pixels: +polygonArea(feature.rings).toFixed(1) });
  const photos = images.map((image, index) => {
    if (!image?.analyzed) return null;
    const included = image.features.filter(f => !f.excluded);
    return { period: index ? 'newer' : 'older', name: image.name, date: image.date || null, width: image.meta.width, height: image.meta.height,
      size_bytes: image.sizeBytes ?? null, sample_fingerprint: image.sampleFingerprint ?? null, model: image.run?.model ?? null,
      threshold: image.run?.confidenceThreshold ?? null, complete: image.features.length > 0 && image.features.every(f => f.reviewed === true),
      positives: included.filter(f => f.reviewed === true).map(outline), excluded: image.features.filter(f => f.excluded && f.reviewed === true).map(outline),
      unreviewed: image.features.filter(f => f.reviewed !== true).map(outline) };
  }).filter(Boolean);
  return { kind: 'solar-lens-training-labels', version: 1, created_at: createdAt, study: title, coordinates: 'original photo pixels, origin top-left',
    note: 'Positives are reviewed, included solar areas. Excluded outlines are reviewed false positives. Unreviewed candidates are unknown and must not be used as negatives. An empty model result is unverified. Complete means every proposed outline has been reviewed. Pixels outside reviewed outlines remain unknown.',
    images: photos };
}
