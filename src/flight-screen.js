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

export function mountScreen(root, csv, inspect) {
  const rows = flightRows(csv);
  const max = Math.max(...rows.map(r => r.percent), 1);
  root.innerHTML = `
    <div class="eyebrow">HLY V1 · ALL ${rows.length} PHOTOS</div>
    <h2>Explore the full flight</h2>
    <p>Each bar shows the share of one photo covered by the final model’s mask. Gold marks the eight training photos. Neighbouring frames can show the same roofs.</p>
    <div class="screen-tools">
      <label>Photos<select id="screen-scope"><option value="all">All frames</option><option value="other">Screening only</option><option value="fit">Final training set</option></select></label>
      <label>Order<select id="screen-sort"><option value="frame">Flight order</option><option value="percent">Highest coverage</option><option value="regions">Most regions</option></select></label>
      <label>Frame<select id="screen-frame"></select></label>
      <button class="button small" id="screen-prev" aria-label="Previous flight result">←</button>
      <button class="button small" id="screen-next" aria-label="Next flight result">→</button>
    </div>
    <div class="screen-plot" aria-hidden="true"></div>
    <div class="screen-info"><strong role="status" id="screen-value"></strong>
      <button class="button primary small" id="screen-open">Compare outlines ↑</button></div>`;
  const el = selector => root.querySelector(selector);
  const frame = el('#screen-frame'), plot = el('.screen-plot');
  let visible;
  function select(index) {
    frame.selectedIndex = index;
    const row = visible[index];
    el('#screen-prev').disabled = !index;
    el('#screen-next').disabled = index === visible.length - 1;
    el('#screen-open').hidden = !row.fit;
    el('#screen-value').textContent = `${index + 1}/${visible.length} · DJI_0${row.frame} · ${row.percent.toFixed(3)}% coverage · ${row.regions} regions · ${row.fit ? 'Final training set' : 'Screening only'}`;
    plot.querySelector('.current')?.classList.remove('current');
    plot.children[index].classList.add('current');
  }
  function draw() {
    const filter = el('#screen-scope').value, sort = el('#screen-sort').value;
    visible = rows.filter(r => filter === 'all' || r.fit === (filter === 'fit'));
    visible.sort((a, b) => sort === 'frame' ? +a.frame - +b.frame : b[sort] - a[sort]);
    frame.replaceChildren(...visible.map(r => new Option(r.frame, r.frame)));
    plot.replaceChildren(...visible.map((r, i) => {
      const bar = document.createElement('span');
      bar.title = `${r.frame} · ${r.percent.toFixed(3)}%`;
      bar.classList.toggle('fit', r.fit);
      bar.style.setProperty('--bar', r.percent / max * 100 + '%');
      bar.onclick = () => select(i);
      return bar;
    }));
    select(0);
  }
  el('#screen-scope').onchange = el('#screen-sort').onchange = draw;
  el('#screen-prev').onclick = () => select(frame.selectedIndex - 1);
  el('#screen-next').onclick = () => select(frame.selectedIndex + 1);
  el('#screen-open').onclick = () => inspect(frame.value);
  frame.onchange = () => select(frame.selectedIndex);
  draw();
}
