import * as ort from 'onnxruntime-web/webgpu';
import { decodeField, fieldPolygons, FLIP_VIEWS, flipPlanes, averageViews } from './postprocess.js';
import { MODEL } from './models.js';

let session, engine, base;
async function open(provider) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = base + 'ort/';
  session = await ort.InferenceSession.create(base + 'models/' + MODEL.file, { executionProviders: [provider], graphOptimizationLevel: 'all' });
  engine = provider;
}
async function load() {
  // The graphics card is many times faster. Fall back to the processor when it is missing or fails.
  let adapter = null;
  try { adapter = await self.navigator?.gpu?.requestAdapter(); } catch { /* use WebAssembly */ }
  if (adapter) try { await open('webgpu'); return; } catch { session = null; }
  await open('wasm');
}
async function field(rgb) {
  // Average the mask probability over four flipped views, as Y was trained.
  const views = [];
  for (const [horizontal, vertical] of FLIP_VIEWS) {
    const input = new ort.Tensor('float32', flipPlanes(rgb, 3, 640, 640, horizontal, vertical), [1, 3, 640, 640]);
    let raw;
    try {
      raw = await session.run({ [session.inputNames[0]]: input });
      const { data, width, height } = decodeField(Object.values(raw), MODEL.threshold);
      views.push({ data, horizontal, vertical, width, height });
    } finally {
      if (raw) for (const tensor of Object.values(raw)) tensor.dispose();
      input.dispose();
    }
  }
  const { width, height } = views[0];
  return { data: averageViews(views, height, width), width, height };
}
self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    if (type === 'load') {
      base = data.base;
      if (!session) await load();
      self.postMessage({ id, result: { loaded: true, engine } });
      return;
    }
    if (!session) throw new Error('The solar detector is not loaded.');
    const rgba = new Uint8ClampedArray(data.pixels), size = 640 * 640;
    const rgb = new Float32Array(size * 3);
    for (let i = 0; i < size; i++) {
      rgb[i] = rgba[i * 4] / 255;
      rgb[size + i] = rgba[i * 4 + 1] / 255;
      rgb[size * 2 + i] = rgba[i * 4 + 2] / 255;
    }
    let averaged;
    try { averaged = await field(rgb); }
    catch (error) {
      if (engine !== 'webgpu') throw error;
      await open('wasm');
      averaged = await field(rgb);
    }
    self.postMessage({ id, result: { polygons: fieldPolygons(averaged), engine } });
  } catch (error) { self.postMessage({ id, error: error.message }); }
};
