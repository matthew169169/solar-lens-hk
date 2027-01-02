// Real-browser check without extra packages: scan photos in the installed Chrome and check area × Y = real area.
// npm run build && node tests/scan.browser.mjs [--cpu] [--url https://…/] photo.JPG survey.tif …
import path from 'node:path';
import assert from 'node:assert/strict';
import { openApp, parseCsv, sleep } from './chrome.mjs';

const args = process.argv.slice(2), cpu = args.includes('--cpu'), at = args.indexOf('--url');
const remote = at < 0 ? null : args[at + 1];
const files = args.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1)).map(f => path.resolve(f));
if (!files.length) throw new Error('Pass at least one drone photo or survey TIFF.');
const { js, until, setFiles, downloaded, errors, close } = await openApp({ cpu, url: remote, hash: '#batch' });
try {
  await until(`return !!$('#batch-files')`, 30000);
  await setFiles('#batch-files', files); await sleep(300);
  const start = Date.now();
  await js(`$('#batch-start').click()`); await sleep(500);
  await until(`return !$('#batch-start').disabled`, 600000);
  console.log(`${((Date.now() - start) / 1000).toFixed(1)} s, ${cpu ? 'processor' : 'graphics card'}`);
  // Read numbers from the CSV the user would download.
  const rows = parseCsv(await downloaded('#batch-csv'));
  for (const r of rows) {
    console.log(`${r.photo}: ${r.status}, ${r.regions || 0} regions, ${r.image_area_m2 || '—'} m² × ${r.factor_y || '—'} (${r.location || 'no location'}) = ${r.real_area_m2 || '—'} m²`);
    assert.notEqual(r.status, 'failed', r.note);
    if (r.real_area_m2) assert.ok(Math.abs(r.image_area_m2 * r.factor_y - r.real_area_m2) < .05, `${r.photo}: area × Y`);
  }
  assert.ok(rows.some(r => r.status === 'scanned'), 'at least one photo scanned');
  // Open a result, then check the project file: factor kept, photo position never stored.
  const opened = await js(`const b = $('[data-batch-open]'), name = b.closest('tr').innerText.trim().split(/\\s/)[0]; b.click(); return name;`);
  await until(`return $('#results-for')?.textContent.includes(${JSON.stringify(opened)})`, 120000);
  const cards = await js(`return $('#metrics').innerText.replace(/\\s+/g, ' ')`), shown = rows.find(r => r.photo === opened);
  console.log(`Comparison: ${cards}`);
  if (shown?.real_area_m2) assert.ok(cards.includes(Math.round(shown.real_area_m2).toLocaleString('en')), 'Comparison shows the same real area');
  const project = JSON.parse(await downloaded('#export-project'));
  const image = project.images.find(Boolean);
  assert.ok(image.meta.factor.y > 0);
  assert.ok(!/"(gps|lat|lon|latitude|longitude)"/i.test(JSON.stringify({ ...image, features: [], preview: '' })), 'no photo position in the saved project');
  assert.deepEqual(errors, []);
  console.log('Passed: scan, area × Y, CSV, project export without photo position, no page errors.');
} finally { await close(); }
