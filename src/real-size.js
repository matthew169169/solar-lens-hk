// Applies a ruler (a marked panel or the solar-module grid) to a photo.
// A photo with no scale gets one, and Y is 1. A photo with its own scale keeps it, and the ruler
// gives that photo its own Y = real area ÷ area measured with the photo's scale.
import { centerPixelArea } from './geometry.js';
import { factorOf, OTHER } from './factor.js';

const place = meta => meta.factor?.location || OTHER.id;
export const needsScale = meta => centerPixelArea(meta) == null || meta.ruler?.sets === 'scale';
export function withRuler(meta, { kind, gsd, ...details }) {
  const ruler = { kind, sets: needsScale(meta) ? 'scale' : 'y', gsd, ...details };
  if (ruler.sets === 'scale') return { ...meta, affine: [gsd, 0, 0, 0, -gsd, 0], crs: null, metric: true, georefSource: kind === 'modules' ? 'solar module size' : 'known panel size', factor: { location: place(meta), y: 1, source: kind }, ruler };
  return { ...meta, factor: { location: place(meta), y: gsd ** 2 / centerPixelArea(meta), source: kind }, ruler };
}
// Back to the photo's own scale, or none, and its station's Y.
export function withoutRuler(meta) {
  if (!meta.ruler) return meta;
  const { ruler, ...rest } = meta, factor = factorOf(place(meta));
  return ruler.sets === 'scale' ? { ...rest, affine: null, crs: null, metric: false, georefSource: 'missing', factor } : { ...rest, factor };
}
// What the module grid says about a scanned photo: real m² per photo pixel, whatever scale is in use.
export const modulePixelArea = image => image?.run?.modules?.trusted ? image.run.modules.gsd ** 2 : null;
