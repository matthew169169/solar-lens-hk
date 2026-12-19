import { readFile, writeFile, rename } from 'node:fs/promises';
import { attribution, stations, source, parseRadiation, monthDays } from '../src/solar-data.js';

const target = new URL('../src/hko-radiation.json', import.meta.url);
const previous = await readFile(target, 'utf8').then(JSON.parse, e => {
  if (e.code !== 'ENOENT') throw e;
});
const data = { attribution, units: '0.01 MJ/m², HKT daily total, null for missing or incomplete', stations: {} };
for (const id of Object.keys(stations)) {
  const response = await fetch(source(id), { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw Error(`${id} download failed (${response.status})`);
  const csv = await response.text();
  const series = parseRadiation(csv, id);
  const [year, month, day] = series.through.split('-').map(Number);
  if (!csv.includes('數據完整/data Complete') || day !== monthDays(year, month) ||
      Object.keys(series.months).length !== (year - 2016) * 12 + month ||
      series.through < (previous?.stations[id].through ?? '2026-11-30'))
    throw Error(`${id} looks incomplete or older than the saved snapshot`);
  data.stations[id] = series;
  console.log(id, series.through, Object.values(series.months).flat().filter(Number.isFinite).length, 'complete days');
}
// Publish the pair together only after both stations have passed validation.
const temp = new URL(target.href + '.tmp');
await writeFile(temp, JSON.stringify(data) + '\n');
await rename(temp, target);
