// Location factor Y turns the panel area YOLO outlines in a photo into real panel area:
//
//   real panel area = Y × sum of the panel area YOLO outlines in the photo
//   Y = real panel area ÷ outlined area, trained at each station on panels of known size (13 × 8 m)
//
// Each station stores its training totals (research/location-factor), so every Y follows
// when the real panel size changes.
import { LOCATIONS, OTHER } from './locations.js';
import { applyDroneScale, lastTakeoff } from './drone-scale.js';

export { LOCATIONS, OTHER };
export const KNOWN_PANEL = [13, 8]; // metres: real size of one panel group, from the user's field work
const RADIUS_KM = 1.5;
export const locationById = id => LOCATIONS.find(l => l.id === id) || (id === OTHER.id ? OTHER : null);

export function nearestLocation(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const km = l => Math.hypot((lat - l.lat) * 110.74, (lon - l.lon) * 111.32 * Math.cos(l.lat * Math.PI / 180));
  const best = LOCATIONS.reduce((a, b) => km(b) < km(a) ? b : a);
  return km(best) <= RADIUS_KM ? best : null;
}

// A panel can be tiny in the image: 1 m² there and 13 × 8 m in reality is Y = 104.
const inRange = y => y >= .01 && y <= 1e5;
export function checkY(value) {
  const y = Number(value);
  if (value === '' || value == null || !Number.isFinite(y) || !inRange(y)) throw new Error('Y must be between 0.01 and 100,000.');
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

const read = key => { try { return JSON.parse(globalThis.localStorage?.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { value == null ? globalThis.localStorage?.removeItem(key) : globalThis.localStorage?.setItem(key, JSON.stringify(value)); } catch { /* still applies to the open photo */ } };

// The real panel size applies to the whole project on this device.
const SIZE = 'solar-lens-panel-size', validSide = v => typeof v === 'number' && v >= .1 && v <= 500;
export const panelSize = () => { const v = read(SIZE); return Array.isArray(v) && v.length === 2 && v.every(validSide) ? v : KNOWN_PANEL; };
export function setPanelSize(width, length) {
  const size = [Number(width), Number(length)];
  if (!size.every(validSide)) throw new Error('Enter the real panel width and length in metres.');
  write(SIZE, size.every((v, i) => v === KNOWN_PANEL[i]) ? null : size);
}
// train rows: [known panels, m² of continuous arrays, m² YOLO outlined], one for the survey and one for drone photos.
const trainedY = place => {
  const [w, l] = panelSize();
  return place.train.reduce((product, [panels, arrays, outlined]) => product * (panels * w * l + arrays) / outlined, 1) ** (1 / place.train.length);
};
const median = values => { const v = [...values].sort((a, b) => a - b), m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const reliable = () => LOCATIONS.filter(l => !l.weak).map(trainedY);
const round = y => Math.max(.01, Math.round(y * 100) / 100);
// Two decimals, so the Y on screen is the Y that is applied. An unknown place uses the median of the reliable stations.
export const placeY = place => round(place.train ? trainedY(place) : median(reliable()));
export const placeRange = place => place.train ? [round(trainedY(place) * place.low), round(trainedY(place) * place.high)] : [round(Math.min(...reliable())), round(Math.max(...reliable()))];
export const trainedPanels = place => place.train?.reduce((n, [panels]) => n + panels, 0) ?? 0;

// A Y the user trained or typed replaces the built-in one for that location on this device.
const KEY = 'solar-lens-location-y';
export const customY = id => { const y = read(KEY)?.[id]; return typeof y === 'number' && inRange(y) ? y : null; };
export function setCustomY(id, y) {
  const all = { ...read(KEY) };
  if (y == null) delete all[id]; else all[id] = checkY(y);
  write(KEY, all);
}

export function factorOf(id) {
  const place = locationById(id) || OTHER, own = customY(place.id);
  return own == null ? { location: place.id, y: placeY(place), source: 'trained' } : { location: place.id, y: own, source: 'yours' };
}
// Saved photos carry the built-in Y from when they were saved. Bring it up to date; keep a Y the user chose.
export function currentFactor(image) {
  const old = image?.meta?.factor; if (old?.source !== 'trained') return image;
  const now = factorOf(old.location);
  return now.y === old.y && now.source === old.source ? image : { ...image, meta: { ...image.meta, factor: now } };
}

// Attach a location to photo metadata. Drone photos are rescaled with that location's take-off height.
export function withLocation(meta, id) {
  const factor = factorOf(id), place = locationById(factor.location);
  // A ruler that gave the photo its scale stays: the station only names the place.
  if (meta.ruler?.sets === 'scale') return { ...meta, factor: { ...meta.factor, location: factor.location } };
  const { ruler, ...own } = meta, next = { ...own, factor };
  if (!meta.drone || (meta.metric && meta.georefSource !== 'approximate drone scale')) return next;
  return applyDroneScale(next, place.takeoff ?? meta.drone.takeoff ?? lastTakeoff(), { oblique: meta.drone.oblique });
}

export const photoFactor = image => image?.meta?.factor?.y ?? 1;

export function validFactor(f) {
  return !!f && typeof f === 'object' && typeof f.location === 'string' && f.location.length <= 60 &&
    typeof f.y === 'number' && inRange(f.y) && ['trained', 'yours', 'panel', 'modules'].includes(f.source);
}

// Y was trained on 2025-26 photos. In the 2016-17 ones almost everything YOLO outlined was not solar.
export function datedWarning(image) {
  const place = locationById(image?.meta?.factor?.location), year = Number(String(image?.date || '').match(/(?:19|20)\d{2}/)?.[0]);
  if (!place?.year || image.meta.ruler || !year || year >= place.year - 3 || image.features?.some(f => f.reviewed || f.excluded)) return '';
  return `Y for ${place.title} was trained on ${place.year} photos. In ${year} there were few panels, and most of what YOLO outlines in photos that old is not solar. Review the regions before using the total.`;
}
