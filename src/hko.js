import { validDate } from './solar-data.js';

const base = 'https://data.weather.gov.hk/weatherAPI/opendata/';
const minute = 60000;
export const feeds = {
  observations: { path: 'weather.php?dataType=rhrread&lang=en', ttl: 10 * minute, parse: parseObservations },
  forecast: { path: 'weather.php?dataType=fnd&lang=en', ttl: 60 * minute, parse: parseForecast },
  daylight: { path: 'opendata.php?dataType=SRS&rformat=json&lang=en', ttl: 24 * 60 * minute, parse: parseDaylight },
};
export const hkDate = (ms = Date.now()) => new Date(ms + 8 * 3600000).toISOString().slice(0, 10);
export const hkTime = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
const timestamp = str => {
  if (typeof str !== 'string' || !/(Z|[+-]\d\d:\d\d)$/.test(str) || !Number.isFinite(Date.parse(str)))
    throw Error('Missing observation time');
  return Date.parse(str);
};
const text = s => typeof s === 'string' ? s.trim().slice(0, 600) : '';
const temperature = row => row?.unit === 'C' && Number.isFinite(row.value) ? row.value : null;

export function parseObservations(raw) {
  const temperatures = raw.temperature?.data?.filter(row => text(row?.place) && temperature(row) != null)
    .map(row => ({ place: text(row.place), value: row.value }));
  if (!temperatures?.length) throw Error('No temperatures');
  const rain = raw.rainfall;
  const rainfall = rain?.data?.filter(row => text(row?.place) && row.unit === 'mm' && Number.isFinite(row.max) && row.max >= 0)
    .map(row => ({ place: text(row.place), value: row.max })) || [];
  const start = rainfall.length ? timestamp(rain.startTime) : null;
  const end = rainfall.length ? timestamp(rain.endTime) : null;
  if (end < start) throw Error('Invalid rainfall period');
  return { time: timestamp(raw.temperature.recordTime), temperatures, rainfall, start, end };
}

export function parseForecast(raw) {
  const days = [];
  for (const row of raw.weatherForecast || []) {
    const date = String(row?.forecastDate).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');
    if (!validDate(date) || !text(row.forecastWeather) || days.some(d => d.date === date)) continue;
    days.push({ date, weather: text(row.forecastWeather), wind: text(row.forecastWind),
      low: temperature(row.forecastMintemp), high: temperature(row.forecastMaxtemp) });
  }
  if (!days.length) throw Error('No forecast days');
  return { time: timestamp(raw.updateTime), days: days.slice(0, 9) };
}

export function parseDaylight(raw, year) {
  if (raw.fields?.join() !== 'YYYY-MM-DD,RISE,TRAN.,SET') throw Error('Unexpected daylight columns');
  const days = {};
  for (const [date, rise, transit, set] of raw.data || []) {
    if (!validDate(date) || +date.slice(0,4) !== year || days[date] ||
        ![rise, transit, set].every(v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)) ||
        rise >= transit || transit >= set) throw Error('Invalid daylight row');
    days[date] = { rise, transit, set };
  }
  if (!Object.keys(days).length) throw Error('No sunrise records');
  return days;
}

export function freshness(name, result, now = Date.now()) {
  if (!result) return 'Loading';
  if (!result.value) return 'Unavailable';
  if (result.failed) return 'Saved copy · refresh failed';
  if (name !== 'daylight') {
    const age = now - result.value.time;
    if (age > (name === 'observations' ? 90 : 720) * minute || age < -5 * minute) return 'Out of date';
  }
  return result.cached ? 'Cached' : 'Updated';
}

// Fixed public GET requests only. The station and district are selected locally.
// Validate saved responses as strictly as newly downloaded ones.
export function hkoClient(request = fetch, now = Date.now, storage) {
  const memory = new Map(), pending = new Map();
  return function get(name, { year, force = false } = {}) {
    const feed = feeds[name];
    if (name === 'daylight' && (!Number.isInteger(year) || year < 1900 || year > 2100)) throw Error('Invalid year');
    const path = feed.path + (name === 'daylight' ? '&year=' + year : '');
    if (pending.has(path)) return pending.get(path);
    const key = 'solar-lens-hko-v1:' + path;
    let saved = memory.get(key);
    if (!saved) {
      try {
        const { at, raw } = JSON.parse(storage?.getItem(key));
        if (Number.isFinite(at) && at <= now()) saved = { at, value: feed.parse(raw, year) };
      } catch { /* Missing, inaccessible or corrupt cache. */ }
    }
    if (!force && saved && now() - saved.at >= 0 && now() - saved.at < feed.ttl)
      return Promise.resolve({ ...saved, cached: true });
    const task = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await request(base + path, { signal: controller.signal, credentials: 'omit',
          referrerPolicy: 'no-referrer', cache: 'no-store' });
        if (!response.ok) throw Error('HKO request failed');
        const raw = await response.json();
        const result = { at: now(), value: feed.parse(raw, year) };
        if (saved && result.value.time < saved.value.time) throw Error('Older response');
        memory.set(key, result);
        try { storage?.setItem(key, JSON.stringify({ at: result.at, raw })); } catch { /* Tab memory still works. */ }
        return result;
      } catch {
        return { ...saved, cached: Boolean(saved), failed: true };
      } finally { clearTimeout(timer); }
    })();
    pending.set(path, task);
    return task.finally(() => pending.delete(path));
  };
}
