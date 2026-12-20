// Exercise a legacy failed save in an isolated browser profile. No private
// uploads are read. Optionally pass the published GitHub Pages base URL.
const { chromium } = require('playwright');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const server = require('./browser-server.cjs');
const reference = require('../public/demo/honglokyuen.json');

function legacySave() {
  if (process.env.LEGACY_FILE) return JSON.parse(fs.readFileSync(process.env.LEGACY_FILE));
  return { ...reference, id:'dataset-honglokyuen',datasetId:'honglokyuen',version:1,active:0,
    saveMode:'saved',updatedAt:'2026-12-20T12:27:54Z', settings:{ detector:'drone',threshold:'.5' },
    images:reference.images.map(im => ({ ...im, features:[], run:{ image:im.name,
      model:'solar-lens/hly-v2',source:'reduced preview',confidenceThreshold:.5,workingGsdM:750/1400,tiles:9 } })) };
}
async function seed(page, data) {
  await page.evaluate(record => new Promise((resolve,reject) => {
    const req = indexedDB.open('solar-lens-hk',3);
    req.onsuccess = () => {
      const db = req.result;
      const t = db.transaction(['saved','projects'],'readwrite');
      t.objectStore('saved').put(record);
      t.objectStore('projects').put(record,'current');
      t.oncomplete = () => { db.close(); resolve(); };
      t.onerror = () => reject(t.error);
    };
    req.onerror = () => reject(req.error);
  }),data);
}
server.listen(0,'127.0.0.1',async () => {
  let browser;
  try {
    const base = process.argv[2] || 'http://127.0.0.1:' + server.address().port + '/solar-lens-hk/';
    browser = await chromium.launch({ channel:'chrome',headless:true });
    const page = await browser.newPage({viewport:{width:1440,height:980}});
    const errors = [], models = [];
    let failReference = false;
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>{
      const url = r.request().url();
      if (url.endsWith('.onnx')) models.push(url);
      if (failReference && url.endsWith('/demo/honglokyuen.json')) return r.abort();
      return url.startsWith(base) ? r.continue() : r.abort();
    });
    const count = async () => Promise.all([0,1].map(i=>page.locator('[data-feature][data-image="'+i+'"]').count()));
    const save = async button => {
      await page.click('#export-open');
      const [file] = await Promise.all([page.waitForEvent('download'),page.click(button)]);
      const content = fs.readFileSync(await file.path(),'utf8');
      await page.keyboard.press('Escape');
      return content;
    };
    await page.goto(base);
    await page.waitForSelector('[data-remove="1"]');
    await seed(page,legacySave());
    await page.reload();
    await page.waitForSelector('#scan-advice.recovered');
    assert.deepEqual(await count(),[100,297]);
    assert.equal(await page.inputValue('#detector'),'aerial');
    assert.match(await page.innerText('#scan-source'),/0\.12 m\/pixel/);
    assert.match(await page.innerText('#scan-estimate'),/0\.536 m\/pixel/);
    await page.selectOption('#scan-scope','both');
    await page.selectOption('#detector','drone');
    await page.waitForSelector('#use-aerial');
    assert.deepEqual(await count(),[100,297]);
    for (const width of [1440,375,320]) {
      await page.setViewportSize({width,height:940});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),'overflow '+width);
      if (process.env.SCREEN_DIR) await page.screenshot({path:path.join(process.env.SCREEN_DIR,'fix'+width+'.png')});
    }
    await page.setViewportSize({width:1440,height:980});
    await page.click('#use-aerial');
    const [picker] = await Promise.all([page.waitForEvent('filechooser'),page.click('#run-detection')]);
    await picker.setFiles(path.resolve('public/demo/sample-2017.tif'));
    await page.getByText(/Choose the matching original/).waitFor();
    await page.click('#dismiss-error');
    assert.deepEqual(await count(),[100,297]);
    assert.deepEqual(models,[]);
    await page.locator('[data-review]').first().click();
    await page.fill('#verified-count','12');
    await page.fill('#area-note','Preserve review');
    await page.click('#confirm-area');
    await page.click('#undo');
    await page.click('#redo');
    const project = JSON.parse(await save('#export-project'));
    assert.ok(project.images[0].features.some(f=>f.note==='Preserve review' && f.count === 12));
    assert.ok(project.images[0].run.recoveredPreview);
    assert.equal(JSON.parse(await save('#export-geojson')).features.length,397);
    assert.match(await save('#export-csv'),/Preserve review/);
    failReference = true;
    await page.reload();
    await page.waitForSelector('#scan-advice.recovered');
    assert.deepEqual(await count(),[100,297]);
    assert.match(await save('#export-project'),/Preserve review/);
    const stale = legacySave();
    stale.images[0] = project.images[0];
    await seed(page,stale);
    await page.reload();
    await page.waitForSelector('#retry-recovery');
    assert.deepEqual(await count(),[100,0]);
    assert.doesNotMatch(await page.innerText('#metrics'),/since older photo/);
    failReference = false;
    await page.click('#retry-recovery');
    await page.waitForSelector('#retry-recovery',{state:'hidden'});
    assert.deepEqual(await count(),[100,297]);
    assert.match(await save('#export-project'),/Preserve review/);
    const jsonUpload = record => ({name:'study.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(record))});
    await page.setInputFiles('#project-file',jsonUpload(legacySave()));
    await page.waitForSelector('#trial-note');
    assert.deepEqual(await count(),[100,297]);
    assert.equal(await page.inputValue('#site-select'),'');
    await page.click('[data-tab="studies"]');
    const backup = legacySave();
    backup.updatedAt = new Date(Date.now() + 1000).toISOString();
    await page.setInputFiles('#library-file',jsonUpload({kind:'solar-lens-library',version:1,projects:[backup]}));
    await page.getByText('Backup restored:',{exact:false}).waitFor();
    await page.click('[data-open-study="honglokyuen"]');
    await page.waitForSelector('#scan-advice.recovered');
    assert.deepEqual(await count(),[100,297]);
    assert.deepEqual(errors,[]);
    console.log('Passed 0/0 recovery, detector and attachment guards, mobile layout, edits, exports, persistence, offline retry and single-period repair at',base);
  } catch (e) { console.error(e);process.exitCode=1; }
  finally { await browser?.close();server.close(); }
});
