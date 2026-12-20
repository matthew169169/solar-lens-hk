import { previewDimensions, scanWorkload } from './scan-plan.js';
import { MODELS } from './models.js';
import { originalPlaceIds } from './library-policy.js';

// Coarsest aerial setting offered by the app. It is a guard against losing
// detail on a second downsample, not an accuracy guarantee at this spacing.
const surveyLimit = .15;
export const suppliedPreview = image => /^demo\/[\w-]+\.jpe?g$/i.test(image?.preview || '');
export const emptyScan = image => !!image?.analyzed && image.features.length === 0;

export function estimatedScale(image) {
  if (image.sourceScale != null) return image.sourceScale;
  if (image.read) return 1;
  const { width, height } = image.meta;
  const size = image.previewSize || previewDimensions(width, height);
  return Math.max(width / size.width, height / size.height, 1);
}

export function needsAerial(image) {
  if (suppliedPreview(image)) return true;
  // Preserve overhead drone imagery, including small calibrated crops.
  const { workingGsdM } = scanWorkload(image.meta, { detector: 'drone' }, estimatedScale(image));
  return workingGsdM > surveyLimit && /\.tiff?$/i.test(image.name);
}

// Check the entire selection before starting a run. Repeat on the actual
// decoded source inside detect() in case a saved preview size was inaccurate.
export function scanIssue(image, settings) {
  const scale = estimatedScale(image);
  const preview = !image.read || image.detectionSource === 'reduced preview';
  const work = scanWorkload(image.meta, settings, scale);
  if (preview && (suppliedPreview(image) || (scale > 1 && (
    (work.nativeGsd && work.nativeGsd * scale > surveyLimit) ||
    (image.features?.length && image.run?.source !== 'reduced preview')
  )))) {
    return { action:'attach', message: `${image.name} is a reduced preview. Attach the original to run a new detection without losing detail.` };
  }
  if (settings.detector === 'drone' && needsAerial(image)) {
    return { action:'aerial', message: `${image.name} covers a wide area. The drone model shrinks this survey too far to resolve small roofs. Use the aerial detector.` };
  }
  return null;
}

export function selectionIssue(pending, settings) {
  for (const { image, index } of pending) {
    const issue = scanIssue(image, settings);
    if (issue) return { ...issue, index };
  }
  return null;
}

export function emptyReason(run) {
  if (run?.regionsBeforeFilter > 0) return 'Every candidate fell below the minimum region size.';
  if (run?.source === 'reduced preview') return 'Small roofs may have disappeared in the preview. Reattach the original.';
  return 'Check the detector, photo detail and threshold, then inspect the roof manually.';
}

export function recoveryId(project) {
  if (!project?.images?.some(im => emptyScan(im) && im.run?.source === 'reduced preview' && suppliedPreview(im))) return null;
  return originalPlaceIds.find(id => project.datasetId === id || (!project.datasetId && project.id === 'dataset-' + id)) || null;
}

// Only repair empty legacy preview rescans from a known supplied photograph.
// Keep dates, calibration, notes, the other period and any reviewed/excluded
// outlines. Never insert demo detections into uploads or unrelated projects.
export function recoverStudy(project, reference) {
  const id = recoveryId(project);
  if (!id) return project;
  let recovered = false;
  const images = project.images.map((im, index) => {
    const source = reference.images[index];
    if (!emptyScan(im) || im.run?.source !== 'reduced preview' || !suppliedPreview(im) ||
        !source?.analyzed || !source.features.length || source.run?.model !== MODELS.aerial.id ||
        (im.run.image && im.run.image !== im.name) ||
        source.name !== im.name || source.preview !== im.preview ||
        source.meta.width !== im.meta.width || source.meta.height !== im.meta.height) return im;
    recovered = true;
    return { ...im, features: structuredClone(source.features), run: { ...source.run,
      recoveredPreview: { model: im.run.model, workingGsdM: im.run.workingGsdM, timestamp: im.run.timestamp } } };
  });
  if (!recovered) return project;
  const settings = project.settings?.detector === 'drone'
    ? { ...project.settings, detector:'aerial', threshold:MODELS.aerial.threshold } : project.settings;
  return { ...project, images, settings, updatedAt:new Date().toISOString() };
}
