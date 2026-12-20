import report from '../research/hly/results.json';
import flightFile from '../research/hly/flight.csv?url';
import flightScreen from '../research/hly/flight.csv?raw';
import currentScreen from '../research/hly/v2-screen.csv?raw';
import currentFile from '../research/hly/v2-screen.csv?url';
import currentScores from '../research/hly/v2-scores.json';
import trial from '../research/hly/expanded-validation.json';
import usageFile from '../research/hly/training-usage.csv?url';
import { mountScreen } from './flight-screen.js';
import './flight.css';

const percent = n => (n * 100).toFixed(1) + '%';
const held = report.frames.filter(row => row.holdout);
const average = (key, metric = 'iou') => held.reduce((sum, row) => sum + row[key][metric], 0) / held.length;
const path = polygons => polygons.map(p => 'M' + p.join(' ') + 'Z').join('');
const frames = report.frames.map(row => ({ ...row, ...currentScores[row.frame] }));
const mean = metric => frames.reduce((sum, row) => sum + row.validation[metric], 0) / frames.length;
const label = { validation: 'HLY v2 · held out', deployed: 'HLY v2 · training photo', baseline: 'Aerial · native', matched: 'Aerial · matched scale', holdout: 'HLY v1 · held out', refit: 'HLY v1 · training photo' };

export function mountFlight(page, useDetector, checkDate) {
  const el = selector => page.querySelector(selector);
  let row = frames.find(r => r.holdout), mode = 'validation', records, photo, version = 0;
  page.innerHTML = `
    <div class="flight-banner">
      <div><div class="eyebrow">DRONE · HLY V2 · FOUR VALIDATION FOLDS</div>
        <h2>How closely did the masks match?</h2>
        <p>Each of eight traced photos was held out once. Mask overlap (IoU) measures how much the prediction and trace agree. Photos from this flight may show the same roofs. Accuracy on a separate flight remains unknown.</p>
      </div>
      <div class="flight-scores" id="validation-scores">
        <div><small>Precision</small><strong>${percent(mean('precision'))}</strong></div>
        <div><small>Recall</small><strong>${percent(mean('recall'))}</strong></div>
        <div><small>Mean IoU</small><strong>${percent(mean('iou'))}</strong></div>
      </div>
    </div>
    <div class="flight-frame training-summary">
      <div class="eyebrow">TRAINING DATA · 54 PHOTOS</div>
      <p>HLY v2 learned from eight approximate Hong Lok Yuen traces and 46 Tai Mei Tuk / Tai Po photos labelled by agreement between two models. The other 106 Hong Lok Yuen photos were screened separately. Check the wide views in frames 542 and 577 for missed arrays. Browser resizing can shift the edges and number of regions compared with this offline check.</p>
      <details id="training-check">
        <summary>Did training on all 160 eligible photos help?</summary>
        <p>In four rounds, the expanded model improved on ${trial.improved} of 8 held-out photos. Mean overlap changed from ${percent(trial.mean.current.iou)} to ${percent(trial.mean.expanded.iou)}. A release requires a gain of at least one percentage point and improvements on at least five photos.</p>
        <table>
          <caption>Mask overlap on held-out Hong Lok Yuen photos</caption>
          <thead><tr><th>Frame</th><th>HLY v2</th><th>Expanded</th></tr></thead>
          <tbody>${trial.folds.slice().sort((a, b) => Number(a.frame) - Number(b.frame)).map(r => `
            <tr><th scope="row">${r.frame}</th><td>${percent(r.current.iou)}</td><td>${percent(r.expanded.iou)}</td></tr>`).join('')}</tbody>
        </table>
        <p>Each round used six traces. We withheld the two test images and excluded unlabelled shots within ten frame numbers of either. Nearby views can still share roofs. These results measure agreement with approximate outlines.</p>
        <a class="button small" href="${usageFile}" download="training-usage.csv">Download training records · CSV</a>
      </details>
      <a class="button small" href="${currentFile}" download="hly-v2-screen.csv">Download both flights · CSV</a>
    </div>
    <div class="flight-frame">
      <div class="flight-nav"><strong>Frame</strong><div role="group" aria-label="Flight frame">
        ${report.frames.map(r => `<button data-frame="${r.frame}">${r.frame}</button>`).join('')}
      </div></div>
      <div class="flight-grid">
        <div class="flight-image">
          <svg viewBox="0 0 1536 864" role="img" aria-label="Reference and model outlines in image pixels">
            <image id="flight-photo" width="1536" height="864" />
            <path id="flight-ai" fill="#61e1bf" fill-rule="evenodd" fill-opacity=".62" stroke="#6aead7" stroke-width="2" />
            <path id="flight-trace" fill="none" stroke="#ffcb76" stroke-width="3.5" />
          </svg>
          <div class="flight-tools">
            <label><input type="checkbox" id="trace-visible" checked /> Traced</label>
            <label><input type="checkbox" id="ai-visible" checked /> Predicted</label>
            <button id="attach-frame">Attach original JPEG</button>
            <input type="file" id="flight-file" hidden accept="image/jpeg" />
          </div>
        </div>
        <div class="flight-reading">
          <div class="eyebrow" id="frame-title"></div>
          <select id="flight-model" aria-label="Compare detector output"></select>
          <div id="flight-stats" aria-live="polite"></div>
          <p id="flight-context"></p>
        </div>
      </div>
      <p class="flight-message" role="status" id="flight-message"></p>
    </div>
    <div class="flight-frame flight-screen"></div>
    <div class="flight-notes">
      <article><div class="eyebrow">READING THE RESULTS</div><h3>One roof can contain several regions</h3>
        <p>The field notes assume 7 × 13 m per roof group. That rough estimate includes gaps and roof space. The model outlines connected patches of solar pixels. Area and module counts need calibrated imagery.</p>
        <button class="button primary" id="try-drone">Use drone detector</button>
        <button class="button small" id="flight-weather">Check flight date ↗</button>
      </article>
      <article><div class="eyebrow">ARCHIVE · HLY V1 · ${report.scanned} PHOTOS</div><h3>Earlier two-frame test</h3>
        <p>Six images trained the v1 holdout model. It scored ${percent(average('holdout'))} IoU on frames 501 and 510. Aerial scored ${percent(average('matched'))} at matched scale and ${percent(average('baseline'))} at native resolution. The final v1 model used all eight marked images. Both v1 models used a 0.50 threshold. At matching scale, the drone model found ${percent(average('holdout', 'recall'))} of traced pixels versus ${percent(average('matched', 'recall'))} for aerial. Precision fell from ${percent(average('matched', 'precision'))} to ${percent(average('holdout', 'precision'))}. Image resizing and polygon tracing can change live results slightly. Overlapping frames can repeat the same roofs. Review each frame separately.</p>
        <a class="button" href="${flightFile}" download="hly-flight.csv">Download v1 results · CSV</a>
      </article>
    </div>`;
  const status = text => { el('#flight-message').textContent = text; };
  function renderFrame() {
    for (const button of page.querySelectorAll('[data-frame]'))
      button.setAttribute('aria-pressed', String(button.dataset.frame === row.frame));
    el('#flight-model').innerHTML = Object.entries(label).filter(([key]) => row[key])
      .map(([key, name]) => `<option value="${key}">${name}</option>`).join('');
    el('#flight-model').value = mode;
    el('#frame-title').textContent = 'DJI_0' + row.frame + '.JPG';
    const score = row[mode];
    const values = [
      ['Mask overlap · IoU', percent(score.iou)],
      ['Pixel precision', percent(score.precision)],
      ['Pixel recall', percent(score.recall)],
      ['Traced coverage', row.tracedCoverage.toFixed(2) + '%'],
      ['Predicted coverage', score.coverage.toFixed(2) + '%'],
      ['Connected regions', score.regions],
      ['Manual roof groups', row.groups],
      ['Rough roof estimate', (row.groups * 91).toLocaleString('en') + ' m²'],
    ];
    el('#flight-stats').innerHTML = values.map(([key, value]) =>
      `<div><span>${key}</span><strong>${value}</strong></div>`).join('');
    el('#flight-context').textContent = mode === 'validation'
      ? 'This fold model learned from six other traces and 46 model-labelled photos. The selected photo was held out.'
      : mode === 'deployed' ? 'The live v2 model trained on this image. Use the held-out view to judge performance.'
      : mode === 'refit' ? 'Training example from the earlier v1 model.'
      : mode === 'holdout' ? 'This frame was excluded from the six-image training run.'
      : mode === 'matched' ? 'Aerial detector at 1,536 px with the same 100-pixel minimum as the drone model.'
      : 'Aerial detector at native resolution with a 12-pixel minimum.';
    if (records) {
      el('#flight-trace').setAttribute('d', path(records[row.frame].traced));
      el('#flight-ai').setAttribute('d', path(records[row.frame][mode]));
    }
  }
  function resetPhoto() {
    version++;
    el('#flight-photo').removeAttribute('href');
    if (photo) URL.revokeObjectURL(photo);
    photo = null;
    el('#attach-frame').textContent = 'Attach original JPEG';
    status('Simplified outlines only. Attach the matching original to inspect the roofs locally. Photos stay on this device.');
  }
  for (const button of page.querySelectorAll('[data-frame]')) button.onclick = () => {
    if (row.frame === button.dataset.frame) return;
    resetPhoto();
    row = frames.find(r => r.frame === button.dataset.frame);
    if (mode === 'holdout' || mode === 'refit') mode = row.holdout ? 'holdout' : 'refit';
    renderFrame();
  };
  el('#flight-model').onchange = e => { mode = e.target.value; renderFrame(); };
  el('#trace-visible').onchange = e => el('#flight-trace').style.display = e.target.checked ? '' : 'none';
  el('#ai-visible').onchange = e => el('#flight-ai').style.display = e.target.checked ? '' : 'none';
  el('#try-drone').onclick = useDetector;
  el('#flight-weather').onclick = checkDate;
  el('#attach-frame').onclick = () => photo ? resetPhoto() : el('#flight-file').click();
  el('#flight-file').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !records) return;
    if (file.size > 20e6) return status('Choose the original DJI JPEG for this frame.');
    const token = ++version;
    try {
      const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
      if (token !== version) return;
      const digest = [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2,'0')).join('');
      if (digest !== records[row.frame].sha256) return status('Photo mismatch. Choose the unedited original for frame ' + row.frame + '.');
      photo = URL.createObjectURL(file);
      el('#flight-photo').setAttribute('href', photo);
      el('#attach-frame').textContent = 'Remove photo';
      status('Original verified locally. Toggle each layer to inspect the match.');
    } catch {
      if (token === version) status('Cannot verify this photo. Use the HTTPS site or localhost.');
    }
  };
  mountScreen(el('.flight-screen'), flightScreen, currentScreen, (frame, selectedMode) => {
    const button = el('[data-frame="' + frame + '"]');
    button.click();
    mode = selectedMode;
    renderFrame();
    button.focus({ preventScroll:true });
    el('.flight-nav').scrollIntoView({ block:'start' });
  });
  renderFrame();
  resetPhoto();
  el('#attach-frame').disabled = true;
  return async () => {
    if (records) return;
    try {
      const [archive, current] = await Promise.all([
        import('../research/hly/overlays.json'), import('../research/hly/v2-overlays.json'),
      ]);
      records = Object.fromEntries(frames.map(({ frame }) => [frame, { ...archive.default[frame], ...current.default[frame] }]));
      renderFrame();
      el('#attach-frame').disabled = false;
    } catch {
      status('Outlines could not load. Reopen Flight check to try again.');
    }
  };
}
