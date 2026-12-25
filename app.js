import * as L from './logic.js';
import * as S from './store.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = (n, digits = 2) => n.toLocaleString(undefined, { maximumFractionDigits: digits });
const mgText = n => `${num(n)} mg`;
const pouches = n => `${num(n, 1)} ${n === 1 ? 'pouch' : 'pouches'}`;
const dateText = (d, opts) => L.dayDate(d).toLocaleDateString(undefined, { timeZone: 'UTC', ...opts });
const timeText = e => new Date(L.wall(e)).toLocaleTimeString(undefined, { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
const newId = () => crypto.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);

let entries = [], settings = L.cleanSettings(), days = new Map();
let tab = 'today', metric = 'n', range = 'month', month = null, openDay = null, editing = null, lastBackup = null;

const now = () => L.today(settings.cutoff);
const firstDay = () => days.size ? Math.min(...days.keys()) : now();

/* ---------- saving: storage first, then the screen, so the screen never claims an unsaved log ---------- */

async function save(work) {
  try { await work(); return true; }
  catch (err) { console.error(err); toast('Couldn’t save. Please try again.'); return false; }
}

async function log(mg) {
  const e = { id: newId(), ...L.stamp(), mg };
  if (!await save(() => S.putEntries([e]))) return;
  entries.push(e);
  render();
  const tin = $('tin');
  tin.classList.remove('pop'); void tin.offsetWidth; tin.classList.add('pop');
  toast(`Logged ${mgText(mg)}`, () => remove(e, false));
}

async function remove(e, offerUndo = true) {
  if (!await save(() => S.deleteEntry(e.id))) return;
  entries = entries.filter(x => x.id !== e.id);
  render();
  if (offerUndo) toast(`Deleted ${mgText(e.mg)}`, async () => {
    if (await save(() => S.putEntries([e]))) { entries.push(e); render(); }
  });
}

async function saveSettings(next) {
  next = L.cleanSettings(next);
  if (await save(() => S.setKv('settings', next))) settings = next;
  render();
}

let toastTimer;
function toast(text, undo) {
  clearTimeout(toastTimer);
  $('toast-text').textContent = text;
  $('toast-undo').hidden = !undo;
  $('toast-undo').onclick = () => { $('toast').hidden = true; undo?.(); };
  $('toast').hidden = false;
  // An open dialog sits above everything else, so the toast moves into it to stay tappable
  ([...document.querySelectorAll('dialog[open]')].pop() ?? document.body).append($('toast'));
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
}

/* ---------- screens ---------- */

function render() {
  days = L.groupByDay(entries, settings.cutoff);
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== tab;
  for (const b of document.querySelectorAll('#tabs button')) b.toggleAttribute('aria-current', false), b.dataset.tab === tab && b.setAttribute('aria-current', 'page');
  ({ today: renderToday, history: renderHistory, trends: renderTrends, settings: renderSettings })[tab]();
  if (openDay !== null) renderDay();
}

const entryRows = list => [...list].reverse().map(e =>
  `<button data-entry="${esc(e.id)}"><b>${mgText(e.mg)}</b><i>${esc(timeText(e))}</i></button>`).join('');

function renderToday() {
  const d = now(), g = days.get(d) ?? { n: 0, mg: 0, list: [] }, y = days.get(d - 1);
  $('t-date').textContent = dateText(d, { weekday: 'long', month: 'long', day: 'numeric' });
  $('t-count').textContent = g.n;
  $('t-label').textContent = g.n === 1 ? 'pouch' : 'pouches';
  $('t-mg').textContent = mgText(g.mg);
  $('t-yday').textContent = d - 1 < firstDay() ? '' : `Yesterday: ${pouches(y?.n ?? 0)}, ${mgText(y?.mg ?? 0)}`;
  $('buttons').innerHTML = settings.strengths.map(mg => `<button data-log="${mg}" aria-label="Log ${mgText(mg)}">+ ${mgText(mg)}</button>`).join('')
    + '<button class="other" data-new>Other…</button>';
  $('t-list').innerHTML = entryRows(g.list) || '<p class="empty">Nothing logged yet.</p>';
}

const weekStart = (() => {
  try { const l = new Intl.Locale(navigator.language); return (l.getWeekInfo?.() ?? l.weekInfo).firstDay % 7; } catch { return 0; }
})();

function renderHistory() {
  const t = now(), first = firstDay(), td = L.dayDate(t);
  month ??= { y: td.getUTCFullYear(), m: td.getUTCMonth() };
  const a = L.dayFrom(month.y, month.m, 1), b = L.dayFrom(month.y, month.m + 1, 1) - 1;
  $('h-month').textContent = dateText(a, { month: 'long', year: 'numeric' });
  $('next').disabled = b >= t;
  for (const x of $('h-metric').children) x.setAttribute('aria-pressed', x.dataset.v === metric);

  // One scale for the whole history, so lighter months really were lighter
  let max = 0;
  for (const g of days.values()) max = Math.max(max, g[metric]);
  const level = v => v ? Math.max(1, Math.ceil(v / max * 5)) : 0;

  let html = '';
  for (let i = 0; i < 7; i++) html += `<span>${esc(dateText(3 + weekStart + i, { weekday: 'narrow' }))}</span>`; // day 3 = Sunday, 4 Jan 1970
  html += '<span></span>'.repeat((L.dayDate(a).getUTCDay() - weekStart + 7) % 7);
  for (let d = a; d <= b; d++) {
    const g = days.get(d), v = g?.[metric] ?? 0, text = num(v, 1), tracked = d >= first && d <= t && days.size;
    html += `<button data-day="${d}" ${d > t ? 'disabled' : ''} ${d === t ? 'class="now"' : ''} data-l="${level(v)}"
      aria-label="${esc(dateText(d, { month: 'long', day: 'numeric' }))}${d > t ? '' : `, ${pouches(g?.n ?? 0)}, ${mgText(g?.mg ?? 0)}`}"
      ><small>${d - a + 1}</small><b ${text.length > 2 ? 'class="long"' : ''}>${tracked ? text : '&nbsp;'}</b></button>`;
  }
  const hue = metric === 'n' ? 'var(--n)' : 'var(--mg)';
  $('cal').innerHTML = html;
  $('cal').style.setProperty('--hue', hue);
  $('scale').style.setProperty('--hue', hue);
  $('scale').innerHTML = max ? `<span>Less</span>${[1, 2, 3, 4, 5].map(l => `<i data-l="${l}"></i>`).join('')}<span>More (most: ${num(max)})</span>` : '';

  let n = 0, mg = 0;
  for (let d = a; d <= b; d++) { const g = days.get(d); if (g) { n += g.n; mg += g.mg; } }
  const avg = L.average(days, metric, a, b, first, t);
  $('h-stats').innerHTML = stat(num(n), 'pouches this month') + stat(num(mg), 'mg this month')
    + stat(avg && days.size ? num(avg.value, 1) : '–', `${metric === 'n' ? 'pouches' : 'mg'} per day, on average`);
}

const stat = (v, label) => `<div><b>${v}</b><span>${label}</span></div>`;

function renderDay() {
  const g = days.get(openDay);
  $('d-title').textContent = dateText(openDay, { weekday: 'long', month: 'long', day: 'numeric' });
  $('d-sum').textContent = g ? `${pouches(g.n)}, ${mgText(g.mg)}` : 'Nothing logged.';
  $('d-list').innerHTML = g ? entryRows(g.list) : '';
}

/* ---------- trends ---------- */

const RANGE_NAMES = { week: '7 days', month: '30 days', quarter: '13 weeks' };

function renderTrends() {
  for (const x of $('range').children) x.setAttribute('aria-pressed', x.dataset.v === range);
  const box = $('charts');
  if (!days.size) { box.innerHTML = '<p class="empty">Your charts will appear here once you’ve logged a pouch.</p>'; return; }
  const t = now(), first = firstDay(), r = L.rangeFor(range, first, t);
  const day = { month: 'short', day: 'numeric' }, mon = { month: 'short', year: 'numeric' };
  const name = b => r.unit === 'day' ? dateText(b.from, { weekday: 'short', ...day })
    : r.unit === 'week' ? `${dateText(b.from, day)} – ${dateText(b.to, day)}` : dateText(b.from, mon);
  const tick = b => r.unit === 'day' && r.buckets.length <= 7 ? dateText(b.from, { weekday: 'short' })
    : r.unit === 'month' ? dateText(b.from, r.buckets.length > 12 ? { month: 'short', year: '2-digit' } : { month: 'short' }) : dateText(b.from, day);

  const series = (key, color, title, unit) => {
    const pts = r.buckets.map(b => {
      const value = r.unit === 'day' ? (b.from < first ? null : days.get(b.from)?.[key] ?? 0)
        : L.average(days, key, b.from, b.to, first, t)?.value ?? null;
      return { value, tick: tick(b), name: name(b) + (b.from === t ? ', so far' : ''), avg: r.unit === 'day' ? L.rolling(days, key, b.from, first, t) : null };
    });
    const avg = L.average(days, key, r.from, t, first, t);
    const len = t - r.from + 1, prev = RANGE_NAMES[range] && r.from - len >= first
      ? L.average(days, key, r.from - len, r.from - 1, first, t) : null;
    return {
      title, color, unit, pts,
      big: avg.value,
      cap: avg.partial ? 'Today so far' : `Daily average, not counting today${prev ? `\n${num(prev.value, 1)} in the ${RANGE_NAMES[range]} before` : ''}`,
      each: r.unit === 'day' ? '' : ' per day',
    };
  };
  const hours = Array.from({ length: 24 }, () => 0);
  let n = 0, mg = 0;
  for (let d = Math.max(r.from, first); d <= t; d++) {
    const g = days.get(d);
    if (g) { n += g.n; mg += g.mg; for (const e of g.list) hours[L.hourOf(e)]++; }
  }
  const hourName = h => new Date(Date.UTC(2020, 0, 1, h)).toLocaleTimeString(undefined, { timeZone: 'UTC', hour: 'numeric' });
  const top = hours.indexOf(Math.max(...hours));
  const list = [
    series('n', 'var(--n)', 'Pouches per day', v => v === 1 ? 'pouch' : 'pouches'),
    series('mg', 'var(--mg)', 'Nicotine per day', () => 'mg'),
    { title: 'Time of day', color: 'var(--n)', each: '', unit: v => v === 1 ? 'pouch' : 'pouches', text: n ? `Most at ${hourName(top)}` : 'Nothing logged',
      cap: 'Pouches logged in each hour, over this period', ticks: [0, 6, 12, 18],
      pts: hours.map((value, h) => ({ value, tick: hourName(h), name: `${hourName(h)} to ${hourName((h + 1) % 24)}`, avg: null })) },
  ];
  box.innerHTML = list.map((c, i) => `<div class="chart" id="chart${i}"><h2>${c.title}</h2><p class="big"></p><p class="cap"></p><svg tabindex="0" role="img" aria-label="${c.title}, bar chart. The numbers are in the table below."></svg>${
    c.pts.some(p => p.avg !== null) ? `<div class="key"><span><i style="background:${c.color}"></i>Each day</span><span><i class="ln"></i>7-day average</span></div>` : ''}</div>`).join('')
    + `<div class="stats">${stat(num(n), 'pouches in total')}${stat(num(mg), 'mg in total')}${stat(n ? num(mg / n, 1) : '–', 'mg per pouch, on average')}</div>
    <details><summary>Show the numbers</summary><table><tr><th>${r.unit === 'day' ? 'Day' : r.unit === 'week' ? 'Week (daily average)' : 'Month (daily average)'}</th><th>Pouches</th><th>mg</th></tr>${
      list[0].pts.map((p, i) => p.value === null ? '' : `<tr><td>${esc(p.name)}</td><td>${num(p.value, 1)}</td><td>${num(list[1].pts[i].value, 1)}</td></tr>`).reverse().join('')}</table></details>`;
  list.forEach((c, i) => drawChart($('chart' + i), c));
}

function drawChart(el, c) {
  const svg = el.querySelector('svg'), W = svg.clientWidth, H = 190, left = 34, bottom = H - 24, topY = 8;
  const max = L.niceMax(Math.max(...c.pts.map(p => p.value ?? 0)));
  const n = c.pts.length, step = (W - left) / n, bw = Math.min(24, Math.max(2, step - Math.max(2, step * .22)));
  const y = v => bottom - v / max * (bottom - topY), x = i => left + step * (i + .5);
  let sel = null;

  const every = Math.ceil(n / Math.max(1, Math.floor((W - left) / 58)));
  const showTick = i => c.ticks ? c.ticks.includes(i) : (n - 1 - i) % every === 0;
  const bar = (p, i) => {
    if (!p.value) return '';
    const h = bottom - y(p.value), rad = Math.min(4, bw / 2, h), x0 = x(i) - bw / 2;
    return `<path fill="${c.color}" ${sel !== null && sel !== i ? 'class="dim"' : ''} d="M${x0} ${bottom}v${-(h - rad)}q0 ${-rad} ${rad} ${-rad}h${bw - 2 * rad}q${rad} 0 ${rad} ${rad}v${h - rad}z"/>`;
  };
  const line = c.pts.map((p, i) => p.avg === null ? '' : `${x(i)},${y(p.avg)}`).filter(Boolean).join(' ');

  const draw = () => {
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = [0, max / 2, max].map(v => `<line class="grid" x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${num(v)}</text>`).join('')
      + c.pts.map(bar).join('')
      + (line ? `<polyline class="halo" points="${line}"/><polyline class="avg" points="${line}"/>` : '')
      + c.pts.map((p, i) => showTick(i) ? `<text x="${Math.max(left + 14, Math.min(x(i), W - 23))}" y="${H - 4}" text-anchor="middle">${esc(p.tick)}</text>` : '').join('');
    const p = c.pts[sel], v = p ? p.value : c.big;
    const shown = Math.round(v * 10) / 10;
    el.querySelector('.big').innerHTML = p && v === null ? 'No data' : !p && c.text ? esc(c.text) : `${num(v, 1)} <small>${c.unit(shown)}${p ? c.each : ''}</small>`;
    el.querySelector('.cap').textContent = p ? p.name + (p.avg !== null ? `\n7-day average ${num(p.avg, 1)}` : '') : c.cap;
  };
  const pick = i => { i = Math.max(0, Math.min(n - 1, i)); if (i !== sel) { sel = i; draw(); } };
  const at = e => Math.floor((e.clientX - svg.getBoundingClientRect().left - left) / step);
  let before = null;
  svg.onpointerdown = e => { before = sel; pick(at(e)); };
  svg.onpointermove = e => pick(at(e));
  svg.onclick = e => { if (before === sel && e.pointerType !== 'mouse') { sel = null; draw(); } }; // tap the same bar again to clear
  svg.onpointerleave = e => { if (e.pointerType === 'mouse') { sel = null; draw(); } };
  svg.onkeydown = e => {
    if (e.key === 'ArrowLeft') pick((sel ?? n) - 1); else if (e.key === 'ArrowRight') pick((sel ?? -1) + 1);
    else if (e.key === 'Escape') { sel = null; draw(); } else return;
    e.preventDefault();
  };
  draw();
}

/* ---------- add and edit ---------- */

const localIso = date => L.isoWall(L.stamp(date));

function openEdit(entry, day = null) {
  editing = entry;
  const last = entries.reduce((a, e) => !a || e.t > a.t ? e : a, null);
  $('e-title').textContent = entry ? 'Edit pouch' : 'Add a pouch';
  $('e-delete').hidden = !entry;
  $('e-mg').value = entry ? num(entry.mg) : day === null ? '' : num(last?.mg ?? settings.strengths[0]);
  $('e-when').value = entry ? L.isoWall(entry) : day === null || day === now() ? localIso(new Date()) : L.dayDate(day).toISOString().slice(0, 10) + 'T12:00';
  $('e-when').dataset.was = entry || day !== null && day !== now() ? '' : $('e-when').value;
  $('e-when').max = localIso(new Date());
  $('e-error').textContent = '';
  quick();
  $('edit-sheet').showModal();
}

function quick() {
  const v = L.parseMg($('e-mg').value);
  $('e-quick').innerHTML = settings.strengths.map(s => `<button type="button" data-mg="${s}" aria-pressed="${s === v}">${mgText(s)}</button>`).join('');
}

$('e-mg').oninput = quick;
$('e-quick').onclick = e => { const b = e.target.closest('[data-mg]'); if (b) { $('e-mg').value = num(Number(b.dataset.mg)); quick(); } };

$('edit').onsubmit = async ev => {
  ev.preventDefault();
  const mg = L.parseMg($('e-mg').value), when = $('e-when').value;
  if (!mg) { $('e-error').textContent = 'Enter a strength between 0.01 and 100 mg.'; return; }
  // An untouched time keeps the original stamp when editing, and means "right now" when adding
  let at;
  if (editing && when === L.isoWall(editing)) at = { t: editing.t, o: editing.o };
  else if (!editing && when && when === $('e-when').dataset.was) at = L.stamp();
  else {
    const date = new Date(when);
    if (isNaN(date)) { $('e-error').textContent = 'Choose a date and time.'; return; }
    if (date > new Date()) { $('e-error').textContent = 'That time is in the future.'; return; }
    at = L.stamp(date);
  }
  const old = editing, e = { id: old?.id ?? newId(), ...at, mg };
  $('e-error').textContent = '';
  if (!await save(() => S.putEntries([e]))) return;
  entries = entries.filter(x => x.id !== e.id).concat(e);
  $('edit-sheet').close();
  render();
  toast(old ? 'Saved' : `Logged ${mgText(mg)}`, old ? null : () => remove(e, false));
};
$('e-delete').onclick = () => { const e = editing; $('edit-sheet').close(); remove(e); };

/* ---------- settings and backup ---------- */

function renderSettings() {
  $('strengths').innerHTML = settings.strengths.map(s => `<button data-del="${s}" aria-label="Remove ${mgText(s)}">${mgText(s)}${settings.strengths.length > 1 ? '&nbsp; ×' : ''}</button>`).join('');
  $('cutoff').innerHTML = [0, 1, 2, 3, 4, 5, 6].map(h => `<option value="${h}" ${h === settings.cutoff ? 'selected' : ''}>${h ? `${h}:00 AM` : 'Midnight'}</option>`).join('');
  $('last-backup').textContent = lastBackup ? `Last backup: ${new Date(lastBackup).toLocaleDateString(undefined, { dateStyle: 'medium' })}` : 'No backup saved yet.';
}
$('strengths').onclick = e => {
  const b = e.target.closest('[data-del]');
  if (!b || settings.strengths.length < 2) return;
  const old = settings;
  saveSettings({ ...settings, strengths: settings.strengths.filter(s => s !== Number(b.dataset.del)) });
  toast(`Removed ${mgText(Number(b.dataset.del))} button`, () => saveSettings({ ...settings, strengths: old.strengths }));
};
$('add-strength').onsubmit = e => {
  e.preventDefault();
  const mg = L.parseMg($('new-mg').value);
  if (!mg) return toast('Enter a strength between 0.01 and 100 mg.');
  $('new-mg').value = ''; $('new-mg').blur();
  saveSettings({ ...settings, strengths: [...settings.strengths, mg] });
};
$('cutoff').onchange = e => { month = null; saveSettings({ ...settings, cutoff: Number(e.target.value) }); };

// The iPhone share sheet offers "Save to Files". Returns false if it was cancelled.
async function shareFile(name, type, text) {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (err) { if (err.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
  return true;
}
const fileDate = () => localIso(new Date()).slice(0, 10);
$('backup').onclick = async () => {
  if (!await shareFile(`pouch-log-${fileDate()}.json`, 'application/json', L.makeBackup(entries, settings))) return;
  lastBackup = Date.now();
  await save(() => S.setKv('lastBackup', lastBackup));
  render();
};
$('csv').onclick = () => shareFile(`pouch-log-${fileDate()}.csv`, 'text/csv', L.toCsv(entries, settings.cutoff));
$('restore').onclick = () => $('file').click();
$('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try { data = L.readBackup(await file.text()); } catch (err) { return toast(err.message); }
  // Merge: entries already on the phone are kept as they are
  const have = new Set(entries.map(x => x.id)), wasEmpty = !entries.length;
  const add = data.entries.filter(x => !have.has(x.id) && have.add(x.id));
  if (!await save(() => S.putEntries(add))) return;
  entries = entries.concat(add);
  month = null;
  if (wasEmpty) await saveSettings(data.settings); else render();
  toast(add.length ? `Restored ${pouches(add.length)}` : 'Everything in that backup is already here.');
};

/* ---------- events ---------- */

$('tabs').onclick = e => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  tab = b.dataset.tab; month = null;
  render(); scrollTo(0, 0);
};
$('buttons').onclick = e => {
  const b = e.target.closest('button');
  if (b?.dataset.log) log(Number(b.dataset.log)); else if (b) openEdit(null);
};
for (const id of ['t-list', 'd-list']) $(id).onclick = e => {
  const b = e.target.closest('[data-entry]'), x = b && entries.find(v => v.id === b.dataset.entry);
  if (x) openEdit(x);
};
$('cal').onclick = e => { const b = e.target.closest('[data-day]'); if (b) { openDay = Number(b.dataset.day); renderDay(); $('day-sheet').showModal(); } };
$('d-add').onclick = () => openEdit(null, openDay);
const shift = k => { const x = L.dayDate(L.dayFrom(month.y, month.m + k, 1)); month = { y: x.getUTCFullYear(), m: x.getUTCMonth() }; renderHistory(); };
$('prev').onclick = () => shift(-1);
$('next').onclick = () => shift(1);
$('h-metric').onclick = e => { if (e.target.dataset.v) { metric = e.target.dataset.v; renderHistory(); } };
$('range').onclick = e => { if (e.target.dataset.v) { range = e.target.dataset.v; renderTrends(); } };
$('day-sheet').onclose = () => { openDay = null; };
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('close', () => { if (d.contains($('toast'))) document.body.append($('toast')); });
  d.addEventListener('click', e => { if (e.target.closest('[data-close]')) d.close(); });
}

// Roll over to a new day while the app is open or when it comes back
let shownDay;
const tick = () => { if (now() !== shownDay) { shownDay = now(); month = null; render(); } };
setInterval(tick, 20e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
let width = innerWidth;
addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; if (tab === 'trends') render(); } });

const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
$('install').hidden = !!installed;

try {
  entries = await S.allEntries();
  settings = L.cleanSettings(await S.getKv('settings'));
  lastBackup = await S.getKv('lastBackup');
  shownDay = now();
  render();
  navigator.storage?.persist?.().catch(() => {});
} catch (err) {
  console.error(err);
  // Never show an empty log when the real one just couldn't be read
  $('today').innerHTML = '<section class="body"><h2>Couldn’t open your log</h2><p>Close the app completely and open it again. Please don’t delete the app, because that would delete your log.</p></section>';
  $('tabs').hidden = true;
}
navigator.serviceWorker?.register('sw.js').catch(console.error);
