import './factors.css';
import { LOCATIONS, OTHER, KNOWN_PANEL, factorOf, panelSize, setPanelSize, placeRange, trainedPanels } from './factor.js';

const fmt = (n, digits = 0) => n.toLocaleString('en', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const size = () => panelSize().map(v => +v.toFixed(2)).join(' × ') + ' m';

// The page behind factor Y: each station's trained Y, how it was checked, and the real panel size.
export function mountFactors(page, openStudy, onChange) {
  const show = () => {
    const [w, l] = panelSize(), real = w * l, example = LOCATIONS.find(p => p.id === 'taipo'), y = factorOf(example.id).y;
    const rows = LOCATIONS.map(p => ({ ...p, factor: factorOf(p.id), range: placeRange(p), panels: trainedPanels(p) }));
    const max = Math.max(1.5, ...rows.flatMap(r => [r.factor.y, r.range[1]])) * 1.05, at = v => `${Math.min(100, v / max * 100).toFixed(2)}%`;
    const ticks = Array.from({ length: 5 }, (_, i) => i * (max > 8 ? Math.ceil(max / 4) : max > 4 ? 2 : 1)).filter(v => v <= max);
    page.innerHTML = `
    <section class="factor-hero"><div><div class="eyebrow">FROM PHOTO TO REAL AREA</div><h2>Each station has its own trained Y.</h2>
      <p>YOLO outlines the panels in a new photo and the app adds up their area. Multiplying by the station's Y gives the real panel area. Y was trained on ${fmt(rows.reduce((n, r) => n + r.panels, 0))} panels, each counted as ${size()} or ${fmt(real)} m².</p></div>
      <div class="formula">Real panel area = Y × area YOLO outlines<small>${example.title}: 1,000 m² in the photo × ${fmt(y, 2)} = ${fmt(1000 * y)} m² real</small></div></section>
    <section class="factor-card"><div class="eyebrow">ONE Y FOR EACH STATION</div><h3>Factor Y by station</h3>
      <p>The dot is Y and the bar its 95% range. At the dashed line, Y = 1, the outlined area and the real area are equal. For the typical error, Y was trained on half of a station's data and tested on the other half.</p>
      <div class="factor-row head"><span>Station</span><span class="factor-scale">${ticks.map(v => `<span style="left:${at(v)}">${v}</span>`).join('')}</span><span>Y</span><span class="sum">Trained on</span><span class="err">Typical error</span><span></span></div>
      ${rows.map(p => `<div class="factor-row ${p.weak ? 'weak' : ''}"><span><strong>${p.title}</strong>${p.weak ? '<span class="factor-tag">WEAK</span>' : ''}${p.factor.source === 'yours' ? '<span class="factor-tag">YOUR Y</span>' : ''}</span>
        <span class="factor-track" style="--one:${at(1)};--low:${at(p.range[0])};--span:${at(p.range[1] - p.range[0])};--at:${at(p.factor.y)}" role="img" aria-label="Y ${p.factor.y}, range ${p.range[0]} to ${p.range[1]}"><i></i><b></b><u></u></span>
        <span class="y">${fmt(p.factor.y, 2)}</span><span class="sum">${fmt(p.panels)} panels, survey${p.photos ? ` + ${p.photos} photos` : ''}</span><span class="err">${fmt(p.error * 100)}%</span><button class="text-button" data-place="${p.id}">Open study</button></div>`).join('')}
      <div class="factor-row"><span><strong>${OTHER.title}</strong></span><span class="factor-scale"></span><span class="y">${fmt(factorOf(OTHER.id).y, 2)}</span><span class="sum">The middle of ten stations</span><span class="err">${fmt(OTHER.error * 100)}%</span><span></span></div></section>
    <section class="factor-card"><div class="eyebrow">WHOLE PROJECT</div><h3>Real panel size</h3><p>Every built-in Y is recalculated from this size.</p>
      <form class="factor-size" id="panel-size"><label>Width (m)<input id="panel-width" type="number" min="0.1" step="any" value="${w}" /></label><label>Length (m)<input id="panel-length" type="number" min="0.1" step="any" value="${l}" /></label>
      <button class="button primary" type="submit">Apply to every station</button>${w === KNOWN_PANEL[0] && l === KNOWN_PANEL[1] ? '' : `<button class="text-button" type="button" id="panel-reset">Back to ${KNOWN_PANEL.join(' × ')} m</button>`}</form><p id="panel-message" role="status"></p></section>
    <div class="factor-notes">
      <article class="factor-card"><div class="eyebrow">TRAINING</div><h3>Known panels ÷ outlined area</h3><p>Panel groups were counted on the 11 current surveys and 160 drone photos: your field marks on 14 photos, and regions checked by eye on the rest. Each group counts as one ${size()} panel. Drone photos overlap, so some roofs are counted in several photos. Continuous arrays over 200 m², mostly HAECO's hangar roofs, count at their own size.</p></article>
      <article class="factor-card"><div class="eyebrow">VALIDATION</div><h3>14 field photos kept out of training</h3><p>With 13 × 8 m panels, Y × YOLO area came within 2% of the marked panels in total, and was typically 11% off on one photo. The largest miss was 41%, on a photo with three panels. The rule for counting groups was chosen with these photos in view, so a new marked flight would be a stricter test.</p></article>
      <article class="factor-card"><div class="eyebrow">CHECK THE PANEL SIZE</div><h3>One outline is often half a roof</h3><p>The solar modules in the photos confirm the photos' scale, and by that scale one outlined group is usually about 8 × 6 m. A whole village-house roof, often outlined as two halves, is about 11–13 × 6–8 m. Counting each outline as 13 × 8 m can therefore make a station's Y up to about twice too high. In Comparison, the solar-module check shows both areas, and you can mark a panel you know or use the module size instead.</p></article>
      <article class="factor-card"><div class="eyebrow">LIMITS</div><h3>Whole photos, recent photos</h3><p>Y covers false finds and missed panels on average, so one roof can be well off. It was trained on 2025–26 photos. In the 2016–17 photos only about 2% of the outlined area was solar, so those were checked region by region. HAECO, Yau Ma Tei and Wan Chai have few panels to train on and the largest errors.</p></article>
    </div>`;
    page.querySelectorAll('[data-place]').forEach(b => b.onclick = () => openStudy(b.dataset.place));
    const apply = (width, length) => {
      try { setPanelSize(width, length); } catch (e) { page.querySelector('#panel-message').textContent = e.message; return; }
      onChange(); show(); page.querySelector('#panel-message').textContent = `Every station now uses ${size()}.`;
    };
    page.querySelector('#panel-size').onsubmit = e => { e.preventDefault(); apply(page.querySelector('#panel-width').value, page.querySelector('#panel-length').value); };
    const reset = page.querySelector('#panel-reset'); if (reset) reset.onclick = () => apply(...KNOWN_PANEL);
  };
  return show;
}
