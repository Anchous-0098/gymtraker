// Прогресс: точки и рисунок графика, совет по весу, напоминание о резервной копии.
import { byDay, isBetter, oneRepMax, parseKey } from './logic.js';

const DAY = 24 * 60 * 60 * 1000;
export const daysBetween = (a, b) => Math.round((parseKey(b) - parseKey(a)) / DAY);

// ---------- Совет по весу ----------

/** Перерыв, после которого лучше начать полегче. */
const LONG_BREAK_DAYS = 28;

/** Рабочие подходы дня: вес, с которым сделано больше всего подходов. При равенстве берём больший. */
function workingSets(sets) {
  const groups = Map.groupBy ? Map.groupBy(sets, (s) => s.weight) : sets.reduce(
    (m, s) => m.set(s.weight, [...(m.get(s.weight) ?? []), s]), new Map());
  return [...groups.values()].sort((a, b) => b.length - a.length || b[0].weight - a[0].weight)[0];
}

const calm = (sets) => sets.every((s) => s.effort === 'easy' || s.effort === 'medium');
const failed = (sets) => sets.some((s) => s.effort === 'failure');

/**
 * Что поставить сегодня, если судить по отметкам прошлых тренировок. null, если записей ещё нет.
 *
 * НАСТРОЙ ПОД СЕБЯ:
 * - все рабочие подходы лёгкие: прибавляем сразу;
 * - без тяжёлых две тренировки подряд с тем же весом: прибавляем;
 * - до отказа две тренировки подряд: убираем около 10 %;
 * - иначе повторяем прошлый вес.
 * Прибавка 2,5 кг, а для весов до 20 кг 1 кг. Без веса прибавляется одно повторение.
 */
export function suggest(sets, today) {
  const days = byDay(sets.filter((s) => s.date < today));
  if (!days.length) return null;
  const [date, lastSets] = days[0];
  const last = workingSets(lastSets);
  const prev = days[1] && workingSets(days[1][1]);
  const { weight, reps } = last[0];
  const sameAsBefore = prev && (weight > 0 ? prev[0].weight === weight : prev[0].weight === 0 && prev[0].reps >= reps);
  const step = weight < 20 ? 1 : 2.5;

  const more = (reason) => ({ kind: 'up', reason, ...(weight > 0
    ? { weight: Math.min(1000, weight + step), reps } : { weight, reps: Math.min(1000, reps + 1) }) });
  const less = (reason) => ({ kind: 'down', reason, ...(weight > 0
    ? { weight: Math.max(step, Math.min(weight - step, Math.round((weight * 0.9) / step) * step)), reps }
    : { weight, reps: Math.max(1, Math.round(reps * 0.8)) }) });
  const same = (reason) => ({ kind: 'same', reason, weight, reps });

  if (daysBetween(date, today) >= LONG_BREAK_DAYS) return less('Был долгий перерыв, начни полегче.');
  if (last.every((s) => s.effort === 'easy')) return more('В прошлый раз было легко.');
  if (calm(last)) {
    return sameAsBefore && calm(prev) ? more('Две тренировки подряд без тяжёлых подходов.')
      : same('Если снова пройдёт без тяжёлых подходов, в следующий раз прибавим.');
  }
  if (failed(last) && sameAsBefore && failed(prev)) return less('Две тренировки подряд до отказа, сбавь немного.');
  return same('В прошлый раз было тяжело, закрепи этот вес.');
}

// ---------- График ----------

/** Одна точка на день тренировки. metric: 'weight', 'max' (примерный максимум на раз) или 'reps'. */
export function progressPoints(sets, metric) {
  const value = { weight: (s) => s.weight, reps: (s) => s.reps, max: (s) => oneRepMax(s.weight, s.reps) }[metric];
  return byDay(sets).reverse().map(([date, list]) => ({
    date, value: Math.round(Math.max(...list.map(value)) * 10) / 10,
  }));
}

/** Точки за последние days дней; days = 0 значит за всё время. */
export const lastDays = (points, days, today) =>
  (days ? points.filter((p) => daysBetween(p.date, today) < days) : points);
export const spanDays = (points) => (points.length ? daysBetween(points[0].date, points.at(-1).date) : 0);

/** Ровные подписи шкалы: не больше пяти. */
export function scale(values, whole) {
  const min = Math.min(...values), max = Math.max(...values);
  const step = (whole ? [1, 2, 5, 10, 20, 50, 100, 250] : [1, 2.5, 5, 10, 25, 50, 100, 250, 500])
    .find((s) => Math.ceil(max / s) - Math.floor(min / s) <= 4) ?? 500;
  let from = Math.floor(min / step), to = Math.ceil(max / step);
  if (from === to) { from = Math.max(0, from - 1); to += 1; }
  return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * step);
}

export const CHART = { width: 340, height: 170, left: 36, right: 12, top: 10, bottom: 24 };

/** Точки в координатах рисунка: по горизонтали время, поэтому перерывы видны. */
export function chartLayout(points, whole) {
  const { width, height, left, right, top, bottom } = CHART;
  const ticks = scale(points.map((p) => p.value), whole);
  const span = spanDays(points) || 1;
  const x = (date) => left + (daysBetween(points[0].date, date) / span) * (width - left - right);
  const y = (v) => top + ((ticks.at(-1) - v) / (ticks.at(-1) - ticks[0])) * (height - top - bottom);
  return {
    ticks: ticks.map((value) => ({ value, y: y(value) })),
    dots: points.map((p) => ({ ...p, x: x(p.date), y: y(p.value) })),
  };
}

export const nearestDot = (dots, x) =>
  dots.reduce((best, d) => (Math.abs(d.x - x) < Math.abs(best.x - x) ? d : best));

// ---------- Таблица «вес и повторы» ----------

/**
 * Сравнивает лучшие подходы двух тренировок. Когда вес вырос, а повторов стало меньше (или наоборот),
 * сила считается по формуле, а она неточна: разницу до 3 % не считаем ни ростом, ни спадом.
 */
function compare(now, before) {
  if (now.weight === before.weight && now.reps === before.reps) return 'same';
  if (now.weight >= before.weight && now.reps >= before.reps) return 'up';
  if (now.weight <= before.weight && now.reps <= before.reps) return 'down';
  const a = oneRepMax(now.weight, now.reps), b = oneRepMax(before.weight, before.reps);
  if (Math.abs(a - b) <= b * 0.03) return 'same';
  return a > b ? 'up' : 'down';
}

const best = (sets) => sets.reduce((a, s) => (isBetter(s, a) ? s : a));

/** Дни тренировок от старых к новым: лучший подход и сравнение с прошлой тренировкой. */
export function dayTrends(sets) {
  let before = null;
  return byDay(sets).reverse().map(([date, list]) => {
    const top = best(list);
    const trend = before ? compare(top, before) : 'first';
    const day = { date, sets: list, top, before, trend };
    before = top;
    return day;
  });
}

/**
 * Строки — вес, тяжёлые сверху; столбцы — повторы. Пустых строк и столбцов нет.
 * Рост и спад отмечены только у лучшего подхода дня, иначе разминка всегда выглядела бы спадом.
 * days ограничивает период, 0 — всё время. Сравнение при этом учитывает и тренировку до начала периода.
 */
export function repTable(sets, days, today) {
  const trends = lastDays(dayTrends(sets), days, today);
  const cells = new Map();
  const key = (weight, reps) => `${weight}/${reps}`;
  for (const { date, sets: list, top, before, trend } of trends) {
    for (const s of list) {
      const k = key(s.weight, s.reps);
      const cell = cells.get(k) ?? { weight: s.weight, reps: s.reps, count: 0, best: null };
      cells.set(k, Object.assign(cell, { count: cell.count + 1, date }));
    }
    cells.get(key(top.weight, top.reps)).best = { date, trend, before };
  }
  const unique = (field) => [...new Set([...cells.values()].map((c) => c[field]))].sort((a, b) => a - b);
  return {
    weights: unique('weight').reverse(), reps: unique('reps'),
    cell: (weight, reps) => cells.get(key(weight, reps)) ?? null,
    latest: trends.at(-1) ?? null,
  };
}

// ---------- Резервная копия ----------

const BACKUP_DAYS = 14;
const LATER_DAYS = 3;
const FIRST_BACKUP_AFTER = 3; // дней тренировок

/** Пора ли напомнить о копии: есть несохранённые подходы, и прошло достаточно времени. */
export function backupDue({ sets, settings: { backupAt, laterAt } }, now) {
  if (laterAt && now - laterAt < LATER_DAYS * DAY) return false;
  if (!backupAt) return new Set(sets.map((s) => s.date)).size >= FIRST_BACKUP_AFTER;
  return now - backupAt >= BACKUP_DAYS * DAY && sets.some((s) => s.ts > backupAt);
}
