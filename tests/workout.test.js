import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, normalizeData, skippedCount } from '../logic.js';
import * as W from '../workout.js';

const HOUR = 3600e3;
const T = new Date(2026, 11, 24, 18, 0).getTime();
const ids = ['chest', 'back', 'triceps'];
const ex = (id, muscle) => ({ id, name: id, muscle, record: null, comfort: null });
const set = (id, exerciseId, ts, more = {}) => ({ id, exerciseId, date: '2026-12-24', weight: 50, reps: 10, effort: 'easy', ts, workoutId: 'w', ...more });
const live = (sets = [], muscles = ['chest']) => ({
  ...emptyData(), exercises: [ex('жим', 'chest'), ex('тяга', 'back')], sets, workouts: [{ id: 'w', start: T, end: null, muscles }],
});

test('вторая тренировка не начинается, пока идёт первая', () => {
  const one = W.startWorkout(emptyData(), { id: 'a', start: T, muscles: ['chest'] });
  assert.deepEqual(W.activeWorkout(one), { id: 'a', start: T, end: null, muscles: ['chest'] });
  assert.equal(W.startWorkout(one, { id: 'b', start: T, muscles: [] }), one);
});
test('завершение: время и группы, где были подходы', () => {
  const done = W.finishWorkout(live([set('1', 'тяга', T + 60e3)], ['chest']), 'w', T + HOUR);
  assert.deepEqual(done.workouts, [{ id: 'w', start: T, end: T + HOUR, muscles: ['back'] }]);
  assert.equal(W.activeWorkout(done), undefined);
});
test('тренировка без подходов не сохраняется', () => {
  assert.deepEqual(W.finishWorkout(live(), 'w', T + HOUR).workouts, []);
});
test('забытая тренировка закрывается по последнему подходу', () => {
  const d = live([set('1', 'жим', T + HOUR)]);
  assert.equal(W.closeForgotten(d, T + 2 * HOUR), d);
  assert.equal(W.closeForgotten(d, T + 20 * HOUR).workouts[0].end, T + HOUR);
  assert.deepEqual(W.closeForgotten(live(), T + 20 * HOUR).workouts, []);
  assert.deepEqual(W.closeForgotten(emptyData(), T), emptyData());
});
test('разделы: выбранные группы и группы с подходами', () => {
  const s = set('1', 'тяга', T);
  const sections = W.workoutSections(live([s, { ...set('2', 'жим', T), workoutId: 'другая' }]), live().workouts[0]);
  assert.deepEqual(sections.map((x) => x.muscle), ['chest', 'back']);
  assert.deepEqual(sections[0].exercises.map((x) => [x.exercise.id, x.sets.length]), [['жим', 0]]);
  assert.deepEqual(sections[1].exercises[0].sets, [s]);
});
test('группу можно добавить и убрать, но не с подходами', () => {
  const d = live([set('1', 'жим', T)]);
  const more = W.toggleMuscle(d, 'w', 'back');
  assert.deepEqual(more.workouts[0].muscles, ['chest', 'back']);
  assert.deepEqual(W.toggleMuscle(more, 'w', 'back').workouts[0].muscles, ['chest']);
  assert.equal(W.toggleMuscle(d, 'w', 'chest'), d);
});
test('удаление тренировки забирает только её подходы', () => {
  const other = set('2', 'жим', T, { workoutId: undefined });
  const left = W.deleteWorkout(live([set('1', 'жим', T), other]), 'w');
  assert.deepEqual([left.workouts, left.sets], [[], [other]]);
});
test('тренировка после полуночи остаётся в дне начала', () => {
  assert.equal(W.workoutDay({ start: new Date(2026, 11, 24, 23, 50).getTime() }), '2026-12-24');
});
test('итоги, часы и длительность', () => {
  assert.deepEqual(W.totals([set('1', 'жим', T), set('2', 'жим', T, { weight: 62.5, reps: 3 })]), { count: 2, volume: 688 });
  assert.deepEqual([0, 425e3, HOUR + 129e3, -5].map(W.clock), ['00:00', '07:05', '1:02:09', '00:00']);
  assert.deepEqual([10e3, 57 * 60e3, HOUR, 72 * 60e3].map(W.duration), ['меньше минуты', '57 мин', '1 ч', '1 ч 12 мин']);
});
test('тренировки попадают в резервную копию, мусор отсеивается', () => {
  const d = { ...live([set('1', 'жим', T)]) };
  assert.deepEqual(normalizeData(JSON.parse(JSON.stringify(d)), ids), d);
  const bad = { ...d, workouts: [...d.workouts, { id: 'x', start: 'вчера' }, { id: 'y', start: T, end: T - 1 }, null], sets: [set('1', 'жим', T, { workoutId: 'x' })] };
  const clean = normalizeData(bad, ids);
  assert.deepEqual(clean.workouts, d.workouts);
  assert.equal('workoutId' in clean.sets[0], false);
  assert.equal(skippedCount(bad, clean).workouts, 3);
});
test('записи из прежней версии открываются', () => {
  const { workouts, ...old } = emptyData();
  assert.deepEqual(normalizeData(old, ids).workouts, []);
});
test('программа: свои упражнения по порядку, остальные группы отдельно', () => {
  const base = { ...live([]), workouts: [] };
  base.exercises = [...base.exercises, ex('отжимания', 'chest')];
  const d = W.startWorkout(base, { id: 'w', start: T, muscles: [], title: 'Верх', exercises: ['тяга', 'жим'] });
  d.sets = [set('1', 'жим', T)];
  const w = d.workouts[0];
  assert.deepEqual(W.programSection(d, w).map((x) => [x.exercise.id, x.sets.length]), [['тяга', 0], ['жим', 1]]);
  assert.deepEqual(W.workoutSections(d, w), []);
  const more = W.toggleMuscle(d, 'w', 'chest');
  assert.deepEqual(W.workoutSections(more, more.workouts[0]).map((x) => x.exercises.map((e) => e.exercise.id)), [['отжимания']]);
  assert.deepEqual(W.toggleMuscle(more, 'w', 'chest').workouts[0].muscles, []);
  const outside = { ...d, sets: [...d.sets, set('2', 'отжимания', T)] };
  assert.equal(W.toggleMuscle(outside, 'w', 'chest'), outside);
  const done = W.finishWorkout(d, 'w', T + HOUR);
  assert.deepEqual([done.workouts[0].title, done.workouts[0].muscles], ['Верх', ['chest']]);
  assert.deepEqual(normalizeData(JSON.parse(JSON.stringify(done)), ids), done);
});
test('удаление подхода: пустая завершённая тренировка исчезает, отмена всё возвращает', () => {
  const d = W.finishWorkout(live([set('1', 'жим', T), set('2', 'тяга', T + 1)]), 'w', T + HOUR);
  const one = W.removeSet(d, '1');
  assert.deepEqual(one.data.workouts[0].muscles, ['back']);
  const two = W.removeSet(one.data, '2');
  assert.deepEqual([two.data.workouts, two.data.sets], [[], []]);
  assert.deepEqual(one.undo(two.undo(two.data)).workouts, d.workouts);
  const going = live([set('1', 'жим', T)]);
  assert.deepEqual(W.removeSet(going, '1').data.workouts, going.workouts);
});
