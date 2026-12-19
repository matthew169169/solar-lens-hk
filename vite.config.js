import { defineConfig } from 'vite';

// Pre-bundle dependencies that load lazily (the inference worker, GeoTIFF reader
// and map). Otherwise the first detection makes the dev server re-optimize and
// reload the page, discarding trial work. Production builds are unaffected.
export default defineConfig({
  optimizeDeps: {
    include: ['onnxruntime-web', 'd3-contour', 'geotiff', 'leaflet', 'polygon-clipping', 'proj4'],
  },
});
