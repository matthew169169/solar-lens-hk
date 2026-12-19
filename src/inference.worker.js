import * as ort from 'onnxruntime-web';
import { decode, decodeDrone } from './postprocess.js';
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
      const input = new ort.Tensor('float32', rgb, [1, 3, 640, 640]);
      let raw;
      try {
        raw = await session.run({ [session.inputNames[0]]: input });
        const outputs = Object.values(raw);
        const result = detector === 'drone' ? decodeDrone(outputs[0], data.threshold) : decode(outputs, data.threshold);
        self.postMessage({ id, result });
      } finally {
        if (raw) for (const tensor of Object.values(raw)) tensor.dispose();
        input.dispose();
      }
    }
  } catch (error) { self.postMessage({ id, error: error.message }); }
};
