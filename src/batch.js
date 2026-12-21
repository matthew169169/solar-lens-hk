import './batch.css';
import { needsAerial, emptyReason } from './scan-safety.js';
import { MODELS } from './models.js';
import { normalizeSettings } from './project-data.js';
import { openImage, prepareDetectionImage, releaseImage } from './imagery.js';
import { detect } from './detector.js';
import { summary } from './geometry.js';
import { skyShare, looksOblique, batchFiles, sortRows, batchTotals, batchCsv, modelFailure, fieldSummary, villageEstimate } from './batch-data.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, digits = 0) => Number.isFinite(n) ? n.toLocaleString('en', { maximumFractionDigits: digits }) : '—';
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
      <label>Detector<select id="batch-detector"><option value="drone">Drone · HLY v4</option><option value="aerial">Aerial · YOLOv8s</option></select></label>
      <label class="check-label"><input type="checkbox" id="batch-skip" checked /> Skip photos that look oblique</label>
      <div class="batch-actions"><button class="button primary" id="batch-start" disabled>Scan photos</button><button class="text-button" id="batch-cancel" hidden>Stop after this photo</button></div>
      <p class="batch-help">Oblique check: a photo is skipped when at least half of its top strip looks like sky. Drone scans cap the long edge at 1,536 px. Wide survey TIFFs use the aerial detector automatically. Results stay in this tab until you reload.</p>
    </section>
    <div class="batch-progress" id="batch-progress" hidden><div><span class="spinner"></span><span id="batch-progress-text"></span><strong id="batch-progress-percent"></strong></div><progress id="batch-progress-value" max="1" value="0"></progress></div>
    <section class="batch-results" id="batch-results" hidden>
      <div class="metric-grid" id="batch-totals"></div>
      <div class="batch-plot-card"><div class="batch-plot-head"><div><div class="eyebrow">COVERAGE BY PHOTO</div><h3>Where the panels are</h3></div>
        <label>Order<select id="batch-order"><option value="flight">Flight order</option><option value="coverage">Highest coverage</option><option value="regions">Most regions</option></select></label></div>
        <div class="batch-plot" id="batch-plot" aria-hidden="true"></div>
        <p class="small-note">Bars show the share of each photo covered by detected solar regions. Overlapping photos can show the same roofs, so do not add them up.</p></div>
      <div class="batch-plot-card batch-field">
        <div class="eyebrow">FIELD CHECK · SOLAR DENSITY</div><h3>Compare with a field sheet</h3>
        <p class="small-note">Solar density is panel area ÷ photo area. The model's density is its coverage, so it needs no scale. To check it against a field sheet, enter the roof groups counted on each photo in the table below, with the group size and photo ground area used on the sheet.</p>
        <div class="batch-field-grid">
          <label>Group size (m)<span class="input-pair"><input id="field-w" type="number" min="0" step="any" value="6" aria-label="Group width in metres" /> × <input id="field-h" type="number" min="0" step="any" value="6" aria-label="Group length in metres" /></span></label>
          <label>Photo ground area (m²)<input id="field-area" type="number" min="0" step="any" placeholder="For example 32500" /></label>
        </div>
        <p class="batch-field-result" id="field-summary" role="status"></p>
        <div class="eyebrow">VILLAGE ESTIMATE</div><h3>Scale density to a whole area</h3>
        <p class="small-note">Mean density × village area gives panel area. Module area turns that into panels. For replacement, enter the area of older panels, such as the older survey's footprint, with the share replaced and the mass of one panel. Every value is your assumption.</p>
        <div class="batch-field-grid">
          <label>Density to use<select id="village-source"><option value="model">Model mean</option><option value="field">Field-sheet mean</option></select></label>
          <label>Village area (m²)<input id="village-area" type="number" min="0" step="any" placeholder="For example 140000" /></label>
          <label>Module area (m²)<input id="village-module" type="number" min="0" step="any" value="1.5" /></label>
          <label>Older panels' area (m²)<input id="village-older" type="number" min="0" step="any" placeholder="For example 1300" /></label>
          <label>Share replaced (%)<input id="village-share" type="number" min="0" max="100" step="any" value="10" /></label>
          <label>Mass per panel (kg)<input id="village-mass" type="number" min="0" step="any" value="15" /></label>
        </div>
        <p class="batch-field-result" id="village-result" role="status"></p>
      </div>
      <div class="inventory-card"><div class="inventory-heading"><div><div class="eyebrow">EVERY PHOTO</div><h2>Batch results</h2><p>Open a photo to review its outlines, trace missed panels and export it.</p></div>
        <button class="button small" id="batch-csv">Export CSV ↓</button></div>
        <div class="table-scroll"><table class="batch-table"><thead><tr><th>Photo</th><th>Date</th><th>Status</th><th>Regions</th><th>Coverage</th><th>Field groups</th><th></th></tr></thead><tbody id="batch-rows"></tbody></table></div></div>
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
    if (files.length) el('batch-detector').value = files.every(f => /\.tiff?$/i.test(f.name)) ? 'aerial' : 'drone';
  }
  el('batch-files').onchange = e => { pick(e.target.files); e.target.value = ''; };
  el('batch-folder').onchange = e => { pick(e.target.files); e.target.value = ''; };
  el('batch-order').onchange = render;
  el('batch-csv').onclick = () => hooks.download('\uFEFF' + batchCsv(rows, fieldSettings()), 'solar-lens-batch.csv', 'text/csv;charset=utf-8');
  const num = id => el(id).value === '' ? NaN : Number(el(id).value);
  const fieldSettings = () => ({ groupSize: [num('field-w'), num('field-h')], photoArea: num('field-area') });
  const pct = d => `${(100 * d).toFixed(2)}%`;
  // Field comparison and village estimate redraw on their own, so typing never loses focus.
  function updateField() {
    const s = fieldSummary(rows, fieldSettings());
    el('field-summary').textContent = !s.photos ? 'Scan photos to see their solar density.'
      : `Model mean density ${pct(s.modelDensity)} over ${s.photos} scanned photo${s.photos > 1 ? 's' : ''}. ` + (s.checked
        ? `On the ${s.checked} photo${s.checked > 1 ? 's' : ''} with field counts: field ${pct(s.fieldDensity)}, model ${pct(s.checkedModelDensity)}, mean difference ${(100 * s.meanAbsError).toFixed(2)} points` +
          `${s.correlation != null ? `, correlation ${s.correlation.toFixed(2)}` : ''}${s.regionsPerGroup != null ? `, ${s.regionsPerGroup.toFixed(2)} model regions per field group` : ''}.`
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
    el('batch-totals').innerHTML = [
      ['Photos scanned', `${fmt(totals.scanned)} <small>of ${fmt(totals.photos)}</small>`, totals.skipped ? `${totals.skipped} skipped as oblique` : 'No obliques skipped'],
      ['Solar regions', fmt(totals.regions), 'Summed per photo · overlaps repeat roofs'],
      ['Mean coverage', `${fmt(totals.meanCoverage, 2)} <small>%</small>`, 'Of scanned photo pixels'],
      ['Needs attention', fmt(totals.failed + empty), `${totals.failed} failed · ${empty} without detections`],
    ].map(([name, value, note]) => `<article class="metric-card"><div class="metric-top">${name}</div><div class="metric-value">${value}</div><div class="metric-compare">${note}</div></article>`).join('');
    const ordered = sortRows(rows, el('batch-order').value);
    const max = Math.max(...rows.map(r => r.coverage || 0), .01);
    el('batch-plot').replaceChildren(...ordered.map(row => {
      const bar = document.createElement('button');
      bar.className = `batch-bar ${row.status}`;
      bar.style.setProperty('--bar', `${row.status === 'scanned' ? Math.max(2, row.coverage / max * 100) : 4}%`);
      bar.title = `${row.name} · ${STATUS[row.status]}${row.status === 'scanned' ? ` · ${row.coverage.toFixed(2)}% · ${row.regions} regions` : ''}`;
      bar.setAttribute('aria-label', bar.title);
      bar.onclick = () => page.querySelector(`[data-batch-row="${rows.indexOf(row)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return bar;
    }));
    el('batch-rows').innerHTML = ordered.map(row => {
      const i = rows.indexOf(row);
      return `<tr data-batch-row="${i}" class="${row.status}"><td><div class="batch-photo">${row.thumb ? `<img src="${row.thumb}" alt="" loading="lazy" />` : '<span class="batch-thumb"></span>'}<span><strong>${esc(row.name)}</strong><small>${row.width ? `${fmt(row.width)} × ${fmt(row.height)} px` : ''}${Number.isFinite(row.sky) ? ` · sky ${(row.sky * 100).toFixed(0)}%` : ''}</small></span></div></td>
        <td>${esc(row.date || '—')}</td><td><span class="status-pill ${row.status === 'scanned' ? 'reviewed' : row.status === 'failed' ? 'excluded' : ''}">${STATUS[row.status]}</span>${row.note ? `<small class="batch-note">${esc(row.note)}</small>` : ''}</td>
        <td>${row.status === 'scanned' ? fmt(row.regions) : '—'}</td><td>${row.status === 'scanned' ? `${row.coverage.toFixed(2)}%` : '—'}</td>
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
      hooks.openPhoto(row.file, row.status === 'scanned' ? { features: row.features, run: row.run, detector: row.detector } : null);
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
    const detector = el('batch-detector').value, skip = el('batch-skip').checked;
    const settings = normalizeSettings({ detector, threshold: MODELS[detector].threshold }, hooks.settings());
    running = true; stop = false; hooks.setBusy(true);
    rows = files.map(file => ({ file, name: file.name, status: 'queued' }));
    for (const id of ['batch-start', 'batch-files', 'batch-folder', 'batch-detector', 'batch-skip']) el(id).disabled = true;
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
          Object.assign(row, { date: image.date, width: image.meta.width, height: image.meta.height });
          const w = Math.min(240, image.meta.width), h = Math.max(1, Math.round(w * image.meta.height / image.meta.width));
          const small = await image.read([0, 0, image.meta.width, image.meta.height], w, h);
          row.sky = skyShare(small.getContext('2d').getImageData(0, 0, w, h).data, w, h);
          row.thumb = small.toDataURL('image/jpeg', .7); small.width = small.height = 0;
          const survey = needsAerial(image);
          if (skip && !survey && looksOblique(row.sky)) { row.status = 'oblique'; continue; }
          row.status = 'scanning'; renderSoon();
          const source = await prepareDetectionImage(image);
          const useAerial = survey && detector === 'drone';
          const options = useAerial ? { ...settings, detector:'aerial', threshold:MODELS.aerial.threshold } : settings;
          const result = await detect(source, options, (p, text) => progress(i, p, `${i + 1} of ${rows.length} · ${text}`));
          const measured = summary({ meta: image.meta, features: result.features, analyzed: true }, settings);
          Object.assign(row, { status: 'scanned', features: result.features, run: result.run, detector:options.detector,
            note:[useAerial ? 'Wide survey TIFF · aerial detector used.' : '', measured.arrays ? '' : 'No regions detected. ' + emptyReason(result.run)].filter(Boolean).join(' '), regions: measured.arrays, coverage: measured.coverage, plan: measured.plan });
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
      for (const id of ['batch-start', 'batch-files', 'batch-folder', 'batch-detector', 'batch-skip']) el(id).disabled = false;
      el('batch-start').disabled = !files.length; el('batch-cancel').hidden = true; el('batch-progress').hidden = true;
      render();
      const t = batchTotals(rows);
      hooks.toast(`Batch finished: ${t.scanned} scanned, ${t.skipped} skipped as oblique${t.failed ? `, ${t.failed} failed` : ''}.`);
    }
  };
  return { get running() { return running; } };
}
