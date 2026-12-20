// Optional Chrome integration test with real Hong Kong Observatory requests.
// Run after npm run build. Pass the published base URL to smoke-test Pages.
const { chromium } = require('playwright');
const { strict: assert } = require('node:assert');
const fs = require('node:fs');
const server = require('./browser-server.cjs');

server.listen(0, '127.0.0.1', async () => {
  let browser;
  try {
    const base = process.argv[2] || 'http://127.0.0.1:' + server.address().port + '/solar-lens-hk/';
    browser = await chromium.launch({ channel:'chrome', headless:true });
    const page = await browser.newPage({ viewport:{width:1380, height:940}, timezoneId:'America/Los_Angeles' });
    const errors = [], feeds = [];
    let offline = false;
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith('https://data.weather.gov.hk/weatherAPI/opendata/')) {
        feeds.push(url);
        return offline ? route.abort() : route.continue();
      }
      return url.startsWith(base) || url.startsWith('blob:') ? route.continue() : route.abort();
    });
    await page.goto(base, {waitUntil:'domcontentloaded'});
    await page.waitForSelector('[data-remove="1"]');
    assert.equal(feeds.length,0);
    await page.click('[data-tab="solar"]');
    await page.waitForSelector('#hk-refresh:enabled');
    assert.match(await page.innerText('#hk-status'),/Observations · Updated.*Forecast · Updated.*Daylight · Updated/);
    assert.ok(feeds.length >= 3);
    const firstRequests = feeds.length;
    assert.equal(await page.locator('#hk-days button').count(),9);
    assert.match(await page.innerText('#hk-sun'),/\d\d:\d\d – \d\d:\d\d/);
    const day1 = await page.innerText('#hk-outlook');
    await page.locator('#hk-days button').nth(2).click();
    assert.notEqual(await page.innerText('#hk-outlook'),day1);
    assert.equal(await page.inputValue('#hk-temp'),'Chek Lap Kok');
    await page.selectOption('#site-select','honglokyuen');
    await page.waitForFunction(() => document.querySelector('#hk-study').textContent === 'Hong Lok Yuen');
    assert.equal(await page.inputValue('#hk-temp'),'Tai Po');
    assert.equal(await page.inputValue('#hk-rain'),'Tai Po');
    assert.match(await page.innerText('#hk-daily'), /18\.97 MJ\/m²/);
    await page.fill('#hk-date','2025-01-14');
    assert.match(await page.innerText('#hk-daily'), /No complete record/);
    await page.click('#hk-flight');
    assert.match(await page.innerText('#hk-daily'), /18\.99 MJ\/m²/);
    await page.selectOption('#hk-station','KSC');
    await page.selectOption('#hk-year','2025');
    assert.match(await page.innerText('#hk-coverage'),/363\/365/);
    await page.locator('#hk-bars button').first().click();
    assert.match(await page.innerText('#hk-month'),/29\/31/);
    await page.selectOption('#hk-scope','reviewed');
    assert.equal(await page.isDisabled('#hk-csv'),true);
    await page.selectOption('#hk-scope','all');
    await page.fill('#hk-eff','101');
    assert.equal(await page.isDisabled('#hk-csv'),true);
    await page.fill('#hk-eff','19.5');
    await page.fill('#hk-ratio','75');
    const [file] = await Promise.all([page.waitForEvent('download'),page.click('#hk-csv')]);
    const csv = fs.readFileSync(await file.path(),'utf8');
    assert.equal(csv.split('\r\n').length, 13);
    assert.ok(csv.includes('"19.5","75"') && csv.includes('Hong Lok Yuen') && csv.includes('Kau Sai Chau'));
    const energy = await page.innerText('#hk-estimate');
    await page.selectOption('#hk-photo','0');
    assert.notEqual(energy,await page.innerText('#hk-estimate'));
    for (const width of [320,375,768,900,1140,1380]) {
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1), 'overflow ' + width);
    }
    assert.equal(feeds.length,firstRequests);
    offline = true;
    await page.click('#hk-refresh');
    await page.waitForSelector('#hk-refresh:enabled');
    assert.match(await page.innerText('#hk-status'),/Saved copy · refresh failed/);
    await page.click('#hk-back');
    assert.equal(await page.inputValue('#scan-target'),'0');
    await page.click('[data-tab="map"]');
    await page.waitForFunction(()=>document.querySelector('#map-note').textContent.includes('100 solar areas'));
    await page.click('[data-map-period="1"]');
    await page.waitForFunction(()=>document.querySelector('#map-note').textContent.includes('297 solar areas'));
    await page.click('[data-tab="overview"]');
    await page.click('[data-remove="0"]');
    assert.equal(await page.isVisible('#trial-note'),true);
    await page.selectOption('#site-select','honglokyuen');
    await page.waitForSelector('[data-remove="0"]');
    assert.equal(await page.locator('[data-remove]').count(),2);
    await page.goto(base+'#solar');
    await page.waitForSelector('#hk-study');
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForSelector('#hk-refresh:enabled');
    assert.match(await page.innerText('#hk-status'),/Cached/);
    assert.equal(await page.inputValue('#hk-temp'),'Tai Po');
    assert.deepEqual(errors,[]);
    console.log('Verified Solar Lens, HLY, HK weather, outages, CSV, maps, originals and layout at', base);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser?.close();
    server.close();
  }
});
