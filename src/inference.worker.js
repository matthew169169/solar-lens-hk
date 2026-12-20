import * as ort from 'onnxruntime-web';
import { decode, decodeDrone, FLIP_VIEWS, flipPlanes, averageViews } from './postprocess.js';
import { modelFor } from './models.js';

let session, detector;
self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    if (type === 'load') {
      const model = modelFor(data);
      if (session) await session.release();
      session = null;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths = data.base + 'ort/';
      session = await ort.InferenceSession.create(data.base + 'models/' + model.file, {
        executionProviders: ['wasm'], graphOptimizationLevel: 'all'
      });
      detector = data.detector;
      self.postMessage({ id, result: { loaded: true } });
    } else {
      if (!session || detector !== data.detector) throw new Error('The selected solar detector is not loaded.');
      const rgba = new Uint8ClampedArray(data.pixels), size = 640 * 640;
      const rgb = new Float32Array(size * 3);
      for (let i = 0; i < size; i++) {
        rgb[i] = rgba[i * 4] / 255;
        rgb[size + i] = rgba[i * 4 + 1] / 255;
        rgb[size * 2 + i] = rgba[i * 4 + 2] / 255;
      }
      if (detector === 'drone') {
        // Four flipped views, averaged before the cutoff (see postprocess.js).
        const views = [];
        for (const [horizontal, vertical] of FLIP_VIEWS) {
          const input = new ort.Tensor('float32', flipPlanes(rgb, 3, 640, 640, horizontal, vertical), [1, 3, 640, 640]);
          let raw;
          try {
            raw = await session.run({ [session.inputNames[0]]: input });
            const output = Object.values(raw)[0];
            if (output?.dims?.join(',') !== '1,1,320,320') throw new Error('Unexpected drone segmentation output.');
            views.push({ data: Float32Array.from(output.data), horizontal, vertical });
          } finally {
            if (raw) for (const tensor of Object.values(raw)) tensor.dispose();
            input.dispose();
          }
        }
        self.postMessage({ id, result: decodeDrone({ dims: [1, 1, 320, 320], data: averageViews(views, 320, 320) }, data.threshold) });
        return;
      }
      const input = new ort.Tensor('float32', rgb, [1, 3, 640, 640]);
      let raw;
      try {
        raw = await session.run({ [session.inputNames[0]]: input });
        self.postMessage({ id, result: decode(Object.values(raw), data.threshold) });
      } finally {
        if (raw) for (const tensor of Object.values(raw)) tensor.dispose();
        input.dispose();
      }
    }
  } catch (error) { self.postMessage({ id, error: error.message }); }
};
