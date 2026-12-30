// Location factor Y: real panel area = Y × the panel area YOLO outlines in the photo.
//
// Each location has one Y, trained from panels checked by eye (research/location-factor).
// It corrects false detections, missed panels and outline bias together, so it applies to the
// sum over a photo, not to one roof. A reviewed or hand-traced region is counted at its own size.
import { LOCATIONS, OTHER } from './locations.js';
import { trainedRun } from './models.js';
import { applyDroneScale, lastTakeoff } from './drone-scale.js';

export { LOCATIONS, OTHER };
export const KNOWN_PANEL = [13, 8]; // metres: the panel-group size from the user's field work
const RADIUS_KM = 1.5;
export const locationById = id => LOCATIONS.find(l => l.id === id) || (id === OTHER.id ? OTHER : null);

export function nearestLocation(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const km = l => Math.hypot((lat - l.lat) * 110.74, (lon - l.lon) * 111.32 * Math.cos(l.lat * Math.PI / 180));
  const best = LOCATIONS.reduce((a, b) => km(b) < km(a) ? b : a);
  return km(best) <= RADIUS_KM ? best : null;
}

export function checkY(value) {
  const y = Number(value);
  if (value === '' || value == null || !Number.isFinite(y) || y < .05 || y > 20) throw new Error('Y must be between 0.05 and 20.');
  return y;
}

// Known panels: [{ width, length, measured }] in metres and image-measured m². Y = Σ real ÷ Σ measured.
export function yFromKnown(samples) {
  if (!samples.length) throw new Error('Add at least one panel of known size.');
  let real = 0, measured = 0;
  for (const { width, length, measured: area } of samples) {
    if (!(width > 0 && length > 0) || width > 500 || length > 500) throw new Error('Enter the real width and length in metres.');
    if (!(area > 0)) throw new Error('That outline has no measured area. Set the photo scale first.');
    real += width * length; measured += area;
  }
  return checkY(real / measured);
}

// A Y the user trained or typed replaces the built-in one for that location on this device.
const KEY = 'solar-lens-location-y';
const store = () => { try { return JSON.parse(globalThis.localStorage?.getItem(KEY)) || {}; } catch { return {}; } };
export const customY = id => { const y = store()[id]; return typeof y === 'number' && y >= .05 && y <= 20 ? y : null; };
export function setCustomY(id, y) {
  const all = store();
  if (y == null) delete all[id]; else all[id] = checkY(y);
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(all)); } catch { /* still applies to the open photo */ }
}

export function factorOf(id) {
  const place = locationById(id) || OTHER, own = customY(place.id);
  return own == null ? { location: place.id, y: place.y, source: 'trained' } : { location: place.id, y: own, source: 'yours' };
}

// Attach a location to photo metadata. Drone photos are rescaled with that location's take-off height.
export function withLocation(meta, id) {
  const factor = factorOf(id), place = locationById(factor.location);
  const next = { ...meta, factor };
  if (!meta.drone || (meta.metric && meta.georefSource !== 'approximate drone scale')) return next;
  return applyDroneScale(next, place.takeoff ?? meta.drone.takeoff ?? lastTakeoff(), { oblique: meta.drone.oblique });
}

export const usesFactor = image => !!image?.meta?.factor && (!image.run || trainedRun(image.run));
export const photoFactor = image => usesFactor(image) ? image.meta.factor.y : 1;
export const counted = feature => !!feature.reviewed || !!feature.method?.startsWith('Manual');

export function validFactor(f) {
  return !!f && typeof f === 'object' && typeof f.location === 'string' && f.location.length <= 60 &&
    typeof f.y === 'number' && f.y >= .05 && f.y <= 20 && ['trained', 'yours'].includes(f.source);
}

// Y was trained on 2025-26 photos. In the 2016-17 photos almost everything YOLO outlined was not solar.
export function datedWarning(image) {
  const place = locationById(image?.meta?.factor?.location), year = Number(String(image?.date || '').match(/(?:19|20)\d{2}/)?.[0]);
  if (!place?.year || !year || year >= place.year - 3 || image.features?.some(f => f.reviewed || f.excluded)) return '';
  return `Y for ${place.title} was trained on ${place.year}. This ${year} photo has fewer panels, so the real area is probably lower. Review its regions.`;
}
