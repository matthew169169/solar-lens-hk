import { centerPixelArea } from './geometry.js';
import { MODEL } from './models.js';

// Snapshot the exact images selected by the user. Detection never chooses a demo.
export function planScan(images, active, scope = 'current') {
  const indices = scope === 'both' ? [0, 1] : [active];
  const pending = indices.filter(index => images[index]).map(index => ({ index, image: images[index] }));
  if (!pending.length) throw new Error('Upload or select a photograph to scan.');
  return pending;
}

export function commitScan(images, pending, results) {
  if (pending.length !== results.length || pending.some(({ index, image }) => images[index] !== image)) throw new Error('The selected photograph changed. Results were not applied.');
  // Validate both outputs before writing either one. A failed/empty rerun
  // must never erase previous detections, exclusions or manual work.
  for (const [i, { image }] of pending.entries()) {
    if (!Array.isArray(results[i]?.features)) throw new Error('Invalid scan output. Previous results were preserved.');
    if (image.features?.length && !results[i].features.length)
      throw new Error(`No regions survived the rescan of ${image.name}. Previous results were preserved for the whole selection. Check the image detail and threshold.`);
  }
  pending.forEach(({ image }, i) => { image.features = results[i].features; image.run = results[i].run; image.analyzed = true; });
}

export function previewWindow(window, original, preview) {
  return [window[0] * preview.width / original.width, window[1] * preview.height / original.height, window[2] * preview.width / original.width, window[3] * preview.height / original.height];
}

export function previewDimensions(width, height, limit = 1400) {
  const scale = Math.min(1, limit / width, limit / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function comparisonQuality(images) {
  const date = im => String(im?.date || '').match(/(?:19|20)\d{2}(?:-\d{2}-\d{2})?/u)?.[0] || '';
  const [aDate, bDate] = images.map(date);
  const precision = Math.min(aDate.length, bDate.length);
  const older = aDate.slice(0, precision), newer = bDate.slice(0, precision);
  const a = images[0]?.run?.workingGsdM, b = images[1]?.run?.workingGsdM;
  return {
    reversed: !!(older && newer && older > newer),
    mixedResolution: !!(a > 0 && b > 0 && Math.max(a, b) / Math.min(a, b) > 1.25),
  };
}

// YOLO sees every photo at 0.15 m per pixel, the resolution Y was trained at, and never upsampled.
// Without a scale, plain photos use a 1,536 px long edge and TIFFs assume a 750 m survey tile.
export const ASSUMED_EDGE = 1536;
export function scanWorkload(meta, sourceScale = 1, name = '', edge = ASSUMED_EDGE) {
  const area = centerPixelArea(meta);
  const nativeGsd = area > 0 ? Math.sqrt(area) : null;
  const requested = nativeGsd ? MODEL.workingGsd / nativeGsd : Math.max(meta.width, meta.height) / (/\.tiff?$/i.test(name) ? 5000 : edge);
  const scale = Math.max(sourceScale, requested, 1);
  return { scale, nativeGsd, tiles: Math.ceil(meta.width / (512 * scale)) * Math.ceil(meta.height / (512 * scale)), workingGsdM: nativeGsd ? nativeGsd * scale : null };
}
