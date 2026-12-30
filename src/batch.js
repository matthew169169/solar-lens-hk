import './batch.css';
import { emptyReason } from './scan-safety.js';
import { MODEL } from './models.js';
import { LOCATIONS, OTHER, factorOf, locationById, withLocation, panelSize } from './factor.js';
import { openImage, prepareDetectionImage, releaseImage } from './imagery.js';
import { detect } from './detector.js';
import { summary, pixelAreaM2 } from './geometry.js';
import { skyShare, looksOblique, batchFiles, sortRows, batchTotals, batchArea, batchCsv, modelFailure, fieldSummary, villageEstimate } from './batch-data.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, digits = 0) => Number.isFinite(n) ? n.toLocaleString('en', { maximumFractionDigits: digits }) : '—';
const showY = y => y.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const STATUS = { queued: 'Queued', reading: 'Reading', scanning: 'Scanning', scanned: 'Scanned', oblique: 'Skipped · looks oblique', failed: 'Could not scan', stopped: 'Not scanned' };

// hooks: settings(), busy(), setBusy(flag), openPhoto(file, result), download(data, name, type)
export function mountBatch(page, hooks) {
  page.innerHTML = `
    <section class="batch-hero">
      <div><div class="eyebrow">WHOLE FLIGHTS · ON THIS DEVICE</div><h2>Scan every photo in one run.</h2>
        <p>Choose a folder or several photos. Each one is read, checked for an oblique view, scanned and released before the next, so large flights fit in memory. Nothing is uploaded.</p></div>
      <div class="batch-pick">
        <label class="button primary">Choose photos<input type="file" id="batch-files" accept=".jpg,.jpeg,.png,.webp,.tif,.tiff" multiple hidden /></label>
        <label class="button">Choose a folder<input type="file" id="batch-folder" webkitdirectory multiple hidden /></label>
        <small id="batch-picked">No photos chosen</small>
      </div>
    </section>
    <section class="batch-controls">
      <label>Location · factor Y<select id="batch-place"></select></label>
      <label class="check-label"><input type="checkbox" id="batch-skip" checked /> Skip photos that look oblique</label>
      <div class="batch-actions"><button class="button primary" id="batch-start" disabled>Scan photos</button><button class="text-button" id="batch-cancel" hidden>Stop after this photo</button></div>
      <p class="batch-help">${MODEL.label} outlines the panels in every photo, then real area = Y × the outlined area. Automatic location reads each photo's position on this device and never stores it. Changing the location updates every result without rescanning. A photo is skipped when at least half of its top strip looks like sky. Results stay in this tab until you reload.</p>
    </section>
    <div class="batch-progress" id="batch-progress" hidden><div><span class="spinner"></span><span id="batch-progress-text"></span><strong id="batch-progress-percent"></strong></div><progress id="batch-progress-value" max="1" value="0"></progress></div>
    <section class="batch-results" id="batch-results" hidden>
      <div class="metric-grid equation" id="batch-totals"></div>
      <div class="batch-plot-card"><div class="batch-plot-head"><div><div class="eyebrow">COVERAGE BY PHOTO</div><h3>Where the panels are</h3></div>
        <label>Order<select id="batch-order"><option value="flight">Flight order</option><option value="coverage">Highest coverage</option><option value="regions">Most regions</option></select></label></div>
        <div class="batch-plot" id="batch-plot" aria-hidden="true"></div>
        <p class="small-note">Bars show the share of each photo covered by solar panels, with Y applied. Overlapping photos can show the same roofs.</p></div>
      <details class="batch-plot-card batch-field"><summary>Field check and village estimate</summary>
        <div class="eyebrow">FIELD CHECK · SOLAR DENSITY</div><h3>Compare with a field sheet</h3>
        <p class="small-note">Solar density is real panel area ÷ photo area. To check it against a field sheet, enter the roof groups counted on each photo in the table below, with the group size and photo ground area used on the sheet.</p>
        <div class="batch-field-grid">
          <label>Group size (m)<span class="input-pair"><input id="field-w" type="number" min="0" step="any" value="13" aria-label="Group width in metres" /> × <input id="field-h" type="number" min="0" step="any" value="8" aria-label="Group length in metres" /></span></label>
          <label>Photo ground area (m²)<input id="field-area" type="number" min="0" step="any" placeholder="For example 32500" /></label>
        </div>
        <p class="small-note" id="field-footprint" hidden></p>
        <p class="batch-field-result" id="field-summary" role="status"></p>
        <div class="eyebrow">VILLAGE ESTIMATE</div><h3>Scale density to a whole area</h3>
        <p class="small-note">Mean density × village area gives panel area. Module area turns that into panels. For replacement, enter the area of older panels, such as the older survey's footprint, with the share replaced and the mass of one panel. Every value is your assumption.</p>
        <div class="batch-field-grid">
          <label>Density to use<select id="village-source"><option value="model">Mean from photos (× Y)</option><option value="field">Field-sheet mean</option></select></label>
          <label>Village area (m²)<input id="village-area" type="number" min="0" step="any" placeholder="For example 140000" /></label>
          <label>Module area (m²)<input id="village-module" type="number" min="0" step="any" value="1.5" /></label>
          <label>Older panels' area (m²)<input id="village-older" type="number" min="0" step="any" placeholder="For example 1300" /></label>
          <label>Share replaced (%)<input id="village-share" type="number" min="0" max="100" step="any" value="10" /></label>
          <label>Mass per panel (kg)<input id="village-mass" type="number" min="0" step="any" value="15" /></label>
        </div>
        <p class="batch-field-result" id="village-result" role="status"></p>
      </details>
      <div class="inventory-card"><div class="inventory-heading"><div><div class="eyebrow">EVERY PHOTO</div><h2>Batch results</h2><p>Open a photo to review its outlines, trace missed panels and export it.</p></div>
        <button class="button small" id="batch-csv">Export CSV ↓</button></div>
        <div class="table-scroll"><table class="batch-table"><thead><tr><th>Photo</th><th>Date</th><th>Status</th><th>Regions</th><th>Area in image</th><th>Y</th><th>Real panel area</th><th>Field groups</th><th></th></tr></thead><tbody id="batch-rows"></tbody></table></div></div>
    </section>`;
  const el = id => page.querySelector('#' + id);
  let files = [], rows = [], running = false, stop = false, lastDraw = 0;
  // Redrawing every row after each photo grows quadratically on large surveys.
  // While a batch runs, redraw at most a few times a second; always draw at the end.
  const renderSoon = () => { const now = performance.now(); if (!running || now - lastDraw > 400) { lastDraw = now; render(); } };

  function pick(list) {
    if (running) return;
    files = batchFiles(list);
    el('batch-picked').textContent = files.length ? `${files.length} photo${files.length > 1 ? 's' : ''} · ${fmt(files.reduce((n, f) => n + f.size, 0) / 1e6, 0)} MB` : 'No supported photos found';
    el('batch-start').disabled = !files.length;
  }
  el('batch-files').onchange = e => { pick(e.target.files); e.target.value = ''; };
  el('batch-folder').onchange = e => { pick(e.target.files); e.target.value = ''; };
  el('batch-order').onchange = render;
  el('batch-csv').onclick = () => hooks.download('\uFEFF' + batchCsv(rows, fieldSettings()), 'solar-lens-batch.csv', 'text/csv;charset=utf-8');
  const num = id => el(id).value === '' ? NaN : Number(el(id).value);
  const places = () => { const now = el('batch-place').value || 'auto'; el('batch-place').innerHTML = '<option value="auto">Automatic · from each photo</option>' + [...LOCATIONS, OTHER].map(l => `<option value="${l.id}">${esc(l.title)} · Y ${showY(factorOf(l.id).y)}</option>`).join(''); el('batch-place').value = now; };
  places();
  // Features stay as scanned; a new location changes Y and the drone scale, so only the sums change.
  function measureRow(row) {
    const choice = el('batch-place').value, place = choice === 'auto' ? row.found : choice;
    row.meta = withLocation(row.meta, place);
    if (row.status !== 'scanned') return;
    const image = { meta: row.meta, features: row.features, run: row.run, analyzed: true }, m = summary(image, hooks.settings()), pixel = pixelAreaM2(row.meta);
    Object.assign(row, { regions: m.arrays, coverage: m.coverage, realCoverage: m.realCoverage, measured: m.measured, plan: m.plan, y: row.meta.factor.y,
      gsd: pixel ? Math.sqrt(pixel) : null, footprint: pixel ? pixel * row.width * row.height : null });
  }
  const remeasure = () => { for (const row of rows) if (row.meta) measureRow(row); render(); };
  el('batch-place').onchange = remeasure;
  const fieldSettings = () => ({ groupSize: [num('field-w'), num('field-h')], photoArea: num('field-area') });
  const pct = d => `${(100 * d).toFixed(2)}%`;
  // Field comparison and village estimate redraw on their own, so typing never loses focus.
  function updateField() {
    const s = fieldSummary(rows, fieldSettings());
    const feet = rows.filter(row => row.status === 'scanned' && Number.isFinite(row.footprint));
    const meanFootprint = feet.length ? feet.reduce((sum, row) => sum + row.footprint, 0) / feet.length : null;
    el('field-footprint').hidden = meanFootprint == null;
    if (meanFootprint != null) {
      el('field-footprint').innerHTML = `From the photo scale, each photo covers ≈ ${fmt(meanFootprint)} m² on average (${feet.length} photo${feet.length > 1 ? 's' : ''}). <button class="text-button" id="use-footprint">Use as photo ground area</button>`;
      el('use-footprint').onclick = () => { el('field-area').value = Math.round(meanFootprint); updateField(); };
    }
    el('field-summary').textContent = !s.photos ? 'Scan photos to see their solar density.'
      : `Mean density ${pct(s.modelDensity)} over ${s.photos} scanned photo${s.photos > 1 ? 's' : ''}. ` + (s.checked
        ? `On the ${s.checked} photo${s.checked > 1 ? 's' : ''} with field counts: field ${pct(s.fieldDensity)}, photos ${pct(s.checkedModelDensity)}, mean difference ${(100 * s.meanAbsError).toFixed(2)} points` +
          `${s.correlation != null ? `, correlation ${s.correlation.toFixed(2)}` : ''}${s.regionsPerGroup != null ? `, ${s.regionsPerGroup.toFixed(2)} YOLO regions per field group` : ''}.`
        : 'Enter field groups in the table, plus the group size and photo ground area, to compare.');
    const density = el('village-source').value === 'field' ? s.fieldDensity : s.modelDensity;
    const v = villageEstimate({ density, villageArea: num('village-area'), moduleArea: num('village-module'), olderArea: num('village-older'), replaceShare: num('village-share'), panelMass: num('village-mass') });
    el('village-result').textContent = density == null ? (el('village-source').value === 'field' ? 'Enter field counts to use the field-sheet density.' : 'Scan photos first.')
      : !v ? 'Enter the village area.'
      : `≈ ${fmt(v.solarArea)} m² of panels at ${pct(density)} density` + (v.panels != null ? ` · ≈ ${fmt(v.panels)} panels` : '') +
        (v.olderPanels != null ? ` · older panels ≈ ${fmt(v.olderPanels)}` : '') + (v.replaced != null ? ` · ≈ ${fmt(v.replaced)} replaced` : '') +
        (v.wasteKg != null ? ` · ≈ ${fmt(v.wasteKg)} kg (${fmt(v.wasteKg / 1000, 1)} t) of panels` : '') +
        '. Photos can overlap and the density is a mean, so treat this as a rough screening figure.';
  }
  for (const id of ['field-w', 'field-h', 'field-area', 'village-area', 'village-module', 'village-older', 'village-share', 'village-mass']) el(id).oninput = updateField;
  el('village-source').onchange = updateField;
  el('batch-cancel').onclick = () => { stop = true; el('batch-cancel').disabled = true; el('batch-cancel').textContent = 'Stopping…'; };

  function render() {
    el('batch-results').hidden = !rows.length;
    const totals = batchTotals(rows);
    const empty = rows.filter(row => row.status === 'scanned' && !row.regions).length;
    const area = batchArea(rows), ys = new Set(rows.filter(r => r.status === 'scanned').map(r => r.y));
    const places_ = new Set(rows.filter(r => r.status === 'scanned').map(r => locationById(r.meta?.factor?.location)?.title));
    el('batch-totals').innerHTML = [
      ['Photos scanned', `${fmt(totals.scanned)} <small>of ${fmt(totals.photos)}</small>`, `${totals.skipped ? `${totals.skipped} skipped as oblique` : 'No obliques skipped'}${totals.failed + empty ? ` · ${totals.failed} failed · ${empty} without detections` : ''}`],
      ['Area in the images', area.photos ? `${fmt(area.measured)} <small>m²</small>` : '—', `${fmt(totals.regions)} regions YOLO outlined`],
      ['Factor Y', ys.size === 1 ? showY([...ys][0]) : ys.size ? 'By photo' : '—', [...places_].join(', ') || 'From each photo’s location', '×'],
      ['Real panel area', area.photos ? `${fmt(area.real)} <small>m²</small>` : '—', area.photos ? `Sum of ${area.photos} photo${area.photos > 1 ? 's' : ''} · overlapping photos repeat roofs` : 'Needs a photo scale', '='],
    ].map(([name, value, note, sign]) => `<article class="metric-card${sign === '=' ? ' result' : ''}">${sign ? `<b class="sign" aria-hidden="true">${sign}</b>` : ''}<div class="metric-top">${name}</div><div class="metric-value">${value}</div><div class="metric-compare">${note}</div></article>`).join('');
    const ordered = sortRows(rows, el('batch-order').value);
    const max = Math.max(...rows.map(r => r.realCoverage || 0), .01);
    el('batch-plot').replaceChildren(...ordered.map(row => {
      const bar = document.createElement('button');
      bar.className = `batch-bar ${row.status}`;
      bar.style.setProperty('--bar', `${row.status === 'scanned' ? Math.max(2, row.realCoverage / max * 100) : 4}%`);
      bar.title = `${row.name} · ${STATUS[row.status]}${row.status === 'scanned' ? ` · ${row.realCoverage.toFixed(2)}% · ${row.regions} regions` : ''}`;
      bar.setAttribute('aria-label', bar.title);
      bar.onclick = () => page.querySelector(`[data-batch-row="${rows.indexOf(row)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return bar;
    }));
    el('batch-rows').innerHTML = ordered.map(row => {
      const i = rows.indexOf(row);
      return `<tr data-batch-row="${i}" class="${row.status}"><td><div class="batch-photo">${row.thumb ? `<img src="${row.thumb}" alt="" loading="lazy" />` : '<span class="batch-thumb"></span>'}<span><strong>${esc(row.name)}</strong><small>${row.width ? `${fmt(row.width)} × ${fmt(row.height)} px` : ''}${Number.isFinite(row.sky) ? ` · sky ${(row.sky * 100).toFixed(0)}%` : ''}</small></span></div></td>
        <td>${esc(row.date || '—')}</td><td><span class="status-pill ${row.status === 'scanned' ? 'reviewed' : row.status === 'failed' ? 'excluded' : ''}">${STATUS[row.status]}</span>${row.note ? `<small class="batch-note">${esc(row.note)}</small>` : ''}</td>
        <td>${row.status === 'scanned' ? fmt(row.regions) : '—'}</td><td>${row.status !== 'scanned' ? '—' : Number.isFinite(row.measured) ? `${fmt(row.measured)} m²` : `${row.coverage.toFixed(2)}% of photo`}</td>
        <td>${row.status === 'scanned' ? `${showY(row.y)}<small class="batch-note">${esc(locationById(row.meta.factor.location)?.title)}</small>` : '—'}</td>
        <td>${row.status !== 'scanned' ? '—' : Number.isFinite(row.plan) ? `<strong>${fmt(row.plan)} m²</strong>` : `<strong>${row.realCoverage.toFixed(2)}%</strong> of photo`}</td>
        <td>${row.status === 'scanned' ? `<input class="field-groups" type="number" min="0" step="1" data-field-groups="${i}" value="${Number.isFinite(row.fieldGroups) ? row.fieldGroups : ''}" aria-label="Field roof groups for ${esc(row.name)}" ${running ? 'disabled' : ''} />` : ''}</td>
        <td><button class="review-button" data-batch-open="${i}" ${running ? 'disabled' : ''}>Open ${row.status === 'scanned' ? 'results' : 'photo'} →</button></td></tr>`;
    }).join('');
    page.querySelectorAll('[data-field-groups]').forEach(input => input.oninput = () => {
      const value = input.value === '' ? NaN : Number(input.value);
      rows[+input.dataset.fieldGroups].fieldGroups = Number.isInteger(value) && value >= 0 ? value : undefined;
      updateField();
    });
    updateField();
    page.querySelectorAll('[data-batch-open]').forEach(b => b.onclick = () => {
      const row = rows[+b.dataset.batchOpen];
      hooks.openPhoto(row.file, row.status === 'scanned' ? { features: row.features, run: row.run, meta: row.meta } : null, { place: row.meta?.factor?.location });
    });
  }

  function progress(done, fraction, text) {
    const value = (done + fraction) / rows.length;
    el('batch-progress-value').value = value;
    el('batch-progress-percent').textContent = Math.round(value * 100) + '%';
    el('batch-progress-text').textContent = text;
  }

  el('batch-start').onclick = async () => {
    if (running || !files.length) return;
    if (hooks.busy()) return hooks.toast('Finish the current detection or photo upload first.');
    const skip = el('batch-skip').checked;
    running = true; stop = false; hooks.setBusy(true);
    rows = files.map(file => ({ file, name: file.name, status: 'queued' }));
    for (const id of ['batch-start', 'batch-files', 'batch-folder', 'batch-place', 'batch-skip']) el(id).disabled = true;
    el('batch-cancel').hidden = false; el('batch-cancel').disabled = false; el('batch-cancel').textContent = 'Stop after this photo';
    el('batch-progress').hidden = false; render();
    try {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (stop) { row.status = 'stopped'; continue; }
        let image;
        try {
          row.status = 'reading'; progress(i, 0, `Reading ${row.name}`); renderSoon();
          image = await openImage(row.file);
          Object.assign(row, { date: image.date, width: image.meta.width, height: image.meta.height, meta: { ...image.meta, original: false }, found: image.meta.factor.location });
          const w = Math.min(240, image.meta.width), h = Math.max(1, Math.round(w * image.meta.height / image.meta.width));
          const small = await image.read([0, 0, image.meta.width, image.meta.height], w, h);
          row.sky = skyShare(small.getContext('2d').getImageData(0, 0, w, h).data, w, h);
          row.thumb = small.toDataURL('image/jpeg', .7); small.width = small.height = 0;
          if (skip && !/\.tiff?$/i.test(row.name) && looksOblique(row.sky)) { row.status = 'oblique'; continue; }
          row.status = 'scanning'; renderSoon();
          const source = await prepareDetectionImage(image);
          const result = await detect(source, (p, text) => progress(i, p, `${i + 1} of ${rows.length} · ${text}`));
          Object.assign(row, { status: 'scanned', features: result.features, run: result.run, note: result.features.length ? '' : 'No regions detected. ' + emptyReason(result.run) });
          measureRow(row);
        } catch (e) {
          if (e.message === 'Detection cancelled.') { row.status = 'stopped'; stop = true; }
          else {
            row.status = 'failed'; row.note = e.message.slice(0, 200);
            // A detector that cannot load fails every photo the same way. Stop instead.
            if (modelFailure(e.message)) { stop = true; row.note = 'The detector could not load, so the batch stopped. Reload the page and try again. ' + row.note; }
          }
        } finally { releaseImage(image); renderSoon(); }
      }
    } finally {
      running = false; hooks.setBusy(false);
      for (const id of ['batch-start', 'batch-files', 'batch-folder', 'batch-place', 'batch-skip']) el(id).disabled = false;
      el('batch-start').disabled = !files.length; el('batch-cancel').hidden = true; el('batch-progress').hidden = true;
      render();
      const t = batchTotals(rows);
      hooks.toast(`Batch finished: ${t.scanned} scanned, ${t.skipped} skipped as oblique${t.failed ? `, ${t.failed} failed` : ''}.`);
    }
  };
  // Y can change on another page. Bring the list and every scanned row up to date when this one reopens.
  return { get running() { return running; }, refresh() { if (!running) { places(); remeasure(); } } };
}
