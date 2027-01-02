import { captureDate } from './photo-date.js';
import proj4 from 'proj4';
import { rasterBands } from './raster-bands.js';
import { areaAverage, averageBands } from './area-average.js';
import { previewWindow, previewDimensions } from './scan-plan.js';
import { readDroneMetadata, readGps, readLens } from './drone-scale.js';
import { groundView, straightenRows } from './ruler.js';
import { withRuler, withoutRuler } from './real-size.js';
import { nearestLocation, withLocation, OTHER } from './factor.js';
import { location } from './geometry.js';
import { skyShare, looksOblique } from './batch-data.js';

const previewReaders = new WeakMap();

export async function fingerprintSample(file) {
  if (!globalThis.crypto?.subtle) return null;
  const first = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
  const last = new Uint8Array(await file.slice(Math.max(65536, file.size - 65536)).arrayBuffer());
  const size = new TextEncoder().encode(String(file.size));
  const bytes = new Uint8Array(first.length + last.length + size.length);
  bytes.set(first); bytes.set(last, first.length); bytes.set(size, first.length + last.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function canvas(width, height) {
  const c = document.createElement('canvas'); c.width = width; c.height = height; return c;
}
export function imageDataCanvas(data, w, h) {
  const c = canvas(w, h), ctx = c.getContext('2d');
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { rgba[i * 4] = data[i * 3]; rgba[i * 4 + 1] = data[i * 3 + 1]; rgba[i * 4 + 2] = data[i * 3 + 2]; rgba[i * 4 + 3] = 255; }
  ctx.putImageData(new ImageData(rgba, w, h), 0, 0); return c;
}
// Read a window for detection, reduced by area averaging. native(x0, y0, x1, y1) returns interleaved source pixels.
async function readAveraged(native, source, window, width, height) {
  const c = canvas(width, height), ctx = c.getContext('2d'), [x0, , x1] = window, bands = averageBands(window, height);
  const left = Math.max(0, Math.floor(x0)), right = Math.min(source.width, Math.ceil(x1));
  for (const { y, height: rows, top, bottom } of bands) {
    const first = Math.max(0, Math.floor(top)), last = Math.min(source.height, Math.ceil(bottom)), w = right - left, h = last - first;
    const data = await native(left, first, right, last);
    ctx.putImageData(new ImageData(areaAverage(data, w, h, data.length / (w * h), [x0 - left, top - first, x1 - left, bottom - first], width, rows), width, rows), 0, y);
    if (bands.length > 1) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return c;
}
const shrinks = (window, width) => (window[2] - window[0]) / width > 1.001;
function bitmapPixels(bitmap) {
  return (x0, y0, x1, y1) => {
    const c = canvas(x1 - x0, y1 - y0), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, -x0, -y0);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    c.width = 0; c.height = 0; return data;
  };
}
function crsDefinition(code) {
  if (proj4.defs(`EPSG:${code}`)) return `EPSG:${code}`;
  if (code >= 32601 && code <= 32660) proj4.defs(`EPSG:${code}`, `+proj=utm +zone=${code - 32600} +datum=WGS84 +units=m +no_defs`);
  if (code >= 32701 && code <= 32760) proj4.defs(`EPSG:${code}`, `+proj=utm +zone=${code - 32700} +south +datum=WGS84 +units=m +no_defs`);
  return `EPSG:${code}`;
}
// The photo's position picks its location, which sets the factor Y and the drone take-off height.
// place: use this location instead of the position.
export async function openImage(file, { onProgress = () => {}, place = null } = {}) {
  onProgress(.02);
  let previewing = true;
  const isTiff = /\.tiff?$/i.test(file.name) || file.type.includes('tiff');
  let read, meta, dispose;
  if (isTiff) {
    const { fromBlob } = await import('geotiff');
    const tiff = await fromBlob(file, { cache: false });
    const im = await tiff.getImage();
    const fd = im.getFileDirectory(), keys = im.getGeoKeys();
    let affine = null;
    const transform = fd.ModelTransformation, scale = fd.ModelPixelScale, tie = fd.ModelTiepoint;
    if (transform) affine = [transform[0], transform[1], transform[3], transform[4], transform[5], transform[7]];
    else if (scale && tie) affine = [scale[0], 0, tie[3] - tie[0] * scale[0], 0, -scale[1], tie[4] + tie[1] * scale[1]];
    if (affine && keys?.GTRasterTypeGeoKey === 2) { affine[2] -= (affine[0] + affine[1]) / 2; affine[5] -= (affine[3] + affine[4]) / 2; }
    const code = keys?.ProjectedCSTypeGeoKey || keys?.GeographicTypeGeoKey;
    const crs = code && code !== 32767 ? crsDefinition(code) : null;
    const metric = !!(crs && (code === 2326 || code === 3857 || (code >= 32601 && code <= 32760) || keys?.ProjLinearUnitsGeoKey === 9001));
    meta = { width: im.getWidth(), height: im.getHeight(), affine, crs, metric, georefSource: affine && crs ? 'embedded GeoTIFF' : 'missing', original: true };
    read = async (window, width, height) => {
      if (!previewing && shrinks(window, width)) return readAveraged((x0, y0, x1, y1) => im.readRGB({ window: [x0, y0, x1, y1], interleave: true }), meta, window, width, height);
      const c = canvas(width, height), ctx = c.getContext('2d');
      const bands = rasterBands(window, width, height);
      for (const [index, band] of bands.entries()) {
        const rgb = await im.readRGB({ window: band.window, width: band.width, height: band.height, resampleMethod: 'bilinear', interleave: true });
        // readRGB can return RGBA on some TIFF versions; select RGB explicitly.
        const channels = rgb.length / (band.width * band.height);
        if (channels === 3) ctx.drawImage(imageDataCanvas(rgb, band.width, band.height), 0, band.y);
        else {
          const rgba = new Uint8ClampedArray(band.width * band.height * 4);
          for (let i = 0; i < band.width * band.height; i++) { for (let j = 0; j < 3; j++) rgba[i * 4 + j] = rgb[i * channels + j]; rgba[i * 4 + 3] = 255; }
          ctx.putImageData(new ImageData(rgba, band.width, band.height), 0, band.y);
        }
        if (bands.length > 1) await new Promise(resolve => setTimeout(resolve, 0));
        if (previewing) onProgress(.1 + .88 * (index + 1) / bands.length);
      }
      return c;
    };
  } else {
    const bitmap = await createImageBitmap(file);
    dispose = () => bitmap.close();
    meta = { width: bitmap.width, height: bitmap.height, affine: null, crs: null, metric: false, georefSource: 'missing', original: true };
    read = async (window, width, height) => {
      if (!previewing && shrinks(window, width)) return readAveraged(bitmapPixels(bitmap), bitmap, window, width, height);
      const c = canvas(width, height), ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, window[0], window[1], window[2] - window[0], window[3] - window[1], 0, 0, width, height); return c;
    };
  }
  try {
    const { width, height } = previewDimensions(meta.width, meta.height);
    const preview = await read([0, 0, meta.width, meta.height], width, height);
    const head = isTiff ? null : await file.slice(0, 512 * 1024).arrayBuffer();
    const date = isTiff ? '' : captureDate(head);
    const drone = isTiff ? null : readDroneMetadata(head);
    if (drone) {
      // Photos that look oblique (sky across the top) get no scale: one number cannot measure them.
      const top = preview.getContext('2d').getImageData(0, 0, width, Math.max(1, Math.round(height * .12)));
      const sky = skyShare(top.data, width, Math.max(1, Math.round(height * .12)) / .12);
      meta = { ...meta, drone: { ...drone, oblique: looksOblique(sky) } };
    }
    const lens35 = isTiff ? null : readLens(head);
    if (lens35) meta = { ...meta, lens35 };
    const gps = isTiff ? null : readGps(head), centre = isTiff ? location(meta, [meta.width / 2, meta.height / 2]) : null;
    const found = gps ? nearestLocation(gps.lat, gps.lon) : centre ? nearestLocation(centre[1], centre[0]) : null;
    meta = withLocation(meta, place || found?.id || OTHER.id);
    previewing = false; onProgress(1);
    return { name: file.name, sizeBytes: file.size, sampleFingerprint: await fingerprintSample(file), previewSize: { width, height }, date: date || (file.name.match(/(?:19|20)\d{2}/) || [''])[0], meta, read, dispose, preview: preview.toDataURL('image/jpeg', .88), features: [], analyzed: false };
  } catch (error) { dispose?.(); throw error; }
}

// Turn a photo taken at an angle into a top-down picture of the marked panel's roof plane.
// Returns the changes to make to the image; base keeps what is needed to go back.
export async function straightenImage(image, ruler, onProgress = () => {}) {
  const base = image.base || { meta: image.meta, preview: image.preview, previewSize: image.previewSize, read: image.read, features: image.features, analyzed: image.analyzed, run: image.run }, { width, height } = base.meta;
  const view = groundView(ruler, width, height), reduce = Math.min(1, 6000 / Math.max(width, height)), sw = Math.round(width * reduce), sh = Math.round(height * reduce);
  const source = await base.read([0, 0, width, height], sw, sh), pixels = source.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;
  source.width = 0; source.height = 0;
  const flat = canvas(view.width, view.height), ctx = flat.getContext('2d', { willReadFrequently: true });
  for (let y = 0; y < view.height; y += 128) {
    const end = Math.min(view.height, y + 128);
    ctx.putImageData(new ImageData(straightenRows(pixels, sw, sh, reduce, view, y, end), view.width, end - y), 0, y);
    onProgress(end / view.height); await new Promise(resolve => setTimeout(resolve, 0));
  }
  const size = previewDimensions(view.width, view.height), small = canvas(size.width, size.height), { drone, ...meta } = withoutRuler(base.meta);
  small.getContext('2d').drawImage(flat, 0, 0, size.width, size.height);
  const read = async (window, w, h) => {
    if (shrinks(window, w)) return readAveraged(bitmapPixels(flat), flat, window, w, h);
    const c = canvas(w, h); c.getContext('2d').drawImage(flat, window[0], window[1], window[2] - window[0], window[3] - window[1], 0, 0, w, h); return c;
  };
  const details = { kind: 'panel', gsd: view.gsd, size: ruler.size, corners: ruler.corners, spread: ruler.spread, straightened: { width, height, tilt: ruler.tilt, lens: ruler.lens, swap: ruler.swapped } };
  return { base, meta: { ...withRuler({ ...meta, affine: null, crs: null, metric: false, width: view.width, height: view.height }, details), georefSource: 'known panel · straightened', original: true },
    preview: small.toDataURL('image/jpeg', .88), previewSize: size, read, features: [], analyzed: false, run: undefined };
}

export async function prepareDetectionImage(image) {
  if (image.read) return { ...image, sourceScale: 1, detectionSource: 'original photograph' };
  // Saved studies remain scannable without substituting any other photograph.
  let cached = previewReaders.get(image);
  if (!cached || cached.source !== image.preview) {
    const promise = (async () => {
      const response = await fetch(new URL(image.preview, document.baseURI));
      if (!response.ok) throw new Error('The current photo preview could not load. Reattach its original file.');
      const bitmap = await createImageBitmap(await response.blob());
      return { bitmap, width: bitmap.width, height: bitmap.height };
    })();
    cached = { source: image.preview, promise };
    previewReaders.set(image, cached);
    promise.catch(() => { if (previewReaders.get(image) === cached) previewReaders.delete(image); });
  }
  const preview = await cached.promise;
  return { ...image, sourceScale: Math.max(image.meta.width / preview.width, image.meta.height / preview.height, 1), detectionSource: 'reduced preview', read: async (window, width, height) => {
    const w = previewWindow(window, image.meta, preview);
    if (shrinks(w, width)) return readAveraged(bitmapPixels(preview.bitmap), preview.bitmap, w, width, height);
    const result = canvas(width, height);
    result.getContext('2d').drawImage(preview.bitmap, w[0], w[1], w[2] - w[0], w[3] - w[1], 0, 0, width, height);
    return result;
  } };
}

export function releaseImage(image) {
  image?.dispose?.();
  const cached = image && previewReaders.get(image);
  if (cached) { previewReaders.delete(image); cached.promise.then(p => p.bitmap.close()).catch(() => {}); }
}
