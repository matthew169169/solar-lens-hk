import './solar.css';
import archive from './hko-radiation.json';
import { dayComparison, dayReading, scenario, scenarioCsv, solarYear, stations, validDate } from './solar-data.js';
import { summary, reviewedSummary } from './measurement-cache.js';
import { freshness, hkTime, hkDate, hkoClient } from './hko.js';

const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const series = archive.stations;
const years = [...new Set(Object.keys(series.KP.months).map(key => +key.slice(0, 4)))].reverse();
const latestFull = years.find(y => Object.values(series).every(s => solarYear(s, y).complete)) ?? years[0];
const number = (n, digits = 1) => Number.isFinite(n) ? n.toLocaleString('en-HK', { maximumFractionDigits: digits }) : '—';
const dayLabel = date => new Date(date).toLocaleDateString('en-GB', { day:'numeric', month:'short', timeZone:'UTC' });

export function mountSolar(page, download, setTab) {
  const el = id => page.querySelector('#hk-' + id);
  page.innerHTML = `
    <div class="hk-columns">
      <article class="hk-panel hk-chart">
        <div class="hk-heading"><div><div class="eyebrow">HKO · HISTORICAL RECORDS</div>
          <h2>Solar radiation</h2></div>
          <div class="hk-inputs">
            <label>Station<select id="hk-station"><option value="KP">King's Park</option><option value="KSC">Kau Sai Chau</option></select></label>
            <label>Weather year<select id="hk-year">${years.map(y => `<option>${y}</option>`).join('')}</select></label>
          </div>
        </div>
        <div class="hk-reading"><strong id="hk-total"></strong> kWh/m² <span id="hk-coverage"></span></div>
        <div id="hk-bars" role="group" aria-label="Monthly radiation in kilowatt-hours per square metre"></div>
        <div id="hk-month" aria-live="polite"></div>
        <p id="hk-note"></p>
      </article>
      <article class="hk-panel hk-scenario">
        <div class="eyebrow">FLAT PANEL SCENARIO</div><h2 id="hk-study"></h2>
        <div class="hk-inputs">
          <label>Photograph<select id="hk-photo"></select></label>
          <label>Included areas<select id="hk-scope"><option value="all">All candidates</option><option value="reviewed">Reviewed only</option></select></label>
        </div>
        <p id="hk-regions"></p>
        <div class="hk-inputs">
          <label>Efficiency (%)<input id="hk-eff" type="number" step="any" min="0" max="100" value="20"></label>
          <label>Performance ratio (%)<input id="hk-ratio" type="number" step="any" min="0" max="100" value="80"></label>
        </div>
        <div id="hk-estimate" role="status"></div>
        <div class="hk-heading"><button class="button small" id="hk-csv">Export monthly CSV ↓</button>
          <button class="hk-link" id="hk-back">Review photo ↗</button></div>
      </article>
    </div>
    <details class="hk-explain"><summary>How the estimates work</summary>
      <p>We divide daily global radiation in MJ/m² by 3.6 to get kWh/m². Only complete station days count. The chart and CSV leave unavailable months blank. Partial months show the sum for observed days only.</p>
      <p>The scenario treats the selected footprint as flat, fully covered modules. Capacity equals footprint × efficiency at 1 kW/m². Energy equals capacity × station irradiation × performance ratio, using the same reference irradiance. Efficiency and losses are editable assumptions. This calculation ignores tilt, orientation, roof gaps, shading and local weather. Choose one photo at a time to avoid summing overlapping frames.</p>
      <p>Station data is regional. The weather year is independent of the photograph date. Review candidates and confirm scale before using the result. Scenario settings stay in this tab. Export a CSV to keep them.</p>
    </details>
    <article class="hk-panel hk-lookup" tabindex="-1">
      <div><div class="eyebrow">DAILY RECORD · HKT</div><h2>Check a survey date</h2>
        <button class="hk-link" id="hk-flight">Use Hong Lok Yuen · 12 Nov 2026</button>
      </div>
      <div><label>Local date<input type="date" id="hk-date" min="2016-01-01" max="${series.KP.through}" value="2026-11-12"></label>
        <button class="hk-link" id="hk-capture">Use photo date</button></div>
      <div id="hk-daily" aria-live="polite"></div>
    </article>
    <article class="hk-panel hk-weather">
      <div class="hk-heading"><div><div class="eyebrow">HONG KONG OBSERVATORY · HKT</div><h2>Weather & daylight</h2></div>
        <button id="hk-refresh" class="button small">Refresh weather ↻</button></div>
      <div class="hk-conditions">
        <div><label>Temperature station<select id="hk-temp"></select></label><strong id="hk-degrees"></strong><small id="hk-record"></small></div>
        <div><label>Rainfall district<select id="hk-rain"></select></label><strong id="hk-mm"></strong><small id="hk-period"></small></div>
        <div><div class="hk-kicker">Daylight in Hong Kong</div><strong id="hk-sun"></strong><small id="hk-transit"></small></div>
      </div>
      <p id="hk-status" role="status"></p>
      <div id="hk-days" role="group" aria-label="Hong Kong forecast dates"></div>
      <div id="hk-outlook" aria-live="polite"></div>
      <p>Temperature and rainfall are observations. Selecting a forecast day changes the Hong Kong outlook and daylight times. The weather feed does not change the historical calculation.</p>
    </article>
    <p class="hk-credit">${archive.attribution} · <a href="https://data.gov.hk/en-data/dataset/hk-hko-rss-daily-global-solar-radiation" target="_blank" rel="noreferrer">Daily radiation ↗</a> · <a href="https://data.weather.gov.hk/weatherAPI/doc/HKO_Open_Data_API_Documentation.pdf" target="_blank" rel="noreferrer">API guide ↗</a><br>
    Opening this view requests public Hong Kong feeds. Photos, survey dates and site coordinates stay on your device.</p>`;

  let state, index, context, month = 0, lastStudy, lastActive;
  el('year').value = latestFull;
  const bars = months.map((name, i) => {
    const button = document.createElement('button');
    button.innerHTML = `<span><b></b><i></i></span>${name}`;
    button.onclick = () => { month = i; renderMonth(); };
    el('bars').append(button);
    return button;
  });
  function renderMonth() {
    bars.forEach((b, i) => b.setAttribute('aria-pressed', i === month));
    const { radiation, observed, days, key } = context.result.months[month];
    const energy = context.model?.energy(radiation);
    el('month').textContent = `${months[month]} ${key.slice(0, 4)}  ·  ${observed}/${days} days  ·  ` +
      (observed ? `${number(radiation, 2)} kWh/m²` + (energy != null ? `  ·  ${number(energy)} kWh scenario` : '') : 'No complete readings');
  }

  function compute(resetMonth = false) {
    const image = state.images[index], scope = el('scope').value;
    const measurement = (scope === 'reviewed' ? reviewedSummary : summary)(image, state.settings);
    const id = el('station').value, year = +el('year').value;
    const result = solarYear(series[id], year);
    const efficiency = el('eff').valueAsNumber, performance = el('ratio').valueAsNumber;
    const model = scenario(measurement, efficiency, performance);
    context = { study: state.title, photo: image?.name, date: image?.date, period: index ? 'newer' : 'older',
      scope, measurement, efficiency, performance, id, series: series[id], year, result, model };
    el('total').textContent = number(result.radiation);
    el('coverage').textContent = `${result.complete ? 'Full year' : 'Partial year'} · ${result.observed}/${result.days} days`;
    const max = Math.max(...result.months.map(m => m.radiation ?? 0), 1);
    if (resetMonth || !result.months[month].observed) month = Math.max(0, result.months.findIndex(m => m.radiation === max));
    result.months.forEach((m, i) => {
      const b = bars[i];
      b.classList.toggle('partial', m.observed < m.days);
      b.querySelector('i').style.height = (m.radiation ?? 0) / max * 100 + '%';
      b.querySelector('b').textContent = number(m.radiation, 0);
      b.setAttribute('aria-label', `${months[i]} · ${number(m.radiation, 2)} kWh/m² · ${m.observed} of ${m.days} days`);
    });
    renderMonth();
    el('note').textContent = `${stations[id]} records through ${series[id].through}. Select a month for details. ` +
      (result.complete ? 'All days have complete readings.' : 'Striped bars cover partial months. Missing days are excluded.');
    el('regions').textContent = measurement
      ? `${measurement.reviewed}/${measurement.arrays} areas reviewed · ${measurement.plan == null ? 'Unknown scale' : number(measurement.plan) + ' m² footprint'}`
      : 'No measurements for this photo.';
    const message = !measurement ? 'Add a photo and run detection in Comparison.'
      : !measurement.arrays ? 'No included areas. Check the review filter or inspect the photo.'
      : !measurement.plan ? 'Set a reliable photo scale in Comparison to estimate energy.'
      : !model ? 'Enter percentages above 0 and up to 100.'
      : !result.observed ? 'No complete radiation days for this selection.' : '';
    el('estimate').textContent = message;
    if (!message) {
      el('estimate').innerHTML = `<strong>≈ ${number(model.energy(result.radiation), 0)} <small>kWh</small></strong>
        <span>${number(model.capacity, 2)} kWp · ${result.complete ? year : result.observed + ' observed days only'}${measurement.reviewed < measurement.arrays ? ' · Unreviewed areas included' : ''}</span>`;
    }
    el('csv').disabled = Boolean(message);
    el('capture').hidden = !validDate(image?.date);
  }
  for (const id of ['station', 'year', 'scope', 'photo']) el(id).onchange = () => {
    index = +el('photo').value;
    compute(id === 'station' || id === 'year');
  };
  for (const id of ['eff','ratio']) el(id).oninput = () => compute();
  el('csv').onclick = () => download('\uFEFF' + scenarioCsv(context), `solar-${context.id}-${context.year}-${context.period}.csv`, 'text/csv;charset=utf-8');
  el('back').onclick = () => setTab('overview', index);
  function lookup() {
    const date = el('date').value;
    el('daily').replaceChildren();
    for (const [id, name] of Object.entries(stations)) {
      const value = dayReading(series[id], date);
      const row = document.createElement('div');
      const label = document.createElement('span'), reading = document.createElement('strong');
      label.textContent = name;
      reading.textContent = value === null ? 'No complete record' : `${number(value, 2)} MJ/m² · ${number(value / 3.6, 2)} kWh/m²`;
      const comparison = dayComparison(series[id], date);
      if (comparison) {
        const small = document.createElement('small');
        small.textContent = comparison + ' · ' + date.slice(0, 7);
        reading.append(small);
      }
      row.append(label, reading);
      el('daily').append(row);
    }
  }
  el('date').oninput = lookup;
  el('flight').onclick = () => { el('date').value = '2026-11-12'; lookup(); };
  el('capture').onclick = () => { el('date').value = context.date; lookup(); };
  const weather = mountWeather(el);
  return (project, flightDay = false) => {
    state = project;
    const changed = lastStudy !== state.projectId || lastActive !== state.active;
    if (changed || !state.images[index]) index = state.active;
    lastStudy = state.projectId;
    lastActive = state.active;
    el('study').textContent = state.title;
    el('photo').replaceChildren(...state.images.map((im, i) => {
      const option = new Option((i ? 'Newer' : 'Older') + ' · ' + (im ? im.date || 'Undated' : 'Empty'), i);
      option.disabled = !im;
      return option;
    }));
    el('photo').value = index;
    compute(changed);
    if (flightDay) el('date').value = '2026-11-12';
    lookup();
    if (flightDay) requestAnimationFrame(() => {
      const section = page.querySelector('.hk-lookup');
      section.focus({ preventScroll:true });
      section.scrollIntoView({ block:'center' });
    });
    weather(state.datasetId);
  };
}
// Starting references for the supplied sites. Both fields remain independently
// selectable. No nearest-station claim or user coordinates are needed.
const references = {
  haeco: ['Chek Lap Kok','Islands District'], fairviewpark: ['Yuen Long Park','Yuen Long'],
  honglokyuen: ['Tai Po','Tai Po'], taipo: ['Tai Po','Tai Po'], tmt: ['Tai Po','Tai Po'], yl: ['Yuen Long Park','Yuen Long'],
  cheungchau: ['Cheung Chau','Islands District'], lamma: ['Cheung Chau','Islands District'],
  saikung: ['Sai Kung','Sai Kung'], ymt: ["King's Park",'Yau Tsim Mong'], sheko: ['Stanley','Southern District'],
};
function mountWeather(el) {
  let storage;
  try { storage = window.sessionStorage; } catch { /* session storage disabled */ }
  const get = hkoClient(fetch, Date.now, storage);
  let observations, forecast, selected, study, preferred, busy = false;
  const daylight = new Map();
  function choose(id, records, initial) {
    const control = el(id);
    const previous = initial || control.value;
    control.replaceChildren(...(records ?? []).map(row => new Option(row.place)));
    if (!control.options.length) control.add(new Option('Unavailable'));
    control.disabled = !records?.length;
    if (records?.some(r => r.place === previous)) control.value = previous;
  }
  function temperatures() {
    const data = observations?.value;
    const temp = data?.temperatures.find(r => r.place === el('temp').value);
    const rain = data?.rainfall.find(r => r.place === el('rain').value);
    el('degrees').textContent = temp ? number(temp.value) + ' °C' : '—';
    el('mm').textContent = rain ? number(rain.value) + ' mm max' : '—';
    el('record').textContent = data ? hkTime(data.time) : 'No temperature reading';
    el('period').textContent = rain ? hkTime(data.start) + ' – ' + hkTime(data.end).slice(hkDate(data.start) === hkDate(data.end) ? 11 : 0) : 'No rainfall reading';
  }
  function selectStations() {
    const data = observations?.value;
    choose('temp', data?.temperatures, preferred?.[0]);
    choose('rain', data?.rainfall, preferred?.[1]);
    if (data) preferred = null;
    temperatures();
  }
  function showDay() {
    const outlook = forecast?.value?.days.find(d => d.date === selected);
    const date = outlook?.date || hkDate();
    const sun = daylight.get(+date.slice(0, 4)), row = sun?.value?.[date];
    el('sun').textContent = row ? row.rise + ' – ' + row.set : '—';
    el('transit').textContent = dayLabel(date) + (row ? ' · Solar noon ' + row.transit : ' · No daylight record');
    const status = `Observations · ${freshness('observations', observations)}   /   Forecast · ${freshness('forecast', forecast)}`;
    el('status').textContent = status + (forecast?.value ? ' ' + hkTime(forecast.value.time) : '') +
      '   /   Daylight · ' + freshness('daylight', sun);
    for (const b of el('days').children) b.setAttribute('aria-pressed', b.dataset.date === selected);
    el('outlook').textContent = outlook ? `${outlook.date}  ·  ${outlook.weather} ${outlook.wind}`
      : 'No forecast to display. Refresh to try again.';
  }
  function renderForecast() {
    const days = forecast?.value?.days ?? [];
    if (!days.some(d => d.date === selected)) selected = days.find(d => d.date >= hkDate())?.date || days[0]?.date;
    el('days').replaceChildren(...days.map(day => {
      const b = document.createElement('button');
      b.dataset.date = day.date;
      b.textContent = dayLabel(day.date);
      const temp = document.createElement('span');
      temp.textContent = day.low != null && day.high != null ? `${day.low}–${day.high}°` : '—';
      b.append(temp);
      b.onclick = () => { selected = day.date; showDay(); };
      return b;
    }));
    showDay();
  }
  async function refresh(force = false) {
    if (busy) return;
    busy = true;
    el('refresh').disabled = true;
    el('refresh').textContent = 'Refreshing…';
    try {
      const year = +hkDate().slice(0, 4);
      const sunlight = async y => { daylight.set(y, await get('daylight', { year: y, force })); showDay(); };
      await Promise.all([
        get('observations', { force }).then(r => { observations = r; selectStations(); showDay(); }),
        sunlight(year),
        get('forecast', { force }).then(async r => {
          forecast = r;
          renderForecast();
          if (r.value?.days.some(d => +d.date.slice(0, 4) === year + 1)) await sunlight(year + 1);
        }),
      ]);
    } finally {
      el('refresh').disabled = false;
      el('refresh').textContent = 'Refresh weather ↻';
      busy = false;
    }
  }
  // Reassess age on long-lived tabs without making background network requests.
  setInterval(() => { if (el('status').getClientRects().length && !busy) showDay(); }, 60000);
  el('refresh').onclick = () => refresh(true);
  el('temp').onchange = el('rain').onchange = temperatures;
  return datasetId => {
    if (datasetId !== study || !observations) {
      preferred = references[datasetId] || ['Hong Kong Observatory', 'Yau Tsim Mong'];
      study = datasetId;
      selectStations();
    }
    // Only refresh when the view opens with expired data or the user requests it.
    if (!observations?.value || Date.now() - observations.at >= 600000 || !forecast?.value || !daylight.get(+hkDate().slice(0,4))?.value) refresh();
    else showDay();
  };
}
