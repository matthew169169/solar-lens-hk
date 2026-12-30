// Real-browser check without extra packages: scan photos in the installed Chrome and check area × Y = real area.
// npm run build && node tests/scan.browser.mjs [--cpu] [--url https://…/] photo.JPG survey.tif …
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import assert from 'node:assert/strict';

const args = process.argv.slice(2), cpu = args.includes('--cpu'), at = args.indexOf('--url');
const remote = at < 0 ? null : args[at + 1];
const files = args.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1)).map(f => path.resolve(f));
if (!files.length) throw new Error('Pass at least one drone photo or survey TIFF.');
const chromePath = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let server, base = remote;
if (!base) {
  server = createRequire(import.meta.url)('./browser-server.cjs');
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/solar-lens-hk/`;
}
const profile = mkdtempSync(path.join(process.env.TEST_PROFILE_DIR || process.cwd(), '.chrome-test-'));
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  ...(cpu ? ['--disable-gpu', '--disable-features=WebGPU'] : ['--enable-unsafe-webgpu', '--use-angle=metal']), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
try {
  const port = await new Promise((ok, no) => {
    let text = ''; const timer = setTimeout(() => no(new Error('Chrome did not start.')), 20000);
    chrome.stderr.on('data', d => { text += d; const m = /ws:\/\/127\.0\.0\.1:(\d+)\//.exec(text); if (m) { clearTimeout(timer); ok(m[1]); } });
  });
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let id = 0; const waiting = new Map(), errors = [];
  ws.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  });
  const send = (method, params = {}) => new Promise((ok, no) => { const n = ++id; waiting.set(n, m => m.error ? no(new Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async code => {
    const r = await send('Runtime.evaluate', { expression: `(async()=>{const $=s=>document.querySelector(s),wait=ms=>new Promise(r=>setTimeout(r,ms));${code}})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value;
  };
  const until = async (code, ms) => { const end = Date.now() + ms; while (!await js(code)) { if (Date.now() > end) throw new Error('Timed out: ' + code); await sleep(300); } };
  await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable');
  // The CSV and project are read in the page, so nothing needs saving to the Downloads folder.
  await send('Browser.setDownloadBehavior', { behavior: 'deny' });
  await send('Page.navigate', { url: base + '#batch' });
  await until(`return !!$('#batch-files')`, 30000);
  const { result } = await send('Runtime.evaluate', { expression: `document.querySelector('#batch-files')` });
  await send('DOM.setFileInputFiles', { objectId: result.objectId, files }); await sleep(300);
  const start = Date.now();
  await js(`$('#batch-start').click()`); await sleep(500);
  await until(`return !$('#batch-start').disabled`, 600000);
  console.log(`${((Date.now() - start) / 1000).toFixed(1)} s, ${cpu ? 'processor' : 'graphics card'}`);
  // Read numbers from the CSV the user would download.
  const csv = await js(`let text; const old = URL.createObjectURL; URL.createObjectURL = b => { text = b.text(); return old.call(URL, b); }; $('#batch-csv').click(); URL.createObjectURL = old; return await text;`);
  const [head, ...lines] = csv.replace(/^\ufeff/, '').split('\r\n').map(l => JSON.parse(`[${l}]`));
  const rows = lines.map(l => Object.fromEntries(head.map((h, i) => [h, l[i]])));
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
  const project = JSON.parse(await js(`let text; const old = URL.createObjectURL; URL.createObjectURL = b => { text = b.text(); return old.call(URL, b); }; $('#export-project').click(); await wait(300); URL.createObjectURL = old; return await text;`));
  const image = project.images.find(Boolean);
  assert.ok(image.meta.factor.y > 0);
  assert.ok(!/"(gps|lat|lon|latitude|longitude)"/i.test(JSON.stringify({ ...image, features: [], preview: '' })), 'no photo position in the saved project');
  assert.deepEqual(errors, []);
  console.log('Passed: scan, area × Y, CSV, project export without photo position, no page errors.');
  ws.close();
} finally {
  chrome.kill(); server?.close(); await sleep(500); rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
