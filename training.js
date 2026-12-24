// Помощь в зале: недельная нагрузка, застой, разминка и блины, замеры тела.
import { dateKey, oneRepMax, parseKey, weekday } from './logic.js';
import { dayTrends, daysBetween } from './progress.js';

// ---------- Подходы на мышцу за неделю ----------

/** Подход легче этой доли от самого тяжёлого за день считаем разминкой. */
const WARMUP_SHARE = 0.6;

const shift = (key, days) => {
  const d = parseKey(key);
  return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
};

/** Рабочие подходы по группам мышц: { мышца: { now, before } } за эту и прошлую неделю, с понедельника. */
export function weeklySets(data, today) {
  const monday = shift(today, -weekday(today)), previous = shift(monday, -7);
  const muscle = new Map(data.exercises.map((e) => [e.id, e.muscle]));
  const recent = data.sets.filter((s) => s.date >= previous && s.date <= today);
  const heaviest = new Map();
  const key = (s) => `${s.exerciseId}/${s.date}`;
  for (const s of recent) heaviest.set(key(s), Math.max(s.weight, heaviest.get(key(s)) ?? 0));
  const result = {};
  for (const s of recent) {
    if (s.weight < heaviest.get(key(s)) * WARMUP_SHARE) continue;
    const row = result[muscle.get(s.exerciseId)] ??= { now: 0, before: 0 };
    row[s.date >= monday ? 'now' : 'before'] += 1;
  }
  return result;
}

// ---------- Максимум на раз и застой ----------

/** Примерный максимум на раз сейчас: лучший за последние три тренировки. null для упражнения без веса. */
export function currentMax(sets) {
  const recent = dayTrends(sets).slice(-3).flatMap((d) => d.sets).filter((s) => s.weight > 0);
  return recent.length ? Math.round(Math.max(...recent.map((s) => oneRepMax(s.weight, s.reps))) * 2) / 2 : null;
}

/** НАСТРОЙ ПОД СЕБЯ: застой — это столько тренировок и дней подряд без нового лучшего подхода. */
const STALL_WORKOUTS = 4;
const STALL_DAYS = 21;
/** Ниже этой доли от лучшего результата вес уже сброшен, и это не застой. */
const STALL_LEVEL = 0.92;

/**
 * Застой: { weeks, weight, reps, kind, other } или null.
 * weight и reps — облегчённый подход, other — подход в другом диапазоне повторов.
 */
export function stall(sets, today) {
  const days = dayTrends(sets.filter((s) => s.date < today));
  if (!days.length || daysBetween(days.at(-1).date, today) >= STALL_DAYS) return null;
  const power = (s) => oneRepMax(s.weight, s.reps) || s.reps;
  const weighted = days.some((d) => d.top.weight > 0);
  const value = (d) => (weighted ? oneRepMax(d.top.weight, d.top.reps) : power(d.top));
  let best = 0;
  days.forEach((d, i) => { if (value(d) > value(days[best]) + 1e-9) best = i; });
  let from = days.length;
  while (from > best + 1 && value(days[from - 1]) >= value(days[best]) * STALL_LEVEL) from -= 1;
  const run = days.slice(from);
  if (run.length < STALL_WORKOUTS) return null;
  const length = daysBetween(run[0].date, today);
  if (length < STALL_DAYS) return null;

  const { weight, reps } = days.at(-1).top;
  const weeks = Math.floor(length / 7);
  if (!weight) return { weeks, weight, reps: Math.max(1, Math.round(reps * 0.8)), other: null };
  const otherReps = reps >= 8 ? 5 : 10;
  return {
    weeks, reps, weight: lighter(weight, 0.9),
    other: { weight: lighter(oneRepMax(weight, reps) / (1 + otherReps / 30), 0.95), reps: otherReps },
  };
}

const stepFor = (weight) => (weight < 20 ? 1 : 2.5);
function lighter(weight, share) {
  const step = stepFor(weight);
  return Math.max(step, Math.round((weight * share) / step) * step);
}

// ---------- Разминка и блины ----------

export const BARS = [20, 15, 10, 0];
const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];

/** Гриф, если его ещё не выбирали: по названию упражнения. 0 — гантели или тренажёр. */
export const guessBar = (name) => (/штанг|присед|станов|румынск|армейск|французск|узким хватом/i.test(name) ? 20 : 0);

/** Блины на одну сторону. rest — сколько килограммов на сторону набрать не получилось. */
export function plates(weight, bar) {
  let left = Math.round(((weight - bar) / 2) * 1000) / 1000;
  const side = [];
  for (const p of PLATES) while (left >= p) { side.push(p); left = Math.round((left - p) * 1000) / 1000; }
  return { side, rest: left };
}

/** Разминочные подходы перед рабочим весом: от лёгких к тяжёлым. */
export function warmup(weight, bar) {
  if (!(weight > bar)) return [];
  const step = bar ? 2.5 : stepFor(weight);
  const sets = bar ? [{ weight: bar, reps: 10 }] : [];
  for (const [share, reps] of [[0.5, 8], [0.7, 5], [0.85, 2]]) {
    const w = Math.round((weight * share) / step) * step;
    if (w > (sets.at(-1)?.weight ?? 0) && w < weight) sets.push({ weight: w, reps });
  }
  return sets;
}

// ---------- Вес тела и замеры ----------

export const MEASURES = [
  { id: 'weight', name: 'Вес', unit: 'кг', min: 20, max: 400 },
  { id: 'chest', name: 'Грудь', unit: 'см', min: 10, max: 300 },
  { id: 'waist', name: 'Талия', unit: 'см', min: 10, max: 300 },
  { id: 'hips', name: 'Бёдра', unit: 'см', min: 10, max: 300 },
  { id: 'arm', name: 'Рука', unit: 'см', min: 10, max: 300 },
  { id: 'leg', name: 'Нога', unit: 'см', min: 10, max: 300 },
];
export const validMeasure = ({ min, max }, n) => Number.isFinite(n) && n >= min && n <= max;

/** Записывает замеры за день вместо прежних. Без единого числа день удаляется. */
export function saveMeasures(body, date, values) {
  const rest = body.filter((b) => b.date !== date);
  const entry = { date, ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null)) };
  return Object.keys(entry).length > 1 ? [...rest, entry].sort((a, b) => (a.date < b.date ? -1 : 1)) : rest;
}

/** Замеры из файла: только известные поля с разумными числами, по одной записи на день. */
export function cleanBody(raw, isDate) {
  let body = [];
  for (const b of Array.isArray(raw) ? raw : []) {
    if (!b || !isDate(b.date)) continue;
    body = saveMeasures(body, b.date, Object.fromEntries(MEASURES.filter((m) => validMeasure(m, b[m.id])).map((m) => [m.id, b[m.id]])));
  }
  return body;
}

export const measurePoints = (body, id) =>
  body.filter((b) => b[id] !== undefined).map((b) => ({ date: b.date, value: b[id] }));
