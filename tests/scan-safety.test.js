import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { commitScan, planScan, scanWorkload } from '../src/scan-plan.js';
import { estimatedScale, scanIssue, selectionIssue, recoverStudy, recoveryId, refreshStudy, refreshable, emptyReason } from '../src/scan-safety.js';
import { trainingLabels } from '../src/batch-data.js';
import { summary } from '../src/measurement-cache.js';
import { normalizeSettings } from '../src/project-data.js';
import { detect } from '../src/detector.js';

const read = name => JSON.parse(readFileSync('public/' + name));
const pair = read('demo/honglokyuen.json');
const settings = normalizeSettings();
const bad = (source = pair, id = 'honglokyuen') => ({
  id:'dataset-' + id, datasetId:id, settings, version:1,
  images:source.images.map(im => ({ ...im, features:[],
    run:{ source:'reduced preview', model:'solar-lens/hly-v2', workingGsdM:750/1400, image:im.name } })),
});

test('nine-tile Hong Lok Yuen preview is blocked before worker startup', async () => {
  for (const image of pair.images) {
    const work = scanWorkload(image.meta, estimatedScale(image));
    assert.equal(work.tiles,9);
    assert.ok(Math.abs(work.workingGsdM - 750/1400) < 1e-6);
    assert.equal(scanIssue(image).action,'attach');
    const decoded = { ...image, read:()=>{}, sourceScale:estimatedScale(image), detectionSource:'reduced preview' };
    await assert.rejects(detect(decoded,()=>{}), /original/);
  }
});

test('an attached survey TIFF scans at 0.15 m, the resolution Y was trained at, and never from a second preview', () => {
  const original = { ...pair.images[0], preview:'data:image/jpeg;base64,AA==', read:()=>{} };
  assert.equal(scanIssue(original),null);
  const work = scanWorkload(original.meta, 1, original.name);
  assert.ok(Math.abs(work.workingGsdM - .15) < 1e-3);
  assert.equal(selectionIssue(planScan([original,pair.images[1]],0,'both')).index,1);
  assert.equal(selectionIssue(planScan([original,pair.images[1]],0,'current')),null);
});

test('new drone uploads and small original crops stay scannable', () => {
  const image = { name:'DJI_0464.JPG',read:()=>{}, meta:{width:4000,height:2250} };
  assert.equal(scanIssue(image),null);
  const crop = {name:'crop.tif',read:()=>{},meta:{...pair.images[0].meta,width:640,height:640}};
  assert.equal(scanIssue(crop),null);
  assert.equal(scanIssue({ ...image,read:null,features:[] }),null);
});

test('reduced private previews cannot replace previous full-detail outlines', () => {
  const image = {...pair.images[0],preview:'data:image/jpeg;base64,AA==',name:'custom.tif'};
  assert.equal(scanIssue(image).action,'attach');
  assert.equal(recoveryId({ ...bad(),images:[{ ...image,features:[],run:bad().images[0].run },null] }),null);
});

test('all 11 supplied pairs recover from legacy preview zeros without altering the reference', () => {
  let count = 0;
  for (const item of read('demo/manifest.json').pairs) {
    const source = read(item.path), legacy = bad(source,item.id);
    const fixed = recoverStudy(legacy,source);
    for (const [i, image] of fixed.images.entries()) {
      assert.deepEqual(image.features,source.images[i].features);
      assert.notEqual(image.features,source.images[i].features);
      assert.equal(image.run.workingGsdM,source.images[i].run.workingGsdM);
      assert.equal(image.run.recoveredPreview.model,legacy.images[i].run.model);
      assert.equal(legacy.images[i].features.length,0);
      count += image.features.length;
    }
    assert.equal(recoverStudy(fixed,source),fixed);
  }
  assert.equal(count,read('demo/manifest.json').pairs.flatMap(p => read(p.path).images).reduce((n, im) => n + im.features.length, 0));
});

test('only empty preview runs qualify, preserving manual edits, calibration, exclusions and dates', () => {
  const legacy = bad();
  legacy.images[0].features = [{ id:'A1', reviewed:true, count:13,note:'checked',excluded:true }];
  legacy.images[1].date = '2026-03-01';
  legacy.images[1].meta = { ...legacy.images[1].meta, georefSource:'custom' };
  const fixed = recoverStudy(legacy,pair);
  assert.equal(fixed.images[0],legacy.images[0]);
  assert.equal(fixed.images[1].date,'2026-03-01');
  assert.equal(fixed.images[1].meta.georefSource,'custom');
  assert.equal(fixed.images[1].features.length,pair.images[1].features.length);
});

test('no recovery on an upload, a swapped pair, a different site or a real original scan', () => {
  for (const change of [
    p=>{p.id='personal';p.datasetId=null;},
    p=>p.images.reverse(),
    p=>p.images.forEach(im=>im.preview='data:image/jpeg;base64,AA=='),
    p=>p.images.forEach(im=>im.meta={ ...im.meta,width:6000 }),
    p=>p.images.forEach(im=>im.run.source='original photograph'),
    p=>p.images.forEach(im=>im.run.image='different.tif'),
  ]) {
    const project = bad();
    change(project);
    assert.equal(recoverStudy(project,pair),project);
  }
  const other = bad();
  assert.equal(recoverStudy(other,read('demo/taipo.json')),other);
});

test('empty rerun never overwrites any period or exclusions, even after a successful first period', () => {
  const images = structuredClone(pair.images);
  images[1].features = [{excluded:true,reviewed:true}];
  const original = structuredClone(images);
  assert.throws(()=>commitScan(images,planScan(images,0,'both'),[{features:[{}]},{features:[]}]),/preserved/);
  assert.deepEqual(images,original);
});

test('first-time zero is recorded but withheld from derived measurements and complete labels', () => {
  const image = { ...pair.images[0], analyzed:false,features:[] };
  commitScan([image],planScan([image],0),[{features:[],run:{model:'test'}}]);
  const measured = summary(image,settings);
  assert.equal(measured.arrays,0);
  for (const key of ['plan','face','count','coverage']) assert.equal(measured[key],null);
  assert.equal(trainingLabels([image,null],'Example').images[0].complete,false);
  assert.match(emptyReason({regionsBeforeFilter:2}),/minimum/);
  assert.match(emptyReason({source:'reduced preview'}),/original/);
});

test('saved supplied studies nobody edited take the current outlines and Y; edited photos are left alone', () => {
  const old = im => ({ ...structuredClone(im), features:im.features.slice(0,3).map(f => ({ ...f,reviewed:false,excluded:false,note:undefined })),
    run:{ ...im.run,inferenceEngine:'Ultralytics CPU' }, meta:{ ...im.meta,factor:undefined } });
  const saved = { id:'dataset-honglokyuen',datasetId:'honglokyuen',title:'Hong Lok Yuen',images:pair.images.map(old) };
  saved.images[1].date = '2026-03-01';
  assert.ok(refreshable(saved));
  const fresh = refreshStudy(saved,pair);
  assert.deepEqual(fresh.images.map(im => im.features.length),pair.images.map(im => im.features.length));
  assert.equal(fresh.images[1].date,'2026-03-01');
  assert.deepEqual(fresh.images[1].meta.factor,pair.images[1].meta.factor);
  assert.equal(refreshStudy(fresh,pair),fresh,'already current');
  const edited = structuredClone(saved);
  edited.images[1].features[0].excluded = true;
  const partly = refreshStudy(edited,pair);
  assert.equal(partly.images[1],edited.images[1]);
  assert.equal(partly.images[0].features.length,pair.images[0].features.length);
  assert.equal(refreshable({ ...saved,datasetId:null }),false);
});
