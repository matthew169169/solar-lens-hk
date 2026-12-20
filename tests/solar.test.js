import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dayComparison, parseRadiation, monthDays, dayReading, validDate, scenario, scenarioCsv, solarYear } from '../src/solar-data.js';
import { hkDate, hkTime, freshness, hkoClient, parseObservations, parseForecast, parseDaylight } from '../src/hko.js';
import { flightRows } from '../src/flight-screen.js';
import { reviewedSummary } from '../src/measurement-cache.js';

const archive = JSON.parse(readFileSync('src/hko-radiation.json'));
const { KP, KSC } = archive.stations;
const header = "京士柏\r\nGlobal Solar Radiation (MJ/m&sup2;) - King's Park\r\nYear,Month,Day,Value,data Completeness\r\n";

test('both Observatory series contain the survey day and full calendar months, including leap days', () => {
  for (const series of [KP,KSC]) {
    assert.ok(series.through >= '2026-11-30');
    assert.equal(Object.keys(series.months)[0], '2016-01');
    for (const [key, values] of Object.entries(series.months)) {
      const [year, month] = key.split('-').map(Number);
      assert.equal(values.length, monthDays(year, month));
      assert.ok(values.every(v => v === null || (Number.isInteger(v) && v >= 0)));
    }
  }
  assert.equal(dayReading(KP, '2026-11-12'), 18.97);
  assert.equal(dayReading(KSC, '2026-11-12'), 18.99);
  assert.equal(dayReading(KSC, '2025-01-14'), null);
  assert.equal(dayReading(KP, '2025-09-01'), null);
  assert.equal(dayReading(KP, '2015-01-01'), null);
  assert.equal(validDate('2025-02-29'), false);
  assert.equal(validDate('2024-02-29'), true);
  assert.equal(solarYear(KP, 2024).observed, 366);
  assert.equal(solarYear(KP, 2025).observed, 361);
  assert.equal(solarYear(KP, 2025).complete, false);
  assert.ok(Math.abs(solarYear(KP, 2024).radiation - 1390.325) < 1e-9);
});

test('flagged and missing readings stay absent, measured zero remains a valid day', () => {
  const s = parseRadiation(header + '2024,2,1,0.00,C\n2024,2,2,***,\n2024,2,3,10.88,#\n2024,2,5,3.60,C\n\nC data Complete', 'KP');
  const { months, observed } = solarYear(s, 2024);
  assert.equal(observed, 2);
  assert.equal(months[0].radiation, null);
  assert.equal(months[1].radiation, 1);
  assert.equal(months[1].days, 29);
  assert.equal(dayReading(s,'2024-02-01'), 0);
  assert.equal(dayReading(s,'2024-02-03'), null);
});

test('refresh rejects unexpected units, stations, invalid dates and duplicate rows', () => {
  const line = '2025,1,1,1.25,C';
  for (const bad of ['2025,2,29,1.00,C', '2025,1,1,,C', '2025,1,1,***,C', line + '\n' + line, '2025,1,1,3.0,X'])
    assert.throws(() => parseRadiation(header + bad, 'KP'));
  assert.throws(() => parseRadiation(header + line, 'KSC'));
  assert.throws(() => parseRadiation(header.replace('MJ','kWh') + line,'KP'));
});

test('flat scenario keeps capacity separate from losses and refuses invalid inputs or missing scale', () => {
  const measurement = { arrays: 4, plan: 100 };
  assert.equal(scenario(measurement,20,80).capacity, 20);
  assert.equal(scenario(measurement,20,80).energy(1000), 16000);
  assert.equal(scenario(measurement,20,80).energy(null), null);
  for (const value of [0,-1,101,NaN,Infinity]) {
    assert.equal(scenario(measurement,value,80), null);
    assert.equal(scenario(measurement,20,value), null);
  }
  for (const invalid of [null,{ arrays:1,plan:null },{ arrays:0,plan:10 },{ arrays:3,plan:0 }])
    assert.equal(scenario(invalid,20,80), null);
});

test('reviewed-only footprint ignores exclusions and updates after a review edit', () => {
  const feature = { rings: [[[0,0],[2,0],[0,1],[0,0]]], reviewed: true };
  const image = { analyzed:true, meta:{ metric:true, width:50, height:50, affine:[1,0,0,0,-1,0] },
    features:[feature,{ ...feature,reviewed:false },{ ...feature,excluded:true }] };
  assert.equal(reviewedSummary(image,{}).plan, 1);
  image.features = [feature,feature];
  assert.equal(reviewedSummary(image,{}).plan, 2);
});

test('monthly CSV includes provenance, partial coverage, escaped photo names and empty values', () => {
  const series = parseRadiation(header + '2024,2,5,3.60,C', 'KP');
  const csv = scenarioCsv({ study:'Roof', photo:'=bad', date:'2020',period:'older', scope:'all',
    measurement:{ arrays:1,reviewed:0,plan:100 }, efficiency:20,performance:80, id:'KP', series, year:2024 });
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 13);
  assert.ok(lines[1].includes('"\'=bad"'));
  assert.ok(lines[1].includes('"2024-01","0","31","",""'));
  assert.ok(lines[2].includes('"2024-02","1","29","1","16"'));
  assert.ok(lines[2].includes(series.source) && lines[2].includes(archive.attribution));
});

const time = '2026-12-20T00:00:00+08:00';
const now = Date.parse(time);
const current = { temperature:{ recordTime:time, data:[{ place:'Tai Po', unit:'C', value:0 }] },
  rainfall:{ data:[{ place:'Tai Po', unit:'mm', max:0 }], startTime:'2026-12-19T23:00:00+08:00', endTime:time } };
const sun = { fields:['YYYY-MM-DD','RISE','TRAN.','SET'], data:[['2026-11-12','06:34','12:07','17:41']] };

test('HKO data uses HKT regardless of device timezone, includes real zeroes and validates units', () => {
  assert.equal(hkDate(now - 1), '2026-12-19');
  assert.equal(hkTime(now), '2026-12-20 00:00');
  assert.equal(parseObservations(current).temperatures[0].value, 0);
  assert.equal(parseObservations(current).rainfall[0].value, 0);
  assert.throws(() => parseObservations({temperature:{data:[{place:'Tai Po',unit:'F',value:60}]}}));
  assert.equal(freshness('observations',{value:parseObservations(current)},now + 91 * 60000), 'Out of date');
  assert.equal(freshness('observations',{value:parseObservations(current)},now), 'Updated');
});

test('forecast parser ignores invalid dates and leaves unknown temperatures blank', () => {
  const result = parseForecast({updateTime:time,weatherForecast:[{forecastDate:'20261220',forecastWeather:'Fine'},
    {forecastDate:'20260229',forecastWeather:'Invalid'}]});
  assert.equal(result.days.length, 1);
  assert.equal(result.days[0].date, '2026-12-20');
  assert.equal(result.days[0].high, null);
  assert.throws(() => parseForecast({ updateTime:time, weatherForecast:[] }));
});

test('daylight parser requires the specified year and ordered HKT times', () => {
  assert.equal(parseDaylight(sun,2026)['2026-11-12'].transit, '12:07');
  assert.throws(() => parseDaylight(sun,2025));
  assert.throws(() => parseDaylight({...sun,data:[['2026-11-12','06:00','12:07','11:41']]},2026));
  assert.throws(() => parseDaylight({...sun,fields:['TIDE']},2026));
});

test('HKO requests are public, deduplicated, cached, revalidated and retained offline', async () => {
  let calls = 0, clock = now, failed = false;
  const raw = new Map();
  const storage = { getItem:k => raw.get(k), setItem:(k,v) => raw.set(k,v) };
  const request = async (url, options) => {
    calls++;
    assert.equal(url,'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=en');
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    return {ok:true, json:async () => failed ? {} : current};
  };
  const get = hkoClient(request, () => clock, storage);
  const [one, two] = await Promise.all([get('observations'),get('observations')]);
  assert.equal(one.value.time, now);
  assert.deepEqual(one,two);
  assert.equal(calls,1);
  assert.equal((await get('observations')).cached,true);
  assert.equal((await hkoClient(request,()=>clock,storage)('observations')).cached,true);
  assert.equal(calls,1);
  failed = true;
  clock += 600001;
  const backup = await get('observations');
  assert.equal(calls,2);
  assert.equal(backup.value.time, now);
  assert.equal(backup.failed,true);
  assert.match(freshness('observations',backup), /Saved copy/);
  assert.ok((await get('forecast')).failed);
  assert.equal((await hkoClient(async () => { throw Error(); })('forecast')).value, undefined);
});

test('all 114 flight results retain actual frame IDs, training flags and original coverage', () => {
  const data = flightRows(readFileSync('research/hly/flight.csv','utf8'));
  const report = JSON.parse(readFileSync('research/hly/results.json'));
  assert.equal(data.length, 114);
  assert.equal(data.filter(r => !r.fit).length, 106);
  assert.deepEqual(data.filter(r => r.fit).map(r => r.frame), report.frames.map(r => r.frame));
  for (const frame of report.frames) {
    const row = data.find(r => r.frame === frame.frame);
    assert.equal(row.percent,frame.refit.coverage);
    assert.equal(row.regions,frame.refit.regions);
  }
});

test('survey date comparisons use only months containing every calendar day', () => {
  assert.equal(dayComparison(KP,'2026-11-12'), '46% above monthly mean');
  assert.equal(dayComparison(KSC,'2026-11-12'), '53% above monthly mean');
  assert.equal(dayComparison(KSC,'2025-01-01'), null);
  assert.equal(dayComparison(KP,'2026-02-29'), null);
});
