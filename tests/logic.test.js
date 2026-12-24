import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../logic.js';
import { MUSCLES, bodyHtml } from '../body.js';

const ex = { id: 'a', name: 'Жим', muscle: 'chest', record: null, comfort: null };
const set = (weight, reps, effort = 'medium', date = '2026-12-01') => ({ id: `${weight}${date}`, exerciseId: 'a', weight, reps, effort, date, ts: 1 });

test('рекорд и максимальный вес считаются отдельно', () => {
  const s = L.exerciseStats(ex, [set(80, 10), set(90, 1)]);
  assert.deepEqual(s.record, { weight: 80, reps: 10 });
  assert.equal(s.maxWeight, 90);
});
test('без веса рекорд по повторам', () => {
  assert.equal(L.exerciseStats(ex, [set(0, 8), set(0, 12)]).record.reps, 12);
});
test('вписанный рекорд учитывается, пока не побит', () => {
  const known = { ...ex, record: { weight: 100, reps: 1 } };
  assert.equal(L.exerciseStats(known, [set(60, 5)]).record.weight, 100);
  assert.equal(L.exerciseStats(known, [set(110, 1)]).record.weight, 110);
});
test('комфортный вес: только легко и средне, последние 3 дня', () => {
  const sets = [set(20, 10, 'easy', '2026-11-01'), set(60, 10, 'easy', '2026-12-01'), set(65, 10, 'medium', '2026-12-03'),
    set(70, 10, 'medium', '2026-12-05'), set(100, 1, 'failure', '2026-12-05')];
  assert.equal(L.exerciseStats(ex, sets).comfort.weight, 65);
});
test('нет данных: пустая статистика', () => {
  assert.deepEqual(L.exerciseStats(ex, []), { record: null, maxWeight: null, comfort: null, estimated: false });
});
test('статусы дней календаря', () => {
  // 2026-12-21 — понедельник
  const d = { ...L.emptyData(), plan: [{ from: '2026-12-14', days: [0, 2] }], marks: { '2026-12-16': 'rest', '2026-12-15': 'done' } };
  const at = (k) => L.dayStatus(d, k, '2026-12-23');
  assert.equal(at('2026-12-07'), '');
  assert.equal(at('2026-12-14'), 'missed');
  assert.equal(at('2026-12-15'), 'done');
  assert.equal(at('2026-12-16'), '');
  assert.equal(at('2026-12-23'), 'planned');
  d.sets.push(set(50, 5, 'easy', '2026-12-14'));
  assert.equal(at('2026-12-14'), 'done');
});
test('смена плана не меняет прошлое', () => {
  const plan = L.togglePlanDay([{ from: '2026-12-01', days: [0] }], 0, '2026-12-23');
  assert.deepEqual(L.planFor(plan, '2026-12-22'), [0]);
  assert.deepEqual(L.planFor(plan, '2026-12-23'), []);
});
test('сетка месяца начинается с понедельника', () => {
  const cells = L.monthCells(2026, 11); // 1 декабря 2026 — вторник
  assert.equal(cells.indexOf('2026-12-01'), 1);
  assert.equal(cells.at(-1), '2026-12-31');
});
test('числа с запятой и мусор', () => {
  assert.equal(L.parseNumber('62,5'), 62.5);
  assert.equal(L.parseNumber('-5'), null);
  assert.equal(L.parseNumber('abc'), null);
});
test('резервная копия: свои данные проходят, чужие отклоняются', () => {
  const ids = MUSCLES.map((m) => m.id);
  const d = { ...L.emptyData(), exercises: [ex], sets: [set(50, 5)], marks: { '2026-12-01': 'done' } };
  assert.deepEqual(L.normalizeData(JSON.parse(JSON.stringify(d)), ids), d);
  assert.throws(() => L.normalizeData({}, ids));
  assert.equal(L.normalizeData({ ...d, sets: [{ ...set(50, 5), effort: '<b>' }] }, ids).sets.length, 0);
});
test('резервная копия: пропущенные записи посчитаны', () => {
  const raw = { exercises: [ex, { ...ex, id: 'b', muscle: 'neck' }], sets: [set(50, 5), { ...set(50, 5), exerciseId: 'b' }, set(-1, 5)],
    marks: { '2026-12-01': 'done', завтра: 'done' }, plan: [{ from: '2026-12-01', days: [0] }, { from: 'x', days: [1] }] };
  assert.deepEqual(L.skippedCount(raw, L.normalizeData(raw, ['chest'])), { exercises: 1, sets: 2, marks: 1, plan: 1, workouts: 0, programs: 0, body: 0 });
  const bare = { exercises: [ex], sets: [] };
  assert.deepEqual(L.skippedCount(bare, L.normalizeData(bare, ['chest'])), { exercises: 0, sets: 0, marks: 0, plan: 0, workouts: 0, programs: 0, body: 0 });
});
test('удаление упражнения не превращает тренировки в пропуски', () => {
  const other = { ...set(30, 5, 'easy', '2026-12-16'), id: 'o', exerciseId: 'b' };
  const d = { ...L.emptyData(), plan: [{ from: '2026-12-01', days: [0, 2] }], exercises: [ex, { ...ex, id: 'b' }],
    sets: [set(50, 5, 'easy', '2026-12-14'), set(50, 5, 'easy', '2026-12-16'), other], marks: { '2026-12-14': 'rest' } };
  const after = L.removeExercise(d, 'a');
  assert.deepEqual(after.exercises.map((e) => e.id), ['b']);
  assert.deepEqual(after.sets, [other]);
  assert.deepEqual(after.marks, { '2026-12-14': 'done' });
  for (const k of ['2026-12-14', '2026-12-16']) assert.equal(L.dayStatus(after, k, '2026-12-24'), 'done');
});
test('кнопки «−» и «+» не дают длинных хвостов', () => {
  assert.equal(L.stepValue('2,6', -2.5, 0), 0.1);
  assert.equal(L.stepValue('1', -2.5, 0), 0);
  assert.equal(L.stepValue('', 1, 1), 1);
  for (let i = 0; i <= 10000; i++) for (const step of [2.5, -2.5]) assert.ok(String(L.stepValue(String(i / 10), step, 0)).length <= 6);
});
test('каждая мышца есть на фигуре', () => {
  for (const m of MUSCLES) assert.ok(bodyHtml([m.id]).includes('class="muscle on"'), m.id);
});
