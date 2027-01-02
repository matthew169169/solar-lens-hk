// Drives the installed Chrome without extra packages. Used by the *.browser.mjs checks.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const chromePath = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function openApp({ cpu = false, url = null, hash = '', width, height } = {}) {
  let server, base = url;
  if (!base) {
    server = createRequire(import.meta.url)('./browser-server.cjs');
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}/solar-lens-hk/`;
  }
  const profile = mkdtempSync(path.join(process.env.TEST_PROFILE_DIR || process.cwd(), '.chrome-test-'));
  const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    ...(cpu ? ['--disable-gpu', '--disable-features=WebGPU'] : ['--enable-unsafe-webgpu', '--use-angle=metal']), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let ws; const errors = [];
  const close = async () => {
    const gone = new Promise(r => chrome.once('exit', r)); ws?.close(); chrome.kill(); server?.closeAllConnections?.(); server?.close();
    await Promise.race([gone, sleep(4000)]); if (chrome.exitCode == null && chrome.signalCode == null) { chrome.kill('SIGKILL'); await Promise.race([gone, sleep(2000)]); }
    chrome.stderr.destroy(); chrome.unref(); server?.unref(); await sleep(300); rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  try {
    const port = await new Promise((ok, no) => {
      let text = ''; const timer = setTimeout(() => no(new Error('Chrome did not start.')), 20000);
      chrome.stderr.on('data', d => { text += d; const m = /ws:\/\/127\.0\.0\.1:(\d+)\//.exec(text); if (m) { clearTimeout(timer); ok(m[1]); } });
    });
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page');
    ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener('open', r, { once: true }));
    let id = 0; const waiting = new Map();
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
    const setFiles = async (selector, files) => { const { result } = await send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)})` }); await send('DOM.setFileInputFiles', { objectId: result.objectId, files }); };
    // The text of the file a button would download, read in the page.
    const downloaded = selector => js(`let text; const old = URL.createObjectURL; URL.createObjectURL = b => { text = b.text(); return old.call(URL, b); }; $(${JSON.stringify(selector)}).click(); await wait(300); URL.createObjectURL = old; return await text;`);
    const mouse = async (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
    const click = async (x, y) => { await mouse('mouseMoved', x, y); await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); await sleep(600); };
    const shot = async (file, selector) => {
      const clip = selector && await js(`const b=$(${JSON.stringify(selector)}).getBoundingClientRect();return {x:b.x+scrollX,y:b.y+scrollY,width:b.width,height:b.height,scale:1}`);
      writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!clip, ...(clip && { clip }) })).data, 'base64'));
    };
    await send('Page.enable'); await send('Runtime.enable'); await send('DOM.enable');
    // Exports are read in the page, so nothing needs saving to the Downloads folder.
    await send('Browser.setDownloadBehavior', { behavior: 'deny' });
    await send('Emulation.setDeviceMetricsOverride', { width: width || 1400, height: height || 1000, deviceScaleFactor: 1, mobile: !!width && width < 600 });
    await send('Page.navigate', { url: base + hash });
    return { send, js, until, setFiles, downloaded, click, shot, errors, close };
  } catch (e) { await close(); throw e; }
}
export const parseCsv = csv => { const [head, ...lines] = csv.replace(/^\ufeff/, '').split('\r\n').map(l => JSON.parse(`[${l}]`)); return lines.map(l => Object.fromEntries(head.map((h, i) => [h, l[i]]))); };
