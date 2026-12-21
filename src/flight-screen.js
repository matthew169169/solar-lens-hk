export function flightRows(csv) {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.shift() !== 'frame,regions,mask_percent,used_for_final_fit') throw Error('Unexpected flight data');
  const seen = new Set();
  return lines.map(line => {
    const [frame, regions, percent, fit] = line.split(',');
    if (!/^\d+$/.test(frame) || seen.has(frame) || !/^\d+$/.test(regions) ||
        !percent || !(+percent >= 0 && +percent <= 100) || !['True','False'].includes(fit))
      throw Error('Invalid flight screen');
    seen.add(frame);
    return { frame, regions: +regions, percent: +percent, fit: fit === 'True' };
  });
}

const roleText = {
  traced: 'Training · manually traced',
  pseudo: 'Training · model agreement',
  yolo: 'Training · YOLO labels',
  reviewed: 'Training · reviewed labels',
  screened: 'Screening only',
  oblique: 'Skipped · oblique view',
  'close-up': 'Skipped · close-up',
  'low pass': 'Skipped · low pass',
};

// Reports name their model in the role column: v1_role to v4_role (v4 live from 2.14).
export function screenModel(csv) {
  const match = /^frame,flight,(v[1-4])_role,regions,mask_percent\r?$/.exec(csv.slice(0, csv.indexOf('\n')));
  if (!match) throw Error('Unexpected drone report');
  return match[1];
}

export function currentRows(csv) {
  screenModel(csv);
  const lines = csv.trim().split(/\r?\n/);
  lines.shift();
  const seen = new Set();
  return lines.map(line => {
    const cells = line.split(',');
    const [id, flight, role, count, value] = cells;
    const fit = role === 'traced' || role === 'pseudo' || role === 'yolo' || role === 'reviewed';
    const skipped = !fit && role !== 'screened';
    if (cells.length !== 5 || !/^0\d{3}$/.test(id) || seen.has(id) || !['HLY', 'TMT'].includes(flight) ||
        !Object.hasOwn(roleText, role) || (skipped ? count !== '' || value !== ''
          : !/^\d+$/.test(count) || !value || !(+value >= 0 && +value <= 100))) throw Error('Invalid drone result');
    seen.add(id);
    return { frame: id.slice(1), flight, role, fit, skipped, regions: skipped ? null : +count, percent: skipped ? null : +value };
  });
}

export function mountScreen(root, csv, current, inspect) {
  const model = screenModel(current), name = model.toUpperCase(), live = currentRows(current);
  const sets = {
    hly: live.filter(row => row.flight === 'HLY'),
    tmt: live.filter(row => row.flight === 'TMT'),
    legacy: flightRows(csv).map(row => ({ ...row, role: row.fit ? 'traced' : 'screened' })),
  };
  root.innerHTML = `
    <div class="eyebrow" id="screen-summary"></div>
    <h2>Explore both flights</h2>
    <p id="screen-caption"></p>
    <div class="screen-tools">
      <label>Flight and detector<select id="screen-flight"><option value="hly">12 Nov · Hong Lok Yuen · ${model}</option><option value="tmt">16 Nov · Tai Mei Tuk / Tai Po · ${model}</option><option value="legacy">12 Nov · Hong Lok Yuen · v1 archive (one view)</option></select></label>
      <label>Photos<select id="screen-scope"><option value="all">All photos</option><option value="other">Screening only</option><option value="fit">Training photos</option></select></label>
      <label>Order<select id="screen-sort"><option value="frame">Flight order</option><option value="percent">Highest coverage</option><option value="regions">Most regions</option></select></label>
      <label>Frame<select id="screen-frame"></select></label>
      <button class="button small" id="screen-prev" aria-label="Previous flight result">←</button>
      <button class="button small" id="screen-next" aria-label="Next flight result">→</button>
    </div>
    <div class="screen-plot" aria-hidden="true"></div>
    <div class="screen-info"><strong role="status" id="screen-value"></strong>
      <button class="button primary small" id="screen-open">Compare outlines ↑</button></div>`;
  const el = selector => root.querySelector(selector);
  const frame = el('#screen-frame'), plot = el('.screen-plot'), flight = el('#screen-flight');
  let visible;
  function select(index) {
    frame.selectedIndex = index;
    const row = visible[index];
    el('#screen-prev').disabled = !index;
    el('#screen-next').disabled = index === visible.length - 1;
    el('#screen-open').hidden = row.role !== 'traced';
    const result = row.skipped ? '' : `${row.percent.toFixed(3)}% coverage · ${row.regions} regions · `;
    el('#screen-value').textContent = `${index + 1}/${visible.length} · DJI_0${row.frame} · ${result}${roleText[row.role]}`;
    plot.querySelector('.current')?.classList.remove('current');
    plot.children[index].classList.add('current');
  }
  function draw() {
    const rows = sets[flight.value], tmt = flight.value === 'tmt';
    const max = Math.max(...rows.map(r => r.percent ?? 0), 1);
    el('#screen-summary').textContent = `${flight.value === 'legacy' ? 'HLY V1 · ARCHIVE' : 'HLY ' + name} · ${rows.length} PHOTOS`;
    el('#screen-scope').options[1].textContent = tmt ? 'Skipped photos' : 'Screening only';
    el('#screen-caption').textContent = 'Each bar shows the share of one photo covered by predicted solar pixels. ' +
      (tmt ? (rows.some(r => r.fit) ? `Gold marks the ${rows.filter(r => r.fit).length} photos with model-generated labels. ` : `None of these photos trained ${model}. `) +
        'Grey marks the 22 photos skipped for angle or scale.'
        : `Gold marks the ${rows.filter(r => r.fit).length} training photos. Overlapping views can repeat roofs.`);
    const filter = el('#screen-scope').value, sort = el('#screen-sort').value;
    visible = rows.filter(r => filter === 'all' || r.fit === (filter === 'fit'));
    visible.sort((a, b) => sort === 'frame' ? +a.frame - +b.frame : (b[sort] ?? -1) - (a[sort] ?? -1));
    frame.replaceChildren(...visible.map(r => new Option(r.frame, r.frame)));
    plot.replaceChildren(...visible.map((r, i) => {
      const bar = document.createElement('span');
      bar.title = `${r.frame} · ${r.skipped ? roleText[r.role] : r.percent.toFixed(3) + '%'}`;
      bar.classList.toggle('fit', r.fit);
      bar.classList.toggle('skipped', !!r.skipped);
      bar.style.setProperty('--bar', r.skipped ? '10px' : r.percent / max * 100 + '%');
      bar.onclick = () => select(i);
      return bar;
    }));
    select(0);
  }
  flight.onchange = () => { el('#screen-scope').value = 'all'; draw(); };
  el('#screen-scope').onchange = el('#screen-sort').onchange = draw;
  el('#screen-prev').onclick = () => select(frame.selectedIndex - 1);
  el('#screen-next').onclick = () => select(frame.selectedIndex + 1);
  el('#screen-open').onclick = () => inspect(frame.value, flight.value === 'legacy' ? 'refit' : 'deployed');
  frame.onchange = () => select(frame.selectedIndex);
  draw();
}
