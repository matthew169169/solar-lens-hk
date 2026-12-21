// Fixed identifiers keep saved scan results independent of future UI defaults.
export const MODELS = {
  aerial: { id: 'finloop/yolov8s-seg-solar-panels', label: 'Aerial · YOLOv8s', file: 'solar.onnx',
    threshold: '.35', method: 'YOLOv8s solar segmentation, tiled mask union' },
  // v4 (2.14, the user's choice) trains on the eight traced HLY frames plus all 152 untraced
  // overhead photos whose candidate regions were each reviewed by eye (panel, not panel or
  // unsure). v3 (2.13) used unchecked YOLO labels; v1 (2.11-2.12) used the traces only.
  // Scans keep their model ID, so comparisons between scans from different drone versions
  // are flagged as mixed detectors.
  drone: { id: 'solar-lens/hly-v4', label: 'Drone · HLY v4', file: 'hly-v4.onnx',
    threshold: '.50', flips: 4, method: 'HLY v4 drone segmentation, 4 flipped views averaged, tiled mask union' },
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
