import { previewDimensions, scanWorkload } from './scan-plan.js';
import { MODEL } from './models.js';
import { originalPlaceIds } from './library-policy.js';

// The working resolution. It guards against losing detail on a second downsample
// (with a little room for rounding), not an accuracy guarantee at this spacing.
const surveyLimit = MODEL.workingGsd * 1.02;
export const suppliedPreview = image => /^demo\/[\w-]+\.jpe?g$/i.test(image?.preview || '');
export const emptyScan = image => !!image?.analyzed && image.features.length === 0;

export function estimatedScale(image) {
  if (image.sourceScale != null) return image.sourceScale;
  if (image.read) return 1;
  const { width, height } = image.meta;
  const size = image.previewSize || previewDimensions(width, height);
  return Math.max(width / size.width, height / size.height, 1);
}

// Check the entire selection before starting a run. Repeat on the actual
// decoded source inside detect() in case a saved preview size was inaccurate.
export function scanIssue(image) {
  const scale = estimatedScale(image);
  const preview = !image.read || image.detectionSource === 'reduced preview';
  const work = scanWorkload(image.meta, scale, image.name);
  if (preview && (suppliedPreview(image) || (scale > 1 && (
    (work.nativeGsd && work.nativeGsd * scale > surveyLimit) ||
    (image.features?.length && image.run?.source !== 'reduced preview')
  )))) {
    return { action:'attach', message: `${image.name} is a reduced preview. Attach the original to run a new detection without losing detail.` };
  }
  return null;
}

export function selectionIssue(pending) {
  for (const { image, index } of pending) {
    const issue = scanIssue(image);
    if (issue) return { ...issue, index };
  }
  return null;
}

export function emptyReason(run) {
  if (run?.regionsBeforeFilter > 0) return 'Every candidate fell below the minimum region size.';
  if (run?.source === 'reduced preview') return 'Small roofs may have disappeared in the preview. Reattach the original.';
  return 'Check the photo detail, then inspect the roof manually.';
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
        !source?.analyzed || !source.features.length || source.run?.model !== MODEL.id ||
        (im.run.image && im.run.image !== im.name) ||
        source.name !== im.name || source.preview !== im.preview ||
        source.meta.width !== im.meta.width || source.meta.height !== im.meta.height) return im;
    recovered = true;
    return { ...im, features: structuredClone(source.features), run: { ...source.run,
      recoveredPreview: { model: im.run.model, workingGsdM: im.run.workingGsdM, timestamp: im.run.timestamp } } };
  });
  if (!recovered) return project;
  return { ...project, images, updatedAt:new Date().toISOString() };
}

// Saved copies of supplied studies keep the outlines from the version that saved them. Photos the
// user never edited take the current supplied outlines, which match the trained factor Y.
const untouched = im => suppliedPreview(im) && im.run?.inferenceEngine === 'Ultralytics CPU' &&
  im.features.every(f => !f.reviewed && !f.excluded && f.count == null && !f.note && f.tilt == null && f.moduleArea == null && !f.method?.startsWith('Manual'));
export const refreshable = project => originalPlaceIds.includes(project?.datasetId) && project.images.some(im => im && untouched(im));
export function refreshStudy(project, reference) {
  if (!refreshable(project)) return project;
  let changed = false;
  const images = project.images.map((im, index) => {
    const source = reference.images[index];
    if (!im || !untouched(im) || source?.name !== im.name || source.meta.width !== im.meta.width) return im;
    changed = true;
    return { ...structuredClone(source), date: im.date, meta: { ...im.meta, factor: source.meta.factor } };
  });
  return changed ? { ...project, title: project.title === 'Shek O' ? reference.title : project.title, images, updatedAt: new Date().toISOString() } : project;
}
