// Real-browser check of the known-panel ruler: upload one photo, optionally mark a panel's 4 corners by mouse, read the sizes.
// npm run build && node tests/ruler.browser.mjs [--cpu] [--url https://…/] [--corners "x,y x,y x,y x,y" --size 13x8] [--expect m2] [--within 0.1] [--width px] [--shot prefix] [--save outlines.json] photo.jpg
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { openApp, parseCsv, sleep } from './chrome.mjs';

const args = process.argv.slice(2), flags = {}; let file;
for (let i = 0; i < args.length; i++) args[i] === '--cpu' ? flags.cpu = true : args[i].startsWith('--') ? flags[args[i].slice(2)] = args[++i] : file = path.resolve(args[i]);
if (!file) throw new Error('Pass one photo.');
const corners = flags.corners?.trim().split(/\s+/).map(p => p.split(',').map(Number)), size = flags.size?.split('x').map(Number), name = path.basename(file);
const { js, until, setFiles, downloaded, click, shot, errors, close } = await openApp({ cpu: flags.cpu, url: flags.url, width: flags.width && +flags.width });
const read = () => js(`return { cards: $('#metrics').innerText.replace(/\\s+/g,' '), note: $('#size-note').hidden ? '' : $('#size-text').textContent, geo: $('[data-georef]')?.innerText, error: $('#error-panel').hidden ? '' : $('#error').textContent }`);
const idle = async ms => { await sleep(700); await until(`return $('#progress').hidden && !$('#run-detection').disabled && !document.querySelector('[data-loading]')`, ms); };
try {
  await until(`return !!$('#save-status') && !$('#new-study').disabled && $('#save-status').textContent !== 'Preparing library…'`, 30000); await sleep(500);
  await js(`$('#new-study').click(); $('#start-study').click()`);
  await setFiles('[data-upload="1"]', [file]);
  await until(`return $('#results-for').textContent.includes(${JSON.stringify(name)})`, 120000); await idle(600000);
  let now = await read(); console.log(`Scan: ${now.cards}\n  note: ${now.note}\n  scale: ${now.geo}`); assert.equal(now.error, '');
  if (flags.shot) { await js(`scrollTo(0, $('.scan-controls').offsetTop - 20)`); await shot(`${flags.shot}-1-scan.png`); }
  if (corners) {
    await js(`$('#mark-panel').click()`); await sleep(900);
    await js(`$('[data-svg="1"]').scrollIntoView({ block: 'center', behavior: 'instant' })`); await sleep(300);
    const middle = [0, 1].map(k => corners.reduce((s, c) => s + c[k], 0) / 4);
    for (const [i, c] of [middle, ...corners].entries()) {
      const at = await js(`const svg=$('[data-svg="1"]'),p=svg.createSVGPoint();[p.x,p.y]=${JSON.stringify(c)};const q=p.matrixTransform(svg.getScreenCTM());return [q.x,q.y]`);
      if (i === 4 && flags.shot) await shot(`${flags.shot}-2-marking.png`);
      await click(...at);
    }
    await until(`return $('#ruler-dialog').open`, 5000);
    if (size) await js(`for (const [id, v] of [['ruler-length',${size[0]}],['ruler-width',${size[1]}]]) { $('#'+id).value = v; $('#'+id).dispatchEvent(new Event('input')); }`);
    console.log(`Dialog: ${await js(`return $('#ruler-result').textContent + ($('#ruler-warning').hidden ? '' : ' | ' + $('#ruler-warning').textContent)`)}`);
    if (flags.shot) await shot(`${flags.shot}-3-dialog.png`);
    await js(`$('#ruler-apply').click()`); await idle(600000);
    now = await read(); console.log(`Measured: ${now.cards}\n  note: ${now.note}\n  scale: ${now.geo}`); assert.equal(now.error, '');
    assert.match(now.note, /panel|agrees/); assert.match(now.cards, /your [\d.]+ × [\d.]+ m panel/);
    if (flags.shot) { await js(`scrollTo(0, $('.scan-controls').offsetTop - 20)`); await shot(`${flags.shot}-4-measured.png`); await js(`$('#review-section').scrollIntoView({behavior:'instant'})`); await shot(`${flags.shot}-5-areas.png`); }
  }
  const rows = parseCsv(await downloaded('#export-csv')).filter(r => r.included === 'true' || r.included === true), total = rows.reduce((s, r) => s + Number(r.real_area_m2), 0);
  console.log(`CSV: ${rows.length} groups, ${total.toFixed(1)} m², factor ${rows[0]?.factor_y} (${rows[0]?.factor_source}). Largest: ${rows.sort((a, b) => b.real_area_m2 - a.real_area_m2).slice(0, 8).map(r => `${(+r.real_length_m).toFixed(1)}×${(+r.real_width_m).toFixed(1)}`).join(', ')} m`);
  for (const r of rows) assert.ok(Math.abs(r.real_length_m * r.real_width_m - r.real_area_m2) < 1e-6 * r.real_area_m2 + 1e-9, 'length × width = real area');
  if (flags.expect) assert.ok(Math.abs(total / flags.expect - 1) <= (flags.within ?? .1), `${total.toFixed(1)} m², expected ${flags.expect} m²`);
  // A saved project reopens with the same numbers, and a straightened photo can take its original back.
  const project = await downloaded('#export-project'), image = JSON.parse(project).images[1];
  if (flags.save) writeFileSync(flags.save, JSON.stringify({ meta: image.meta, features: image.features.filter(f => !f.excluded).map(f => f.rings) }));
  if (corners) assert.equal(image.meta.ruler.kind, 'panel');
  await js(`const t = new DataTransfer(); t.items.add(new File([${JSON.stringify(project)}], 'p.json')); $('#project-file').files = t.files; $('#project-file').dispatchEvent(new Event('change'))`);
  await until(`return $('#scan-source').textContent.startsWith('Saved preview')`, 20000);
  const reopened = await read(); assert.equal(reopened.cards, now.cards, 'reopened project shows the same result'); assert.equal(reopened.error, '');
  await setFiles('[data-upload="1"]', [file]); await until(`return $('#scan-source').textContent.startsWith('Original attached')`, 60000); await sleep(500);
  const again = await read(); assert.equal(again.cards, now.cards, 'original reattached with the same result'); assert.equal(again.error, '');
  if (!corners && image.meta.ruler?.kind === 'modules') { await js(`$('#size-action').click()`); assert.match((await read()).note, /no scale/); await js(`$('#undo').click()`); assert.equal((await read()).cards, now.cards, 'undo brings the module scale back'); }
  assert.deepEqual(errors, []);
  console.log('Passed: real sizes, project reopen, original reattached, no page errors.');
} catch (e) { await shot(path.join(process.env.TEST_PROFILE_DIR || '.', 'ruler-failure.png')).catch(() => {}); throw e; }
finally { await close(); }
