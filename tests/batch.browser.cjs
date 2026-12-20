// Local-only Chrome check. Supply the HLY and Tai Po flight directories.
const { chromium } = require('playwright');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const server = require('./browser-server.cjs');
const [hly, tmt] = process.argv.slice(2);
if (!hly || !tmt) throw Error('Pass both flight directories.');
server.listen(0,'127.0.0.1',async () => {
  let browser;
  try {
    const base = 'http://127.0.0.1:' + server.address().port + '/solar-lens-hk/';
    browser = await chromium.launch({channel:'chrome', headless:true});
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*',r=>r.request().url().startsWith(base) ? r.continue() : r.abort());
    await page.goto(base+'#batch');
    await page.waitForSelector('#batch-files',{state:'attached'});
    await page.setInputFiles('#batch-files',path.resolve('public/demo/sample-2017.tif'));
    assert.equal(await page.inputValue('#batch-detector'),'aerial');
    const photos = [path.resolve(hly,'DJI_0464.JPG'),path.resolve(tmt,'DJI_0598.JPG')];
    await page.setInputFiles('#batch-files',photos);
    assert.equal(await page.inputValue('#batch-detector'),'drone');
    await page.click('#batch-start');
    await page.waitForSelector('#batch-start:enabled',{timeout:150000});
    console.log(await page.innerText('#batch-rows'));
    assert.equal(await page.locator('#batch-rows tr.scanned').count(),2);
    await page.selectOption('#batch-order','coverage');
    const [dl] = await Promise.all([page.waitForEvent('download'),page.click('#batch-csv')]);
    const csv = fs.readFileSync(await dl.path(),'utf8');
    assert.equal(csv.match(/solar-lens\/hly-v2/g)?.length,2);
    await page.click('[data-batch-open="0"]');
    await page.waitForSelector('[data-feature]');
    assert.match(await page.innerText('#results-for'),/0464/);
    assert.equal(await page.inputValue('#detector'),'drone');
    await page.click('#run-detection');
    await page.click('#cancel');
    await page.waitForSelector('#run-detection:enabled');
    assert.match(await page.innerText('#error'),/cancelled/);
    assert.ok(await page.locator('[data-feature]').count());
    // Exercise the review export in a disposable browser context only.
    await page.locator('[data-select-area]').first().check();
    await page.selectOption('#bulk-action', 'reviewed');
    await page.click('#apply-bulk');
    await page.locator('[data-select-area]').nth(1).check();
    await page.selectOption('#bulk-action', 'exclude');
    await page.click('#apply-bulk');
    await page.click('#export-open');
    const [review] = await Promise.all([page.waitForEvent('download'),page.click('#export-labels')]);
    const exported = JSON.parse(fs.readFileSync(await review.path())).images.find(im=>im.name==='DJI_0464.JPG');
    assert.equal(exported.complete, false);
    assert.equal(exported.positives.length, 1);
    assert.equal(exported.excluded.length, 0);
    assert.ok(exported.unreviewed.length > 0);
    assert.match(exported.sample_fingerprint, /^[0-9a-f]{64}$/);
    if (process.env.TEST_LABEL_EXPORT) await review.saveAs(process.env.TEST_LABEL_EXPORT);
    await page.keyboard.press('Escape');
    await page.click('[data-tab="method"]');
    await page.click('#live-sample');
    await page.waitForFunction(()=>document.querySelector('#scan-details-content').textContent.includes('finloop') &&
      document.querySelector('#run-detection').getAttribute('aria-busy')==='false',{},{timeout:180000});
    console.log('HAECO crops',await page.locator('[data-feature]').count(),'regions');
    assert.ok(await page.locator('[data-feature]').count()>0);
    // An empty sky-free image is a genuine zero, unrelated to the supplied sites.
    const png = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = c.height = 640;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#757575'; ctx.fillRect(0,0,640,640);
      return c.toDataURL('image/png').split(',')[1];
    });
    await page.locator('[data-upload="1"]').first().setInputFiles({
      name:'blank.png',mimeType:'image/png',buffer:Buffer.from(png,'base64'),
    });
    await page.waitForFunction(()=>document.querySelector('#results-for').textContent.includes('panel count unknown'));
    assert.equal(await page.locator('.metric-value').first().innerText(),'—');
    assert.match(await page.innerText('#scan-advice-title'),/No regions/);
    await page.click('#export-open');
    const [labels] = await Promise.all([page.waitForEvent('download'),page.click('#export-labels')]);
    const blank = JSON.parse(fs.readFileSync(await labels.path())).images.find(im=>im.name==='blank.png');
    assert.equal(blank.complete,false);
    assert.deepEqual(errors,[]);
  } catch(e) { console.error(e);process.exitCode=1; }
  finally {await browser?.close();server.close();}
});
