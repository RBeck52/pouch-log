// Pure date and statistics helpers. No DOM and no storage, so they can be tested in Node.
//
// An entry is {id, t, o, mg}: t = epoch ms, o = getTimezoneOffset() when it was logged.
// Keeping the offset means an entry stays on the day and hour you lived it, even after travel.
// Days are whole numbers (days since 1970-01-01), which makes ranges simple arithmetic.

const HOUR = 3600e3, DAY = 864e5;

export const wall = e => e.t - e.o * 60e3;
export const dayOf = (e, cutoff = 0) => Math.floor((wall(e) - cutoff * HOUR) / DAY);
export const hourOf = e => new Date(wall(e)).getUTCHours();
export const stamp = (date = new Date()) => ({ t: date.getTime(), o: date.getTimezoneOffset() });
export const today = (cutoff = 0, now = new Date()) => dayOf(stamp(now), cutoff);

export const dayDate = d => new Date(d * DAY); // read with UTC getters or timeZone:'UTC'
export const dayFrom = (y, m, d) => Date.UTC(y, m, d) / DAY;
export const isoWall = e => new Date(wall(e)).toISOString().slice(0, 16);

export const round = n => Math.round(n * 100) / 100;

export function parseMg(text) {
  const s = String(text).trim().replace(',', '.');
  const n = /^\d*\.?\d+$/.test(s) ? round(Number(s)) : NaN;
  return n > 0 && n <= 100 ? n : null;
}

// day number -> {n, mg, list}, each list oldest first
export function groupByDay(entries, cutoff) {
  const days = new Map();
  for (const e of [...entries].sort((a, b) => a.t - b.t)) {
    const d = dayOf(e, cutoff);
    if (!days.has(d)) days.set(d, { n: 0, mg: 0, list: [] });
    const g = days.get(d);
    g.n++; g.mg = round(g.mg + e.mg); g.list.push(e);
  }
  return days;
}

// Average per day over [from, to]. Days before the first entry are not counted.
// Today is unfinished, so it only counts when there is nothing else.
export function average(days, key, from, to, first, now) {
  let a = Math.max(from, first), b = Math.min(to, now - 1), partial = false;
  if (b < a) {
    if (now < from || now > to || first > now) return null;
    a = b = now; partial = true;
  }
  let sum = 0;
  for (let d = a; d <= b; d++) sum += days.get(d)?.[key] ?? 0;
  return { value: sum / (b - a + 1), count: b - a + 1, partial };
}

const monthStart = (d, back) => {
  const x = dayDate(d);
  return dayFrom(x.getUTCFullYear(), x.getUTCMonth() - back, 1);
};

// Buckets for a chart range: {unit, from, to, buckets: [{from, to}]}
export function rangeFor(range, first, now) {
  let unit, count;
  if (range === 'week') [unit, count] = ['day', 7];
  else if (range === 'month') [unit, count] = ['day', 30];
  else if (range === 'quarter') [unit, count] = ['week', 13];
  else if (range === 'year') [unit, count] = ['month', 12];
  else {
    const span = now - first + 1;
    if (span <= 31) [unit, count] = ['day', Math.max(7, span)];
    else if (span <= 182) [unit, count] = ['week', Math.ceil(span / 7)];
    else {
      const a = dayDate(first), b = dayDate(now);
      unit = 'month';
      count = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() + 1;
    }
  }
  const buckets = [];
  for (let i = count - 1; i >= 0; i--) {
    if (unit === 'day') buckets.push({ from: now - i, to: now - i });
    else if (unit === 'week') buckets.push({ from: now - i * 7 - 6, to: now - i * 7 });
    else buckets.push({ from: monthStart(now, i), to: Math.min(now, monthStart(now, i - 1) - 1) });
  }
  return { unit, from: buckets[0].from, to: now, buckets };
}

// Trailing 7-day average, only where seven finished days exist
export function rolling(days, key, d, first, now) {
  if (d >= now || d - 6 < first) return null;
  let sum = 0;
  for (let i = d - 6; i <= d; i++) sum += days.get(i)?.[key] ?? 0;
  return sum / 7;
}

export function niceMax(max) {
  if (max <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10]) if (m * p >= max && Number.isInteger(m * p / 2)) return m * p;
  return 10 * p;
}

export function makeBackup(entries, settings) {
  return JSON.stringify({ app: 'pouch-log', version: 1, saved: new Date().toISOString(), settings, entries });
}

export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file isn’t a Pouch Log backup.'); }
  if (data?.app !== 'pouch-log' || !Array.isArray(data.entries)) throw new Error('That file isn’t a Pouch Log backup.');
  const entries = data.entries.map(e => ({ id: String(e?.id ?? ''), t: e?.t, o: e?.o, mg: e?.mg }));
  const ok = e => e.id && Number.isFinite(e.t) && Math.abs(e.t) < 8e15 && Number.isFinite(e.o) && Math.abs(e.o) <= 900 && e.mg > 0 && e.mg <= 100;
  if (!entries.every(ok)) throw new Error('That backup is damaged, so nothing was imported.');
  return { entries, settings: cleanSettings(data.settings) };
}

export const DEFAULTS = { strengths: [3, 6], cutoff: 0 };

export function cleanSettings(s) {
  const strengths = [...new Set((Array.isArray(s?.strengths) ? s.strengths : []).map(parseMg).filter(Boolean))].sort((a, b) => a - b);
  return {
    strengths: strengths.length ? strengths : [...DEFAULTS.strengths],
    cutoff: Number.isInteger(s?.cutoff) && s.cutoff >= 0 && s.cutoff <= 6 ? s.cutoff : 0,
  };
}

export function toCsv(entries, cutoff) {
  const rows = [...entries].sort((a, b) => a.t - b.t).map(e => {
    const [date, time] = isoWall(e).split('T');
    return [dayDate(dayOf(e, cutoff)).toISOString().slice(0, 10), date, time, e.mg].join(',');
  });
  return ['counted_day,date,time,mg', ...rows].join('\r\n') + '\r\n';
}
