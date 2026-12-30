// Shrink pixels by true area averaging: each output pixel is the mean of the source area it covers.
// Y was trained on photos reduced this way. Browser canvas smoothing and bilinear reads skip source
// pixels beyond a 2× reduction, which lost panels on low drone photos and 0.04–0.06 m surveys.

// Source pixels and weights that fall inside each output pixel. from/to may be fractional.
function spans(from, to, count, limit) {
  const step = (to - from) / count, list = [];
  for (let i = 0; i < count; i++) {
    const a = from + i * step, b = a + step, first = Math.max(0, Math.floor(a)), weights = [];
    for (let s = first; s < Math.min(limit, Math.ceil(b)); s++) weights.push(Math.max(0, Math.min(b, s + 1) - Math.max(a, s)));
    const sum = weights.reduce((x, y) => x + y, 0);
    list.push(sum > 0 ? { first, weights: weights.map(w => w / sum) } : { first: Math.min(limit - 1, first), weights: [1] });
  }
  return list;
}

// data: interleaved pixels, sw × sh with `channels` values each. window: [x0, y0, x1, y1] inside it.
// Returns opaque RGBA of width × height.
export function areaAverage(data, sw, sh, channels, window, width, height) {
  const [x0, y0, x1, y1] = window, columns = spans(x0, x1, width, sw), rows = spans(y0, y1, height, sh);
  const out = new Uint8ClampedArray(width * height * 4), line = new Float32Array(width * 3);
  rows.forEach(({ first, weights }, y) => {
    line.fill(0);
    weights.forEach((wy, j) => {
      const row = (first + j) * sw;
      for (let x = 0; x < width; x++) {
        const { first: fx, weights: wx } = columns[x];
        let r = 0, g = 0, b = 0;
        for (let i = 0, at = (row + fx) * channels; i < wx.length; i++, at += channels) { r += wx[i] * data[at]; g += wx[i] * data[at + 1]; b += wx[i] * data[at + 2]; }
        line[x * 3] += wy * r; line[x * 3 + 1] += wy * g; line[x * 3 + 2] += wy * b;
      }
    });
    for (let x = 0, o = y * width * 4; x < width; x++, o += 4) { out[o] = line[x * 3]; out[o + 1] = line[x * 3 + 1]; out[o + 2] = line[x * 3 + 2]; out[o + 3] = 255; }
  });
  return out;
}

// Split output rows so that no group reads more than about `limit` source pixels at once.
export function averageBands([x0, y0, x1, y1], height, limit = 12e6) {
  const step = (y1 - y0) / height, rows = Math.max(1, Math.floor(limit / Math.max(1, (x1 - x0) * step))), bands = [];
  for (let y = 0; y < height; y += rows) { const h = Math.min(rows, height - y); bands.push({ y, height: h, top: y0 + y * step, bottom: y0 + (y + h) * step }); }
  return bands;
}
