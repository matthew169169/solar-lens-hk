// Approximate ground scale for straight-down drone photos, from the photo's own metadata.
//
//   metres per pixel = height above the roofs × sensor width ÷ (focal length × image width)
//
// DJI photos record the 35 mm-equivalent focal length (f35) and the height above the take-off
// point (drone-dji:RelativeAltitude). For a 4:3 sensor, sensor width ÷ focal length equals
// 34.61 ÷ f35, the width of a 4:3 frame with a full-frame diagonal. The height above the roofs
// is the recorded height plus the take-off point's height above the roofs, which the photo
// cannot know: 0 assumes take-off at roof level. On the 2026 flights it was about +75 m at
// Hong Lok Yuen and about −18 m at Tai Mei Tuk (research/drone-scale).
export const FRAME_WIDTH_MM = 43.267 * .8;
export const MIN_HEIGHT_M = 5;
export const TAKEOFF_LIMIT_M = 500;

// Read the fields needed for scale from the first part of a JPEG (EXIF and DJI XMP).
export function readDroneMetadata(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  const exif = readExif(view);
  const text = new TextDecoder('latin1').decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 512 * 1024)));
  const xmp = name => {
    const match = new RegExp(`drone-dji:${name}(?:="|>)\\s*([+-]?\\d+(?:\\.\\d+)?)`).exec(text);
    return match ? Number(match[1]) : null;
  };
  const relativeAltitude = xmp('RelativeAltitude');
  if (relativeAltitude == null || !exif?.focal35) return null;
  return {
    make: exif.make || '', model: exif.model || '', focal35: exif.focal35, focalMm: exif.focalMm ?? null,
    ...(exif.zoom > 1 && exif.zoom <= 100 && { zoom: exif.zoom }), imageWidth: exif.width ?? null, imageHeight: exif.height ?? null, relativeAltitude,
    gimbalPitch: xmp('GimbalPitchDegree'),
  };
}

// DJI keeps the full lens in the focal length when it zooms digitally, so the zoom narrows the view further.
export const lensOf = drone => drone.focal35 * (drone.zoom || 1);

// 35 mm-equivalent lens of any photo that records it, for straightening photos taken at an angle.
export function readLens(buffer) {
  const drone = readDroneMetadata(buffer);
  return drone ? lensOf(drone) : readExif(new DataView(buffer))?.focal35 ?? null;
}

// Camera position, used once to pick the location and its factor Y. It is never stored or exported.
export function readGps(buffer) {
  const gps = readExif(new DataView(buffer))?.gps;
  return gps && Math.abs(gps.lat) <= 90 && Math.abs(gps.lon) <= 180 && (gps.lat || gps.lon) ? gps : null;
}

function readExif(view) {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  for (let at = 2; at + 4 <= view.byteLength;) {
    const marker = view.getUint16(at);
    if (marker === 0xffda || marker === 0xffd9 || marker < 0xff00) return null;
    const length = view.getUint16(at + 2), end = at + 2 + length;
    if (length < 2 || end > view.byteLength) return null;
    if (marker === 0xffe1 && length >= 16 && view.getUint32(at + 4) === 0x45786966 && view.getUint16(at + 8) === 0) {
      const start = at + 10, little = view.getUint16(start) === 0x4949;
      if (!little && view.getUint16(start) !== 0x4d4d) return null;
      const u16 = o => view.getUint16(o, little), u32 = o => view.getUint32(o, little);
      if (u16(start + 2) !== 42) return null;
      const entries = relative => {
        const dir = start + relative, out = new Map();
        if (relative < 8 || dir + 2 > end) return out;
        const count = u16(dir);
        if (dir + 2 + count * 12 > end) return out;
        for (let i = 0; i < count; i++) {
          const p = dir + 2 + 12 * i, type = u16(p + 2), n = u32(p + 4);
          let value = null;
          if (type === 3 && n === 1) value = u16(p + 8);
          else if (type === 4 && n === 1) value = u32(p + 8);
          else if (type === 5 && n === 1) { const o = start + u32(p + 8); if (o + 8 <= end) value = u32(o) / (u32(o + 4) || NaN); }
          else if (type === 5 && n === 3) { const o = start + u32(p + 8); if (o + 24 <= end) value = [0, 8, 16].reduce((sum, i) => sum + u32(o + i) / (u32(o + i + 4) || NaN) / 60 ** (i / 8), 0); }
          else if (type === 2) { const o = n <= 4 ? p + 8 : start + u32(p + 8); if (o + n <= end) value = new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + o, n)).replace(/\0.*$/s, '').trim(); }
          out.set(u16(p), value);
        }
        return out;
      };
      const ifd0 = entries(u32(start + 4)), sub = ifd0.get(0x8769) ? entries(ifd0.get(0x8769)) : new Map();
      const g = ifd0.get(0x8825) ? entries(ifd0.get(0x8825)) : new Map(), sign = (ref, minus) => String(ref).toUpperCase() === minus ? -1 : 1;
      const lat = sign(g.get(1), 'S') * g.get(2), lon = sign(g.get(3), 'W') * g.get(4);
      const positive = v => Number.isFinite(v) && v > 0 ? v : null;
      return { make: ifd0.get(0x010f), model: ifd0.get(0x0110), focalMm: positive(sub.get(0x920a)), focal35: positive(sub.get(0xa405)), zoom: positive(sub.get(0xa404)),
        width: positive(sub.get(0xa002)), height: positive(sub.get(0xa003)), gps: Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null };
    }
    at = end;
  }
  return null;
}

export const heightAboveRoofs = (drone, takeoff = 0) => drone.relativeAltitude + Number(takeoff);

// Metres per pixel of an image `width` pixels wide, or null if the height is not usable.
export function droneGsd(drone, width, takeoff = 0) {
  const height = heightAboveRoofs(drone, takeoff);
  if (!(height >= MIN_HEIGHT_M) || !(drone.focal35 > 0) || !(width > 0)) return null;
  return height * FRAME_WIDTH_MM / (lensOf(drone) * width);
}

// A photo that was resized keeps its scale; a cropped one does not, so require the recorded shape.
export function sameFrame(drone, width, height) {
  if (!drone.imageWidth || !drone.imageHeight) return true;
  return Math.abs(drone.imageWidth / drone.imageHeight - width / height) < .01;
}

export function checkTakeoff(value) {
  const n = Number(value);
  if (value === '' || value == null || !Number.isFinite(n) || Math.abs(n) > TAKEOFF_LIMIT_M) throw new Error(`Take-off height must be between −${TAKEOFF_LIMIT_M} and ${TAKEOFF_LIMIT_M} m.`);
  return n;
}

// Set (or clear) the approximate scale on image metadata that carries drone fields.
export function applyDroneScale(meta, takeoff = 0, { oblique = false } = {}) {
  if (!meta?.drone) return meta;
  const drone = { ...meta.drone, takeoff: checkTakeoff(takeoff), oblique: !!oblique };
  const gsd = oblique || !sameFrame(drone, meta.width, meta.height) ? null : droneGsd(drone, meta.width, drone.takeoff);
  if (gsd == null) return { ...meta, drone: { ...drone, scaled: false }, affine: null, crs: null, metric: false, georefSource: 'missing' };
  return { ...meta, drone: { ...drone, scaled: true }, affine: [gsd, 0, 0, 0, -gsd, 0], crs: null, metric: true, georefSource: 'approximate drone scale' };
}

// Take-off height that makes an outline of `pixels` image pixels measure `area` square metres.
export function takeoffFromArea(drone, width, pixels, area) {
  if (!(pixels > 0) || !(area > 0)) throw new Error('Choose an outlined area and enter its real size in m².');
  const gsd = Math.sqrt(area / pixels);
  const height = gsd * lensOf(drone) * width / FRAME_WIDTH_MM;
  return checkTakeoff(Math.round((height - drone.relativeAltitude) * 10) / 10);
}

// The last take-off height the user set or calibrated becomes the default for new drone photos.
const TAKEOFF_KEY = 'solar-lens-drone-takeoff';
export function lastTakeoff() {
  try { const v = globalThis.localStorage?.getItem(TAKEOFF_KEY); return v == null ? 0 : checkTakeoff(Number(v)); } catch { return 0; }
}
export function rememberTakeoff(value) { try { globalThis.localStorage?.setItem(TAKEOFF_KEY, String(checkTakeoff(value))); } catch {} }
