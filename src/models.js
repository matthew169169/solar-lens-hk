// Fixed identifiers keep saved scan results independent of future UI defaults.
export const MODELS = {
  aerial: { id: 'finloop/yolov8s-seg-solar-panels', label: 'Aerial · YOLOv8s', file: 'solar.onnx',
    threshold: '.35', method: 'YOLOv8s solar segmentation, tiled mask union' },
  // v1 trains on the eight traced HLY frames only. v2 (with the 16 Nov flight) was
  // live in versions 2.7-2.10; under four flipped views it scored below v1 on held-out
  // traces and on the TMT field check, so v1 returned in 2.11. Scans keep their model ID,
  // so comparisons between v1 and v2 scans are flagged as mixed detectors.
  drone: { id: 'solar-lens/hly-v1', label: 'Drone · HLY v1', file: 'hly-v1.onnx',
    threshold: '.50', flips: 4, method: 'HLY v1 drone segmentation, 4 flipped views averaged, tiled mask union' },
};

export function modelFor(settings) {
  const key = settings.detector ?? 'aerial';
  if (!Object.hasOwn(MODELS, key)) throw new Error('Unknown solar detector.');
  return MODELS[key];
}

export function comparisonWarning(images) {
  const [a, b] = images.map(image => image?.run);
  if (a?.model && b?.model && a.model !== b.model) return 'Different detectors. Rescan both photos with the same model to compare.';
  // Drone scans before version 2.8 used one view per tile; later scans average four flips.
  if (a?.model && b?.model && (a.testTimeFlips ?? 1) !== (b.testTimeFlips ?? 1)) return 'Scan settings differ (flipped views). Rescan both photos to compare.';
  if (a?.confidenceThreshold != null && b?.confidenceThreshold != null &&
      Number(a.confidenceThreshold) !== Number(b.confidenceThreshold)) {
    return 'Detection thresholds differ. Rescan both photos at the same threshold to compare.';
  }
  return '';
}
