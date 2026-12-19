import { csvCell } from './geometry.js';

export const stations = { KP: "King's Park", KSC: 'Kau Sai Chau' };
export const attribution = '© Government of the Hong Kong SAR, Hong Kong Observatory via DATA.GOV.HK';
export const source = id => `https://data.weather.gov.hk/weatherAPI/cis/csvfile/${id}/ALL/daily_${id}_GSR_ALL.csv`;
const pad = value => String(value).padStart(2, '0');
export const monthDays = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
export const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

// Preserve flagged days as gaps. The compact file stores one array per calendar
// month in HKT, starting at day 1. Numbers are hundredths of MJ/m².
export function parseRadiation(text, id, fromYear = 2016) {
  const lines = text.trim().split(/\r?\n/);
  if (!stations[id] || !lines[1]?.includes('Global Solar Radiation (MJ/m&sup2;) - ' + stations[id])
    || !lines[2]?.includes('data Completeness')) throw Error('Unexpected radiation source or units');
  const months = {};
  let through = '';
  for (const line of lines.slice(3)) {
    if (!line.trim()) break;
    const [yr, mo, dy, value, flag, extra] = line.split(',');
    if (+yr < fromYear) continue;
    const key = `${yr}-${pad(mo)}`;
    const date = `${key}-${pad(dy)}`;
    if (!validDate(date) || date <= through || extra !== undefined || !['', '#', 'C'].includes(flag))
      throw Error('Invalid or out-of-order radiation row');
    const complete = flag === 'C';
    if (complete && (!/^\d+(\.\d{1,2})?$/.test(value) || +value > 60)) throw Error('Invalid radiation measurement');
    const month = months[key] ??= Array(monthDays(+yr, +mo)).fill(null);
    month[+dy - 1] = complete ? Math.round(+value * 100) : null;
    through = date;
  }
  if (!through) throw Error('Empty radiation series');
  return { source: source(id), through, months };
}

export function solarYear(series, year) {
  const months = Array.from({ length: 12 }, (_, i) => {
    const key = `${year}-${pad(i + 1)}`;
    const days = monthDays(year, i + 1);
    const values = (series.months[key] || []).filter(Number.isFinite);
    const radiation = values.length ? values.reduce((a, b) => a + b, 0) / 360 : null;
    return { key, days, observed: values.length, radiation };
  });
  const total = k => months.reduce((sum, m) => sum + (m[k] ?? 0), 0);
  const observed = total('observed'), days = total('days');
  return { months, days, observed, radiation: observed ? total('radiation') : null, complete: observed === days };
}

export function dayReading(series, date) {
  const raw = validDate(date) && series.months[date.slice(0, 7)]?.[+date.slice(-2) - 1];
  return Number.isFinite(raw) ? raw / 100 : null;
}

export function scenario(measurement, efficiency, performance) {
  const valid = n => Number.isFinite(n) && n > 0 && n <= 100;
  if (!measurement?.arrays || !Number.isFinite(measurement.plan) || measurement.plan <= 0 ||
      !valid(efficiency) || !valid(performance)) return null;
  // Horizontal equivalent at 1 kW/m². Apply system losses only to the energy.
  const capacity = measurement.plan * efficiency / 100;
  return { capacity, energy: kwh => Number.isFinite(kwh) ? kwh * capacity * performance / 100 : null };
}

export function scenarioCsv({ study, photo, date, period, scope, measurement, efficiency, performance, id, series, year }) {
  const model = scenario(measurement, efficiency, performance);
  const header = ['study','photo','photo_date','period','scope','regions','reviewed','footprint_m2','efficiency_pct',
    'performance_ratio_pct','flat_capacity_kwp','station','month_hkt','complete_days','calendar_days','observed_kwh_m2',
    'observed_days_scenario_kwh','data_through','source','credit'];
  const rounded = n => Number.isFinite(n) ? +n.toFixed(5) : null;
  const rows = solarYear(series, year).months.map(m => [
    study, photo, date, period, scope, measurement?.arrays, measurement?.reviewed, rounded(measurement?.plan),
    efficiency, performance, rounded(model?.capacity), stations[id], m.key, m.observed, m.days, rounded(m.radiation),
    rounded(model?.energy(m.radiation)), series.through, series.source, attribution,
  ]);
  return [header, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}
// Avoid comparing a survey day with a month missing even one measurement.
export function dayComparison(series, date) {
  const value = dayReading(series, date);
  if (value == null) return null;
  const month = series.months[date.slice(0, 7)];
  if (!month.every(Number.isFinite)) return null;
  const mean = month.reduce((sum, v) => sum + v, 0) / month.length;
  if (mean <= 0) return null;
  const delta = Math.round((value * 100 / mean - 1) * 100);
  return delta ? `${Math.abs(delta)}% ${delta > 0 ? 'above' : 'below'} monthly mean` : 'Near monthly mean';
}
