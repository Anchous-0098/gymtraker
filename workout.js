// Тренировка: начало и конец, разделы по группам мышц, итоги и время.
import { dateKey } from './logic.js';

/** Столько времени без подходов — и тренировка считается забытой. */
export const FORGOTTEN_MS = 4 * 60 * 60 * 1000;

export const activeWorkout = (data) => data.workouts.find((w) => !w.end);
export const setsOfWorkout = (data, id) =>
  data.sets.filter((s) => s.workoutId === id).sort((a, b) => a.ts - b.ts);

/** Тренировка целиком относится ко дню начала, даже если закончилась после полуночи. */
export const workoutDay = (workout) => dateKey(new Date(workout.start));

const musclesOf = (data, sets) => {
  const muscle = new Map(data.exercises.map((e) => [e.id, e.muscle]));
  return [...new Set(sets.map((s) => muscle.get(s.exerciseId)))];
};
const trained = (data, id) => musclesOf(data, setsOfWorkout(data, id));
/** Группы, где есть подходы вне программы. Без программы это все группы с подходами. */
const trainedOutside = (data, workout) =>
  musclesOf(data, setsOfWorkout(data, workout.id).filter((s) => !workout.exercises?.includes(s.exerciseId)));

/**
 * Одновременно идёт только одна тренировка: вторая не начнётся.
 * По программе тренировка получает её название и упражнения: если программу потом изменить, история останется прежней.
 */
export function startWorkout(data, { id, start, muscles, title, exercises }) {
  if (activeWorkout(data)) return data;
  return { ...data, workouts: [...data.workouts, { id, start, end: null, muscles, ...(exercises && { title, exercises }) }] };
}

/** Завершает тренировку. Без подходов сохранять нечего, такая запись удаляется. */
export function finishWorkout(data, id, end) {
  const last = setsOfWorkout(data, id).at(-1);
  if (!last) return { ...data, workouts: data.workouts.filter((w) => w.id !== id) };
  return {
    ...data,
    workouts: data.workouts.map((w) => (w.id === id
      ? { ...w, end: Math.max(end, last.ts, w.start), muscles: trained(data, id) } : w)),
  };
}

/** Закрывает забытую тренировку временем последнего подхода. Если закрывать нечего, вернёт те же данные. */
export function closeForgotten(data, now) {
  const workout = activeWorkout(data);
  if (!workout) return data;
  const last = setsOfWorkout(data, workout.id).at(-1)?.ts ?? workout.start;
  return now - last < FORGOTTEN_MS ? data : finishWorkout(data, workout.id, last);
}

/**
 * Удаляет подход. Завершённая тренировка без подходов исчезает, как и при завершении.
 * undo(data) возвращает подход и тренировку.
 */
export function removeSet(data, id) {
  const removed = data.sets.find((s) => s.id === id);
  if (!removed) return { data, undo: (d) => d };
  const workout = data.workouts.find((w) => w.id === removed.workoutId && w.end);
  let next = { ...data, sets: data.sets.filter((s) => s !== removed) };
  if (workout) {
    const muscles = trained(next, workout.id);
    next = { ...next, workouts: next.workouts.flatMap((w) => (w !== workout ? [w] : muscles.length ? [{ ...w, muscles }] : [])) };
  }
  const undo = (d) => ({
    ...d, sets: [...d.sets, removed],
    ...(workout && { workouts: [...d.workouts.filter((w) => w.id !== workout.id), workout] }),
  });
  return { data: next, undo };
}

export const deleteWorkout = (data, id) => ({
  ...data,
  workouts: data.workouts.filter((w) => w.id !== id),
  sets: data.sets.filter((s) => s.workoutId !== id),
});

/** Добавляет или убирает группу мышц. Группу с подходами убрать нельзя: вернёт те же данные. */
export function toggleMuscle(data, id, muscle) {
  const workout = data.workouts.find((w) => w.id === id);
  if (trainedOutside(data, workout).includes(muscle)) return data;
  const muscles = workout.muscles.includes(muscle)
    ? workout.muscles.filter((m) => m !== muscle) : [...workout.muscles, muscle];
  return { ...data, workouts: data.workouts.map((w) => (w === workout ? { ...w, muscles } : w)) };
}

/** Упражнения программы по порядку, с подходами этой тренировки. */
export function programSection(data, workout) {
  const sets = setsOfWorkout(data, workout.id);
  return (workout.exercises ?? []).map((id) => data.exercises.find((e) => e.id === id)).filter(Boolean)
    .map((exercise) => ({ exercise, sets: sets.filter((s) => s.exerciseId === exercise.id) }));
}

/** Разделы экрана: выбранные группы и те, где уже есть подходы. Упражнения программы здесь не повторяются. */
export function workoutSections(data, workout) {
  const sets = setsOfWorkout(data, workout.id);
  return [...new Set([...workout.muscles, ...trainedOutside(data, workout)])].map((muscle) => ({
    muscle,
    exercises: data.exercises.filter((e) => e.muscle === muscle && !workout.exercises?.includes(e.id))
      .map((exercise) => ({ exercise, sets: sets.filter((s) => s.exerciseId === exercise.id) })),
  }));
}

export const totals = (sets) => ({
  count: sets.length,
  volume: Math.round(sets.reduce((sum, s) => sum + s.weight * s.reps, 0)),
});

const pad = (n) => String(n).padStart(2, '0');

/** Часы на экране: 07:05, после часа 1:02:09. */
export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

/** Итоговое время: «57 мин», «1 ч 12 мин». */
export function duration(ms) {
  const total = Math.round(ms / 60000);
  if (total < 1) return 'меньше минуты';
  const h = Math.floor(total / 60), m = total % 60;
  return [h && `${h} ч`, m && `${m} мин`].filter(Boolean).join(' ');
}
