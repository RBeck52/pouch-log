import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';

const at = (iso, mg = 6, o = 300) => ({ id: iso + mg, t: Date.parse(iso + 'Z') + o * 60e3, o, mg });
const D = (y, m, d) => L.dayFrom(y, m - 1, d);

test('entries stay on the local day they were logged', () => {
  assert.equal(L.dayOf(at('2026-03-01T23:59')), D(2026, 3, 1));
  assert.equal(L.dayOf(at('2026-03-01T23:59', 6, -600)), D(2026, 3, 1));
});
test('cutoff moves late-night entries to the day before', () => {
  assert.equal(L.dayOf(at('2026-03-02T01:30'), 4), D(2026, 3, 1));
  assert.equal(L.dayOf(at('2026-03-02T04:00'), 4), D(2026, 3, 2));
});
test('daily totals', () => {
  const g = L.groupByDay([at('2026-03-01T09:00', 1.1), at('2026-03-01T08:00', 2.2)], 0).get(D(2026, 3, 1));
  assert.deepEqual([g.n, g.mg, g.list[0].mg], [2, 3.3, 2.2]);
});
test('averages count empty days, skip today and days before tracking', () => {
  const days = L.groupByDay([at('2026-03-01T09:00'), at('2026-03-01T10:00'), at('2026-03-03T09:00')], 0);
  const f = D(2026, 3, 1), t = D(2026, 3, 3);
  assert.equal(L.average(days, 'n', f - 20, t, f, t).value, 1);
  assert.deepEqual(L.average(days, 'n', t, t, t, t), { value: 1, count: 1, partial: true });
  assert.equal(L.average(days, 'n', f - 20, f - 10, f, t), null);
});
test('ranges are contiguous and end today', () => {
  const t = D(2026, 3, 15);
  for (const [r, n] of [['week', 7], ['month', 30], ['quarter', 13], ['year', 12]]) {
    const { buckets } = L.rangeFor(r, t - 500, t);
    assert.equal(buckets.length, n);
    assert.equal(buckets.at(-1).to, t);
    buckets.slice(1).forEach((b, i) => assert.equal(b.from, buckets[i].to + 1));
  }
  for (const span of [1, 20, 31, 32, 100, 182, 183, 900]) assert.ok(L.rangeFor('all', t - span + 1, t).from <= t - span + 1);
});
test('strength input', () => {
  assert.equal(L.parseMg('1,5'), 1.5);
  for (const bad of ['', '0', '-3', 'abc', '1000']) assert.equal(L.parseMg(bad), null);
});
test('backup round trip, and bad files are refused', () => {
  const e = [at('2026-03-01T09:00')], s = { strengths: [2, 4], cutoff: 3 };
  assert.deepEqual(L.readBackup(L.makeBackup(e, s)), { entries: e, settings: s });
  assert.throws(() => L.readBackup('nope'));
  assert.throws(() => L.readBackup('{"app":"pouch-log","entries":[{"id":"x","t":"soon"}]}'));
});
test('csv', () => assert.match(L.toCsv([at('2026-03-02T01:30')], 4), /2026-03-01,2026-03-02,01:30,6/));
test('axis maximum covers the data with a whole midpoint', () => {
  for (let v = 0; v < 400; v++) { const m = L.niceMax(v); assert.ok(m >= v && Number.isInteger(m / 2)); }
});
