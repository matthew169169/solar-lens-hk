// One detector for every photo. Each location's factor Y was trained on exactly this setup
// (score cutoff, 0.15 m working resolution, four flipped views), so none of it is adjustable.
export const MODEL = { id: 'finloop/yolov8s-seg-solar-panels', label: 'YOLOv8s solar', file: 'solar.onnx',
  threshold: .35, flips: 4, workingGsd: .15, method: 'YOLOv8s solar segmentation, 4 flipped views averaged, tiled mask union' };

// Y applies only to regions this setup found. Older scans keep their measured area until rescanned.
export const trainedRun = run => run?.model === MODEL.id && run.testTimeFlips === MODEL.flips && Number(run.confidenceThreshold) === MODEL.threshold;

export const modelLabel = id => id === MODEL.id ? MODEL.label : id?.startsWith('solar-lens/') ? 'Retired drone model' : id;

export function comparisonWarning(images) {
  const [a, b] = images.map(image => image?.run);
  if (a?.model && b?.model && a.model !== b.model) return 'Different detectors. Rescan both photos to compare.';
  if (a?.model && b?.model && (a.testTimeFlips ?? 1) !== (b.testTimeFlips ?? 1)) return 'One photo was scanned by an earlier version. Rescan both photos to compare.';
  if (a?.confidenceThreshold != null && b?.confidenceThreshold != null &&
      Number(a.confidenceThreshold) !== Number(b.confidenceThreshold)) {
    return 'Detection thresholds differ. Rescan both photos to compare.';
  }
  return '';
}
