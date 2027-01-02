import './style.css';
import { emptyScan, emptyReason, estimatedScale, recoverStudy, recoveryId, refreshStudy, refreshable, selectionIssue, suppliedPreview } from './scan-safety.js';
import { MODEL, modelLabel, comparisonWarning, trainedRun } from './models.js';
import { layout } from './layout.js';
import { calibrate } from './calibration.js';
import { projectSettings, libraryGeojson } from './library.js';
import 'leaflet/dist/leaflet.css';
import { History, changeFeatures } from './history.js';
import { validateProject, normalizeSettings, mergeLibrary, isOriginalReattachment, restoreImages } from './project-data.js';
import { createSaveQueue } from './persistence.js';
import { isOriginalStudy, shouldStoreStudy, planLibraryCleanup } from './library-policy.js';
import { openDatabase, readRecords, writeRecords, archiveRecords, restoreRecord, forgetRemoved } from './library-storage.js';
import { summary, cachedGeojson } from './measurement-cache.js';
import clipping from 'polygon-clipping';
import { planScan, commitScan, previewDimensions, scanWorkload, comparisonQuality, ASSUMED_EDGE } from './scan-plan.js';
import { openImage, prepareDetectionImage, releaseImage, straightenImage } from './imagery.js';
import { rulerFrom, PRESETS, DEFAULT_LENS, MARK_ERROR_PX, checkSize } from './ruler.js';
import { measureModules, trusted } from './module-ruler.js';
import { withRuler, withoutRuler, modulePixelArea } from './real-size.js';
import { applyDroneScale, droneGsd, lensOf, heightAboveRoofs, takeoffFromArea, checkTakeoff, rememberTakeoff } from './drone-scale.js';
import { LOCATIONS, OTHER, locationById, factorOf, currentFactor, panelSize, placeY, placeRange, trainedPanels, setCustomY, checkY, yFromKnown, withLocation, nearestLocation, datedWarning } from './factor.js';
import { detect, cancelDetection, MIN_REGION_M2 } from './detector.js';
import { measure, centroid, polygonArea, geojson, compareCoverage, csvCell, pixelAreaM2, location } from './geometry.js';
import { trainingLabels } from './batch-data.js';

const icons = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8l10-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  scan: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 12h10m-5-5v10"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  leaf: '<path d="M20 3C7 1 1 9 6 16s14 1 14-13ZM5 21l10-11"/>',
};
const icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.grid}</svg>`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const formatters = new Map();
const number = (v, digits = 0) => { if(v == null || !Number.isFinite(v))return '—';if(!formatters.has(digits))formatters.set(digits,new Intl.NumberFormat('en',{maximumFractionDigits:digits}));return formatters.get(digits).format(v); };
// Trained values have two decimals; a Y the user trained keeps a third.
const showY = y => new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 3 }).format(y);
const sizeText = () => panelSize().map(v => +v.toFixed(2)).join(' × ') + ' m';
const state = { title: 'Hong Kong solar survey', images: [null, null], settings: normalizeSettings(), tab: 'overview', active: 1, selected: null, overlay: true, tool: 'select', drawing: [], busy: false, progress: 0, status: '', views: [null, null], manifest: [], filter: 'all' };
Object.assign(state, { projectId: crypto.randomUUID(), projects: [], loading: [false, false], areaSearch: '', areaSort: 'id', page: 0, studySearch: '', studySource: 'all', studySort: 'name', sync: true, mapPeriod: '1' });
Object.assign(state, { saveMode: 'trial', removed: [], initializing: true, libraryBusy: false });
let leaflet, leafletLoading, toastTimer, workspaceEpoch=0;
const history = new History(20);
state.areaSelection = new Set();
const $ = s => document.querySelector(s);
const root = $('#app');

root.innerHTML = layout(icon);

function toast(message) { clearTimeout(toastTimer); $('#toast').textContent = message; $('#toast').hidden = false; toastTimer = setTimeout(() => $('#toast').hidden = true, 5000); }
function error(message) { $('#error').textContent = message; $('#error-panel').hidden = !message; }
function serialize() {
  return { version: 1, id: state.projectId, saveMode: state.saveMode, active: state.active, autoDetect: $('#auto-detect').checked, title: state.title, datasetId: state.datasetId || null, updatedAt: state.updatedAt || new Date().toISOString(), settings: { ...state.settings }, images: state.images.map(im => im ? { name: im.name, sizeBytes: im.sizeBytes, sampleFingerprint: im.sampleFingerprint, previewSize: im.previewSize, date: im.date, meta: { ...im.meta, original: false }, preview: im.preview, features: im.features.map(f=>({...f})), analyzed: im.analyzed, run: im.run } : null) };
}
let databasePromise;
function database() {
  if(!databasePromise) databasePromise=openDatabase().then(db=>{db.onversionchange=()=>{db.close();databasePromise=null;};return db;}).catch(error=>{databasePromise=null;throw error;});
  return databasePromise;
}
const saves=createSaveQueue(async(current,records)=>{
  const db=await database();
  await writeRecords(db,current,records);
},status=>{state.storageStatus=status;updateSaveControls();});
function updateSaveControls(){
  const trial=state.saveMode==='trial';
  $('#save-status').textContent=state.initializing?'Preparing library…':trial?'Trial · not saved':!state.images.some(Boolean)?'Save selected · add a photo':state.storageStatus==='saving'?'Saving…':state.storageStatus==='error'?'Save failed · export a backup':'Saved on this device';
  $('#retry-save').hidden=trial||state.storageStatus!=='error';
  $('#save-study').hidden=!trial;
  $('#save-study').disabled=state.busy||state.initializing||state.libraryBusy||state.loading.some(v=>v!==false)||!state.images.some(Boolean);
  $('#trial-note').hidden=!trial;
}
function save() {
  if(state.initializing||state.libraryBusy)return Promise.resolve();
  state.updatedAt=new Date().toISOString();const payload=serialize();
  if(!shouldStoreStudy(payload)){updateSaveControls();return Promise.resolve();}
  if(payload.images.some(Boolean))state.projects=[...state.projects.filter(p=>p.id!==payload.id),payload];
  return saves.enqueue(payload);
}
function updateHistory() {
  $('#undo').disabled=state.busy||!history.past.length;$('#redo').disabled=state.busy||!history.future.length;
  $('#undo').title=history.past.length?`Undo ${history.past.at(-1).label}`:'Nothing to undo';
  $('#redo').title=history.future.length?`Redo ${history.future.at(-1).label}`:'Nothing to redo';
}
function afterEdit(){state.areaSelection.clear();syncInputs();render();save();}
const signed=n=>(n>0?'+':n<0?'−':'')+number(Math.abs(n),1);
function droneScaleText(meta){const d=meta?.drone;if(!d)return '';if(!d.scaled)return d.oblique?'Looks oblique, so no drone scale':'Set the take-off height in Scale & location to measure area';return `Approximate drone scale ${number(Math.sqrt(pixelAreaM2(meta)),3)} m/pixel · ${number(heightAboveRoofs(d,d.takeoff),0)} m above the roofs (take-off ${signed(d.takeoff)} m)`;}
function editImage(label,image,changes){
  if(state.busy)return;
  const before=Object.fromEntries(Object.keys(changes).map(key=>[key,image[key]]));
  Object.assign(image,changes);history.add({label,undo:()=>Object.assign(image,before),redo:()=>Object.assign(image,changes)});afterEdit();
}
function releaseWorkspace(){for(let i=0;i<2;i++){clearTimeout(detailTimers[i]);detailVersion[i]++;}for(const im of state.images)releaseImage(im);history.clear();state.areaSelection.clear();}
function resetReviewFilters() { state.areaSelection.clear();state.filter='all';state.areaSearch='';state.page=0;$('#review-filter').value='all';$('#area-search').value=''; }
function placeOf(im,datasetId){const at=location(im.meta,[im.meta.width/2,im.meta.height/2]);return (locationById(datasetId)||(at&&nearestLocation(at[1],at[0]))||OTHER).id;}
function restore(data) {
  validateProject(data);const settings=normalizeSettings(data.settings);
  releaseWorkspace();resetReviewFilters();workspaceEpoch++;
  state.images=restoreImages(data.images).map(im=>im&&!im.meta.factor?{...im,meta:withLocation(im.meta,placeOf(im,data.datasetId))}:currentFactor(im));state.settings=settings;state.updatedAt=data.updatedAt;
  state.active=(data.active===0||data.active===1)&&data.images[data.active]?data.active:data.images[1]?1:0;
  state.mapPeriod=String(state.active);$('#map-period').querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.mapPeriod===state.mapPeriod));
  if(typeof data.autoDetect==='boolean')$('#auto-detect').checked=data.autoDetect;
  state.projectId=data.id||crypto.randomUUID();state.datasetId=data.datasetId||null;state.title=String(data.title||'Solar study').slice(0,160);state.page=0;
  state.saveMode=shouldStoreStudy(data)?'saved':'trial';
  // Keep the sidebar picker in step with a study restored after reload or from a library card.
  const picker=$('#site-select');if([...picker.options].some(o=>o.value===state.datasetId))picker.value=state.datasetId;else picker.value='';
  state.views=[null,null];state.selected=null;state.tool='select';state.drawing=[];syncInputs();render();
}
function syncInputs() { $('#study-title').value = state.title; $('#tilt').value = state.settings.tilt; $('#module-area').value = state.settings.moduleArea; }
function download(data, name, type = 'application/json') { const url = URL.createObjectURL(new Blob([data], { type })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000); }
function displayCount(s) { return !s ? '—' : `${s.estimated && s.count != null ? '≈ ' : ''}${number(s.count)}`; }
function delta(a, b, digits = 0) { if (a == null || b == null) return 'Awaiting both results'; const v = b - a; return `${v >= 0 ? '+' : '−'}${number(Math.abs(v), digits)} since older photo`; }
function selectedIssue() {
  if (!state.images[state.active] && $('#scan-scope').value !== 'both') return null;
  if (!state.images.some(Boolean)) return null;
  return selectionIssue(planScan(state.images, state.active, $('#scan-scope').value));
}

function showScanAdvice(current, issue) {
  const attach = issue?.action === 'attach';
  const recoverable = recoveryId({ id:state.projectId, datasetId:state.datasetId, images:state.images });
  const recovered = current?.run?.recoveredPreview;
  const missing = emptyScan(current);
  const advice = $('#scan-advice');
  advice.hidden = !current || state.busy || !(issue || missing || recoverable || recovered);
  if (advice.hidden) return;
  let title, body;
  if (recoverable) {
    title = 'The saved preview scan found no regions';
    body = 'Retry to load the supplied results for the affected photos. Existing outlines and reviews stay in place.';
  } else if (missing) {
    title = 'No regions detected · check the photo';
    body = 'This scan cannot establish that the roof has no solar panels. ' + emptyReason(current.run);
  } else if (recovered) {
    title = 'Supplied results recovered';
    body = 'An earlier scan of the small preview found no regions. The outlines below come from the supplied analysis. Review them before estimating panel counts.';
  } else {
    title = 'Original needed for a new scan';
    body = issue?.message || '';
  }
  if (attach && issue.index !== state.active && recovered) body += ' The other photo needs its original for a paired scan.';
  $('#scan-advice-title').textContent = title;
  $('#scan-advice-body').textContent = body;
  advice.classList.toggle('recovered', !!recovered);
  $('#attach-scan').hidden = !attach;
  $('#retry-recovery').hidden = !recoverable;
  if (attach) $('#attach-scan').textContent = `Attach ${issue.index ? 'newer' : 'older'} original`;
}
function requestOriginal() {
  const issue = selectedIssue();
  if (issue?.action !== 'attach' || state.busy || state.loading.some(v => v !== false)) return;
  const { index } = issue;
  const image = state.images[index];
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = '.tif,.tiff,.jpg,.jpeg,.png,.webp';
  picker.onchange = () => {
    if (state.images[index] === image && picker.files[0]) loadUpload(picker.files[0], index, true);
  };
  picker.click();
}

function renderMetrics() {
  updateSaveControls();
  for(const id of ['new-study','site-select','import-project','run-detection','live-sample','restore-library','restore-backup-button']){const el=$('#'+id);if(el)el.disabled=state.initializing||state.libraryBusy||state.busy;}
  const older = summary(state.images[0], state.settings), newer = summary(state.images[1], state.settings);
  const now = state.active === 0 ? older : newer, old = state.active === 0 ? newer : older;
  const other = state.active === 0 ? 'Newer' : 'Older', current = state.images[state.active];
  const coverage = compareCoverage(state.images[0]?.meta, state.images[1]?.meta);
  const {reversed,mixedResolution}=comparisonQuality(state.images);
  const mismatch = state.images.some(emptyScan) ? 'A scan has no detections. Verify that photo before comparing results.' : comparisonWarning(state.images);
  const comparable=coverage.ok&&!reversed&&!mixedResolution&&!mismatch;
  const comparisonNote=reversed?'Photo dates appear reversed; correct their assignment.':mixedResolution?'Scan resolutions differ. Rescan at comparable detail before comparing.':mismatch||coverage.message;
  const unscaled = now && pixelAreaM2(current.meta) == null;
  const loaded = state.images.filter(Boolean).length;
  const notComparable = !loaded ? 'Add a photo to begin' : loaded===1?'Single-photo scan':coverage.ok?'Comparison needs checking':'Match coverage to compare';
  // With tilt blank, face area and area-based counts are unknown: say why instead of "awaiting".
  const tiltNeeded = state.settings.tilt === '' && older?.arrays != null && newer?.arrays != null && (older.count == null || newer.count == null);
  const change = comparable ? tiltNeeded ? 'Set a tilt to estimate counts' : delta(older?.count, newer?.count) : notComparable;
  const areaChange = comparable ? delta(older?.plan, newer?.plan) : notComparable;
  const trend = (a, b) => comparable && a != null && b != null && b < a ? ' decrease' : '';
  const factor = current?.meta.factor, place = locationById(factor?.location);
  const yText = factor ? showY(factor.y) : '—';
  const ruler = current?.meta.ruler;
  const yNote = ruler ? `${ruler.sets === 'scale' ? 'Scale set from' : 'From'} ${rulerText(ruler)}` : !factor ? 'Load a photo first' : `${place?.title || 'Other place'}${factor.source === 'yours' ? ' · your Y' : ''}`;
  const yRange = ruler?.spread ? `marking error about ±${number(Math.max(.01, ruler.spread) * 100)}%` : factor?.source === 'trained' && place?.error ? `typical error ${number(place.error * 100)}%` : '';
  $('#metrics').innerHTML = `
  <article class="metric-card"><div class="metric-top"><span>Area in the image</span>${icon('scan')}</div><div class="metric-value">${unscaled ? number(now.coverage, 2) : number(now?.measured)} <small>${unscaled ? '%' : 'm²'}</small></div><div class="metric-compare"><span>${number(now?.arrays)} regions YOLO outlined${now?.reviewed ? ` · ${number(now.reviewed)} reviewed` : ''}</span></div></article>
  <article class="metric-card"><b class="sign" aria-hidden="true">×</b><div class="metric-top"><span>Factor Y</span>${icon('pin')}</div><div class="metric-value">${yText}</div><div class="metric-compare"><span>${esc(yNote)}</span><span>${yRange}</span></div></article>
  <article class="metric-card result"><b class="sign" aria-hidden="true">=</b><div class="metric-top"><span>Real panel area</span>${icon('layers')}</div><div class="metric-value">${unscaled ? number(now.realCoverage, 2) : number(now?.plan)} <small>${unscaled ? '% of photo' : 'm²'}</small></div><div class="metric-compare">${unscaled ? '<span>Set the photo scale for m²</span>' : `<span class="metric-change${trend(older?.plan, newer?.plan)}">${esc(areaChange)}</span><span>${comparable || now?.plan == null ? `${other}: ${number(old?.plan)} m²` : `≈ ${number(now.plan / panelSize().reduce((a, b) => a * b))} panels of ${sizeText()}`}</span>`}</div></article>
  <article class="metric-card"><div class="metric-top"><span>${now?.estimated === false && now?.arrays ? 'Counted modules' : 'Estimated modules'}</span>${icon('grid')}</div><div class="metric-value">${displayCount(now)}</div><div class="metric-compare"><span class="metric-change${trend(older?.count, newer?.count)}">${esc(change)}</span><span>${other}: ${displayCount(old)}</span></div></article>`;
  const warning = !now || !current ? '' : current.run?.model && !trainedRun(current.run) ? ruler ? '' : 'These outlines come from an earlier detector. Attach the original photo and scan again.' : unscaled || ruler ? '' : datedWarning(current) || (place?.weak && factor.source === 'trained' ? `Y for ${place.title} is weak: it rests on ${number(trainedPanels(place))} panels, and most of what YOLO outlines there is air-conditioning plant, glass and road markings. Review the regions before using the total.` : factor.location === OTHER.id ? `This photo is not near a trained location, so it uses the typical Y (${showY(factor.y)}). Choose its location, or train Y from a panel you know.` : '');
  renderSizeNote(current, now, unscaled);
  $('#factor-note').hidden = !warning; $('#factor-note').textContent = warning;
  $('#workspace-status').textContent=state.busy?'DETECTION RUNNING':!now?'READY TO SCAN':!now.arrays?'NO CANDIDATES · CHECK FOR MISSED PANELS':now.reviewed===now.arrays?'ALL INCLUDED AREAS REVIEWED':'AI CANDIDATES · REVIEW REQUIRED';
  $('#sync-views').disabled = !coverage.ok;
  $('#coverage-note').textContent = state.images.filter(Boolean).length === 1 ? 'One photo loaded. Scan it directly; add another date to compare change.' : comparisonNote;
  $('#coverage-note').classList.toggle('coverage-warning', !comparable && state.images.every(Boolean));
  const active = state.images.filter(Boolean);
  $('#study-meta').textContent = active.length ? `${active.map(i => i.date || 'Undated').join(' → ')}  ·  ${active.length} photograph${active.length > 1 ? 's' : ''}` : 'Load one photograph to scan, or two to compare';
  $('#scan-target').innerHTML = state.images.some(Boolean) ? state.images.map((im,i)=>im?`<option value="${i}" ${state.active===i?'selected':''}>${i?'Newer':'Older'} · ${esc(im.name)}</option>`:'').join('') : '<option value="">Upload a photo first</option>';
  $('#scan-target').disabled = state.busy || !state.images.some(Boolean);
  $('#scan-scope').disabled = state.busy;
  const chosen = current?.meta.factor?.location || '';
  $('#location-select').innerHTML = current ? [...LOCATIONS, OTHER].map(l => `<option value="${esc(l.id)}" ${l.id === chosen ? 'selected' : ''}>${esc(l.title)}${ruler ? '' : ` · Y ${showY(factorOf(l.id).y)}`}</option>`).join('') : '<option value="">Add a photo first</option>';
  $('#location-select').disabled = $('#mark-panel').disabled = state.busy || !current;
  $('#train-factor').disabled = state.busy || !current || !!ruler;
  const issue = selectedIssue();
  const runLabel = state.busy ? 'Detecting…' : issue?.action === 'attach' ? 'Attach original to rescan'
    : $('#scan-scope').value === 'both' ? 'Detect both loaded photos' : 'Detect current photo';
  $('#run-detection').innerHTML = `${icon('scan')} ${runLabel}${state.busy ? '' : ' ' + icon('arrow')}`;
  $('#run-detection').setAttribute('aria-busy', String(state.busy));
  $('#results-for').textContent = current ? `Results for: ${current.name}` : 'No current photo selected';
  const estimate = current ? scanWorkload(current.meta,estimatedScale(current),current.name) : null;
  const previous = current?.run;
  const detectorLabel = modelLabel(previous?.model);
  const detail = previous?.workingGsdM ? ' · ' + number(previous.workingGsdM,3) + ' m/pixel' : '';
  if (!current) $('#scan-source').textContent = 'Choose a photo to scan on this device.';
  else if (current.read) $('#scan-source').textContent = 'Original attached · scans this photo locally';
  else if (suppliedPreview(current) && !emptyScan(current) && previous?.inferenceEngine) {
    $('#scan-source').textContent = `Supplied YOLO results${detail} · ${number(current.features.length)} regions before exclusions`;
  } else $('#scan-source').textContent = 'Saved preview · original photo is not attached';
  showScanAdvice(current, issue);
  $('#scan-estimate').textContent=estimate?`Estimated workload: ${number(estimate.tiles)} tiles${estimate.workingGsdM?` · ${number(estimate.workingGsdM,3)} m/pixel`:' · image scale unknown'}. Processing time depends on photo size and this device.`:'';
  if (issue?.action === 'attach') {
    const image = state.images[issue.index], scale = estimatedScale(image);
    const gsd = scanWorkload(image.meta,scale,image.name).nativeGsd;
    $('#scan-estimate').textContent = `${image.name} · ${gsd ? number(gsd * scale,3) + ' m/pixel' : 'reduced'} preview. Small arrays can disappear at this resolution.`;
  }
  const run=current?.run;
  if (emptyScan(current)) {
    $('#results-for').textContent += ' · No regions detected · panel count unknown';
  } else if (now) {
    const coverageText = unscaled ? 'Image scale unknown' : (now.coverage > 0 && now.coverage < 0.005 ? '<0.01' : number(now.coverage, 2)) + '% of image pixels included';
    const drone = current.meta.drone && (unscaled || current.meta.georefSource === 'approximate drone scale') ? droneScaleText(current.meta) : '';
    const guidance = drone ? ' · ' + drone : unscaled ? ' · Mark a known panel to measure it' : '';
    $('#results-for').textContent += ' · ' + coverageText + guidance;
  }
  if (run && detectorLabel) {
    const source = run.inferenceEngine ? 'supplied analysis' : run.source || 'saved analysis';
    $('#results-for').textContent += ` · ${detectorLabel} · ${source}${detail}`;
  }
  $('#scan-details').hidden=!run;
  $('#scan-details-content').textContent=run?`${run.model || 'Detector unknown'} · ${run.source||run.inferenceEngine||'Saved AI results'} · ${number(run.tiles)} tiles${run.engine==='webgpu'?' on the graphics card':''}${run.elapsedSeconds!=null?` · ${number(run.elapsedSeconds,2)} seconds`:''} · threshold ${run.confidenceThreshold??'—'}${run.maskEdges?` · ${run.maskEdges} mask edges`:''}${run.minRegionM2?` · regions ≥ ${run.minRegionM2} m²`:''}${run.testTimeFlips>1?` · ${run.testTimeFlips} flipped views`:''}${run.geometryFallbacks?` · ${run.geometryFallbacks} outlines needed a geometry fallback; check overlaps`:''}${run.workingGsdM?` · ${number(run.workingGsdM,3)} m/pixel`:''} · ${run.timestamp?new Date(run.timestamp).toLocaleString():'Date not recorded'}`:'';
  document.querySelectorAll('#settings-section input,#settings-section select').forEach(el=>el.disabled=state.busy);
  $('#draw-area').disabled=state.busy;
  $('#period-tabs').querySelectorAll('button').forEach(b=>b.disabled=state.busy||!state.images[Number(b.dataset.period)]);
  updateHistory();
  $('#assumptions').innerHTML = `${icon('info')}<span>${state.settings.tilt === '' ? 'Tilt unknown: estimated panel counts are unavailable.' : `Panels ≈ real area ÷ module area, with an assumed ${esc(state.settings.tilt)}° tilt and ${esc(state.settings.moduleArea)} m² per panel.`} AI outlines need review. Enter verified counts below to replace estimates.</span>`;
}
const tracing = () => state.tool === 'draw' || state.tool === 'mark';
const sizeOf = (m, before = '', after = '') => m.length ? `${before}${number(m.length, 1)} × ${number(m.width, 1)} m${after}` : '';
function rulerText(r) { return r.kind === 'panel' ? `your ${r.size.map(v => +v.toFixed(2)).join(' × ')} m panel` : `${number(r.matched)} solar-module grids`; }
// One line on how real sizes were found, what to do when they are unknown, and what the solar modules say.
function renderSizeNote(image, now, unscaled) {
  const box = $('#size-note'), marking = state.tool === 'mark', ruler = image?.meta.ruler, module = modulePixelArea(image), own = now?.measured && pixelAreaM2(image.meta);
  let text = '', action = null;
  if (marking) { text = state.markZoomed ? `Click corner ${Math.min(4, state.drawing.length + 1)} of 4 of the known panel. Scroll or use + and − to zoom; drag to move the photo.` : 'Click the panel you know. The photo zooms in so you can mark its 4 corners exactly.'; action = ['Cancel', cancelMarking]; }
  else if (image && !state.busy && pixelAreaM2(image.meta) == null) { text = `This photo has no scale, so real sizes are unknown. Mark the 4 corners of one panel you know (${sizeText()}), and every other panel is measured from it.${image.meta.drone?.oblique ? ' It also works for this angled view.' : ''}`; action = ['Mark a known panel', startMarking]; }
  else if (own && module && ruler?.kind !== 'modules' && !state.busy) {
    const area = now.measured / own * module, agree = Math.abs(area / now.plan - 1) <= .15, { matched } = image.run.modules;
    text = `Rough check from the solar modules: ${number(matched)} module grids in this photo put the outlined area at ${number(area)} m². ${agree ? `That agrees with ${number(now.plan)} m².` : ruler ? `Your panel gives ${number(now.plan)} m². Check its corners and size.` : `Y gives ${number(now.plan)} m² because it counts each known panel group as ${sizeText()}.`}`;
    if (ruler) action = [ruler.sets === 'scale' ? 'Remove this scale' : 'Use the station’s Y', removeRuler];
    if (!agree && !ruler?.straightened) action = ['Use the module size', () => { editImage('module size', image, { meta: withRuler(image.meta, { kind: 'modules', gsd: image.run.modules.gsd, matched }) }); toast('Real sizes are now a rough estimate from the solar modules in this photo.'); }];
  } else if (ruler && !state.busy) { text = ruler.straightened ? `Photo straightened from about ${number(ruler.straightened.tilt)}° off vertical, using ${rulerText(ruler)}. Sizes are right for roofs at about that panel's height.` : ruler.kind === 'panel' ? `Every panel in this photo is measured from ${rulerText(ruler)}. Roofs much higher or lower than it read too large or too small.` : `Rough sizes, from ${rulerText(ruler)}. Areas can read up to about 50% too large where panels are tilted, so mark a panel you know to be sure.`; action = [ruler.sets === 'scale' ? 'Remove this scale' : 'Use the station’s Y', removeRuler]; }
  box.hidden = !text; if (!text) return;
  $('#size-text').textContent = text; $('#size-action').hidden = !action;
  if (action) { $('#size-action').textContent = action[0]; $('#size-action').onclick = action[1]; }
}
function drawDraft() {
  if (!tracing()) return;
  const points = state.drawing, shape = state.tool === 'mark' && points.length === 4 ? [...points, points[0]] : points;
  $(`[data-draft="${state.active}"]`)?.setAttribute('points', shape.map(p => p.join(',')).join(' '));
  $(`[data-marks="${state.active}"]`)?.setAttribute('d', points.map(p => `M${p.join(',')}h.001`).join(''));
}
function cancelMarking() { state.tool = 'select'; state.drawing = []; render(); }
function startMarking() {
  const im = state.images[state.active]; if (!im || state.busy) return;
  if (im.meta.ruler?.straightened && !removeRuler()) return;
  state.tool = 'mark'; state.drawing = []; state.markError = 0; state.markZoomed = viewBox(state.active)[2] < im.meta.width / 3; render(); $('#images-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
// The first click picks the panel and zooms to it; the next four are its corners.
function markCorner(index, svg, p, e) {
  const im = state.images[index], { width, height } = im.meta, slack = .02 * Math.max(width, height);
  if (e.detail > 1 || p[0] < -slack || p[1] < -slack || p[0] > width + slack || p[1] > height + slack) return;
  if (!state.markZoomed) {
    // Room for a whole roof around the nearest outline: one roof is often outlined as two halves.
    const near = im.features.filter(f => !f.excluded).map(({ rings: [ring] }) => { const [x, y] = [0, 1].map(k => ring.map(q => q[k])), x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y); return { size: Math.max(x1 - x0, y1 - y0), away: Math.hypot(Math.max(x0 - p[0], 0, p[0] - x1), Math.max(y0 - p[1], 0, p[1] - y1)) }; }).sort((a, b) => a.away - b.away)[0];
    const w = Math.min(width, Math.max(width / 40, near && near.away < near.size ? near.size * 4.5 : width / 4)), h = w * height / width;
    state.markZoomed = true; state.views[index] = [p[0] - w / 2, p[1] - h / 2, w, h]; refreshView(index);
    return renderMetrics();
  }
  state.markError = Math.max(state.markError, .75 / svg.getScreenCTM().a);
  state.drawing.push([Math.max(0, Math.min(width, p[0])), Math.max(0, Math.min(height, p[1]))]);
  drawDraft(); renderMetrics(); if (state.drawing.length === 4) openRuler();
}
// Back to the photo as it was before the ruler. A reopened straightened photo needs its original file.
function removeRuler() {
  const im = state.images[state.active]; if (!im?.meta.ruler || state.busy) return false;
  if (im.meta.ruler.straightened && !im.base) { toast(`Upload the original ${im.name} again to change its known panel.`); return false; }
  if (im.meta.ruler.straightened) { state.views[state.active] = null; state.selected = null; editImage('remove known panel', im, { ...im.base, base: undefined }); }
  else editImage('remove known panel', im, { meta: withoutRuler(im.meta) });
  return true;
}
let rulerOutline = null;
function openRuler(feature = null) {
  const im = state.images[state.active]; if (!im || state.busy) return;
  rulerOutline = feature; const done = im.meta.ruler?.straightened, size = im.meta.ruler?.size || [...panelSize()].sort((a, b) => b - a);
  if (done && !feature && state.drawing.length !== 4) { toast(`This photo was straightened from ${rulerText(im.meta.ruler)}. Choose Mark a known panel to start again.`); return; }
  $('#ruler-kind').innerHTML = PRESETS.map(p => `<option value="${p.id}">${esc(p.title)}${p.size ? ` · ${p.size.join(' × ')} m` : p.id === 'panel' ? ` · ${sizeText()}` : ''}</option>`).join('');
  $('#ruler-kind').value = 'panel'; [$('#ruler-length').value, $('#ruler-width').value] = size;
  $('#ruler-view').value = feature ? 'down' : 'auto'; $('#ruler-view').disabled = !!feature; $('#ruler-lens').value = im.meta.lens35 ? +im.meta.lens35.toFixed(1) : ''; $('#ruler-swap').checked = false;
  $('#ruler-what').textContent = feature ? `Outline ${feature.id} is the known panel.` : 'The 4 corners you marked are the known panel.';
  showRuler(); $('#ruler-dialog').showModal();
}
function rulerPlan() {
  const im = state.images[state.active], size = checkSize([$('#ruler-length').value, $('#ruler-width').value]).sort((a, b) => b - a);
  if (rulerOutline) return { view: 'down', size, gsd: Math.sqrt(size[0] * size[1] / polygonArea(rulerOutline.rings)) };
  return rulerFrom(im.meta, state.drawing, size, { view: $('#ruler-view').value, lens35: Number($('#ruler-lens').value) || null, swap: $('#ruler-swap').checked, markError: Math.max(MARK_ERROR_PX, state.markError || 0) });
}
function showRuler() {
  const im = state.images[state.active]; let plan = null, text, warning = '';
  try {
    plan = rulerPlan(); const real = plan.size[0] * plan.size[1];
    if (plan.view === 'angle') {
      text = `Taken about ${number(plan.tilt)}° off vertical. The app straightens the photo into a top-down view, then finds and measures every panel. Lens ${number(plan.lens)} mm${plan.lensAssumed ? ' (assumed: this photo does not record it)' : ''}.`;
      warning = !im.read ? `Upload the original ${im.name} again first. A saved preview cannot be straightened.` : plan.error > Math.max(4, .03 * Math.sqrt(plan.size[0] * plan.size[1]) / plan.gsd) ? 'These corners do not fit that size seen from one camera. Check the size, the corners or the lens.' : plan.tilt > 65 ? 'This view is very flat. Only roofs close to the panel will be reliable.' : '';
      if (!im.read) plan = null;
    } else {
      const meta = withRuler(im.meta, { kind: 'panel', gsd: plan.gsd, size: plan.size }), s = summary(im, state.settings);
      text = meta.ruler.sets === 'scale' ? `Straight-down photo: ${number(plan.gsd, 4)} m per pixel, so it covers about ${number(plan.gsd ** 2 * im.meta.width * im.meta.height)} m².` : `The photo's own scale makes this panel ${number(real / meta.factor.y, 1)} m². It is really ${number(real, 1)} m², so Y = ${showY(meta.factor.y)}.${s?.measured ? ` Real panel area in this photo: ${number(s.measured)} × ${showY(meta.factor.y)} = ${number(s.measured * meta.factor.y)} m².` : ''}`;
      checkY(meta.factor.y);
      if (plan.residual > .08) warning = `The corners are not in the shape of ${plan.size.join(' × ')} m. Check the size, or choose “At an angle” if the photo is tilted.`;
    }
    if (plan?.spread > .05 && !warning) warning = `This panel is small in the photo, so marking it could be about ${number(plan.spread * 100)}% off in area. Zoom in, or use a larger one.`;
  } catch (e) { text = e.message; plan = null; }
  $('#ruler-result').textContent = text; $('#ruler-warning').textContent = warning; $('#ruler-warning').hidden = !warning;
  $('#ruler-angle').hidden = !(plan?.view === 'angle' || $('#ruler-view').value === 'angle'); $('#ruler-lens').placeholder = `${DEFAULT_LENS} if unknown`;
  $('#ruler-apply').disabled = !plan; $('#ruler-again').hidden = !!rulerOutline; return plan;
}
for (const id of ['ruler-length', 'ruler-width', 'ruler-lens']) $('#' + id).oninput = () => { if (id !== 'ruler-lens') $('#ruler-kind').value = 'other'; showRuler(); };
for (const id of ['ruler-view', 'ruler-swap']) $('#' + id).onchange = showRuler;
$('#ruler-kind').onchange = e => { const size = e.target.value === 'panel' ? [...panelSize()].sort((a, b) => b - a) : PRESETS.find(p => p.id === e.target.value).size; if (size) [$('#ruler-length').value, $('#ruler-width').value] = size; showRuler(); };
$('#ruler-again').onclick = () => { $('#ruler-dialog').close(); startMarking(); };
$('#ruler-dialog').addEventListener('close', () => { if (state.tool === 'mark' && state.drawing.length === 4) cancelMarking(); });
$('#mark-panel').onclick = () => state.tool === 'mark' ? cancelMarking() : startMarking();
$('#ruler-apply').onclick = async () => {
  const index = state.active, im = state.images[index], plan = showRuler(); if (!plan || state.busy) return;
  const details = { kind: 'panel', gsd: plan.gsd, size: plan.size, ...(plan.corners && { corners: plan.corners }), ...(plan.spread && { spread: plan.spread }) };
  state.tool = 'select'; state.drawing = []; $('#ruler-dialog').close();
  if (plan.view === 'down') {
    const meta = withRuler(im.meta, details); editImage('known panel', im, { meta });
    if (meta.ruler.sets === 'scale' && im.read) return runDetection({ index, scope: 'current' });
    return toast(`Every panel in this photo is now measured from ${rulerText(meta.ruler)}.`);
  }
  const epoch = workspaceEpoch; state.busy = true; render(); $('#progress').hidden = false; $('#cancel').hidden = true; $('#progress-text').textContent = `Straightening ${im.name}…`;
  try {
    const changes = await straightenImage(im, plan, p => { $('#progress-value').value = p; $('#progress-percent').textContent = `${Math.round(p * 100)}%`; });
    state.busy = false; if (epoch !== workspaceEpoch || state.images[index] !== im) return;
    state.views[index] = null; state.selected = null; editImage('straighten photo', im, changes);
  } catch (e) { state.busy = false; render(); return error(`Could not straighten the photo: ${e.message}`); }
  finally { $('#progress').hidden = true; $('#cancel').hidden = false; }
  await runDetection({ index, scope: 'current' });
};
const paths=new WeakMap();
function drawPath(rings) {let value=paths.get(rings);if(value===undefined){value=rings.map(r=>`M${r.map(p=>p.map(n=>Number(n.toFixed(2))).join(',')).join('L')}Z`).join('');paths.set(rings,value);}return value;}
function viewBox(index) { const im = state.images[index]; return state.views[index] || [0, 0, im.meta.width, im.meta.height]; }
function renderImages() {
  $('#image-panels').innerHTML = state.images.map((im, index) => {
    const date = im?.date || '';
    return `<article class="image-card ${state.active===index?'scan-selected':''}" data-drop="${index}"><div class="image-heading"><span class="period-badge ${index ? 'newer' : ''}">${im && state.images.filter(Boolean).length===1 ? 'CURRENT' : index ? 'NEWER' : 'OLDER'}</span><input aria-label="${index ? 'Newer' : 'Older'} photo date" class="date-input" data-date="${index}" value="${esc(date)}" placeholder="Photo date / year" /><label class="replace-button" title="${im ? 'Replace photograph' : 'Upload photograph'}">${icon('upload')} ${im ? 'Replace' : 'Upload'}<input type="file" data-upload="${index}" accept=".tif,.tiff,.jpg,.jpeg,.png,.webp" hidden ${state.busy ? 'disabled' : ''} /></label>${im ? `<button class="remove-image" data-remove="${index}" aria-label="Remove ${index ? 'newer' : 'older'} photograph">${icon('close')}</button>` : ''}</div>
    <div class="image-stage ${tracing() && state.active === index ? 'drawing' : ''}" data-stage="${index}">${im ? `<svg data-svg="${index}" viewBox="${viewBox(index).join(' ')}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${index ? 'Newer' : 'Older'} aerial photograph with solar area outlines"><image href="${esc(im.preview)}" width="${im.meta.width}" height="${im.meta.height}"/><g data-detail="${index}"></g><g class="outlines" style="display:${state.overlay ? 'block' : 'none'}">${im.features.map(f => `<path data-feature="${esc(f.id)}" data-image="${index}" d="${drawPath(f.rings)}" class="solar-outline ${f.excluded ? 'excluded' : ''} ${f.reviewed ? 'reviewed' : ''} ${state.selected === f.id && state.active === index ? 'selected' : ''}" vector-effect="non-scaling-stroke"><title>${esc(f.id)}${f.excluded ? ' · excluded' : ''}</title></path>`).join('')}</g>${im.meta.ruler?.corners && !im.meta.ruler.straightened ? `<polygon class="ruler-outline" points="${im.meta.ruler.corners.map(p => p.join(',')).join(' ')}" vector-effect="non-scaling-stroke"><title>Known panel, ${esc(rulerText(im.meta.ruler))}</title></polygon>` : ''}<polyline data-draft="${index}" fill="#e5b76533" stroke="#f2c67b" stroke-width="2" vector-effect="non-scaling-stroke" /><path data-marks="${index}" class="mark-points" vector-effect="non-scaling-stroke" /></svg><span class="image-filename">${esc(im.name)}</span><div class="zoom-tools"><button data-zoom="${index},.65" aria-label="Zoom in ${index ? 'newer' : 'older'} photo">+</button><button data-zoom="${index},1.5" aria-label="Zoom out ${index ? 'newer' : 'older'} photo">−</button></div>` : `<label class="upload-zone">${icon('upload')}<strong>Add ${index ? 'newer' : 'older'} photograph</strong><span>GeoTIFF, JPG, PNG or WebP</span><small>Full-resolution files stay on your device</small><input type="file" data-upload="${index}" accept=".tif,.tiff,.jpg,.jpeg,.png,.webp" hidden /></label>`}</div>
    ${state.loading[index] !== false ? `<div class="image-loading"><span class="spinner"></span><span data-loading="${index}">Reading photo · ${Math.round(state.loading[index]*100)}%</span></div>` : ''}<div class="image-footer">${im ? `<button class="scan-photo" data-select-photo="${index}" aria-pressed="${state.active===index}">${state.active===index?'Current scan photo':'Select for scan'}</button>` : ''}<span>${im ? `${number(im.meta.width)} × ${number(im.meta.height)} px` : 'GeoTIFF preserves scale & coordinates'}</span>${im ? `<button class="geo-status ${im.meta.affine && im.meta.crs ? 'valid' : 'missing'}" data-georef="${index}">${icon('pin')}${im.meta.ruler?.sets === 'scale' ? esc(im.meta.ruler.straightened ? 'Straightened · from your panel' : im.meta.ruler.kind === 'panel' ? 'Scale from your panel' : 'Scale from solar modules') : im.meta.affine && im.meta.crs ? esc(im.meta.georefSource || im.meta.crs) : im.meta.georefSource === 'approximate drone scale' ? 'Approx. drone scale · adjust' : pixelAreaM2(im.meta) ? 'Scale set · add location' : im.meta.drone ? 'Set drone take-off height' : 'Set scale & location'}</button>` : '<span>Local processing</span>'}</div></article>`;
  }).join('');
  bindImages(); drawDraft();
}
function selectedFeature() { return state.images[state.active]?.features.find(f => f.id === state.selected); }
function renderInventory() {
  const image = state.images[state.active];
  $('#period-tabs').querySelectorAll('button').forEach(b => b.classList.toggle('active', Number(b.dataset.period) === state.active));
  const features = image?.features || [];
  const small = f => { const plan = measure(f, image, state.settings).measured; return plan != null && plan < MIN_REGION_M2; };
  let filtered = features.filter(f => state.filter === 'all' ? !f.excluded : state.filter === 'excluded' ? f.excluded : state.filter === 'small' ? !f.excluded && small(f) : !f.excluded && (state.filter === 'reviewed' ? f.reviewed : !f.reviewed));
  filtered = filtered.filter(f => !state.areaSearch || f.id.toLowerCase().includes(state.areaSearch.toLowerCase()));
  if (state.areaSort === 'area') {
    const areas = new Map(filtered.map(f => [f, polygonArea(f.rings)]));
    filtered.sort((a, b) => areas.get(b) - areas.get(a));
  }
  state.page = Math.max(0, Math.min(state.page, Math.ceil(filtered.length / 50)-1));
  $('#inventory-count').textContent = image?.analyzed ? `${filtered.length} areas · ${features.filter(f => f.reviewed && !f.excluded).length} reviewed` : 'Detection not run';
  $('#draw-area').classList.toggle('active', state.tool === 'draw');
  if (!filtered.length) { $('#inventory').innerHTML = `<div class="empty-inventory">${icon('scan')}<h3>${image?.analyzed ? state.filter === 'small' ? 'No regions under 1 m²' : 'No areas in this view' : 'Your findings will appear here'}</h3><p>${image?.analyzed ? state.filter === 'small' ? (pixelAreaM2(image.meta) == null ? 'Set the photo scale to find regions by area.' : 'Every included region is at least 1 m².') : 'Check for missed panels and draw any visible solar areas manually.' : 'Upload a current photo and run detection, or explore a supplied study.'}</p></div>`;updateBulkControls(); return; }
  $('#inventory').innerHTML = `<div class="table-scroll"><table><thead><tr><th class="selection-cell"><input type="checkbox" id="select-page" aria-label="Select all areas on this page" ${state.busy?'disabled':''} /></th><th>Solar area</th><th>Panels</th><th>Area in image</th><th>Real area (× Y)<br>length × width</th><th>Location</th><th>Status</th><th></th></tr></thead><tbody>${filtered.slice(state.page*50, (state.page+1)*50).map(f => {
    const m = measure(f, image, state.settings);
    return `<tr data-row="${esc(f.id)}" class="${f.excluded ? 'row-excluded' : ''} ${state.areaSelection.has(f.id)?'row-selected':''}"><td class="selection-cell"><input type="checkbox" data-select-area="${esc(f.id)}" aria-label="Select area ${esc(f.id)}" ${state.areaSelection.has(f.id)?'checked':''} ${state.busy?'disabled':''} /></td><td><span class="area-dot"></span><strong>${esc(f.id)}</strong><small class="${m.measured != null && m.measured < MIN_REGION_M2 && !f.method?.startsWith('Manual') ? 'small-region' : ''}">${f.method?.startsWith('Manual') ? 'Manually traced' : m.measured != null && m.measured < MIN_REGION_M2 ? 'Under 1 m² · likely noise' : 'Solar region'}</small></td><td>${m.estimated && m.count != null ? '≈ ' : ''}${number(m.count)}</td><td>${number(m.measured, 1)} <small>m²</small></td><td>${number(m.plan, 1)} <small>m²</small>${sizeOf(m, '<small class="real-size">', '</small>')}</td><td class="location-cell">${m.position ? `${m.position[1].toFixed(5)}° N<br>${m.position[0].toFixed(5)}° E` : 'Unlocated'}</td><td><span class="status-pill ${f.excluded ? 'excluded' : f.reviewed ? 'reviewed' : ''}">${f.excluded ? 'Excluded' : f.reviewed ? 'Reviewed' : 'Needs review'}</span></td><td><button class="review-button" data-review="${esc(f.id)}">Review ${icon('arrow')}</button></td></tr>`;
  }).join('')}</tbody></table></div><div class="pagination"><span>${state.page*50+1}–${Math.min((state.page+1)*50,filtered.length)} of ${filtered.length}</span><button class="button small" id="previous-page" ${state.page===0?'disabled':''}>Previous</button><button class="button small" id="next-page" ${(state.page+1)*50>=filtered.length?'disabled':''}>Next</button></div>`;
  $('#previous-page').onclick=()=>{state.page--;renderInventory();}; $('#next-page').onclick=()=>{state.page++;renderInventory();};
  document.querySelectorAll('[data-review]').forEach(b => b.onclick = () => review(b.dataset.review));
  $('#select-page').onchange=e=>{if(state.busy)return;for(const f of filtered.slice(state.page*50,(state.page+1)*50))e.target.checked?state.areaSelection.add(f.id):state.areaSelection.delete(f.id);renderInventory();};
  document.querySelectorAll('[data-select-area]').forEach(box=>box.onchange=()=>{if(state.busy)return;box.checked?state.areaSelection.add(box.dataset.selectArea):state.areaSelection.delete(box.dataset.selectArea);box.closest('tr').classList.toggle('row-selected',box.checked);updateBulkControls();});
  updateBulkControls();

}
function updateBulkControls(){
  const size=state.areaSelection.size;$('#bulk-count').textContent=size?`${size} selected in this photo`:'Select areas to review them together';
  $('#apply-bulk').disabled=state.busy||!size;$('#clear-selection').disabled=state.busy||!size;$('#bulk-action').disabled=state.busy;
  const boxes=[...document.querySelectorAll('[data-select-area]')],chosen=boxes.filter(b=>b.checked).length,all=$('#select-page');
  if(all){all.checked=!!boxes.length&&chosen===boxes.length;all.indeterminate=chosen>0&&chosen<boxes.length;}
}
let solarPanel;
async function showSolar() {
  try {
    if (!solarPanel) {
      const { mountSolar } = await import('./solar.js');
      solarPanel ??= mountSolar($('#solar-page'), download, (tab, index) => {
        setTab(tab);
        if (state.active !== index) selectPhoto(index);
      });
    }
    if (state.tab === 'solar') solarPanel(state);
  } catch (e) {
    $('#solar-page').textContent = 'Could not open solar records. Reopen HK solar to retry.';
    solarPanel = null;
    error(e.message);
  }
}
function render() { if (state.tab === 'solar') showSolar(); renderMetrics(); renderImages(); renderInventory(); if (state.tab === 'map') renderMap(state.mapPeriod).catch(e=>error(e.message)); }
function setTab(tab) {
  const titles = { overview: ['Comparison','A clearer view of change.','Scan your current photograph or compare two dates of the same place.'], studies:['Data library','Your whole study, connected.','All supplied photographs and your own comparisons, in one searchable place.'], map:['Panel locations','See the bigger picture.','Explore mapped outlines and their measurements across Hong Kong.'], batch:['Batch scan','Scan a whole flight.','Check every photo from a drone flight or survey, then open the ones that matter.'], factors:['Location factors','One factor Y for each place.','YOLO finds the panel area in a photo. Y, trained at each station, turns it into real panel area.'], solar:['HK solar','Solar energy in Hong Kong','Explore solar radiation, estimate energy from one photo and check the local weather.'], method:['How it works','From photo to finding.','Understand the workflow and the assumptions behind every result.'] };
  const title=titles[tab]; $('#page-label').textContent=title[0]; $('#page-title').textContent=title[1]; $('#page-description').textContent=title[2]; $('.heading-actions').hidden=tab!=='overview';
  state.tab = tab;
  $('#export-open').hidden = ['factors','solar','batch'].includes(tab);
  if (tab === 'solar') showSolar();
  if (tab === 'factors') loadFactors();
  if (tab === 'batch') loadBatch();
  const hash = ['factors','solar','batch'].includes(tab) ? '#' + tab : '';
  if (linkedTab() || hash) window.history.replaceState(null, '', window.location.pathname + window.location.search + hash);
  if (tab !== 'overview') $('#toast').hidden = true;
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === tab)); for (const name of Object.keys(titles)) $(`#${name}-page`).hidden = name !== tab; if (tab === 'map') setTimeout(()=>renderMap(state.mapPeriod).catch(e=>error(e.message)), 0); if (tab === 'studies') renderStudies(); }
function svgPoint(svg, event) { const p = svg.createSVGPoint(); p.x = event.clientX; p.y = event.clientY; const q = p.matrixTransform(svg.getScreenCTM().inverse()); return [q.x, q.y]; }
function refreshView(index) {
  if (state.sync && compareCoverage(state.images[0]?.meta,state.images[1]?.meta).ok) { const other=1-index, m=state.images[index].meta, o=state.images[other].meta; const v=viewBox(index); state.views[other]=[v[0]/m.width*o.width,v[1]/m.height*o.height,v[2]/m.width*o.width,v[3]/m.height*o.height]; const otherSvg=$(`[data-svg="${other}"]`); if(otherSvg)otherSvg.setAttribute('viewBox',state.views[other].join(' ')); updateDetail(other); }
 const svg = $(`[data-svg="${index}"]`); if (svg) svg.setAttribute('viewBox', viewBox(index).join(' ')); updateDetail(index); }
function zoom(index, factor, anchor) {
  const im = state.images[index]; if (!im) return;
  const [x, y, w, h] = viewBox(index), newW = Math.min(im.meta.width * 1.2, Math.max(im.meta.width / 80, w * factor)), newH = newW * im.meta.height / im.meta.width;
  const p = anchor || [x + w / 2, y + h / 2];
  state.views[index] = [Math.max(-im.meta.width * .1, Math.min(im.meta.width - newW * .8, p[0] - (p[0] - x) / w * newW)), Math.max(-im.meta.height * .1, Math.min(im.meta.height - newH * .8, p[1] - (p[1] - y) / h * newH)), newW, newH]; refreshView(index);
}
let detailTimers = [null,null], detailVersion = [0, 0];
function updateDetail(index) {
  clearTimeout(detailTimers[index]); const im = state.images[index]; if (!im?.read || !im.meta.original) return;
  const version = ++detailVersion[index];
  detailTimers[index] = setTimeout(async () => {
    if(state.images[index]!==im)return;
    const [x, y, w, h] = viewBox(index); if (w > im.meta.width * .7) return;
    const box = [Math.max(0, Math.floor(x)), Math.max(0, Math.floor(y)), Math.min(im.meta.width, Math.ceil(x + w)), Math.min(im.meta.height, Math.ceil(y + h))];
    if (box[2] <= box[0] || box[3] <= box[1]) return;
    try {
      const {width:pw,height:ph}=previewDimensions(box[2]-box[0],box[3]-box[1]);
      const c = await im.read(box, pw, ph);
      if (version !== detailVersion[index] || state.images[index] !== im) return;
      const g = $(`[data-detail="${index}"]`); if (g) g.innerHTML = `<image href="${c.toDataURL('image/jpeg', .92)}" x="${box[0]}" y="${box[1]}" width="${box[2] - box[0]}" height="${box[3] - box[1]}"/>`;
      if ($('#review-dialog').open && state.active===index && $('#review-native') && g) $('#review-native').innerHTML=g.innerHTML;
    } catch { /* The navigation preview remains available if a detail decode fails. */ }
  }, 220);
}
function detachOriginal() {
  if (!isOriginalStudy({ id: state.projectId, datasetId: state.datasetId })) return;
  state.projectId = crypto.randomUUID();
  state.datasetId = null;
  state.saveMode = 'trial';
  state.title = 'New photo study';
  $('#site-select').value = '';
  syncInputs();
}
const uploadVersions = [0,0];
async function loadUpload(file,index,reattachOnly=false) {
  if (!file || state.busy || state.initializing || state.libraryBusy) return;
  if(state.sampleLoading)return toast('Wait for the sample photos to load.');
  let loadedImage=null;workspaceEpoch++;studyVersion++; const token=++uploadVersions[index]; state.loading[index]=0; error('');renderImages();
  try {
    const im=await openImage(file,{onProgress:p=>{if(token===uploadVersions[index]){state.loading[index]=p;const label=$(`[data-loading="${index}"]`);if(label)label.textContent=`Reading photo · ${Math.round(p*100)}%`;}}});
    if(token!==uploadVersions[index]){releaseImage(im);return;}
    const existing=state.images[index];
    const reattach=isOriginalReattachment(existing,im);
    if (reattachOnly && !reattach) {
      releaseImage(im);
      throw new Error(`This button only takes the matching original, ${existing?.name}. To scan a different photo, use New study or Upload on the photo card.`);
    }
    if (!reattach) detachOriginal();
    if(reattach){im.features=existing.features;im.analyzed=existing.analyzed;im.run=existing.run;im.date=existing.date;if(existing.meta.ruler?.straightened){const r=existing.meta.ruler,t=r.straightened;Object.assign(im,await straightenImage(im,rulerFrom({...im.meta,drone:undefined},r.corners,r.size,{view:'angle',lens35:t.lens,swap:t.swap})),{features:existing.features,analyzed:existing.analyzed,run:existing.run});}im.meta=im.meta.width===existing.meta.width&&im.meta.height===existing.meta.height?{...existing.meta,original:true}:im.meta;if(token!==uploadVersions[index]){releaseImage(im);return;}}
    releaseImage(existing);history.clear();state.tool='select';state.drawing=[];state.areaSelection.clear();loadedImage=reattach?null:im;state.images[index]=im;state.views[index]=null;state.active=index;state.mapPeriod=String(index);state.selected=null;state.page=0;
    const at=locationById(im.meta.factor.location);toast(reattach?'Original reattached. Reviews are preserved; use Detect current photo to rescan.':pixelAreaM2(im.meta)==null?'Photo ready. It has no scale, so mark one panel you know to measure it.':at.id===OTHER.id?'Photo ready. Choose its location to use the right factor Y.':`Photo ready. Location: ${at.title}, Y ${showY(im.meta.factor.y)}.`);
  } catch(e){if(token===uploadVersions[index])error(`Could not read the photograph: ${e.message}`);}
  finally{if(token===uploadVersions[index]){state.loading[index]=false;render();save();if(loadedImage && loadedImage===state.images[index] && $('#auto-detect').checked){autoScans.set(index,state.images[index]);drainAutoScans();}}}
}
function bindImages() {
  document.querySelectorAll('[data-select-photo]').forEach(b=>b.onclick=()=>selectPhoto(Number(b.dataset.selectPhoto)));
  document.querySelectorAll('[data-upload]').forEach(input=>input.onchange=()=>loadUpload(input.files[0],Number(input.dataset.upload)));
  document.querySelectorAll('[data-drop]').forEach(card=>{
    card.ondragover=e=>{e.preventDefault();if(!state.busy)card.classList.add('drag-over');};card.ondragleave=()=>card.classList.remove('drag-over');
    card.ondrop=e=>{e.preventDefault();card.classList.remove('drag-over');loadUpload(e.dataTransfer.files[0],Number(card.dataset.drop));};
  });
  document.querySelectorAll('[data-remove]').forEach(button=>button.onclick=()=>{if(state.busy)return;const i=Number(button.dataset.remove);workspaceEpoch++;detachOriginal();resetReviewFilters();releaseImage(state.images[i]);history.clear();uploadVersions[i]++;state.loading[i]=false;state.images[i]=null;state.views[i]=null;if(state.active===i&&state.images[1-i])state.active=1-i;state.tool='select';state.drawing=[];state.selected=null;state.mapPeriod=String(state.active);render();save();});
  document.querySelectorAll('[data-date]').forEach(input => input.onchange = () => { const im = state.images[Number(input.dataset.date)]; if (im) { im.date = input.value.slice(0, 80); renderMetrics(); save(); } });
  document.querySelectorAll('[data-georef]').forEach(button => button.onclick = () => openGeoref(Number(button.dataset.georef)));
  document.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => { const [i, factor] = b.dataset.zoom.split(','); zoom(Number(i), Number(factor)); });
  document.querySelectorAll('[data-feature]').forEach(path => path.addEventListener('click', e => { if (tracing()||state.busy) return; e.stopPropagation(); if (path.closest('svg').dataset.moved === 'true') return; if(state.active!==Number(path.dataset.image))state.areaSelection.clear();state.active = Number(path.dataset.image); review(path.dataset.feature); }));
  document.querySelectorAll('[data-svg]').forEach(svg => {
    const index = Number(svg.dataset.svg); let drag = null, moved = false;
    svg.addEventListener('wheel', e => { e.preventDefault(); zoom(index, e.deltaY > 0 ? 1.15 : .85, svgPoint(svg, e)); }, { passive: false });
    svg.addEventListener('pointerdown', e => { if (state.tool === 'draw') return; svg.dataset.moved='false'; drag = { x: e.clientX, y: e.clientY, view: [...viewBox(index)] }; moved = false; });
    svg.addEventListener('pointermove', e => { if (!drag) return; const r = svg.getBoundingClientRect(); const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) { moved = true; svg.setPointerCapture(e.pointerId); } const units = Math.max(drag.view[2] / r.width, drag.view[3] / r.height); state.views[index] = [drag.view[0] - dx * units, drag.view[1] - dy * units, drag.view[2], drag.view[3]]; svg.setAttribute('viewBox', viewBox(index).join(' ')); });
    svg.addEventListener('pointercancel', () => { drag = null; });
    svg.addEventListener('pointerup', () => { drag = null; svg.dataset.moved=String(moved); if (moved) refreshView(index); });
    svg.addEventListener('click', e => { if (!tracing() || state.active !== index || (state.tool === 'mark' && svg.dataset.moved === 'true')) return; const p = svgPoint(svg, e), im = state.images[index]; if (state.tool === 'mark') return markCorner(index, svg, p, e); if (p[0] < 0 || p[1] < 0 || p[0] > im.meta.width || p[1] > im.meta.height) return; if (e.detail > 1) return; state.drawing.push(p); drawDraft(); });
    svg.addEventListener('dblclick', e => { if (state.tool === 'draw') { e.preventDefault(); finishDrawing(); } });
  });
}
function focusFeature(index, feature) {
  const im = state.images[index], points = feature.rings[0];
  let minx = Math.min(...points.map(p => p[0])), maxx = Math.max(...points.map(p => p[0])), miny = Math.min(...points.map(p => p[1])), maxy = Math.max(...points.map(p => p[1]));
  const w = Math.min(im.meta.width, Math.max(maxx - minx, (maxy - miny) * im.meta.width / im.meta.height, im.meta.width / 60) * 2);
  const h = w * im.meta.height / im.meta.width;
  state.views[index] = [(minx + maxx - w) / 2, (miny + maxy - h) / 2, w, h];
}
function review(id) {
  if(state.busy)return;
  state.selected = id; const f = selectedFeature(); if (!f) return;
  focusFeature(state.active, f);renderMetrics(); renderImages();
  const m = measure(f, state.images[state.active], state.settings);
  $('#review-title').textContent = `${f.id} · ${state.active ? 'Newer' : 'Older'} photograph`;
  const v=viewBox(state.active), im=state.images[state.active];
  $('#review-detail').innerHTML = `<div class="review-preview"><svg viewBox="${v.join(' ')}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Selected solar area close-up"><image href="${esc(im.preview)}" width="${im.meta.width}" height="${im.meta.height}"/><g id="review-native"></g><path d="${drawPath(f.rings)}" fill="#d8c06b33" stroke="#eed879" stroke-width="2" vector-effect="non-scaling-stroke" fill-rule="evenodd"/></svg></div><div class="review-metrics"><div><small>Area in image</small><strong>${number(m.measured, 1)} m²</strong></div><div><small>Real area · × Y</small><strong>${number(m.plan, 1)} m²</strong></div><div><small>Real length × width</small><strong>${sizeOf(m) || '—'}</strong></div><div><small>${m.estimated ? 'Estimated panels' : 'Manual count'}</small><strong>${m.estimated && m.count != null ? '≈ ' : ''}${number(m.count)}</strong></div></div><p class="small-note">${m.position ? `${m.position[1].toFixed(6)}° N, ${m.position[0].toFixed(6)}° E` : 'Coordinates unavailable. Set image georeferencing to locate this area.'}</p>`;
  $('#known-size').hidden = f.excluded || !!im.meta.ruler?.straightened; $('#known-size').onclick = () => { $('#review-dialog').close(); openRuler(f); };
  $('#area-tilt').value=f.tilt??'';$('#area-module').value=f.moduleArea??'';$('#area-note').value=f.note||'';
  $('#verified-count').value = f.count ?? ''; $('#exclude-area').textContent = f.excluded ? 'Restore detection' : 'Exclude detection';
  if (!$('#review-dialog').open) $('#review-dialog').showModal(); updateDetail(state.active);
}
function finishDrawing() {
  if(state.busy)return;
  if (state.drawing.length < 3) return toast('Mark at least three corners.');
  const im = state.images[state.active];
  const ring = [[...state.drawing, state.drawing[0]]];
  if (polygonArea(ring) < 1) return toast('Draw a non-zero area with corners in order.');
  let additions;
  try { additions = clipping.difference(ring, ...im.features.filter(f => !f.excluded).map(f => f.rings)); }
  catch { return toast('The outline is invalid. Press Escape and draw its corners in order.'); }
  if (!additions.length) return toast('That area is already covered. Exclude an existing outline before tracing its replacement.');
  let firstId;const additionsForHistory=[];
  additions.forEach((rings, i) => {
    const id = `M${Date.now().toString(36).slice(-6).toUpperCase()}${i || ''}`; firstId ||= id;
    additionsForHistory.push({ id, rings, count: null, reviewed: true, excluded: false, score: null, method: 'Manual outline, overlap removed' });
  });
  state.tool='select';state.drawing=[];editImage('draw area',im,{features:[...im.features,...additionsForHistory],analyzed:true});review(firstId);
}
let geoIndex = 0;
function openGeoref(index) {
  if (state.busy) return;
  if (state.images[index].meta.ruler?.straightened) { selectPhoto(index); return openRuler(); }
  geoIndex = index; const m = state.images[index].meta, a = m.affine;
  const anchor=location(m,[0,0]);
  $('#geo-crs').querySelector('[value="drone"]').hidden = !m.drone;
  $('#geo-crs').value = ['EPSG:2326','EPSG:3857'].includes(m.crs) ? m.crs : anchor ? 'WGS84' : m.drone && (m.georefSource === 'approximate drone scale' || !pixelAreaM2(m)) ? 'drone' : 'scale';
  if (m.drone) fillDroneFields(index); syncGeoFields(); $('#geo-east').value = a?.[2] ?? ''; $('#geo-north').value = a?.[5] ?? ''; $('#geo-lat').value=anchor?.[1]??'';$('#geo-lon').value=anchor?.[0]??''; $('#geo-gsd').value = pixelAreaM2(m) ? Math.sqrt(pixelAreaM2(m)) : '';
  $('#georef-dialog').showModal();
}
let mapVersion=0;
async function renderMap(period = state.mapPeriod) {
  const version=++mapVersion;
  state.mapPeriod=period;
  if(!leafletLoading)leafletLoading=import('leaflet').then(module=>module.default).catch(e=>{leafletLoading=null;throw e;});
  const L=await leafletLoading;if(version!==mapVersion)return;
  $('#map-period').querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.mapPeriod===period));
  if (!leaflet) { leaflet = L.map('map', { preferCanvas: true }).setView([22.34, 114.12], 11); L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', maxZoom: 20 }).addTo(leaflet); }
  const data = $('#map-scope').value==='all' ? libraryGeojson(await getStudies(),state.settings,period) : cachedGeojson(state.images,state.settings,period);
  if(version!==mapVersion)return;
  leaflet.eachLayer(layer => { if (!(layer instanceof L.TileLayer)) leaflet.removeLayer(layer); }); const selected = data.features;
  const group = L.geoJSON({ type: 'FeatureCollection', features: selected }, { style: f => ({ color: f.properties.period === 'older' ? '#ca9c53' : '#238a66', weight: 2, fillOpacity: .35 }), onEachFeature: (f, layer) => { const p = f.properties; layer.bindPopup(`<strong>${esc(p.study||state.title)} · ${esc(p.id)} · ${esc(p.period)}</strong><br>${esc(p.image)}<br>${number(p.plan_area_m2, 1)} m² real area (× Y)<br>${p.count_method === 'area-based estimate' ? '≈ ' : ''}${number(p.count)} panels<br>${esc(p.count_method)}`); } }).addTo(leaflet);
  if (selected.length) leaflet.fitBounds(group.getBounds(), { padding: [40, 40], maxZoom: 19 });
  $('#map-note').textContent = `${selected.length} solar areas displayed. ${data.skipped_unlocated_ids.length ? `${data.skipped_unlocated_ids.length} unlocated areas omitted; set coordinates to include them.` : 'Map outlines inherit the photographs’ coordinate accuracy.'} Basemap tiles require internet.`;
  leaflet.invalidateSize();
}
const autoScans = new Map();
let scanGeneration=0;
async function drainAutoScans() {
  if(state.busy || state.loading.some(v=>v!==false))return;
  for(const [index,image] of autoScans){autoScans.delete(index);if(state.images[index]===image){await runDetection({index,scope:'current'});break;}}
}
function selectPhoto(index) {
  if(state.busy || !state.images[index])return;
  state.active=index;state.mapPeriod=String(index);state.tool='select';state.drawing=[];resetReviewFilters();state.selected=null;render();save();
}
// Scan one photo, then read its solar-module grid. A photo with no scale is scanned at two assumed
// resolutions; if its modules give a clear scale, it is scanned again at the right one.
async function scanPhoto(image,source,progress,cancelled){
  const read=async(features,note)=>{if(!image.read||!features.length)return null;progress(.99,note);const check=await measureModules(image,features,{cancelled});if(cancelled())throw new Error('Detection cancelled.');return check;};
  let {meta}=image,result=await detect(source,progress),check=await read(result.features,'Reading the solar modules…');
  if(pixelAreaM2(meta)==null&&image.read){
    const long=Math.max(meta.width,meta.height);
    if(!trusted(check)&&long>1.3*ASSUMED_EDGE&&result.run.engine==='webgpu'){const closer=await detect({...source,assumedEdge:2*ASSUMED_EDGE},(p,text)=>progress(p,`Looking closer for solar modules · ${text}`)),second=await read(closer.features,'Reading the solar modules…');if(trusted(second))check=second;}
    if(trusted(check)){
      const scaled=withRuler(meta,{kind:'modules',gsd:check.gsd,matched:check.matched}),again=await detect({...source,meta:scaled},(p,text)=>progress(p,`Scanning at the right size · ${text}`));
      if(again.features.length){const better=await read(again.features,'Reading the solar modules…');if(trusted(better))check=better;result=again;meta=withRuler(meta,{kind:'modules',gsd:check.gsd,matched:check.matched});}
    }
  }
  if(check)result.run.modules={gsd:check.gsd,matched:check.matched,groups:check.groups,margin:+check.margin.toFixed(2),shape:+check.shape.toFixed(2),trusted:trusted(check)};
  return {result,meta};
}
async function runDetection({index=state.active,scope=$('#scan-scope').value}={}) {
  if (state.busy || state.loading.some(v=>v!==false)) return toast('Wait for the current photo operation to finish.');
  let pending;try{pending=planScan(state.images,index,scope);}catch(e){return toast(e.message);}
  const issue = selectionIssue(pending);
  if (issue) return toast(issue.message);
  const generation=++scanGeneration;state.busy=true;render();$('#run-detection').disabled=true;$('#new-study').disabled=true;$('#site-select').disabled=true;$('#progress').hidden=false;error('');
  const projectId=state.projectId;const before=pending.map(({image})=>({image,meta:image.meta,features:image.features,run:image.run,analyzed:image.analyzed}));
  $('#progress-value').value=0;$('#progress-percent').textContent='0%';
  try {
    const results=[],metas=[];
    for(let i=0;i<pending.length;i++){
      const {image}=pending[i];
      $('#progress-text').textContent=`Preparing current photo: ${image.name}`;
      const source=await prepareDetectionImage(image);
      if(generation!==scanGeneration)throw new Error('Detection cancelled.');
      const progress=(p,text)=>{$('#progress-value').value=(i+p)/pending.length;$('#progress-percent').textContent=Math.round((i+p)/pending.length*100)+'%';$('#progress-text').textContent=`${image.name} · ${text}`;};
      const {result,meta}=await scanPhoto(image,source,progress,()=>generation!==scanGeneration);
      results.push(result);metas.push(meta);
    }
    if(generation!==scanGeneration)throw new Error('Detection cancelled.');
    if(projectId!==state.projectId)throw new Error('The study changed. Results were not applied.');
    commitScan(state.images,pending,results);pending.forEach(({image},i)=>{image.meta=metas[i];});
    const after=pending.map(({image})=>({image,meta:image.meta,features:image.features,run:image.run,analyzed:image.analyzed}));
    const apply=items=>items.forEach(({image,...values})=>Object.assign(image,values));
    history.add({label:'scan results',undo:()=>apply(before),redo:()=>apply(after)});resetReviewFilters();render();save();
    const noRegions = results.findIndex(r => !r.features.length);
    if (noRegions >= 0) return toast(`No regions detected in ${pending[noRegions].image.name}. ${emptyReason(results[noRegions].run)}`);
    const sized=pending.find(({image},i)=>before[i].meta!==image.meta);
    toast(`Detection complete for ${pending.map(p=>p.image.name).join(', ')}. ${sized?`Its scale came from ${rulerText(sized.image.meta.ruler)}. `:''}${results.some(r=>r.run.source==='reduced preview')?'Preview resolution used; reattach originals for more detail. ':''}Review the outlines.`);
  }catch(e){error(e.message==='Detection cancelled.'?'Detection cancelled. Previous results were preserved.':`Detection could not finish: ${e.message}`);}
  finally{state.busy=false;render();$('#run-detection').disabled=false;$('#new-study').disabled=false;$('#site-select').disabled=false;$('#progress').hidden=true;drainAutoScans();}
}

document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => setTab(b.dataset.tab));
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => $(`#${b.dataset.close}`).close());
$('#study-title').onchange = e => { workspaceEpoch++;state.title = e.target.value.slice(0, 160); save(); };
$('#attach-scan').onclick = requestOriginal;
$('#run-detection').onclick = () => {
  const issue = selectedIssue();
  if (issue?.action === 'attach') return requestOriginal();
  return runDetection();
};
$('#scan-target').onchange=e=>selectPhoto(Number(e.target.value));
$('#scan-scope').onchange=renderMetrics;
$('#location-select').onchange = e => setLocation(state.active, e.target.value);
function setLocation(index, id) {
  const im = state.images[index]; if (!im || state.busy) return;
  editImage('location', im, { meta: withLocation(im.meta, id) });
}
let known = [];
function knownOutlines(im) {
  return im.features.filter(f => !f.excluded).map(f => ({ f, measured: measure(f, im, state.settings).measured })).filter(r => r.measured > 0).sort((a, b) => b.measured - a.measured);
}
function showFactor() {
  const im = state.images[state.active], { factor } = im.meta, place = locationById(factor.location), trained = factorOf(place.id);
  $('#factor-title').textContent = `Factor Y · ${place.title}`;
  const range = placeRange(place);
  $('#factor-now').textContent = (place.train ? `Built-in Y ${showY(placeY(place))}, range ${showY(range[0])}–${showY(range[1])}. Trained on ${number(trainedPanels(place))} panels of ${sizeText()} at ${place.title}, on the ${place.year} survey${place.photos ? ` and ${place.photos} drone photos` : ''}. Typical error in tests: ${number(place.error * 100)}%.`
    : `Built-in Y ${showY(placeY(place))}, the middle of ten trained stations, which run from ${showY(range[0])} to ${showY(range[1])}.`) + (trained.source === 'yours' ? ` You are using your own Y ${showY(trained.y)} here.` : '');
  const rows = knownOutlines(im);
  $('#known-area').innerHTML = rows.length ? rows.map(r => `<option value="${esc(r.f.id)}">${esc(r.f.id)} · ${number(r.measured, 1)} m² in the image</option>`).join('') : `<option value="">${im.analyzed ? 'Set the photo scale first' : 'Scan the photo first'}</option>`;
  if (state.selected && rows.some(r => r.f.id === state.selected)) $('#known-area').value = state.selected;
  $('#known-area').disabled = $('#known-add').disabled = !rows.length;
  $('#known-list').innerHTML = known.map((k, i) => `<li><span>${esc(k.id)}: ${number(k.width, 2)} × ${number(k.length, 2)} m = ${number(k.width * k.length, 1)} m² real, ${number(k.measured, 1)} m² in the image</span><button class="text-button" data-known="${i}">Remove</button></li>`).join('');
  document.querySelectorAll('[data-known]').forEach(b => b.onclick = () => { known.splice(+b.dataset.known, 1); if (known.length) $('#factor-value').value = +yFromKnown(known).toFixed(3); showFactor(); });
  factorResult();
}
function factorResult() {
  const im = state.images[state.active], s = summary(im, state.settings);
  try {
    const y = checkY($('#factor-value').value);
    $('#factor-result').textContent = s?.measured ? `${number(s.measured)} m² in this photo × ${number(y, 3)} = ${number(s.measured * y)} m² real panel area` : `Y ${number(y, 3)}`;
  } catch (e) { $('#factor-result').textContent = e.message; }
}
$('#train-factor').onclick = () => {
  const im = state.images[state.active]; if (!im || state.busy) return;
  known = []; [$('#known-width').value, $('#known-length').value] = panelSize();
  $('#factor-value').value = im.meta.factor.y; showFactor(); $('#factor-dialog').showModal();
};
$('#known-add').onclick = () => {
  const row = knownOutlines(state.images[state.active]).find(r => r.f.id === $('#known-area').value);
  const next = [...known.filter(k => k.id !== row?.f.id), { id: row?.f.id, width: Number($('#known-width').value), length: Number($('#known-length').value), measured: row?.measured }];
  try { $('#factor-value').value = +yFromKnown(next).toFixed(3); known = next; showFactor(); } catch (e) { toast(e.message); }
};
$('#factor-value').oninput = factorResult;
function applyFactor(y) {
  const id = state.images[state.active].meta.factor.location;
  setCustomY(id, y);
  const targets = state.images.filter(im => im?.meta.factor?.location === id && !im.meta.ruler), before = targets.map(im => im.meta), after = targets.map(im => ({ ...im.meta, factor: factorOf(id) }));
  targets.forEach((im, i) => im.meta = after[i]);
  history.add({ label: 'factor Y', undo: () => targets.forEach((im, i) => im.meta = before[i]), redo: () => targets.forEach((im, i) => im.meta = after[i]) });
  $('#factor-dialog').close(); afterEdit(); factorsPanel?.();
  toast(y == null ? `Using the built-in Y for ${locationById(id).title}.` : `Y ${number(y, 3)} saved for ${locationById(id).title} on this device.`);
}
$('#factor-save').onclick = () => { try { applyFactor(checkY($('#factor-value').value)); } catch (e) { toast(e.message); } };
$('#factor-reset').onclick = () => applyFactor(null);
let factorsPanel;
// The real panel size changed: update every open photo that uses a built-in Y.
function refreshFactors() { state.images.forEach((im, i) => { const next = currentFactor(im); if (next !== im) im.meta = next.meta; }); history.clear(); afterEdit(); }
async function loadFactors() {
  try {
    if (!factorsPanel) {
      const { mountFactors } = await import('./factors.js');
      factorsPanel ??= mountFactors($('#factors-page'), id => loadDemo(id), refreshFactors);
    }
    factorsPanel();
  } catch (e) { error('Location factors could not load. Reopen the tab to retry. ' + e.message); }
}
let batchPanel;
async function loadBatch() {
  try {
    if (!batchPanel) {
      const { mountBatch } = await import('./batch.js');
      batchPanel ??= mountBatch($('#batch-page'), {
        settings: () => state.settings,
        busy: () => state.busy || state.initializing || state.libraryBusy || state.sampleLoading || state.loading.some(v => v !== false),
        setBusy: flag => { state.busy = flag; renderMetrics(); },
        openPhoto: openBatchPhoto, download, toast,
      });
    } else batchPanel.refresh();
  } catch (e) {
    $('#batch-page').textContent = 'Batch scan could not load. Reopen the tab to retry.';
    batchPanel = null;
    error(e.message);
  }
}
// Open one batch photo as a trial study. Scanned results are applied without rescanning.
async function openBatchPhoto(file, result, options = {}) {
  if (state.busy || state.initializing || state.libraryBusy || state.loading.some(v => v !== false)) return toast('Finish the current operation first.');
  workspaceEpoch++; studyVersion++; releaseWorkspace(); resetReviewFilters(); autoScans.clear();
  const token = ++uploadVersions[1]; uploadVersions[0]++;
  Object.assign(state, { projectId: crypto.randomUUID(), datasetId: null, saveMode: 'trial', title: file.name.replace(/\.[^.]+$/, '').slice(0, 160), images: [null, null], active: 1, mapPeriod: '1', views: [null, null], selected: null, tool: 'select', drawing: [] });
  $('#site-select').value = ''; syncInputs(); setTab('overview');
  state.loading[1] = 0; render();
  try {
    const im = await openImage(file, { place: options.place, onProgress: p => { if (token === uploadVersions[1]) { state.loading[1] = p; const label = $('[data-loading="1"]'); if (label) label.textContent = `Reading photo · ${Math.round(p * 100)}%`; } } });
    if (token !== uploadVersions[1]) { releaseImage(im); return; }
    if (result) Object.assign(im, { features: result.features, run: result.run, analyzed: true, meta: { ...result.meta, original: true } });
    state.images[1] = im;
    toast(result ? 'Batch results opened as a trial. Review the outlines, then save or export.' : 'Photo opened as a trial. Run detection when ready.');
  } catch (e) { if (token === uploadVersions[1]) error(`Could not open the photograph: ${e.message}`); }
  finally { if (token === uploadVersions[1]) { state.loading[1] = false; render(); } }
}
$('#auto-detect').onchange=()=>{if(!$('#auto-detect').checked)autoScans.clear();save();};
$('#live-sample').onclick = async () => {
  if (state.busy || state.loading.some(v=>v!==false)) return;
  workspaceEpoch++;state.sampleLoading=true;state.loading=[0,0];
  const button = $('#live-sample'); button.disabled = true; error('');
  try {
    toast('Loading two real HAECO roof crops for live browser detection…');
    const images = await Promise.all(['2017', '2025'].map(async year => {
      const response = await fetch(new URL(`demo/sample-${year}.tif`, document.baseURI));
      if (!response.ok) throw new Error('Live sample could not be loaded.');
      return openImage(new File([await response.blob()], `HAECO-${year}-sample.tif`, { type: 'image/tiff' }));
    }));
    images[0].meta.georefSource = 'registered older crop · approximate';
    releaseWorkspace();resetReviewFilters();state.images = images; state.projectId=crypto.randomUUID();state.datasetId=null;state.saveMode='trial';state.title = 'HAECO · live detection sample';state.active=1;$('#site-select').value='';autoScans.clear(); state.views = [null, null]; state.selected = null; state.tool = 'select'; state.drawing = [];
    state.sampleLoading=false;state.loading=[false,false];syncInputs(); setTab('overview'); render(); await runDetection({scope:'both'});
  } catch (e) { error(e.message); }
  finally { state.sampleLoading=false;state.loading=[false,false];button.disabled = false;render(); }
};
$('#cancel').onclick = ()=>{autoScans.clear();scanGeneration++;cancelDetection();};
$('#overlay-toggle').onclick = () => { state.overlay = !state.overlay; renderImages(); };
$('#fit-view').onclick = () => { state.views = [null, null]; renderImages(); };
$('#period-tabs').querySelectorAll('button').forEach(b => b.onclick = () => { if(state.busy)return;state.areaSelection.clear();state.active = Number(b.dataset.period); state.mapPeriod=String(state.active);state.page=0; state.tool = 'select'; state.drawing = []; renderMetrics();renderInventory(); renderImages();save(); });
$('#map-period').querySelectorAll('button').forEach(b => b.onclick = () => { $('#map-period').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b)); renderMap(b.dataset.mapPeriod).catch(e=>error(e.message)); });
$('#review-filter').onchange = e => { state.areaSelection.clear();state.filter = e.target.value; state.page=0; renderInventory(); };
$('#draw-area').onclick = () => { if (!state.images[state.active]) return toast('Upload a photograph first.'); if (state.busy) return; state.tool = state.tool === 'draw' ? 'select' : 'draw'; state.drawing = []; renderImages(); renderInventory(); if (state.tool === 'draw') toast('Click each corner in the active photo. Double-click or press Enter to finish. Escape cancels.'); };
document.addEventListener('keydown',e=>{
  if(e.target.closest?.('input,textarea,select,[contenteditable="true"]')||document.querySelector('dialog[open]'))return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){if(state.busy)return;e.preventDefault();if(e.shiftKey?history.redo():history.undo())afterEdit();return;}
  if(state.tool==='draw'&&e.key==='Enter'){e.preventDefault();finishDrawing();}
  if(tracing()&&e.key==='Escape'){state.tool='select';state.drawing=[];renderMetrics();renderImages();renderInventory();}
});
$('#confirm-area').onclick = () => { const f = selectedFeature(); if (!f||state.busy) return; const raw = $('#verified-count').value; const count = raw === '' ? null : Number(raw); if (count != null && (!Number.isSafeInteger(count) || count < 0)) return toast('Enter a whole-number panel count of zero or more.'); const tilt=$('#area-tilt').value, module=$('#area-module').value; if(tilt!==''&&(!Number.isFinite(Number(tilt))||Number(tilt)<0||Number(tilt)>80))return toast('Tilt must be between 0 and 80 degrees.'); if(module!==''&&(!Number.isFinite(Number(module))||Number(module)<.1||Number(module)>20))return toast('Module area must be between 0.1 and 20 m².'); const changes={tilt:tilt===''?null:Number(tilt),moduleArea:module===''?null:Number(module),note:$('#area-note').value.slice(0,1000),count,reviewed:true};$('#review-dialog').close();editImage('review area',state.images[state.active],{features:changeFeatures(state.images[state.active],[f.id],changes)}); };
$('#exclude-area').onclick=()=>{const f=selectedFeature();if(!f||state.busy)return;$('#review-dialog').close();const im=state.images[state.active];editImage(f.excluded?'restore area':'exclude area',im,{features:changeFeatures(im,[f.id],{excluded:!f.excluded})});};
function saveDroneScale(){
  try{
    const takeoff=checkTakeoff($('#drone-takeoff').value);
    const targets=[state.images[geoIndex],...($('#drone-both').checked&&otherDrone()?[otherDrone()]:[])];
    const before=targets.map(im=>im.meta),after=targets.map(im=>applyDroneScale(withoutRuler(im.meta),takeoff));
    if(!after.some(m=>m.drone.scaled))throw new Error('Height above the roofs must be at least 5 m. Check the take-off height.');
    targets.forEach((im,i)=>im.meta=after[i]);
    history.add({label:'drone scale',undo:()=>targets.forEach((im,i)=>im.meta=before[i]),redo:()=>targets.forEach((im,i)=>im.meta=after[i])});
    rememberTakeoff(takeoff);$('#georef-dialog').close();afterEdit();
    toast(`Drone scale set: take-off ${signed(takeoff)} m. Areas are approximate.`);
  }catch(e){toast(e.message);}
}
function syncGeoFields(){const mode=$('#geo-crs').value;$('#grid-fields').hidden=mode==='scale'||mode==='WGS84'||mode==='drone';$('#latlon-fields').hidden=mode!=='WGS84';$('#drone-fields').hidden=mode!=='drone';$('#geo-gsd-label').hidden=mode==='drone';
  $('#geo-help').textContent=mode==='drone'?'Approximate: assumes a straight-down photo of roofs at one height. Check one area of known size before relying on totals.':'Do not guess a scale or a map anchor. Oblique photos need orthorectification before measurement.';}
function otherDrone(){const other=state.images[1-geoIndex];return other?.meta.drone?other:null;}
function fillDroneFields(index){
  const im=state.images[index],d=im.meta.drone;
  $('#drone-info').textContent=`${[d.make,d.model].filter(Boolean).join(' ')||'Drone camera'} · ${number(lensOf(d),0)} mm equivalent lens${d.zoom?` with ${number(d.zoom,1)}× digital zoom`:''} · ${number(im.meta.width)} px wide · ${signed(d.relativeAltitude)} m above the take-off point${d.oblique?' · this photo looks oblique, so check it is straight down':''}`;
  $('#drone-takeoff').value=d.takeoff??0;
  const rows=im.features.filter(f=>!f.excluded).map(f=>({f,px:polygonArea(f.rings)})).filter(r=>r.px>0).sort((a,b)=>b.px-a.px).slice(0,300);
  $('#drone-ref').innerHTML=rows.length?rows.map(r=>`<option value="${esc(r.f.id)}">${esc(r.f.id)} · ${number(r.px,0)} px${Number.isInteger(r.f.count)?` · ${r.f.count} panels`:''}</option>`).join(''):'<option value="">No outlined areas yet</option>';
  $('#drone-ref').disabled=$('#drone-fit').disabled=!rows.length;
  $('#drone-both-label').hidden=!otherDrone();
  updateDroneResult();
}
function updateDroneResult(){
  const im=state.images[geoIndex];if(!im?.meta.drone)return;
  let text;try{const t=checkTakeoff($('#drone-takeoff').value);const gsd=droneGsd(im.meta.drone,im.meta.width,t);
    text=gsd==null?`Height above the roofs would be ${number(heightAboveRoofs(im.meta.drone,t),1)} m, too low to measure. Check the take-off height.`
      :`≈ ${number(gsd,3)} m per pixel · ${number(heightAboveRoofs(im.meta.drone,t),0)} m above the roofs · photo covers ≈ ${number(gsd*gsd*im.meta.width*im.meta.height,0)} m²`;}catch(e){text=e.message;}
  $('#drone-result').textContent=text;
}
$('#drone-takeoff').oninput=updateDroneResult;
$('#drone-fit').onclick=()=>{const im=state.images[geoIndex];const f=im.features.find(x=>x.id===$('#drone-ref').value);
  try{$('#drone-takeoff').value=takeoffFromArea(im.meta.drone,im.meta.width,f?polygonArea(f.rings):0,Number($('#drone-ref-area').value));updateDroneResult();}catch(e){toast(e.message);}};
$('#geo-crs').onchange=syncGeoFields;
$('#geo-save').onclick=()=>{if(state.busy)return;if($('#geo-crs').value==='drone')return saveDroneScale();try{const meta=calibrate(withoutRuler(state.images[geoIndex].meta),{mode:$('#geo-crs').value,gsd:$('#geo-gsd').value,east:$('#geo-east').value,north:$('#geo-north').value,lat:$('#geo-lat').value,lon:$('#geo-lon').value});$('#georef-dialog').close();editImage('calibration',state.images[geoIndex],{meta});}catch(e){toast(e.message);}};


function editSettings(changes){if(state.busy)return;const before=state.settings;try{const after=normalizeSettings(changes,before);state.settings=after;history.add({label:'measurement settings',undo:()=>state.settings=before,redo:()=>state.settings=after});afterEdit();}catch(e){syncInputs();toast(e.message);}}
for(const [id,key] of [['tilt','tilt'],['module-area','moduleArea']])$(`#${id}`).onchange=e=>editSettings({[key]:e.target.value});
$('#export-open').onclick = () => $('#export-dialog').showModal();
$('#export-labels').onclick = () => {
  const data = trainingLabels(state.images, state.title);
  if (!data.images.length) return toast('Run detection or draw an area before exporting labels.');
  const reviewed = data.images.reduce((n, im) => n + im.positives.length + im.excluded.length, 0);
  download(JSON.stringify(data), 'solar-lens-training-labels.json');
  toast(reviewed ? `${reviewed} reviewed outlines exported. Unreviewed candidates are listed separately and are not treated as negatives.` : 'No reviewed outlines yet. Review areas first; unreviewed candidates are exported as unknown.');
};
$('#export-project').onclick = () => { download(JSON.stringify(serialize()), 'solar-lens-project.json'); toast('Project saved. Keep original photos for future detection runs.'); };
$('#export-geojson').onclick = () => { const data = geojson(state.images, state.settings); if (!data.features.length) return toast('No georeferenced results available to export.'); download(JSON.stringify(data), 'solar-lens-outlines.geojson', 'application/geo+json'); if (data.skipped_unlocated_ids.length) toast(`${data.skipped_unlocated_ids.length} unlocated areas were omitted.`); };
$('#export-csv').onclick = () => {
  const rows = [['period', 'image', 'date', 'area_id', 'included', 'reviewed', 'panel_count', 'count_method', 'image_area_m2', 'location', 'factor_y', 'factor_source', 'real_area_m2', 'real_length_m', 'real_width_m', 'face_area_m2', 'assumed_tilt_deg', 'module_face_area_m2', 'latitude', 'longitude', 'method', 'review_note', 'model', 'threshold', 'image_source', 'working_gsd_m']];
  state.images.forEach((im, index) => im?.analyzed && im.features.forEach(f => { const m = measure(f, im, state.settings); rows.push([index ? 'newer' : 'older', im.name, im.date, f.id, !f.excluded, !!f.reviewed, m.count, m.estimated ? 'area-based estimate' : 'manual count', m.measured, im.meta.factor?.location, im.meta.factor?.y ?? 1, im.meta.factor?.source, m.plan, m.length, m.width, m.face, m.tilt, m.moduleArea, m.position?.[1], m.position?.[0], f.method, f.note || '', im.run?.model, im.run?.confidenceThreshold, im.run?.source || im.run?.inferenceEngine, im.run?.workingGsdM]); }));
  if (rows.length === 1) return toast('Run detection or draw an area before exporting.'); download(rows.map(r => r.map(csvCell).join(',')).join('\r\n'), 'solar-lens-measurements.csv', 'text/csv;charset=utf-8');
};
$('#import-project').onclick = () => { if (!state.busy && !state.loading.some(v=>v!==false)) $('#project-file').click(); };
$('#project-file').onchange = async e => {
  const file = e.target.files[0];
  if (!file || state.busy || state.initializing || state.libraryBusy || state.loading.some(v => v !== false)) return;
  const version = ++workspaceEpoch;
  studyVersion++;
  try {
    if (file.size > 80e6) throw new Error('Project file is too large (maximum 80 MB).');
    const data = await repairSavedProject(validateProject(JSON.parse(await file.text())));
    if (version !== workspaceEpoch || state.busy) return;
    restore({ ...data, id:crypto.randomUUID(), datasetId:null, saveMode:'trial' });
    setTab('overview');
    toast('Project opened as a trial. Choose Save to data library to keep it here.');
  } catch (e) { error(`Could not open project: ${e.message}`); }
  finally { e.target.value = ''; }
};
$('#new-study').onclick = () => { if (state.busy || state.sampleLoading || state.initializing || state.libraryBusy) return;$('#new-study-name').value='';$('[name="new-save-mode"][value="trial"]').checked=true;$('#new-study-dialog').showModal(); };
$('#new-study-form').onsubmit=e=>{
 e.preventDefault();if(state.busy||state.initializing||state.libraryBusy)return;
 const mode=$('[name="new-save-mode"]:checked').value,title=$('#new-study-name').value.trim()||'Untitled study';$('#new-study-dialog').close();
 workspaceEpoch++;releaseWorkspace();state.projectId=crypto.randomUUID();state.datasetId=null;state.saveMode=mode;state.active=1;autoScans.clear();resetReviewFilters();studyVersion++;uploadVersions[0]++;uploadVersions[1]++;state.loading=[false,false];state.images=[null,null];state.title=title;state.views=[null,null];state.selected=null;state.tool='select';state.drawing=[];$('#site-select').value='';syncInputs();render();setTab('overview');updateSaveControls();toast(mode==='trial'?'Trial ready. This place will not be added to your library.':'Place ready. Add a photo to save it in your library.');
};
$('#save-study').onclick=async()=>{
 if(state.busy||state.initializing||state.libraryBusy||state.loading.some(v=>v!==false)||!state.images.some(Boolean))return;
 const id=state.projectId;state.saveMode='saved';renderMetrics();await save();
 if(!saves.pending){state.removed=state.removed.filter(r=>r.id!==id);try{await forgetRemoved(await database(),[id]);}catch{/* The saved study remains available even if a stale removed copy cannot be cleared. */}}
 if(state.tab==='studies')renderStudies();
 toast(saves.pending?'Save failed. Retry save or export a project copy.':'Place saved to your data library. Future changes save automatically.');
};
// Legacy 2.8 and earlier could overwrite full-detail results with an empty
// preview rescan. Resolve only the matching entries from the bundled study.
async function repairSavedProject(data) {
  const id = recoveryId(data) || (refreshable(data) ? data.datasetId : null);
  if (!id) return data;
  try {
    const response = await fetch(new URL(`demo/${id}.json`, document.baseURI), { signal:AbortSignal.timeout(10000) });
    if (!response.ok) return data;
    const reference = validateProject({ ...await response.json(), version:1 });
    return refreshStudy(recoverStudy(data, reference), reference);
  } catch { return data; } // Offline or invalid reference. Keep the save and offer retry.
}

async function repairLibrary() {
  const candidates = state.projects.filter(p => recoveryId(p) || refreshable(p));
  if (!candidates.length) return [];
  const updated = await Promise.all(candidates.map(repairSavedProject));
  const changed = updated.filter((record, i) => record !== candidates[i]);
  const byId = new Map(changed.map(project => [project.id,project]));
  state.projects = state.projects.map(project => byId.get(project.id) || project);
  return changed;
}

$('#retry-recovery').onclick = async () => {
  if (state.busy || state.initializing || state.loading.some(v => v !== false)) return;
  const before = serialize(), version = workspaceEpoch, updatedAt = state.updatedAt;
  $('#retry-recovery').disabled = true;
  try {
    const after = await repairSavedProject(before);
    if (version !== workspaceEpoch || updatedAt !== state.updatedAt || state.busy) return;
    if (before === after) return error('The matching supplied results could not be loaded. Check your connection or attach the original photo.');
    // Apply only to slots still empty, retaining runtime readers and undo history.
    after.images.forEach((image, index) => {
      const live = state.images[index];
      if (image !== before.images[index] && emptyScan(live) && live.run === before.images[index].run)
        Object.assign(live, { features:image.features, run:image.run });
    });
    state.settings = normalizeSettings(after.settings);
    syncInputs(); resetReviewFilters(); render(); save(); error('');
  } finally { $('#retry-recovery').disabled = false; }
};

let studyVersion=0;
async function loadDemo(id) {
  if(state.busy||state.initializing||state.libraryBusy||state.loading.some(v=>v!==false))return toast('Finish the current operation before changing studies.');
  workspaceEpoch++;const version=++studyVersion;error('');
  try{
    const saved=state.projects.find(p=>p.id===id||p.datasetId===id);
    const item=state.manifest.find(p=>p.id===id);
    let data;
    if(saved)data=await repairSavedProject(structuredClone(saved));
    else{if(!item)return;const res=await fetch(new URL(item.path,document.baseURI));if(!res.ok)throw new Error('Could not load this study. Try again.');data={...await res.json(),id:`dataset-${id}`,datasetId:id,version:1,settings:{...state.settings}};}
    if(version!==studyVersion)return;
    restore(data);save();$('#site-select').value=data.datasetId||'';if(state.tab!=='solar')setTab('overview');
    toast(saved?'Reopened your saved comparison.':'Study loaded. AI candidates need review.');
  }catch(e){error(e.message);}
}
$('#site-select').onchange=e=>loadDemo(e.target.value);
let studyCache,studyCacheKey;
async function getStudies(){
  const key=state.manifest.map(p=>p.id).join('|');
  if(!studyCache||studyCacheKey!==key){studyCacheKey=key;const manifest=[...state.manifest];studyCache=Promise.allSettled(manifest.map(async p=>{const res=await fetch(new URL(p.path,document.baseURI));if(!res.ok)throw new Error();return {...await res.json(),id:p.id,datasetId:p.id,source:'supplied'};})).then(results=>results.map((r,i)=>r.status==='fulfilled'?r.value:{id:manifest[i].id,datasetId:manifest[i].id,title:manifest[i].title,images:[null,null],source:'supplied',unavailable:true}));}
  const originals=await studyCache;
  const records=originals.map(p=>{const saved=state.projects.find(x=>x.datasetId===p.id);return saved?{...saved,id:p.id,source:'supplied',edited:true}:p;});
  const suppliedIds=new Set(originals.map(p=>p.id));
  for(const p of state.projects)if(!suppliedIds.has(p.datasetId)&&p.images?.some(Boolean))records.push({...p,source:'mine'});
  return records.map(p=>{const images=p.images.map(currentFactor);return images.every((im,i)=>im===p.images[i])?p:{...p,images};});
}
function filteredStudies(studies){
  const search=state.studySearch.trim().toLowerCase();
  let result=studies.filter(p=>(state.studySource==='all'||(state.studySource==='mine'?p.source==='mine':p.source==='supplied'))&&(!search||[p.title,...p.images.filter(Boolean).flatMap(i=>[i.name,i.date])].join(' ').toLowerCase().includes(search)));
  const metric=p=>{const a=summary(p.images[0],projectSettings(p,state.settings)),b=summary(p.images[1],projectSettings(p,state.settings));return state.studySort==='change'?(b?.plan??0)-(a?.plan??0):(b?.plan??0);};
  result.sort(state.studySort==='name'?(a,b)=>a.title.localeCompare(b.title):(a,b)=>metric(b)-metric(a));return result;
}
let libraryVersion=0;
async function renderStudies(){
  const version=++libraryVersion;
  $('#library-count').textContent='Loading studies…';
  try{
    const all=await getStudies();if(version!==libraryVersion)return;const studies=filteredStudies(all);const missing=all.filter(p=>p.unavailable).length;$('#library-warning').hidden=!missing&&!!state.manifest.length;$('#library-warning-text').textContent=missing?`${missing} supplied studies could not be downloaded. Saved local work is still available.`:'The supplied study list is loading or unavailable. Your saved work remains available.';
    $('#library-count').textContent=`${studies.length} studies · ${studies.reduce((n,p)=>n+p.images.filter(Boolean).length,0)} photographs`;
    const totals=[0,1].map(i=>{const measured=studies.map(p=>summary(p.images[i],projectSettings(p,state.settings)));const sum=key=>!measured.length||measured.some(m=>m?.[key]==null)?null:measured.reduce((n,m)=>n+m[key],0);return {count:sum('count'),plan:sum('plan')};});
    $('#study-totals').innerHTML=[['Older panels',totals[0].count,'','Area-based or reviewed count'],['Newer panels',totals[1].count,'','Area-based or reviewed count'],['Older real area',totals[0].plan,'m²','Regions checked by eye'],['Newer real area',totals[1].plan,'m²','YOLO area × each location’s Y']].map(([name,value,unit,note])=>`<article class="metric-card"><div class="metric-top">${esc(name)}</div><div class="metric-value">${unit||value==null?'':'≈ '}${number(value,unit?1:0)} <small>${unit}</small></div><div class="metric-compare">${note}</div></article>`).join('');
    $('#study-cards').innerHTML=studies.length?studies.map(p=>{
      const a=summary(p.images[0],projectSettings(p,state.settings)),b=summary(p.images[1],projectSettings(p,state.settings)),preview=p.images[1]?.preview||p.images[0]?.preview,max=Math.max(a?.plan||0,b?.plan||0,1);
      return `<article class="study-card"><div class="study-thumbnail">${preview?`<img src="${esc(preview)}" alt="${esc(p.title)} aerial preview" loading="lazy" decoding="async"/>`:''}<span class="pill">${p.unavailable?'TEMPORARILY UNAVAILABLE':p.source==='mine'?'MY UPLOADS':p.edited?'SUPPLIED · YOUR REVIEW':'SUPPLIED STUDY'}</span></div><div class="study-card-body"><h3>${esc(p.title)}</h3><div class="study-dates">${esc(p.images[0]?.date||'No older photo')} → ${esc(p.images[1]?.date||'No newer photo')}</div><div class="study-comparison"><div><small>OLDER · PANELS</small><strong>${displayCount(a)}</strong><span>${number(a?.plan)} m² real</span></div><div><small>NEWER · PANELS</small><strong>${displayCount(b)}</strong><span>${number(b?.plan)} m² real</span></div></div><div class="study-chart" title="Relative older and newer real area"><i style="width:${(a?.plan||0)/max*50}%"></i><b style="width:${(b?.plan||0)/max*50}%"></b></div><div class="study-card-footer"><span>${number(b?.reviewed||0)} newer areas reviewed</span><button data-open-study="${esc(p.id)}">Open study ${icon('arrow')}</button>${p.source==='mine'?`<button class="remove-study" data-remove-study="${esc(p.id)}" aria-label="Remove ${esc(p.title)} from library">Remove</button>`:''}</div></div></article>`;
    }).join(''):`<div class="empty-inventory"><h3>No studies match this view</h3><p>Change the search or source filter, or create your first comparison.</p></div>`;
    $('#all-studies-table').innerHTML=`<div class="table-scroll"><table><thead><tr><th>Study / dates</th><th>Older panels</th><th>Newer panels</th><th>Older real area</th><th>Newer real area</th><th>Older surface</th><th>Newer surface</th></tr></thead><tbody>${studies.map(p=>{const a=summary(p.images[0],projectSettings(p,state.settings)),b=summary(p.images[1],projectSettings(p,state.settings));return `<tr><td><strong>${esc(p.title)}</strong><small>${esc(p.images[0]?.date||'—')} → ${esc(p.images[1]?.date||'—')}</small></td><td>${displayCount(a)}</td><td>${displayCount(b)}</td><td>${number(a?.plan,1)} m²</td><td>${number(b?.plan,1)} m²</td><td>${number(a?.face,1)} m²</td><td>${number(b?.face,1)} m²</td></tr>`;}).join('')}</tbody></table></div>`;
    document.querySelectorAll('[data-open-study]').forEach(b=>b.onclick=async()=>{await loadDemo(b.dataset.openStudy);setTab('overview');});
    document.querySelectorAll('[data-remove-study]').forEach(b=>b.onclick=()=>removeAddedPlaces([b.dataset.removeStudy]));
    renderRemovedPlaces();
  }catch(e){$('#library-count').textContent='Data unavailable';$('#study-cards').textContent=e.message;}
}
$('#export-all').onclick=async()=>{
 try{const studies=filteredStudies(await getStudies());if(!studies.length)return toast('No studies to export.');const rows=[['site','period','date','data_status','candidate_regions','panel_count','count_contains_estimates','image_area_m2','factor_y','real_area_m2','face_area_m2','global_tilt_deg','global_module_area_m2','reviewed_regions','included_image_percent','model','threshold']];for(const p of studies)for(const [i,im]of p.images.entries()){const m=summary(im,projectSettings(p,state.settings));rows.push([p.title,i?'newer':'older',im?.date,p.unavailable?'temporarily unavailable':emptyScan(im)?'no detections - unverified':'available',m?.arrays,m?.count,m?.estimated,m?.measured,m?.y,m?.plan,m?.face,projectSettings(p,state.settings).tilt,projectSettings(p,state.settings).moduleArea,m?.reviewed,m?.coverage,im?.run?.model,im?.run?.confidenceThreshold]);}download(rows.map(r=>r.map(csvCell).join(',')).join('\r\n'),'solar-lens-library-summary.csv','text/csv;charset=utf-8');}catch(e){error(e.message);}
};
$('#export-all-geojson').onclick=async()=>{try{const studies=filteredStudies(await getStudies());const data=libraryGeojson(studies,state.settings);if(!data.features.length)return toast('No located outlines are available.');download(JSON.stringify(data),'solar-lens-library-outlines.geojson','application/geo+json');toast(`${data.features.length} located outlines exported. ${data.skipped_unlocated_ids.length} unlocated areas omitted.`);}catch(e){error(e.message);}};
$('#area-search').oninput=e=>{state.areaSelection.clear();state.areaSearch=e.target.value;state.page=0;renderInventory();};
$('#area-sort').onchange=e=>{state.areaSelection.clear();state.areaSort=e.target.value;state.page=0;renderInventory();};
let searchTimer;
$('#study-search').oninput=e=>{state.studySearch=e.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(renderStudies,120);};
$('#study-source').onchange=e=>{state.studySource=e.target.value;renderStudies();};
$('#study-sort').onchange=e=>{state.studySort=e.target.value;renderStudies();};
$('#map-scope').onchange=()=>renderMap(state.mapPeriod).catch(e=>error(e.message));
$('#sync-views').onchange=e=>{state.sync=e.target.checked;};
document.querySelectorAll('[data-step]').forEach(b=>b.onclick=()=>{if(b.dataset.step==='export')$('#export-dialog').showModal();else{const target=b.dataset.step==='images'?'images-section':b.dataset.step==='settings'?'settings-section':'review-section';if(target==='settings-section')$('#settings-section').open=true;$('#'+target).scrollIntoView({behavior:'smooth',block:'start'});}});
$('#undo').onclick=()=>{if(!state.busy&&history.undo())afterEdit();};
$('#redo').onclick=()=>{if(!state.busy&&history.redo())afterEdit();};
$('#clear-selection').onclick=()=>{state.areaSelection.clear();renderInventory();};
$('#apply-bulk').onclick=()=>{if(state.busy||!state.areaSelection.size)return;const im=state.images[state.active],action=$('#bulk-action').value,patch=action==='reviewed'?{reviewed:true}:action==='unreviewed'?{reviewed:false}:{excluded:action==='exclude'};editImage(`bulk ${action}`,im,{features:changeFeatures(im,[...state.areaSelection],patch)});};
$('#dismiss-error').onclick=()=>error('');
$('#retry-save').onclick=()=>saves.retry();
$('#backup-library').onclick=async()=>{if(state.busy||state.initializing||state.libraryBusy||state.loading.some(v=>v!==false))return toast('Finish the current photo operation first.');await save();const projects=state.projects.filter(p=>shouldStoreStudy(p)&&p.images.some(Boolean));if(!projects.length)return toast('No saved work to back up yet. Trial work can be exported as a project file.');download(JSON.stringify({kind:'solar-lens-library',version:1,createdAt:new Date().toISOString(),projects}),'solar-lens-library-backup.json');toast(`${projects.length} saved studies backed up. Trials, removed places and original high-resolution files are not embedded.`);};
$('#restore-library').onclick=()=>{if(state.busy||state.loading.some(v=>v!==false))return toast('Finish the current photo operation first.');$('#library-file').click();};
$('#library-file').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{
  if(file.size>80e6)throw new Error('Backup is too large (maximum 80 MB).');
  const data=JSON.parse(await file.text());if(state.busy||state.loading.some(v=>v!==false))throw new Error('Finish the current photo operation and restore the backup again.');
  const approved={...data,projects:Array.isArray(data.projects)?data.projects.map(p=>({...p,saveMode:'saved'})):data.projects};
  const before = state.projects.find(p => p.id === state.projectId);
  // Validate the entire import and resolve conflicts before attempting recovery.
  const candidates = mergeLibrary(state.projects, approved);
  const version = workspaceEpoch;
  const repaired = await Promise.all(candidates.map(repairSavedProject));
  if (version !== workspaceEpoch || state.busy) throw new Error('The workspace changed. Restore the backup again.');
  const merged = mergeLibrary(state.projects,{ ...approved,projects:repaired });
  state.projects = merged;
  const active=merged.find(p=>p.id===state.projectId);if(active&&active!==before)restore(structuredClone(active));
  await saves.enqueueAll(merged,state.saveMode==='saved'?serialize():null);
  if(!saves.pending){await forgetRemoved(await database(),merged.map(p=>p.id));state.removed=state.removed.filter(r=>!merged.some(p=>p.id===r.id));}
  renderStudies();toast(saves.pending?'Backup loaded for this session; storage failed. Export a backup or retry save.':`Backup restored: ${data.projects.length} records explicitly saved. Newer versions win for matching IDs.`);
}catch(err){error(`Could not restore backup: ${err.message}`);}finally{e.target.value='';}};
$('#library-retry').onclick=async()=>{error('');studyCache=null;await loadManifest();renderStudies();};
function renderRemovedPlaces(){
 const extras=state.projects.filter(p=>!isOriginalStudy(p));
 $('#clean-added').hidden=!extras.length;$('#clean-added').disabled=state.libraryBusy||state.initializing||state.busy;
 $('#library-scope-note').textContent=extras.length?`11 original places + ${extras.length} explicitly saved places. Trials are not included.`:'Only the original 11 places. Trials are not included.';
 $('#removed-places').hidden=!state.removed.length;$('#removed-summary').textContent=`Removed places (${state.removed.length})`;
 $('#removed-list').innerHTML=state.removed.map(r=>`<div class="removed-place"><span><strong>${esc(r.project.title||'Untitled study')}</strong><small>${esc(r.project.images.filter(Boolean).map(im=>im.name).join(' · '))}</small></span><button class="button small" data-restore-place="${esc(r.id)}" ${state.libraryBusy?'disabled':''}>Restore to library</button></div>`).join('');
 document.querySelectorAll('[data-restore-place]').forEach(b=>b.onclick=()=>restoreRemovedPlace(b.dataset.restorePlace));
}
async function removeAddedPlaces(ids){
 if(state.initializing||state.busy||state.libraryBusy||state.loading.some(v=>v!==false))return toast('Finish the current operation first.');
 const projects=state.projects.filter(p=>ids.includes(p.id)&&!isOriginalStudy(p));if(!projects.length)return;
 state.libraryBusy=true;renderMetrics();renderRemovedPlaces();
 try{
  await saves.retry();saves.discard(projects.map(p=>p.id));
  const removed=await archiveRecords(await database(),projects),removedIds=new Set(removed.map(r=>r.id));
  state.projects=state.projects.filter(p=>!removedIds.has(p.id));
  const byId=new Map(state.removed.map(r=>[r.id,r]));for(const r of removed)byId.set(r.id,r);state.removed=[...byId.values()];
  if(removedIds.has(state.projectId))state.saveMode='trial';
  toast(`${removed.length} added places removed. The original 11 places are unchanged. Recover them under Removed places.`);
 }catch(e){error(`Could not remove places: ${e.message}`);}
 finally{state.libraryBusy=false;renderMetrics();renderStudies();}
}
async function restoreRemovedPlace(id){
 if(state.initializing||state.busy||state.libraryBusy)return;
 const record=state.removed.find(r=>r.id===id);if(!record)return;
 state.libraryBusy=true;renderMetrics();renderRemovedPlaces();
 try{
  const project={...record.project,saveMode:'saved',updatedAt:new Date().toISOString()};validateProject(project);
  await restoreRecord(await database(),project);state.projects=[...state.projects.filter(p=>p.id!==id),project];state.removed=state.removed.filter(r=>r.id!==id);
  toast('Place restored to the saved library.');
 }catch(e){error(`Could not restore place: ${e.message}`);}
 finally{state.libraryBusy=false;renderMetrics();renderStudies();}
}
$('#clean-added').onclick=()=>removeAddedPlaces(state.projects.filter(p=>!isOriginalStudy(p)).map(p=>p.id));
async function loadManifest(){
 try{const response=await fetch(new URL('demo/manifest.json',document.baseURI));if(!response.ok)throw new Error();const data=await response.json();state.manifest=data.pairs||[];const chosen=$('#site-select').value;$('#site-select').innerHTML=`<option value="">Choose a supplied study</option>${state.manifest.map(p=>`<option value="${esc(p.id)}">${esc(p.title)} · ${p.olderYear}–${p.newerYear}</option>`).join('')}`;$('#site-select').value=chosen;if(state.tab==='studies')renderStudies();}
 catch{$('#site-select').innerHTML='<option value="">Study list unavailable</option>';error('Supplied studies could not load. Check your connection or upload your own photographs.');}
}
async function initialize(){
 const epoch=workspaceEpoch;render();let current;
 const storage=async()=>{
  try{
   const db=await database();
   const [previous,saved,removed]=await Promise.all([readRecords(db,'projects','current'),readRecords(db,'saved'),readRecords(db,'removed')]);
   const valid=p=>{try{validateProject(p);return true;}catch{return false;}};
   const cleanup=planLibraryCleanup((saved||[]).filter(valid),previous&&valid(previous)?previous:null);
   state.removed=(removed||[]).filter(r=>valid(r.project));
   state.projects=cleanup.kept;current=cleanup.current;
   if(cleanup.removed.length){
    const additions=await archiveRecords(db,cleanup.removed);
    const byId=new Map(state.removed.map(r=>[r.id,r]));for(const r of additions)byId.set(r.id,r);state.removed=[...byId.values()];
    toast(`${additions.length} old added places removed from the library. The original 11 places remain. Recover them under Removed places if needed.`);
   }
  }catch(e){error(`Local library could not be prepared: ${e.message}. You can still run trials and export project files.`);}
 };
 await Promise.all([loadManifest(),storage()]);
 const repairs = await repairLibrary();
 if (current) current = state.projects.find(p => p.id === current.id) || current;
 if (repairs.length) await saves.enqueueAll(repairs, current);
 state.initializing=false;render();if(state.tab==='studies')renderStudies();if(epoch!==workspaceEpoch)return;
 if(current){try{restore(current);if(current.images.some(Boolean)&&!state.projects.some(p=>p.id===state.projectId))state.projects.push(serialize());return;}catch{error('The last project could not be restored. Other saved studies remain in the library.');}}
 const first=state.manifest.find(p=>p.id==='haeco')||state.manifest[0];if(first){$('#site-select').value=first.id;await loadDemo(first.id);}
}
function linkedTab() {
  const hash = window.location.hash.slice(1), name = hash === 'flight' ? 'factors' : hash;
  return ['factors','solar','batch'].includes(name) ? name : null;
}
const firstTab = linkedTab();
initialize().then(() => { if (firstTab) setTab(firstTab); });
window.addEventListener('hashchange', () => setTab(linkedTab() || 'overview'));
