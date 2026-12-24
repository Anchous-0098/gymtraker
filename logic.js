// Чистая логика без интерфейса: расчёты по подходам и календарю.
import { cleanBody } from './training.js';

export const EFFORTS = [
  { id: 'easy', label: 'Легко' },
  { id: 'medium', label: 'Средне' },
  { id: 'hard', label: 'Тяжело' },
  { id: 'failure', label: 'До отказа' },
];

const pad = (n) => String(n).padStart(2, '0');
export const dateKey = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseKey = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
/** 0 = понедельник … 6 = воскресенье */
export const weekday = (key) => (parseKey(key).getDay() + 6) % 7;

/** rest — цель отдыха в секундах (0 = без цели), backupAt и laterAt — когда сохранили копию и когда отложили напоминание. */
export const defaultSettings = () => ({ rest: 90, backupAt: null, laterAt: null });
export const emptyData = () =>
  ({ version: 1, exercises: [], sets: [], marks: {}, plan: [], workouts: [], programs: [], body: [], settings: defaultSettings() });

/** Примерный максимум на один раз (формула Эпли): сравнивает 80×8 и 90×3. */
export const oneRepMax = (weight, reps) => (reps <= 1 ? weight : weight * (1 + reps / 30));

const round = (n, step) => Math.round(n / step) * step;
const average = (list) => list.reduce((a, b) => a + b, 0) / list.length;

/** true, если подход a лучше b. Без веса побеждает число повторов. */
export function isBetter(a, b) {
  if (!b) return true;
  const diff = oneRepMax(a.weight, a.reps) - oneRepMax(b.weight, b.reps);
  return Math.abs(diff) > 1e-9 ? diff > 0 : a.reps > b.reps;
}

/**
 * Комфортный рабочий вес.
 *
 * НАСТРОЙ ПОД СЕБЯ: сейчас это среднее по подходам «легко» и «средне»
 * за последние 3 тренировки, где такие подходы были.
 * Больше дней = стабильнее число, меньше дней = быстрее реагирует на прогресс.
 */
export function comfortable(sets) {
  const DAYS = 3;
  const calm = sets.filter((s) => s.effort === 'easy' || s.effort === 'medium');
  const days = [...new Set(calm.map((s) => s.date))].sort().slice(-DAYS);
  const recent = calm.filter((s) => days.includes(s.date));
  if (!recent.length) return null;
  return {
    weight: round(average(recent.map((s) => s.weight)), 0.5),
    reps: Math.round(average(recent.map((s) => s.reps))),
  };
}

/** Рекорд, максимальный и комфортный вес упражнения. */
export function exerciseStats(exercise, allSets) {
  const sets = allSets.filter((s) => s.exerciseId === exercise.id);
  const known = exercise.record ? [exercise.record, ...sets] : sets;
  let record = null;
  for (const s of known) if (isBetter(s, record)) record = { weight: s.weight, reps: s.reps };
  const maxWeight = known.length ? Math.max(...known.map((s) => s.weight)) : null;

  let comfort = comfortable(sets);
  let estimated = false;
  if (!comfort && exercise.comfort) comfort = { weight: exercise.comfort, reps: null };
  if (!comfort && record && record.weight > 0) {
    comfort = { weight: round(oneRepMax(record.weight, record.reps) * 0.7, 0.5), reps: null };
    estimated = true;
  }
  return { record, maxWeight, comfort, estimated };
}

/** Подходы, сгруппированные по дням, новые дни сверху. */
export function byDay(sets) {
  const map = new Map();
  for (const s of [...sets].sort((a, b) => a.ts - b.ts)) {
    if (!map.has(s.date)) map.set(s.date, []);
    map.get(s.date).push(s);
  }
  return [...map].sort((a, b) => (a[0] < b[0] ? 1 : -1));
}

/** План хранится с датой начала, чтобы новый план не менял прошлые дни. */
export function planFor(plan, key) {
  let days = [];
  for (const p of plan) if (p.from <= key) days = p.days;
  return days;
}

export function togglePlanDay(plan, day, today) {
  const current = planFor(plan, today);
  const days = current.includes(day) ? current.filter((d) => d !== day) : [...current, day].sort();
  return [...plan.filter((p) => p.from < today), { from: today, days }];
}

/** Удаляет упражнение с подходами. Дни, где было только оно, остаются тренировками. */
export function removeExercise(data, id) {
  const sets = data.sets.filter((s) => s.exerciseId !== id);
  const kept = new Set(sets.map((s) => s.date));
  const marks = { ...data.marks };
  for (const s of data.sets) if (!kept.has(s.date)) marks[s.date] = 'done';
  return { ...data, exercises: data.exercises.filter((e) => e.id !== id), sets, marks };
}

/** 'done' | 'missed' | 'planned' | '' */
export function dayStatus(data, key, today) {
  if (data.sets.some((s) => s.date === key)) return 'done';
  const mark = data.marks[key];
  if (mark === 'done' || mark === 'missed') return mark;
  if (mark === 'rest') return '';
  if (!planFor(data.plan, key).includes(weekday(key))) return '';
  return key < today ? 'missed' : 'planned';
}

/** Ячейки месяца с понедельника; null = пустая ячейка до первого числа. */
export function monthCells(year, month) {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const count = new Date(year, month + 1, 0).getDate();
  return [
    ...Array(lead).fill(null),
    ...Array.from({ length: count }, (_, i) => dateKey(new Date(year, month, i + 1))),
  ];
}

/** «62,5» → 62.5; неверный ввод → null */
export function parseNumber(value) {
  const text = String(value ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

/** Кнопки «−» и «+». Округление убирает хвосты вида 0,10000000000000009. */
export const stepValue = (text, step, min) =>
  Math.max(min, Number(((parseNumber(text) ?? 0) + step).toFixed(6)));

export const validWeight = (n) => Number.isFinite(n) && n >= 0 && n <= 1000;
export const validRest = (n) => Number.isInteger(n) && n >= 0 && n <= 900;
export const validReps = (n) => Number.isInteger(n) && n >= 1 && n <= 1000;

/** Проверяет файл резервной копии. Бросает ошибку, если он не подходит. */
export function normalizeData(raw, muscleIds) {
  if (!raw || !Array.isArray(raw.exercises) || !Array.isArray(raw.sets)) {
    throw new Error('Это не резервная копия приложения');
  }
  const isDate = (k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
  const exercises = raw.exercises
    .filter((e) => e && e.id && typeof e.name === 'string' && muscleIds.includes(e.muscle))
    .map((e) => ({
      id: String(e.id),
      name: e.name.slice(0, 60),
      muscle: e.muscle,
      record: e.record && validWeight(e.record.weight) && validReps(e.record.reps)
        ? { weight: e.record.weight, reps: e.record.reps } : null,
      comfort: validWeight(e.comfort) && e.comfort > 0 ? e.comfort : null,
      ...(typeof e.note === 'string' && e.note && { note: e.note.slice(0, 300) }),
      ...(validWeight(e.bar) && { bar: e.bar }),
    }));
  const ids = new Set(exercises.map((e) => e.id));
  const isTime = (n) => Number.isFinite(n) && n > 0 && n < 4e12;
  const knownIds = (list) => [...new Set((Array.isArray(list) ? list : []).map(String))].filter((id) => ids.has(id));
  const workouts = (Array.isArray(raw.workouts) ? raw.workouts : [])
    .filter((w) => w && w.id && isTime(w.start) && (!w.end || (isTime(w.end) && w.end >= w.start)))
    .map((w) => ({
      id: String(w.id), start: w.start, end: w.end || null,
      muscles: (Array.isArray(w.muscles) ? w.muscles : []).filter((m) => muscleIds.includes(m)),
      ...(typeof w.title === 'string' && w.title && { title: w.title.slice(0, 60) }),
      ...(Array.isArray(w.exercises) && { exercises: knownIds(w.exercises) }),
    }))
    .sort((a, b) => a.start - b.start);
  const workoutIds = new Set(workouts.map((w) => w.id));
  const sets = raw.sets
    .filter((s) => s && ids.has(String(s.exerciseId)) && isDate(s.date)
      && validWeight(s.weight) && validReps(s.reps) && EFFORTS.some((e) => e.id === s.effort))
    .map((s) => ({
      id: String(s.id), exerciseId: String(s.exerciseId), date: s.date,
      weight: s.weight, reps: s.reps, effort: s.effort, ts: Number(s.ts) || 0,
      ...(workoutIds.has(String(s.workoutId)) && { workoutId: String(s.workoutId) }),
    }));
  const marks = Object.fromEntries(Object.entries(raw.marks ?? {})
    .filter(([k, v]) => isDate(k) && ['done', 'missed', 'rest'].includes(v)));
  const plan = (Array.isArray(raw.plan) ? raw.plan : [])
    .filter((p) => p && isDate(p.from) && Array.isArray(p.days))
    .map((p) => ({ from: p.from, days: p.days.filter((d) => Number.isInteger(d) && d >= 0 && d < 7) }))
    .sort((a, b) => (a.from < b.from ? -1 : 1));
  const programs = (Array.isArray(raw.programs) ? raw.programs : [])
    .filter((p) => p && p.id && typeof p.name === 'string' && p.name)
    .map((p) => ({ id: String(p.id), name: p.name.slice(0, 60), exercises: knownIds(p.exercises) }));
  const settings = defaultSettings();
  if (validRest(raw.settings?.rest)) settings.rest = raw.settings.rest;
  for (const k of ['backupAt', 'laterAt']) if (isTime(raw.settings?.[k])) settings[k] = raw.settings[k];
  return { version: 1, exercises, sets, marks, plan, workouts, programs, body: cleanBody(raw.body, isDate), settings };
}

/** Сколько записей из файла не прошло проверку normalizeData. */
export const skippedCount = (raw, clean) => ({
  exercises: raw.exercises.length - clean.exercises.length,
  sets: raw.sets.length - clean.sets.length,
  marks: Object.keys(raw.marks ?? {}).length - Object.keys(clean.marks).length,
  plan: (Array.isArray(raw.plan) ? raw.plan.length : 0) - clean.plan.length,
  workouts: (Array.isArray(raw.workouts) ? raw.workouts.length : 0) - clean.workouts.length,
  programs: (Array.isArray(raw.programs) ? raw.programs.length : 0) - clean.programs.length,
  body: (Array.isArray(raw.body) ? raw.body.length : 0) - clean.body.length,
});
