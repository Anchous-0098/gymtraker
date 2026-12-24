import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, normalizeData, skippedCount } from '../logic.js';
import * as T from '../training.js';
import { dayTrends } from '../progress.js';

const TODAY = '2026-12-24'; // четверг
let n = 0;
const set = (date, weight, reps, exerciseId = 'a') => ({ id: String(n++), exerciseId, date, weight, reps, effort: 'medium', ts: n });

test('неделя считается с понедельника, разминка не входит', () => {
  const data = { ...emptyData(), exercises: [{ id: 'a', muscle: 'chest' }, { id: 'b', muscle: 'back' }], sets: [
    set('2026-12-21', 40, 10), set('2026-12-21', 80, 8), set('2026-12-24', 80, 8), set('2026-12-20', 80, 8), set('2026-12-13', 80, 8),
    set('2026-12-22', 0, 10, 'b')] };
  assert.deepEqual(T.weeklySets(data, TODAY), { chest: { now: 2, before: 1 }, back: { now: 1, before: 0 } });
});
test('максимум на раз: лучший за три последние тренировки', () => {
  assert.equal(T.currentMax([set('2026-11-01', 200, 1), set('2026-12-01', 80, 8), set('2026-12-05', 90, 3), set('2026-12-10', 60, 5)]), 101.5);
  assert.equal(T.currentMax([set('2026-12-01', 0, 8)]), null);
});
test('застой: четыре тренировки и три недели без роста', () => {
  const start = [set('2026-11-20', 80, 8)];
  const flat = ['2026-11-28', '2026-12-05', '2026-12-12', '2026-12-19'].map((d) => set(d, 80, 8));
  assert.deepEqual(T.stall([...start, ...flat], TODAY), { weeks: 3, weight: 72.5, reps: 8, other: { weight: 82.5, reps: 5 } });
  assert.equal(T.stall([...start, ...flat.slice(1)], TODAY), null);
  assert.equal(T.stall([...start, ...flat, set('2026-12-22', 82.5, 8)], TODAY), null, 'новый лучший подход');
  assert.equal(T.stall([...start, ...flat, set('2026-12-22', 72.5, 8)], TODAY), null, 'вес уже сброшен');
  assert.equal(T.stall([...start, ...flat], '2027-01-20'), null, 'давно не делал');
  assert.equal(T.stall([], TODAY), null);
  const body = ['2026-11-20', '2026-11-28', '2026-12-05', '2026-12-12', '2026-12-19'].map((d) => set(d, 0, 10));
  assert.deepEqual(T.stall(body, TODAY), { weeks: 3, weight: 0, reps: 8, other: null });
});
test('сравнение тренировок: небольшая разница формулы не считается', () => {
  const trend = (...sets) => dayTrends(sets.map(([w, r], i) => set(`2026-12-0${i + 1}`, w, r))).at(-1).trend;
  assert.equal(trend([70, 8], [75, 5]), 'same');
  assert.equal(trend([100, 5], [102.5, 5]), 'up');
  assert.equal(trend([80, 8], [85, 3]), 'down');
  assert.equal(trend([60, 5], [60, 4]), 'down');
});
test('блины на сторону', () => {
  assert.deepEqual(T.plates(100, 20), { side: [25, 15], rest: 0 });
  assert.deepEqual(T.plates(62.5, 20), { side: [20, 1.25], rest: 0 });
  assert.deepEqual(T.plates(21, 20), { side: [], rest: 0.5 });
  assert.deepEqual(T.plates(20, 20), { side: [], rest: 0 });
});
test('разминка идёт по возрастанию и легче рабочего веса', () => {
  assert.deepEqual(T.warmup(100, 20).map((s) => s.weight), [20, 50, 70, 85]);
  assert.deepEqual(T.warmup(20, 20), []);
  for (const bar of T.BARS) for (let w = 1; w <= 300; w += 0.5) {
    const list = T.warmup(w, bar).map((s) => s.weight);
    assert.ok(list.every((x, i) => x > (list[i - 1] ?? 0) && x < w), `${w}/${bar}: ${list}`);
  }
});
test('замеры и заметки попадают в копию, мусор отсеивается', () => {
  const ids = ['chest'];
  const d = { ...emptyData(), exercises: [{ id: 'a', name: 'Жим', muscle: 'chest', record: null, comfort: null, note: 'сиденье 4', bar: 0 }],
    body: [{ date: '2026-12-01', weight: 80.5 }, { date: '2026-12-08', weight: 81, arm: 38 }] };
  assert.deepEqual(normalizeData(JSON.parse(JSON.stringify(d)), ids), d);
  const bad = { ...d, body: [...d.body, { date: 'вчера', weight: 80 }, { date: '2026-12-09', weight: -1 }, null] };
  assert.deepEqual(normalizeData(bad, ids).body, d.body);
  assert.equal(skippedCount(bad, normalizeData(bad, ids)).body, 3);
  assert.deepEqual(T.saveMeasures(d.body, '2026-12-01', { weight: null }), [d.body[1]]);
});
