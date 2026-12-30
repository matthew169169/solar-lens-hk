import test from 'node:test';
import assert from 'node:assert/strict';
import { captureDate } from '../src/photo-date.js';
import { comparisonWarning } from '../src/models.js';
import { scanWorkload, comparisonQuality } from '../src/scan-plan.js';
import { summary, geojson } from '../src/geometry.js';
import { normalizeSettings } from '../src/project-data.js';

test('every photo is read at 0.15 m per pixel, the resolution Y was trained at, and never upsampled', () => {
  const drone = { width: 4000, height: 2250, metric: true, affine: [.075, 0, 0, 0, -.075, 0] };
  const work = scanWorkload(drone);
  assert.ok(Math.abs(work.scale - 2) < 1e-9 && Math.abs(work.workingGsdM - .15) < 1e-9);
  assert.equal(work.tiles, 12);
  assert.equal(scanWorkload({ ...drone, affine: [.25, 0, 0, 0, -.25, 0] }).scale, 1, 'coarse surveys stay at native detail');
  // Without a scale: 1,536 px long edge for photos, a 750 m tile for survey TIFFs.
  assert.equal(4000 / scanWorkload({ width: 4000, height: 2250 }).scale, 1536);
  assert.equal(scanWorkload({ width: 15000, height: 12000 }, 1, 'survey.TIF').scale, 3);
  assert.equal(scanWorkload({ width: 360, height: 640 }).scale, 1);
  assert.equal(scanWorkload({ width: 4000, height: 2250 }, 4).scale, 4);
});

test('mixing thresholds or models suppresses change comparisons', () => {
  const scan = (model, confidenceThreshold) => ({run:{model, confidenceThreshold}});
  assert.match(comparisonWarning([scan('a',.5), scan('b',.5)]), /detectors/);
  assert.match(comparisonWarning([scan('a',.35), scan('a',.5)]), /thresholds/);
  assert.equal(comparisonWarning([scan('a',.5), scan('a','0.50')]), '');
  assert.equal(comparisonWarning([null, scan('a',.5)]), '');
  // v2.7 drone scans used one view; v2.8 averages four flips. Older scans have no flip count.
  const flips = n => ({run:{...scan('a',.5).run, testTimeFlips:n}});
  assert.match(comparisonWarning([scan('a',.5), flips(4)]), /earlier version/);
  assert.equal(comparisonWarning([flips(1), scan('a',.5)]), '');
  assert.equal(comparisonWarning([flips(4), flips(4)]), '');
  const dates = (a,b) => comparisonQuality([{date:a}, {date:b}]).reversed;
  assert.equal(dates('2026-11-12','2026-10-13'), true);
  assert.equal(dates('2026-11-12','2026'), false);
});

test('pixel coverage excludes holes and rejected regions without inventing metric area', () => {
  const ring = n => [[0,0],[0,n],[n,n],[n,0],[0,0]];
  const area = {id:'a',rings:[ring(20),ring(10)]};
  const image = {meta:{width:100,height:100}, run:{model:'solar-lens/hly-v1',confidenceThreshold:.5},
    analyzed:true,features:[area,{...area,excluded:true}]};
  const settings = normalizeSettings();
  const measured = summary(image,settings);
  assert.equal(measured.coverage,3);
  assert.equal(measured.count,null);
  assert.equal(measured.plan,null);
  image.meta = {...image.meta, metric:true,crs:'EPSG:2326',affine:[.1,0,833750,0,-.1,836000]};
  const { properties } = geojson([image],settings).features[0];
  assert.equal(properties.scan_model, image.run.model);
  assert.equal(properties.threshold, .5);
});

function jpeg(date, little) {
  const data = new ArrayBuffer(76), view = new DataView(data);
  const u16 = (offset, n) => view.setUint16(offset,n,little);
  const u32 = (offset, n) => view.setUint32(offset,n,little);
  view.setUint16(0,0xffd8); view.setUint16(2,0xffe1); view.setUint16(4,72);
  view.setUint32(6,0x45786966);
  u16(12,little ? 0x4949 : 0x4d4d); u16(14,42); u32(16,8);
  u16(20,1); u16(22,0x8769); u16(24,4); u32(26,1); u32(30,26);
  u16(38,1); u16(40,0x9003); u16(42,2); u32(44,20); u32(48,44);
  new Uint8Array(data,56).set(new TextEncoder().encode(date+' 09:08:02'));
  return data;
}

test('EXIF capture dates work in both byte orders and tolerate truncated files', () => {
  for (const little of [true,false]) {
    const data = jpeg('2026:11:12',little);
    assert.equal(captureDate(data),'2026-11-12');
    for (let end=0;end<data.byteLength;end++) assert.equal(captureDate(data.slice(0,end)), '');
    assert.equal(captureDate(jpeg('2026:02:30',little)), '');
    new DataView(data).setUint32(30,0xffffffff,little);
    assert.equal(captureDate(data), '');
  }
});
