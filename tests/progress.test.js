import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, normalizeData } from '../logic.js';
import * as P from '../progress.js';

const TODAY = '2026-12-24';
let n = 0;
const set = (date, weight, reps, effort) => ({ id: String(n++), exerciseId: 'a', date, weight, reps, effort, ts: n });
const day = (date, weight, reps, ...efforts) => efforts.map((e) => set(date, weight, reps, e));
const tip = (...sets) => {
  const t = P.suggest(sets.flat(), TODAY);
  return t && [t.kind, t.weight, t.reps];
};

test('совет: легко — прибавляем, тяжело — повторяем', () => {
  assert.equal(tip(), null);
  assert.deepEqual(tip(day('2026-12-21', 60, 8, 'easy', 'easy')), ['up', 62.5, 8]);
  assert.deepEqual(tip(day('2026-12-21', 10, 12, 'easy')), ['up', 11, 12]);
  assert.deepEqual(tip(day('2026-12-21', 60, 8, 'easy', 'hard')), ['same', 60, 8]);
});
test('совет: средне прибавляет только со второй тренировки подряд', () => {
  const last = day('2026-12-21', 60, 8, 'medium', 'medium');
  assert.deepEqual(tip(last), ['same', 60, 8]);
  assert.deepEqual(tip(day('2026-12-18', 60, 8, 'medium'), last), ['up', 62.5, 8]);
  assert.deepEqual(tip(day('2026-12-18', 57.5, 8, 'medium'), last), ['same', 60, 8]);
  assert.deepEqual(tip(day('2026-12-18', 60, 8, 'hard'), last), ['same', 60, 8]);
});
test('совет: два раза до отказа или долгий перерыв — полегче', () => {
  const last = day('2026-12-21', 100, 5, 'failure');
  assert.deepEqual(tip(last), ['same', 100, 5]);
  assert.deepEqual(tip(day('2026-12-18', 100, 5, 'failure'), last), ['down', 90, 5]);
  assert.deepEqual(tip(day('2026-11-01', 60, 8, 'easy')), ['down', 55, 8]);
});
test('совет: разминка, тяжёлая попытка и сегодняшние подходы не сбивают', () => {
  const work = [day('2026-12-21', 40, 10, 'easy'), day('2026-12-21', 80, 8, 'easy', 'easy', 'easy'), day('2026-12-21', 100, 1, 'failure')];
  assert.deepEqual(tip(...work), ['up', 82.5, 8]);
  assert.deepEqual(tip(...work, day(TODAY, 20, 5, 'failure')), ['up', 82.5, 8]);
});
test('совет без веса меняет повторения', () => {
  assert.deepEqual(tip(day('2026-12-21', 0, 10, 'easy')), ['up', 0, 11]);
  assert.deepEqual(tip(day('2026-12-18', 0, 10, 'failure'), day('2026-12-21', 0, 10, 'failure')), ['down', 0, 8]);
});
test('график: лучшая точка дня, старые дни слева', () => {
  const sets = [...day('2026-12-21', 60, 10, 'easy'), set('2026-12-21', 70, 1, 'hard'), ...day('2026-09-01', 50, 5, 'easy')];
  assert.deepEqual(P.progressPoints(sets, 'weight'), [{ date: '2026-09-01', value: 50 }, { date: '2026-12-21', value: 70 }]);
  assert.equal(P.progressPoints(sets, 'max')[1].value, 80);
  assert.equal(P.progressPoints(sets, 'reps')[1].value, 10);
  assert.equal(P.lastDays(P.progressPoints(sets, 'weight'), 90, TODAY).length, 1);
});
test('график: шкала охватывает все значения, точки внутри рисунка', () => {
  for (const values of [[60, 60], [0, 0], [47.5, 62.5], [0, 1000], [8, 12], [100, 101]]) for (const whole of [true, false]) {
    const ticks = P.scale(values, whole);
    assert.ok(ticks.length >= 2 && ticks.length <= 5, `${values}: ${ticks}`);
    assert.ok(ticks[0] >= 0 && ticks[0] <= Math.min(...values) && ticks.at(-1) >= Math.max(...values));
  }
  const { dots } = P.chartLayout([{ date: '2026-12-01', value: 60 }, { date: '2026-12-02', value: 65 }, { date: '2026-12-11', value: 60 }], false);
  assert.equal(dots[0].x, P.CHART.left);
  assert.equal(dots[2].x, P.CHART.width - P.CHART.right);
  assert.ok(dots[1].x < P.CHART.width / 3);
  assert.equal(P.nearestDot(dots, 60).date, '2026-12-02');
});
test('напоминание о копии', () => {
  const NOW = new Date(2026, 11, 24).getTime(), D = 86400e3;
  const due = (days, settings) => P.backupDue({
    sets: days.map((ago) => ({ date: `d${ago}`, ts: NOW - ago * D })), settings: { backupAt: null, laterAt: null, ...settings } }, NOW);
  assert.equal(due([1, 2]), false);
  assert.equal(due([1, 2, 3]), true);
  assert.equal(due([1, 2, 3], { laterAt: NOW - D }), false);
  assert.equal(due([1, 2, 3], { laterAt: NOW - 4 * D }), true);
  assert.equal(due([1, 30], { backupAt: NOW - 15 * D }), true);
  assert.equal(due([20, 30], { backupAt: NOW - 15 * D }), false);
  assert.equal(due([1, 30], { backupAt: NOW - 5 * D }), false);
});
test('программы и настройки попадают в копию, старая копия открывается', () => {
  const ex = { id: 'a', name: 'Жим', muscle: 'chest', record: null, comfort: null };
  const d = { ...emptyData(), exercises: [ex], programs: [{ id: 'p', name: 'Грудь', exercises: ['a'] }], settings: { rest: 0, backupAt: 5, laterAt: null } };
  assert.deepEqual(normalizeData(JSON.parse(JSON.stringify(d)), ['chest']), d);
  assert.deepEqual(normalizeData({ ...d, programs: [{ id: 'p', name: 'Грудь', exercises: ['a', 'a', 'нет'] }, null] }, ['chest']).programs, d.programs);
  const old = normalizeData({ version: 1, exercises: [ex], sets: [] }, ['chest']);
  assert.deepEqual([old.programs, old.settings], [[], { rest: 90, backupAt: null, laterAt: null }]);
});
test('таблица: рост и спад по лучшему подходу дня, разминка без отметки', () => {
  const sets = [set('2026-08-01', 50, 8, 'easy'), set('2026-12-01', 40, 10, 'easy'), set('2026-12-01', 60, 8, 'easy'), set('2026-12-01', 60, 8, 'hard'),
    set('2026-12-05', 60, 10, 'hard'), set('2026-12-10', 60, 8, 'hard'), set('2026-12-15', 60, 8, 'hard')];
  const t = P.repTable(sets, 0, TODAY);
  assert.deepEqual([t.weights, t.reps], [[60, 50, 40], [8, 10]]);
  assert.deepEqual([t.cell(60, 10).best.trend, t.cell(50, 8).best.trend, t.cell(40, 10).best, t.cell(40, 8)], ['up', 'first', null, null]);
  assert.deepEqual([t.cell(60, 8).count, t.cell(60, 8).date, t.cell(60, 8).best.trend], [4, '2026-12-15', 'same']);
  assert.deepEqual(P.dayTrends(sets).map((d) => d.trend), ['first', 'up', 'up', 'down', 'same']);
  const recent = P.repTable(sets, 90, TODAY);
  assert.equal(recent.cell(50, 8), null);
  assert.equal(P.repTable(sets.slice(0, 2), 90, TODAY).cell(40, 10).best.trend, 'down');
  assert.equal(P.repTable(sets.slice(0, 1), 90, TODAY).latest, null);
});
test('таблица без веса сравнивает повторы', () => {
  const t = P.repTable([set('2026-12-01', 0, 8, 'easy'), set('2026-12-05', 0, 12, 'easy')], 0, TODAY);
  assert.deepEqual([t.weights, t.cell(0, 12).best.trend], [[0], 'up']);
});
