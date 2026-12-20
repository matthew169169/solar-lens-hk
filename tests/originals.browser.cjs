// Optional full-resolution integration check. Nothing except dist/ is served.
// Pass the directory with both original Hong Lok Yuen survey TIFFs.
const { chromium } = require('playwright');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const server = require('./browser-server.cjs');
const pair = require('../public/demo/honglokyuen.json');
const photos = process.argv[2];
if (!photos) throw Error('Pass the original aerial TIFF directory.');
server.listen(0,'127.0.0.1', async () => {
  let browser, timer;
  try {
    const base = 'http://127.0.0.1:' + server.address().port + '/solar-lens-hk/';
    browser = await chromium.launch({ channel:'chrome', headless:true });
    const page = await browser.newPage();
    page.setDefaultTimeout(180000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await page.goto(base);
    await page.waitForSelector('[data-remove="1"]');
    await page.selectOption('#site-select','honglokyuen');
    await page.waitForFunction(() => document.querySelector('#results-for').innerText.includes('HongLok'));
    for (const [index, image] of pair.images.entries()) {
      const file = path.resolve(photos, image.name);
      console.log(image.name, fs.statSync(file).size, 'bytes');
      await page.locator('[data-upload="' + index + '"]').first().setInputFiles(file);
      await page.waitForFunction(i => document.querySelector('#scan-target').value === String(i) &&
        document.querySelector('#scan-source').textContent.includes('Original attached') ||
        !document.querySelector('#error-panel').hidden, index);
      if (await page.isVisible('#error-panel')) throw Error(await page.innerText('#error'));
      assert.equal(await page.inputValue('#site-select'),'honglokyuen');
      assert.equal(await page.locator('[data-feature][data-image="' + index + '"]').count(),image.features.length);
    }
    await page.selectOption('#scan-scope','both');
    await page.selectOption('#detector','aerial');
    assert.equal(await page.inputValue('#gsd'),'.10');
    await page.click('#run-detection');
    timer = setInterval(() => page.textContent('#progress-text').then(x => console.log(x)).catch(()=>{}),30000);
    await page.waitForSelector('#run-detection:enabled',{ timeout:1800000 });
    clearInterval(timer);
    if (await page.isVisible('#error-panel')) throw Error(await page.innerText('#error'));
    await page.click('#export-open');
    const [file] = await Promise.all([page.waitForEvent('download'),page.click('#export-project')]);
    const project = JSON.parse(fs.readFileSync(await file.path()));
    for (const [i, image] of project.images.entries()) {
      console.log(image.name, image.features.length, 'regions', image.run);
      assert.equal(image.name,pair.images[i].name);
      assert.equal(image.run.source,'original photograph');
      assert.equal(image.run.workingGsdM,.1);
      assert.ok(image.features.length > 0);
    }
    assert.deepEqual(errors,[]);
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { clearInterval(timer); await browser?.close(); server.close(); }
});
