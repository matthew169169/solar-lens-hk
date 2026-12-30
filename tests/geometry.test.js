import { test } from 'node:test';
import assert from 'node:assert/strict';
import { polygonArea, measure, summary, location, compareCoverage, geojson, csvCell } from '../src/geometry.js';
const meta = { width: 100, height: 100, metric: true, crs: 'EPSG:2326', affine: [.1, 0, 807500, 0, -.1, 818600] };
const square = { id: 'A1', rings: [[[0, 0], [20, 0], [20, 10], [0, 10], [0, 0]]], count: null };
test('net polygon area excludes holes', () => {
  assert.equal(polygonArea([...square.rings, [[1, 1], [3, 1], [3, 3], [1, 3], [1, 1]]]), 196);
});
test('tilted face area, estimated module count and manual override', () => {
  const m = measure(square, { meta }, { tilt: 60, moduleArea: 2 });
  assert.ok(Math.abs(m.plan - 2) < 1e-8);
  assert.ok(Math.abs(m.face - 4) < 1e-8); assert.equal(m.count, 2); assert.equal(m.estimated, true);
  assert.equal(measure({ ...square, count: 7 }, { meta }, { tilt: '', moduleArea: 2 }).count, 7);
});
test('unknown scale or tilt never becomes measured zero', () => {
  assert.equal(measure(square, { meta: { ...meta, affine: null } }, { tilt: 0, moduleArea: 2 }).plan, null);
  assert.equal(measure(square, { meta }, { tilt: '', moduleArea: 2 }).face, null);
  assert.equal(measure(square, { meta }, { tilt: '', moduleArea: 2 }).count, null);
  assert.equal(summary({ meta, analyzed: false }, {}), null);
});
test('only included candidates count; an analyzed empty image is zero', () => {
  const settings = { tilt: 0, moduleArea: 2 };
  assert.equal(summary({ meta, analyzed: true, features: [square, { ...square, excluded: true }] }, settings).count, 1);
  assert.equal(summary({ meta, analyzed: true, features: [] }, settings).plan, 0);
});
test('HK grid transforms correctly; disjoint areas are not comparable', () => {
  const p = location(meta, [4003.5, 1822.5]);
  assert.ok(p[0] > 113.89 && p[0] < 113.91); assert.ok(p[1] > 22.30 && p[1] < 22.31);
  assert.equal(compareCoverage(meta, meta).ok, true);
  assert.equal(compareCoverage(meta, { ...meta, affine: [.1, 0, 900000, 0, -.1, 900000] }).ok, false);
});
test('GeoJSON exports WGS84, net area and count provenance', () => {
  const out = geojson([{ meta, analyzed: true, features: [square], name: 'test.tif', date: '2025' }], { tilt: 0, moduleArea: 2 });
  assert.equal(out.features.length, 1); assert.equal(out.features[0].geometry.type, 'Polygon');
  assert.equal(out.features[0].properties.count_method, 'area-based estimate');
  assert.ok(out.features[0].geometry.coordinates[0][0][0] < 180);
});
test('CSV safely escapes formulas and embedded quotes', () => {
  assert.equal(csvCell('=SUM(A1)'), '"\'=SUM(A1)"'); assert.equal(csvCell('a"b'), '"a""b"');
});
test('a rotated footprint inside the same bounds and reversed pixel order cannot link', () => {
  const diamond = { ...meta,affine:[.05,.05,807500,.05,-.05,818595] };
  const rotated = { ...meta,affine:[-.1,0,807510,0,.1,818590] };
  assert.equal(compareCoverage(meta,diamond).ok,false);
  assert.equal(compareCoverage(meta,rotated).ok,false);
  assert.equal(compareCoverage(meta,{ ...meta,width:200,height:200,affine:[.05,0,807500,0,-.05,818600] }).ok,true);
});

test('Web Mercator ground scale is consistent across scan planning and measured area', async () => {
  const {scanWorkload} = await import('../src/scan-plan.js');
  // At 60 degrees north a Mercator metre is half a ground metre.
  const m = { ...meta,width:20,height:10,crs:'EPSG:3857',affine:[1,0,0,0,-1,8399742.889818] };
  const settings = { tilt:0,moduleArea:2 };
  const result = summary({meta:m,features:[square],analyzed:true},settings);
  assert.ok(Math.abs(scanWorkload(m).nativeGsd - .5) < 1e-6);
  assert.equal(scanWorkload(m).scale, 1, 'coarser than 0.15 m: never upsampled');
  assert.ok(Math.abs(result.plan - 50) < .001);
  assert.equal(result.plan,measure(square,{meta:m},settings).plan);
  const fine = scanWorkload({ ...m,affine:[.1,0,0,0,-.1,8399742.889818] });
  assert.ok(Math.abs(fine.nativeGsd - .05) < 1e-6 && Math.abs(fine.scale - 3) < 1e-4);
});

test('summary totals preserve individual measurements on every supplied image', async () => {
  const { readFileSync } = await import('node:fs');
  const files = JSON.parse(readFileSync('public/demo/manifest.json')).pairs;
  for (const {path} of files) {
    const {images} = JSON.parse(readFileSync('public/' + path));
    for (const image of images) {
      for (const tilt of ['0','35','']) {
        const settings = { tilt,moduleArea:'2.2' };
        const active = image.features.filter(f => !f.excluded);
        const data = active.map(f => measure(f,image,settings));
        const total = key => data.some(m => m[key] == null) ? null : data.reduce((sum,m)=>sum + m[key],0);
        assert.deepEqual(summary(image,settings), {
          arrays:active.length, reviewed:active.filter(f => f.reviewed).length,
          measured:total('measured'), y:image.meta.factor.y, plan:total('plan'), face:!active.length && tilt === '' ? null : total('face'), count:total('count'), estimated:data.some(m => m.estimated),
          coverage:100 * active.reduce((sum,f)=>sum + polygonArea(f.rings),0) / (image.meta.width * image.meta.height),
          realCoverage:100 * active.reduce((sum,f)=>sum + polygonArea(f.rings) * (f.reviewed ? 1 : image.meta.factor.y),0) / (image.meta.width * image.meta.height),
        });
      }
    }
  }
});

test('single-period maps skip unselected geometry and report only active omissions', async () => {
  const {libraryGeojson} = await import('../src/library.js');
  const a = {meta,features:[square],analyzed:true};
  const b = {meta:{ ...meta,crs:null },features:[square],analyzed:true};
  const data = [{id:'study',images:[a,b]}];
  const older = libraryGeojson(data,{},'0');
  assert.equal(older.features[0].properties.period,'older');
  assert.deepEqual(older.skipped_unlocated_ids,[]);
  assert.deepEqual(libraryGeojson(data,{},'1').skipped_unlocated_ids,['study:A1']);
  assert.equal(libraryGeojson(data,{}).features.length,1);
  assert.equal(libraryGeojson([{images:[null,a]}],{},'1').features[0].properties.period,'newer');
});
