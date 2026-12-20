// Optional end-to-end check. Run from the repository root with Playwright and
// Chrome installed, after npm run build. Only the dist directory is served.
const { chromium } = require('playwright');
const { strict: assert } = require('node:assert');
const server = require('./browser-server.cjs');
const fs = require('node:fs');
const path = require('node:path');

const photos = process.argv[2];
if (!photos) throw Error('Pass the HLY JPEG directory as the first argument.');
const scores = JSON.parse(fs.readFileSync('research/hly/v2-scores.json'));
server.listen(0, '127.0.0.1', async () => {
  let browser;
  try {
    const base = 'http://127.0.0.1:' + server.address().port + '/solar-lens-hk/';
    browser = await chromium.launch({ channel:'chrome', headless:true });
    const page = await browser.newPage({ viewport:{width:1380, height:940} });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (r.status() >= 400) errors.push([r.url(), r.status()]); });
    await page.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const photo = n => path.resolve(photos, 'DJI_0' + n + '.JPG');
    const checkWidth = async () => assert(await page.evaluate(() =>
      document.documentElement.scrollWidth <= window.innerWidth + 1));

    await page.goto(base + '#flight');
    await page.waitForSelector('#flight-ai[d]');
    await checkWidth();
    assert.equal(await page.inputValue('#flight-model'), 'validation');
    assert.match(await page.innerText('#validation-scores'), /64.2%/);
    assert.match(await page.innerText('#flight-context'), /held out/);
    await page.setInputFiles('#flight-file', photo(464));
    await page.getByText('Photo mismatch.', { exact:false }).waitFor();
    await page.click('[data-frame="464"]');
    await page.setInputFiles('#flight-file', photo(464));
    await page.waitForSelector('#flight-photo[href]');
    for (const mode of ['baseline', 'matched', 'refit']) await page.selectOption('#flight-model', mode);
    await page.uncheck('#ai-visible');
    await page.check('#ai-visible');
    await page.setViewportSize({width:375, height:850});
    await page.click('#training-check summary');
    assert.equal(await page.locator('#training-check tbody tr').count(), 8);
    const [usage] = await Promise.all([page.waitForEvent('download'),page.click('#training-check a')]);
    assert.equal(fs.readFileSync(await usage.path(),'utf8'), fs.readFileSync('research/hly/training-usage.csv', 'utf8'));
    await checkWidth();
    await page.click('[data-frame="510"]');
    assert.equal(await page.locator('#flight-photo').getAttribute('href'), null);
    await page.setViewportSize({width:1380, height:940});
    assert.equal(await page.locator('.screen-plot span').count(), 114);
    await page.selectOption('#screen-scope','other');
    await page.selectOption('#screen-sort','percent');
    assert.equal(await page.locator('.screen-plot span').count(), 106);
    assert.equal(await page.inputValue('#screen-frame'), '476');
    assert.equal(await page.isVisible('#screen-open'), false);
    await page.selectOption('#screen-scope','fit');
    await page.selectOption('#screen-frame','501');
    await page.click('#screen-open');
    assert.equal(await page.inputValue('#flight-model'), 'deployed');
    await page.selectOption('#screen-flight', 'tmt');
    assert.equal(await page.locator('.screen-plot span').count(), 68);
    await page.selectOption('#screen-scope', 'other');
    assert.equal(await page.locator('.screen-plot .skipped').count(), 22);
    await page.selectOption('#screen-frame', '645');
    assert.match(await page.innerText('#screen-value'), /Skipped · close-up/);
    assert.doesNotMatch(await page.innerText('#screen-value'), /coverage|regions/);
    await page.selectOption('#screen-scope', 'fit');
    assert.equal(await page.locator('.screen-plot span').count(), 46);
    assert.equal(await page.isVisible('#screen-open'), false);
    await page.selectOption('#screen-flight', 'legacy');
    await page.selectOption('#screen-frame', '501');
    await page.click('#screen-open');
    assert.equal(await page.inputValue('#flight-model'), 'refit');
    await page.click('#flight-weather');
    await page.waitForSelector('#hk-date');
    assert.equal(await page.inputValue('#hk-date'), '2026-11-12');
    await page.click('[data-tab="flight"]');
    await page.click('#try-drone');
    assert.equal(await page.inputValue('#detector'), 'drone');
    await page.click('#new-study');
    await page.fill('#new-study-name', 'Drone check');
    await page.click('#start-study');
    for (const [frame, {deployed}] of Object.entries(scores)) {
      await page.locator('[data-upload="1"]').first().setInputFiles(photo(frame));
      await page.waitForFunction(n => {
        const text = s => document.querySelector(s).textContent;
        return !document.querySelector('#error-panel').hidden ||
          (text('#scan-details-content').includes('hly-v2') && text('#results-for').includes('0'+n+'.JPG')
            && !document.querySelector('#run-detection').disabled);
      }, frame);
      if (await page.isVisible('#error-panel')) throw Error(await page.innerText('#error'));
      assert.equal(await page.inputValue('[data-date="1"]'), '2026-11-12');
      const coverage = parseFloat(await page.locator('.metric-value').nth(1).innerText());
      const regions = await page.locator('[data-feature]').count();
      console.log(frame, regions, coverage, deployed.coverage);
      // Browser canvas interpolation can shift small mask edges relative to OpenCV.
      assert.ok(Math.abs(coverage - deployed.coverage) < .5, 'Large coverage difference on ' + frame);
      assert.ok(regions > 0);
    }
    await page.click('[data-tab="solar"]');
    await page.waitForSelector('#hk-refresh:enabled');
    assert.equal(await page.isDisabled('#hk-csv'), true);
    assert.match(await page.innerText('#hk-estimate'), /scale/);
    assert.match(await page.innerText('#hk-status'), /Unavailable/);
    await page.click('#hk-capture');
    assert.equal(await page.inputValue('#hk-date'), '2026-11-12');
    await page.click('#hk-back');
    await page.click('#export-open');
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#export-project')]);
    const data = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
    assert.equal(data.settings.detector, 'drone');
    assert.equal(data.images[1].run.tiles, 6);
    assert.ok(data.images[1].features.length);
    await page.keyboard.press('Escape');
    await page.click('#undo');
    await page.click('#redo');
    await page.setViewportSize({width:375, height:850});
    await checkWidth();
    await page.click('[data-tab="studies"]');
    await page.waitForSelector('.study-card');
    assert.equal(await page.locator('.study-card').count(), 11);
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.close();
  }
});
