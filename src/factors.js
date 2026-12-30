import './factors.css';
import { LOCATIONS, OTHER, KNOWN_PANEL, factorOf } from './factor.js';

const fmt = (n, digits = 0) => n.toLocaleString('en', { maximumFractionDigits: digits, minimumFractionDigits: digits });
const MAX = 1.25, at = v => `${Math.min(100, v / MAX * 100).toFixed(2)}%`;
const sum = key => LOCATIONS.reduce((n, l) => n + l[key], 0);

// The page behind factor Y: every location's value, its range, and how it was trained.
export function mountFactors(page, openStudy) {
  return () => {
    const older = LOCATIONS.reduce((n, l) => ({ yolo: n.yolo + l.older.yolo, real: n.real + l.older.real }), { yolo: 0, real: 0 });
    page.innerHTML = `
    <section class="factor-hero"><div><div class="eyebrow">ONE NUMBER FOR EACH PLACE</div><h2>From outlined area to real area.</h2>
      <p>YOLO outlines panels the same way in every photo, but how much of that is real solar depends on the place: roof styles, glass houses, shadows. Y is that correction, trained once for each location and applied to every new photo taken there.</p></div>
      <div class="formula">Real area = Y × area in the image<small>Hong Lok Yuen: ${fmt(1000)} m² outlined × ${fmt(LOCATIONS.find(l => l.id === 'honglokyuen').y, 2)} = ${fmt(1000 * LOCATIONS.find(l => l.id === 'honglokyuen').y)} m² real</small></div></section>
    <section class="factor-card"><div class="eyebrow">TRAINED VALUES</div><h3>Factor Y by location</h3>
      <p>The dot is Y and the bar its 95% range. Left of the dashed line, YOLO outlines more than the real area. Right of it, YOLO misses some.</p>
      <div class="factor-row head"><span>Location</span><span class="factor-scale">${[0, .5, 1].map(v => `<span style="left:${at(v)}">${v}</span>`).join('')}</span><span>Y</span><span class="sum">Real ÷ outlined, m²</span><span></span></div>
      ${LOCATIONS.map(l => { const f = factorOf(l.id); return `<div class="factor-row ${l.weak ? 'weak' : ''}"><span><strong>${l.title}</strong>${l.weak ? '<span class="factor-tag">WEAK</span>' : ''}${f.source === 'yours' ? '<span class="factor-tag">YOUR Y</span>' : ''}</span>
        <span class="factor-track" style="--one:${at(1)};--low:${at(l.low)};--span:${at(l.high - l.low)};--at:${at(f.y)}" role="img" aria-label="Y ${f.y}, range ${l.low} to ${l.high}"><i></i><b></b><u></u></span>
        <span class="y">${fmt(f.y, 2)}</span><span class="sum">${fmt(l.real)} ÷ ${fmt(l.yolo)}${l.dronePhotos ? ` + ${l.dronePhotos} drone photos` : ''}</span><button class="text-button" data-place="${l.id}">Open study</button></div>`; }).join('')}
      <div class="factor-row"><span><strong>${OTHER.title}</strong></span><span class="factor-scale"></span><span class="y">${fmt(factorOf(OTHER.id).y, 2)}</span><span class="sum">Middle of the ten reliable places</span><span></span></div></section>
    <div class="factor-notes">
      <article class="factor-card"><div class="eyebrow">HOW Y WAS TRAINED</div><h3>${fmt(sum('real'))} m² checked by eye</h3><p>On each 2025–26 survey, every region YOLO proposed, even at a very low cutoff, was looked at on the full-resolution photo and marked solar or not. Y is the real panel area divided by the area YOLO outlines. Another ${fmt(sum('unsure'))} m², mostly in Yau Ma Tei, was too unclear to judge and was left out. Hong Lok Yuen, Tai Mei Tuk and Tai Po also use ${LOCATIONS.reduce((n, l) => n + (l.dronePhotos || 0), 0)} drone photos, so one Y serves both kinds of photo there.</p></article>
      <article class="factor-card"><div class="eyebrow">HOW FAR TO TRUST IT</div><h3>About ±5% for a whole photo</h3><p>Training on half of a survey predicted the other half within 2–8% at ten locations. Y corrects a total, not one roof, so small crops vary more. Wan Chai is weak because YOLO mostly outlines cooling plant and glass there. Panels that no detector proposed were never seen.</p></article>
      <article class="factor-card"><div class="eyebrow">OLDER PHOTOS</div><h3>Y is for photos from about 2023 on</h3><p>In the 2016–17 surveys YOLO outlined ${fmt(older.yolo)} m², and only ${fmt(older.real)} m² was solar. Panels were rare then, so a current Y would overstate them. The supplied older photos were checked region by region instead.</p></article>
      <article class="factor-card"><div class="eyebrow">YOUR OWN PANELS</div><h3>Train Y from a ${KNOWN_PANEL[0]} × ${KNOWN_PANEL[1]} m group</h3><p>In Comparison, choose Train Y from a known panel, pick its outline and enter the real size. On the 12 November photos the marked roof groups measured about 74 m² of panel surface each, against 104 m² for a full 13 × 8 m rectangle, because the rectangle includes gaps. Enter the size of the panels themselves for panel area.</p></article>
    </div>`;
    page.querySelectorAll('[data-place]').forEach(b => b.onclick = () => openStudy(b.dataset.place));
  };
}
