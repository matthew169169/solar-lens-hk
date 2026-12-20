import { contours } from 'd3-contour';

export function iou(a, b) {
  const w = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const h = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const intersection = w * h;
  return intersection / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - intersection || 1);
}
// Logit used for prototype cells outside every kept box. It is far below any
// supported cutoff, so a box edge stays close to its outermost masked cell.
const OUTSIDE = -20;

// Contour the continuous logit field instead of a thresholded grid. Linear
// interpolation places each edge between cells, matching bilinear upsampling
// followed by a cutoff. On the 8 traced HLY frames at 1,536 px this raised the
// mean aerial IoU from 60.3% to 61.1% at a 0.35 box score, improved every frame
// and cut the area overestimate from 5.3% to 1.7% (research/hly/decode-check).
export function contourField(field, width, height, cutoff, scale) {
  const result = contours().size([width, height]).smooth(true).thresholds([cutoff])(field)[0];
  return result.coordinates.map(poly => poly.map(ring => ring.map(([x, y]) => [x * scale, y * scale])));
}

export function decode(outputs, threshold = .35, maskThreshold = .5) {
  const detection = outputs.find(t => t.dims.length === 3);
  const proto = outputs.find(t => t.dims.length === 4);
  if (!detection || !proto) throw new Error('Expected YOLO segmentation outputs (detections and mask prototypes).');
  const [, channels, count] = detection.dims;
  const [, masks, mh, mw] = proto.dims;
  const classes = channels - 4 - masks;
  if (classes < 1 || count < channels) throw new Error('Unsupported model output layout.');
  const d = detection.data, p = proto.data, boxes = [];
  for (let i = 0; i < count; i++) {
    let score = 0;
    for (let c = 0; c < classes; c++) score = Math.max(score, d[(4 + c) * count + i]);
    if (score < threshold) continue;
    const x = d[i], y = d[count + i], w = d[2 * count + i], h = d[3 * count + i];
    boxes.push({ i, score, x1: Math.max(0, x - w / 2), y1: Math.max(0, y - h / 2), x2: Math.min(640, x + w / 2), y2: Math.min(640, y + h / 2) });
  }
  boxes.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const box of boxes) { if (keep.every(k => iou(k, box) < .45)) keep.push(box); if (keep.length >= 300) break; }
  // Union of instance masks: keep the highest logit of any box covering a cell.
  const field = new Float32Array(mw * mh).fill(OUTSIDE);
  const logit = Math.log(maskThreshold / (1 - maskThreshold));
  let maxScore = 0;
  for (const box of keep) {
    maxScore = Math.max(maxScore, box.score);
    const x1 = Math.max(0, Math.floor(box.x1 / 640 * mw)), x2 = Math.min(mw, Math.ceil(box.x2 / 640 * mw));
    const y1 = Math.max(0, Math.floor(box.y1 / 640 * mh)), y2 = Math.min(mh, Math.ceil(box.y2 / 640 * mh));
    for (let y = y1; y < y2; y++) for (let x = x1; x < x2; x++) {
      const at = y * mw + x;
      let value = 0;
      for (let k = 0; k < masks; k++) value += d[(4 + classes + k) * count + box.i] * p[k * mw * mh + at];
      if (value > field[at]) field[at] = value;
    }
  }
  return { polygons: keep.length ? contourField(field, mw, mh, logit, 640 / mw) : [], score: maxScore, rawInstances: keep.length };
}

// FlightNet has one channel of half-resolution logits. The mask is already
// semantic, so there are no boxes or confidence scores for individual roofs.
export function decodeDrone(output, threshold) {
  if (output?.dims?.join(',') !== '1,1,320,320' || output.data.length !== 320 * 320)
    throw new Error('Unexpected drone segmentation output.');
  if (!(threshold > 0 && threshold < 1)) throw new Error('Invalid mask threshold.');
  const cutoff = Math.log(threshold / (1 - threshold));
  return { polygons: contourField(output.data, 320, 320, cutoff, 2) };
}

// Test-time flips for the drone model: the tile as is, mirrored left-right,
// top-bottom and both. Logits are unflipped and averaged before the cutoff.
// On the 8 traced HLY frames this raised the cross-validated mean IoU of the
// shipped v2 setup from 63.1% to 64.2%, improving 7 of 8 frames.
export const FLIP_VIEWS = [[false, false], [true, false], [false, true], [true, true]];

// Mirror every plane of a planar (CHW) array. A flip is its own inverse.
export function flipPlanes(data, planes, height, width, horizontal, vertical) {
  if (!horizontal && !vertical) return data;
  const out = new Float32Array(data.length), area = height * width;
  for (let c = 0; c < planes; c++) for (let y = 0; y < height; y++) {
    const from = c * area + (vertical ? height - 1 - y : y) * width, to = c * area + y * width;
    for (let x = 0; x < width; x++) out[to + x] = data[from + (horizontal ? width - 1 - x : x)];
  }
  return out;
}

// Average logits from each flipped view after flipping them back.
export function averageViews(views, height, width) {
  const sum = new Float32Array(height * width);
  for (const { data, horizontal, vertical } of views) {
    if (data.length !== sum.length) throw new Error('Unexpected drone segmentation output.');
    const back = flipPlanes(data, 1, height, width, horizontal, vertical);
    for (let i = 0; i < sum.length; i++) sum[i] += back[i];
  }
  for (let i = 0; i < sum.length; i++) sum[i] /= views.length;
  return sum;
}
