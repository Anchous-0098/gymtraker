import {
  EFFORTS, byDay, dateKey, dayStatus, exerciseStats, isBetter, monthCells, normalizeData, parseKey,
  parseNumber, planFor, removeExercise, skippedCount, stepValue, togglePlanDay, validReps, validRest, validWeight,
} from './logic.js';
import { MUSCLES, bodyHtml } from './body.js';
import { isApp, onBackButton, openStorage, shareFile } from './platform.js';
import {
  CHART, backupDue, chartLayout, dayTrends, lastDays, nearestDot, progressPoints, repTable, spanDays, suggest,
} from './progress.js';
import {
  BARS, MEASURES, currentMax, guessBar, measurePoints, plates, saveMeasures, stall, validMeasure, warmup, weeklySets,
} from './training.js';
import { createStore } from './store.js';
import {
  activeWorkout, clock, closeForgotten, deleteWorkout, duration, finishWorkout, programSection, removeSet, setsOfWorkout,
  startWorkout, toggleMuscle, totals, workoutDay, workoutSections,
} from './workout.js';

const KEY = 'gym-tracker-v1';
const muscleIds = MUSCLES.map((m) => m.id);
const main = document.querySelector('main');
const sheet = document.querySelector('#sheet');
const toastBox = document.querySelector('#toast');

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n) => String(n).replace('.', ',');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const plural = (n, one, few, many) => {
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return `${n} ${one}`;
  return a >= 2 && a <= 4 && (b < 12 || b > 14) ? `${n} ${few}` : `${n} ${many}`;
};
const niceDate = (key) =>
  parseKey(key).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' });
// Неразрывные пробелы: «75 кг × 6» не должно делиться между строками.
const setText = (s) => (s.weight > 0 ? `${num(s.weight)}\u00a0кг\u00a0×\u00a0${s.reps}` : `${s.reps}\u00a0повт.`);

const SAVE_ERROR = 'Не сохранилось: память телефона переполнена или недоступна';
const store = createStore(await openStorage(KEY, () => toast(SAVE_ERROR)), KEY, muscleIds);
let data = store.data;
const now = new Date();
const ui = {
  tab: 'workout', muscle: null, exerciseId: null,
  pick: [], liveId: null, // группы для новой тренировки и раскрытое упражнение
  draft: { weight: '', reps: '', effort: 'medium' },
  edit: null, afterEdit: null, // исправляемый подход и шторка, куда вернуться
  program: null, // программа, открытая в шторке
  metric: 'weight', range: 0, measure: 'weight',
  view: 'list', tableId: null, cell: null, center: false, // вид группы мышц, упражнение и ячейка в таблице
  year: now.getFullYear(), month: now.getMonth(), today: dateKey(),
};

/** Меняет записи и сохраняет их. При неудаче предупреждает, а записи остаются прежними. */
function change(edit) {
  const saved = store.change(edit);
  data = store.data;
  if (!saved) toast(SAVE_ERROR);
  return saved;
}

let toastTimer;
function toast(text, undo) {
  clearTimeout(toastTimer);
  toastBox.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button">Вернуть</button>' : ''}`;
  toastBox.classList.add('show');
  if (undo) toastBox.querySelector('button').onclick = () => { toastBox.classList.remove('show'); undo(); };
  toastTimer = setTimeout(() => toastBox.classList.remove('show'), 4500);
}

const muscleName = (id) => MUSCLES.find((m) => m.id === id).name;
const time = (ts) => new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const findExercise = (id) => data.exercises.find((e) => e.id === id);
const setsOf = (id) => data.sets.filter((s) => s.exerciseId === id);

// ---------- Экраны ----------

function statsHtml(ex, full) {
  const { record, maxWeight, comfort, estimated } = exerciseStats(ex, data.sets);
  const comfortText = !comfort ? '—' : comfort.weight > 0 ? `${num(comfort.weight)} кг` : `${comfort.reps} повт.`;
  const max = full && currentMax(setsOf(ex.id));
  return `<dl class="stats${max ? ' four' : ''}">
    <div><dt>Рекорд</dt><dd>${record ? setText(record) : '—'}</dd></div>
    <div><dt>Макс. вес</dt><dd>${maxWeight ? `${num(maxWeight)} кг` : '—'}</dd></div>
    <div><dt>Комфортный</dt><dd>${estimated ? '≈ ' : ''}${comfortText}</dd></div>
    ${max ? `<div><dt>Максимум на раз</dt><dd>≈ ${num(max)} кг</dd></div>` : ''}
  </dl>`;
}

const chipsHtml = (act, selected) => `<div class="chips" role="group" aria-label="Группа мышц">${MUSCLES.map((m) =>
  `<button type="button" data-act="${act}" data-id="${m.id}" aria-pressed="${selected.includes(m.id)}">${m.name}</button>`).join('')}</div>`;

function trainScreen() {
  const muscle = MUSCLES.find((m) => m.id === ui.muscle);
  const list = data.exercises.filter((e) => e.muscle === ui.muscle);
  const selected = muscle ? [muscle.id] : [];
  return `<header><h1>Упражнения</h1></header>
    ${bodyHtml(selected)}
    ${chipsHtml('muscle', selected)}
    ${!muscle ? `<p class="hint">Нажми на мышцу, чтобы открыть её упражнения.</p>${weekHtml()}` : `
    <section>
      <div class="row"><h2>${muscle.name}</h2><button type="button" class="link" data-act="new-exercise" data-id="${muscle.id}">Добавить упражнение</button></div>
      ${list.length ? segments('view', [['list', 'Список'], ['table', 'Таблица']], ui.view) : ''}
      ${list.length && ui.view === 'table' ? tableHtml(list) : list.map((e) => `<button type="button" class="card" data-act="open" data-id="${esc(e.id)}">
        <strong>${esc(e.name)}</strong>${stallOf(e) ? `<span class="badge">Нет роста ${weeksText(stallOf(e).weeks)}</span>` : ''}${statsHtml(e)}</button>`).join('')
        || '<p class="hint">Здесь пока пусто. Добавь первое упражнение, и появятся рекорд и рабочие веса.</p>'}
    </section>`}`;
}

const stallOf = (ex) => stall(setsOf(ex.id), currentDay());
const weeksText = (n) => plural(n, 'неделю', 'недели', 'недель');

/** Подходы за неделю. Черта на полосе — 10 подходов, вся полоса — 20. */
function weekHtml() {
  if (!data.sets.length) return '';
  const week = weeklySets(data, ui.today);
  return `<section><h2>Подходы за неделю</h2>
    <div class="panel week-sets">${MUSCLES.map((m) => {
      const { now, before } = week[m.id] ?? { now: 0, before: 0 };
      return `<button type="button" data-act="muscle" data-id="${m.id}" aria-label="${m.name}: ${plural(now, 'подход', 'подхода', 'подходов')}, на прошлой неделе ${before}">
        <span>${m.name}</span><span class="load"><i style="width:${Math.min(100, now * 5)}%"></i></span><b>${now}</b><small>было ${before}</small></button>`;
    }).join('')}</div>
    <p class="hint">С понедельника, рядом прошлая неделя. Обычный ориентир для роста: 10–20 подходов на мышцу, черта отмечает 10. Лёгкая разминка не считается.</p></section>`;
}

const setRow = (s, i, removable) => `<li><button type="button" class="set" data-act="edit-set" data-id="${esc(s.id)}" aria-label="Исправить подход ${i + 1}: ${setText(s)}">
  <span class="n">${i + 1}</span><b>${setText(s)}</b>
  <span class="effort ${s.effort}">${EFFORTS.find((e) => e.id === s.effort).label}</span></button>
  ${removable ? `<button type="button" class="x" data-act="del-set" data-id="${esc(s.id)}" aria-label="Удалить подход ${i + 1}">×</button>` : ''}</li>`;

/** Вес, повторы и отметка. d — ui.draft для нового подхода или ui.edit для исправления. */
function setFields(d, prefix) {
  const stepper = (field, label, step, mode) => `<div class="field"><label for="${prefix}-${field}">${label}</label>
    <div class="stepper"><button type="button" data-act="step" data-field="${field}" data-step="${-step}" aria-label="${label}: меньше">−</button>
    <input id="${prefix}-${field}" data-draft="${field}" inputmode="${mode}" autocomplete="off" placeholder="0" value="${esc(d[field])}">
    <button type="button" data-act="step" data-field="${field}" data-step="${step}" aria-label="${label}: больше">+</button></div></div>`;
  return `<div class="two">${stepper('weight', 'Вес, кг', 2.5, 'decimal')}${stepper('reps', 'Повторы', 1, 'numeric')}</div>
      <fieldset><legend>Как было</legend><div class="efforts">${EFFORTS.map((e) =>
        `<label class="${e.id}"><input type="radio" name="effort" value="${e.id}" ${d.effort === e.id ? 'checked' : ''}><span>${e.label}</span></label>`).join('')}</div></fieldset>`;
}

/** Форма записи подхода: одна и та же в упражнении и в тренировке. */
const setForm = (ex, number) => `<form id="set-form" data-id="${esc(ex.id)}" novalidate>
      <div class="row"><h2>Подход ${number}</h2><span class="tools"><button type="button" class="link" data-act="warmup" data-id="${esc(ex.id)}">Разминка</button>
        <button type="button" class="link" data-act="note" data-id="${esc(ex.id)}">Заметка</button></span></div>
      ${ex.note ? `<p class="note">${esc(ex.note)}</p>` : ''}
      ${number === 1 ? adviceHtml(ex) : ''}
      ${setFields(ui.draft, 'f')}
      <button class="primary">Записать подход</button>
    </form>`;

/** День, к которому относятся новые подходы: у тренировки за полночь это день её начала. */
const currentDay = () => { const live = activeWorkout(data); return live ? workoutDay(live) : ui.today; };

/** Совет на сегодня. При застое вместо «повтори» предлагаем сбросить вес. */
function tipFor(ex) {
  const tip = suggest(setsOf(ex.id), currentDay());
  const stuck = stallOf(ex);
  return stuck && tip.kind !== 'up'
    ? { ...stuck, kind: 'down', reason: `Нет роста ${weeksText(stuck.weeks)}. Сбавь и разгонись заново.` } : tip;
}

const ADVICE = { up: 'Попробуй больше', same: 'Оставь как было', down: 'Возьми полегче' };
function adviceHtml(ex) {
  const tip = tipFor(ex);
  if (!tip) return '';
  return `<div class="advice"><p><strong>${ADVICE[tip.kind]}: ${setText(tip)}</strong>${tip.reason}</p>
    <button type="button" class="link" data-act="advice" data-id="${esc(ex.id)}">Подставить</button></div>`;
}

// ---------- График ----------

let chart = null; // точки графика на экране: нужны, чтобы показать ту, на которую нажали
const dayMonth = (key) => parseKey(key).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
const fullDate = (key) => parseKey(key).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).replace(' г.', '');
const segments = (act, options, selected) => `<div class="segments">${options.map(([id, label]) =>
  `<button type="button" data-act="${act}" data-id="${id}" aria-pressed="${id === selected}">${label}</button>`).join('')}</div>`;
const signed = (n) => (n > 0 ? '+' : '−') + num(Math.abs(n));

function progressHtml(ex) {
  chart = null;
  const sets = setsOf(ex.id);
  if (!sets.length) return '';
  const weighted = sets.some((s) => s.weight > 0);
  const metric = weighted ? ui.metric : 'reps';
  const unit = weighted ? 'кг' : 'повт.';
  const all = progressPoints(sets, metric);
  const wide = spanDays(all) >= 90; // за короткий срок выбирать период незачем
  const points = wide ? lastDays(all, ui.range, ui.today) : all;
  const controls = `${weighted ? segments('metric', [['weight', 'Вес'], ['max', 'Максимум на раз']], metric) : ''}
    ${wide ? segments('range', RANGES, ui.range) : ''}`;
  if (points.length < 2) {
    return `<section><h2>Прогресс</h2>${wide ? controls : ''}<p class="hint">${wide
      ? 'За этот период меньше двух тренировок.' : 'График появится после второй тренировки с этим упражнением.'}</p></section>`;
  }
  return `<section><h2>Прогресс</h2>
    ${controls}
    ${chartHtml(points, unit, !weighted, metric === 'max' ? ' Сколько ты примерно поднял бы на один раз. Растёт и от веса, и от повторов.' : '')}</section>`;
}

/** График с выбором точки. На экране бывает только один. */
function chartHtml(points, unit, whole, note = '') {
  const { ticks, dots } = chartLayout(points, whole);
  chart = { dots, unit };
  const diff = Math.round((points.at(-1).value - points[0].value) * 10) / 10;
  const since = `с ${fullDate(points[0].date)}`;
  const right = CHART.width - CHART.right, base = CHART.height - CHART.bottom;
  return `<div class="panel chart">
      <p class="readout" role="status"></p>
      <svg viewBox="0 0 ${CHART.width} ${CHART.height}" tabindex="0" role="img" aria-label="График: ${plural(dots.length, 'день', 'дня', 'дней')}, от ${num(points[0].value)} до ${num(points.at(-1).value)} ${unit}. Стрелки влево и вправо выбирают день.">
        ${ticks.map((t) => `<line class="gridline" x1="${CHART.left}" x2="${right}" y1="${t.y}" y2="${t.y}"/><text x="${CHART.left - 8}" y="${t.y + 4}" text-anchor="end">${num(t.value)}</text>`).join('')}
        <text x="${CHART.left}" y="${CHART.height - 5}">${dayMonth(points[0].date)}</text>
        <text x="${right}" y="${CHART.height - 5}" text-anchor="end">${dayMonth(points.at(-1).date)}</text>
        <line class="cross" y1="${CHART.top}" y2="${base}"/>
        <polyline points="${dots.map((d) => `${d.x.toFixed(1)},${d.y.toFixed(1)}`).join(' ')}"/>
        ${dots.length <= 30 ? dots.map((d) => `<circle cx="${d.x}" cy="${d.y}" r="2.5"/>`).join('') : ''}
        <circle class="picked" r="5"/>
      </svg>
      <p class="hint">${diff ? `${signed(diff)} ${unit} ${since}.` : `Без изменений ${since}.`}${note}</p>
    </div>`;
}

const RANGES = [[90, '3 месяца'], [365, 'Год'], [0, 'Всё время']];
const TREND = {
  up: ['▲', 'рост'], down: ['▼', 'спад'], same: ['=', 'без изменений'], first: ['•', 'первая тренировка'],
};
const trendMark = (t) => `<i class="trend ${t}" aria-hidden="true">${TREND[t][0]}</i>`;
const dotDate = (key) => `${key.slice(8)}.${key.slice(5, 7)}`;

/** Таблица одного упражнения группы: вес в разных упражнениях сравнивать нельзя. */
function tableHtml(list) {
  const done = list.filter((e) => data.sets.some((s) => s.exerciseId === e.id));
  if (!done.length) return '<p class="hint">Таблица появится после первого подхода в этой группе.</p>';
  const ex = done.find((e) => e.id === ui.tableId) ?? done[0];
  const sets = setsOf(ex.id);
  const wide = spanDays(dayTrends(sets)) >= 90;
  const table = repTable(sets, wide ? ui.range : 0, ui.today);
  const { latest } = table;
  const picks = `<div class="chips pick" role="group" aria-label="Упражнение">${done.map((e) => {
    const { trend } = dayTrends(setsOf(e.id)).at(-1);
    return `<button type="button" data-act="table-exercise" data-id="${esc(e.id)}" aria-pressed="${e === ex}" aria-label="${esc(e.name)}, ${TREND[trend][1]}">${trendMark(trend)} ${esc(e.name)}</button>`;
  }).join('')}</div>${wide ? segments('range', RANGES, ui.range) : ''}`;
  if (!latest) return `${picks}<p class="hint">За этот период тренировок не было.</p>`;

  const at = ui.cell && table.cell(ui.cell.weight, ui.cell.reps);
  const isLatest = (c) => c.best?.date === latest.date;
  const cellHtml = (c) => (c ? `<td><button type="button" class="cell ${c.best?.trend ?? ''}${isLatest(c) ? ' latest' : ''}" data-act="cell" data-id="${c.weight}" data-reps="${c.reps}" aria-pressed="${c === at}"
      aria-label="${setText(c)}, ${plural(c.count, 'подход', 'подхода', 'подходов')}, ${niceDate(c.date)}${c.best ? `, ${TREND[c.best.trend][1]}` : ''}"><b>${c.best ? trendMark(c.best.trend) : ''}${c.count}</b><small>${dotDate(c.date)}</small></button></td>` : '<td></td>');
  const versus = ({ trend, before }) => (before ? `${TREND[trend][1]}, до этого было ${setText(before)}` : `${TREND.first[1]}.`).replace(/\.?$/, '.');
  const detail = at
    ? `<b>${setText(at)}</b> ${plural(at.count, 'подход', 'подхода', 'подходов')}, последний ${fullDate(at.date)}. ${at.best
      ? `Лучший подход дня ${dayMonth(at.best.date)}: ${versus(at.best)}` : 'Лучшим подходом дня не был.'}`
    : `<b>${setText(latest.top)}</b> Лучший подход ${fullDate(latest.date)}: ${versus(latest)}`;
  return `${picks}
    <div class="panel table">
      <p class="readout" role="status">${detail}</p>
      <div class="scroll"><table><thead><tr><th scope="col">кг / повт.</th>${table.reps.map((r) => `<th scope="col">${r}</th>`).join('')}</tr></thead>
        <tbody>${table.weights.map((w) => `<tr><th scope="row">${w ? num(w) : 'без веса'}</th>${table.reps.map((r) => cellHtml(table.cell(w, r))).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="hint legend"><span>${trendMark('up')} рост</span> <span>${trendMark('down')} спад</span> <span>${trendMark('same')} так же</span></p>
      <p class="hint">Сила растёт, когда отметки сдвигаются вверх и вправо. В ячейке число подходов и день последнего. Рост и спад показаны для лучшего подхода дня, рамкой обведена последняя тренировка.</p>
    </div>`;
}

/** Показывает на графике день и его значение. */
function pickDot(dot) {
  const box = main.querySelector('.chart');
  if (!box || !chart) return;
  chart.picked = dot;
  const cross = box.querySelector('.cross'), mark = box.querySelector('.picked');
  cross.setAttribute('x1', dot.x); cross.setAttribute('x2', dot.x);
  mark.setAttribute('cx', dot.x); mark.setAttribute('cy', dot.y);
  box.querySelector('.readout').innerHTML = `<b>${num(dot.value)}\u00a0${chart.unit}</b> ${fullDate(dot.date)}`;
}

function stallHtml(ex) {
  const stuck = stallOf(ex);
  return stuck ? `<div class="panel notice"><strong>Нет роста ${weeksText(stuck.weeks)}</strong>
    <p class="hint">Можно сбавить до ${setText(stuck)} и за несколько тренировок вернуться к прежнему весу.${stuck.other
      ? ` Или сменить повторы: например, ${setText(stuck.other)}.` : ''}</p></div>` : '';
}

function exerciseScreen(ex) {
  const days = byDay(setsOf(ex.id));
  const today = days.find(([d]) => d === ui.today)?.[1] ?? [];
  const past = days.filter(([d]) => d !== ui.today).slice(0, 12);
  return `<header class="row"><button type="button" class="link" data-act="back">‹ Назад</button>
      <button type="button" class="link" data-act="edit-exercise">Изменить</button></header>
    <h1>${esc(ex.name)}</h1>
    ${statsHtml(ex, true)}
    ${stallHtml(ex)}
    <div class="panel">${setForm(ex, today.length + 1)}</div>
    <section><h2>Сегодня${today.length ? `: ${plural(today.length, 'подход', 'подхода', 'подходов')}` : ''}</h2>
      ${today.length ? `<ol class="sets">${today.map((s, i) => setRow(s, i, true)).join('')}</ol>` : '<p class="hint">Подходов ещё нет.</p>'}</section>
    ${progressHtml(ex)}
    ${past.length ? `<section><h2>История</h2>${past.map(([date, sets]) =>
      `<h3>${niceDate(date)}</h3><ol class="sets">${sets.map((s, i) => setRow(s, i, false)).join('')}</ol>`).join('')}</section>` : ''}`;
}

// ---------- Тренировка ----------

const workoutTitle = (w) => (w.title ? esc(w.title) : '') || w.muscles.map(muscleName).join(', ') || 'Тренировка';
const totalsHtml = (sets, ms) => {
  const { count, volume } = totals(sets);
  return `<dl class="stats"><div><dt>Время</dt><dd>${duration(ms)}</dd></div>
    <div><dt>Подходы</dt><dd>${count}</dd></div>
    <div><dt>Поднято</dt><dd>${volume ? `${volume.toLocaleString('ru-RU')} кг` : '—'}</dd></div></dl>`;
};

function startScreen() {
  const past = data.workouts.filter((w) => w.end).reverse();
  const last = past[0];
  const canRepeat = last && (last.exercises?.length
    ? !data.programs.some((p) => p.name === last.title) : last.muscles.length);
  return `<header><h1>Тренировка</h1></header>
    ${backupDue(data, Date.now()) ? `<div class="panel notice"><strong>Сохрани резервную копию</strong>
      <p class="hint">Записи хранятся только на этом телефоне. ${data.settings.backupAt ? `Последняя копия: ${niceDate(dateKey(new Date(data.settings.backupAt)))}.` : 'Копии ещё не было.'}</p>
      <div class="two"><button type="button" class="secondary" data-act="later">Позже</button>
      <button type="button" class="secondary strong" data-act="export">Сохранить</button></div></div>` : ''}
    <section><div class="row"><h2>Мои программы</h2><button type="button" class="link" data-act="new-program">Создать</button></div>
      ${data.programs.map((p) => `<div class="card program"><div><strong>${esc(p.name)}</strong>
        <p class="hint">${p.exercises.map((id) => esc(findExercise(id).name)).join(', ') || 'Упражнений не осталось'}</p></div>
        <div class="two"><button type="button" class="secondary" data-act="edit-program" data-id="${esc(p.id)}" aria-label="Изменить: ${esc(p.name)}">Изменить</button>
        <button type="button" class="secondary strong" data-act="start-program" data-id="${esc(p.id)}" aria-label="Начать: ${esc(p.name)}">Начать</button></div></div>`).join('')
        || '<p class="hint">Собери список упражнений, например «День ног», и начинай с него одним нажатием.</p>'}</section>
    <section><h2>По группам мышц</h2></section>
    ${bodyHtml(ui.pick)}
    ${chipsHtml('muscle', ui.pick)}
    <button type="button" class="primary" data-act="start">Начать тренировку</button>
    ${canRepeat && !ui.pick.length
      ? `<button type="button" class="secondary again" data-act="repeat">Повторить: ${workoutTitle(last)}</button>`
      : `<p class="hint">${ui.pick.length ? ui.pick.map(muscleName).join(', ') : 'Нажми на мышцы, которые тренируешь сегодня. Группы можно менять и по ходу.'}</p>`}
    ${past.length ? `<section><h2>Прошлые тренировки</h2>${past.slice(0, 20).map((w) =>
      `<button type="button" class="card" data-act="workout" data-id="${esc(w.id)}"><span class="date">${niceDate(workoutDay(w))}, ${time(w.start)}</span>
        <strong>${workoutTitle(w)}</strong>${totalsHtml(setsOfWorkout(data, w.id), w.end - w.start)}</button>`).join('')}</section>` : ''}`;
}

function liveExercise(workout, { exercise: ex, sets }) {
  const open = ui.liveId === ex.id;
  const before = byDay(setsOf(ex.id).filter((s) => s.workoutId !== workout.id))[0]?.[1];
  const list = (items) => items.map(setText).join(', ');
  const hint = before ? `Прошлый раз: ${list(before)}` : 'Раньше не записывалось';
  return `<div class="card live-card${open ? ' open' : ''}">
    <button type="button" class="live-name" data-act="live-open" data-id="${esc(ex.id)}" aria-expanded="${open}">
      <strong>${esc(ex.name)}</strong>${sets.length ? `<span class="count">${plural(sets.length, 'подход', 'подхода', 'подходов')}</span>` : ''}
      <span class="last">${!open && sets.length ? list(sets) : hint}</span></button>
    ${open ? `${sets.length ? `<ol class="sets">${sets.map((s, i) => setRow(s, i, true)).join('')}</ol>` : ''}${setForm(ex, sets.length + 1)}` : ''}</div>`;
}

function liveScreen(workout) {
  const sets = setsOfWorkout(data, workout.id);
  const { count, volume } = totals(sets);
  const sections = workoutSections(data, workout);
  const planned = programSection(data, workout);
  const { rest } = data.settings;
  return `<header class="live"><h1 class="clock" role="timer" aria-label="Время тренировки" data-clock="${workout.start}"></h1>
      <button type="button" class="secondary" data-act="finish">Завершить</button>
      ${count ? `<p class="rest"><span id="rest-label" role="status">Отдых</span> <b data-clock="${sets.at(-1).ts}"></b></p>` : ''}
      <button type="button" class="link goal" data-act="rest">${rest ? `Цель ${clock(rest * 1000)}` : 'Задать отдых'}</button>
      ${count && rest ? '<div class="bar" aria-hidden="true"><i id="rest-bar"></i></div>' : ''}
      <p class="sum">${count ? `${plural(count, 'подход', 'подхода', 'подходов')}${volume ? ` · ${volume.toLocaleString('ru-RU')} кг` : ''}` : `Началась в ${time(workout.start)}`}</p></header>
    ${planned.length ? `<section><h2>${esc(workout.title ?? 'Программа')}</h2>${planned.map((x) => liveExercise(workout, x)).join('')}</section>` : ''}
    ${sections.map(({ muscle, exercises }) => `<section>
      <div class="row"><h2>${muscleName(muscle)}</h2><button type="button" class="link" data-act="new-exercise" data-id="${muscle}">Добавить упражнение</button></div>
      ${exercises.map((x) => liveExercise(workout, x)).join('') || `<p class="hint">${planned.some((x) => x.exercise.muscle === muscle) ? 'Остальные упражнения этой группы уже в программе.' : 'Здесь пока нет упражнений. Добавь первое.'}</p>`}</section>`).join('')}
    <section><h2>Группы мышц</h2>
      ${sections.length || planned.length ? '' : '<p class="hint">Выбери, что тренируешь, и появятся упражнения.</p>'}
      ${chipsHtml('live-muscle', sections.map((s) => s.muscle))}</section>`;
}

/** Обновляет часы, не перерисовывая экран: иначе сбивался бы ввод. */
function tick() {
  const now = Date.now();
  document.querySelectorAll('[data-clock]').forEach((el) => { el.textContent = clock(now - el.dataset.clock); });
  restTick(now);
}

/** Отдых: полоса до цели, а когда время вышло, подсветка экрана. */
function restTick(now) {
  const live = activeWorkout(data);
  const last = live && setsOfWorkout(data, live.id).at(-1)?.ts;
  const goal = data.settings.rest * 1000;
  const passed = now - last;
  const resting = Boolean(last && goal);
  const over = resting && passed >= goal && passed < goal + 10 * 60000; // дальше это уже не отдых
  document.body.classList.toggle('rest-over', over && ui.tab === 'workout');
  document.querySelector('#tab-clock').classList.toggle('over', over);
  const label = main.querySelector('#rest-label'), bar = main.querySelector('#rest-bar');
  const text = over ? 'Пора начинать' : 'Отдых';
  if (label && label.textContent !== text) label.textContent = text;
  if (bar) bar.style.width = `${Math.min(100, (passed / goal) * 100)}%`;
  keepAwake(resting && passed < goal + 60000 && ui.tab === 'workout' && !document.hidden, last);
}

/** Не даёт экрану погаснуть, пока идёт отдых: иначе подсветку не увидеть. */
let wakeLock = null, wakeAsked = false, wakeRefused = null;
async function keepAwake(wanted, restId) {
  if (!wanted) { wakeLock?.release().catch(() => {}); wakeLock = null; return; }
  if (wakeLock || wakeAsked || wakeRefused === restId || !navigator.wakeLock) return;
  wakeAsked = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch { wakeRefused = restId; } // например, режим энергосбережения: до следующего подхода не просим
  wakeAsked = false;
}

const WEEK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const STATUS = { done: 'тренировка', missed: 'пропуск', planned: 'по плану', '': '' };
const MARK = { done: '✓', missed: '✕', planned: '•', '': '' };

/** Вес тела и замеры: графики только для того, что записывали. */
function bodyLogHtml() {
  const used = MEASURES.filter((m) => data.body.some((b) => b[m.id] !== undefined));
  const measure = used.find((m) => m.id === ui.measure) ?? used[0];
  const points = measure ? measurePoints(data.body, measure.id) : [];
  return `<section><div class="row"><h2>Вес тела и замеры</h2><button type="button" class="link" data-act="measure">Записать</button></div>
    ${used.length > 1 ? `<div class="chips pick" role="group" aria-label="Замер">${used.map((m) =>
      `<button type="button" data-act="measure-pick" data-id="${m.id}" aria-pressed="${m === measure}">${m.name}</button>`).join('')}</div>` : ''}
    ${points.length > 1 ? chartHtml(points, measure.unit, false)
      : points.length ? `<p class="hint">${measure.name}: ${num(points[0].value)} ${measure.unit}, ${fullDate(points[0].date)}. График появится после второй записи.</p>`
      : '<p class="hint">Записывай вес и объёмы раз в неделю, и будет видно, растут ли мышцы вместе с силой.</p>'}</section>`;
}

function calendarScreen() {
  chart = null;
  const cells = monthCells(ui.year, ui.month);
  const status = Object.fromEntries(cells.filter(Boolean).map((k) => [k, dayStatus(data, k, ui.today)]));
  const count = (s) => Object.values(status).filter((v) => v === s).length;
  const checked = dayStatus(data, ui.today, ui.today) === 'done';
  const plan = planFor(data.plan, ui.today);
  const title = new Date(ui.year, ui.month, 1).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' }).replace(' г.', '');
  return `<header><h1>Календарь</h1></header>
    <button type="button" class="primary ${checked ? 'done' : ''}" data-act="check-in" ${checked ? 'disabled' : ''}>${checked ? '✓ Сегодня отмечено' : 'Отметить тренировку сегодня'}</button>
    <section class="panel">
      <div class="row month"><button type="button" class="nav" data-act="month" data-step="-1" aria-label="Предыдущий месяц">‹</button>
        <h2>${title}</h2><button type="button" class="nav" data-act="month" data-step="1" aria-label="Следующий месяц">›</button></div>
      <div class="grid head" aria-hidden="true">${WEEK.map((w) => `<span>${w}</span>`).join('')}</div>
      <div class="grid">${cells.map((k) => !k ? '<span></span>' :
        `<button type="button" class="day ${status[k]}${k === ui.today ? ' today' : ''}" data-act="day" data-id="${k}" ${k > ui.today ? 'disabled' : ''}
          aria-label="${niceDate(k)}${status[k] ? `, ${STATUS[status[k]]}` : ''}"><span>${Number(k.slice(8))}</span><i>${MARK[status[k]]}</i></button>`).join('')}</div>
      <p class="totals"><span class="ok">✓ ${plural(count('done'), 'тренировка', 'тренировки', 'тренировок')}</span>
        <span class="bad">✕ ${plural(count('missed'), 'пропуск', 'пропуска', 'пропусков')}</span></p>
    </section>
    <section><h2>Дни тренировок</h2>
      <div class="week">${WEEK.map((w, i) => `<button type="button" data-act="plan" data-id="${i}" aria-pressed="${plan.includes(i)}">${w}</button>`).join('')}</div>
      <p class="hint">Если в выбранный день не было тренировки, он станет пропуском. Любой прошедший день можно исправить нажатием.</p></section>
    ${bodyLogHtml()}
    <section><h2>Резервная копия</h2>
      <div class="two"><button type="button" class="secondary" data-act="export">Сохранить</button>
      <button type="button" class="secondary" data-act="import">Загрузить</button></div>
      <p class="hint">Записи хранятся только на этом телефоне. ${data.settings.backupAt ? `Последняя копия: ${niceDate(dateKey(new Date(data.settings.backupAt)))}.` : 'Копии ещё не было.'}</p></section>`;
}

function render() {
  const ex = ui.tab === 'train' && findExercise(ui.exerciseId);
  const lanes = ['.chips', '.pick', '.table .scroll'];
  const scrolled = lanes.map((q) => main.querySelector(q)?.scrollLeft ?? 0);
  const live = activeWorkout(data);
  main.innerHTML = ui.tab === 'calendar' ? calendarScreen()
    : ui.tab === 'workout' ? (live ? liveScreen(live) : startScreen())
    : ex ? exerciseScreen(ex) : trainScreen();
  lanes.forEach((q, i) => { const el = main.querySelector(q); if (el) el.scrollLeft = scrolled[i]; });
  const latest = ui.center && main.querySelector('.cell.latest');
  if (latest) { // последняя тренировка не должна прятаться за краем таблицы
    const box = main.querySelector('.table .scroll'), a = box.getBoundingClientRect(), b = latest.getBoundingClientRect();
    box.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
  }
  ui.center = false;
  document.querySelectorAll('[data-act="tab"]').forEach((b) =>
    b.toggleAttribute('aria-current', b.dataset.id === ui.tab));
  document.querySelector('#tab-clock').innerHTML = live ? `<small data-clock="${live.start}"></small>` : '';
  if (chart && main.querySelector('.chart')) pickDot(chart.dots.at(-1));
  tick();
}

// ---------- Шторки ----------

function openSheet(html) {
  sheet.innerHTML = html;
  if (!sheet.open) sheet.showModal();
}

function exerciseSheet(ex, muscleId) {
  const muscle = MUSCLES.find((m) => m.id === (ex?.muscle ?? muscleId));
  const used = data.exercises.map((e) => e.name);
  const ideas = ex ? [] : muscle.ideas.filter((n) => !used.includes(n));
  const field = (name, label, value, mode) =>
    `<div class="field"><label for="e-${name}">${label}</label><input id="e-${name}" name="${name}" inputmode="${mode}" autocomplete="off" value="${esc(value ?? '')}"></div>`;
  openSheet(`<form id="exercise-form" data-id="${esc(ex?.id ?? '')}" data-muscle="${muscle.id}" novalidate>
    <div class="row"><h2>${ex ? 'Изменить упражнение' : `Новое упражнение: ${muscle.name.toLowerCase()}`}</h2>
      <button type="button" class="x" data-act="close" aria-label="Закрыть">×</button></div>
    ${ideas.length ? `<div class="ideas">${ideas.map((n) => `<button type="button" data-act="idea" data-id="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}
    ${field('name', 'Название', ex?.name, 'text')}
    <p class="hint">Если уже знаешь свои веса, впиши их. Дальше приложение обновит их само.</p>
    <div class="two">${field('weight', 'Рекорд, кг', ex?.record && num(ex.record.weight), 'decimal')}${field('reps', 'На сколько раз', ex?.record?.reps, 'numeric')}</div>
    ${field('comfort', 'Комфортный вес, кг', ex?.comfort && num(ex.comfort), 'decimal')}
    <p class="error" role="alert"></p>
    <button class="primary">Сохранить</button>
    ${ex ? '<button type="button" class="danger" data-act="del-exercise">Удалить упражнение</button>' : ''}
  </form>`);
}

const setsByExercise = (sets) => [...new Set(sets.map((s) => s.exerciseId))].map((id) =>
  `<h3>${esc(findExercise(id).name)}</h3><ol class="sets">${
    sets.filter((s) => s.exerciseId === id).map((s, i) => setRow(s, i, false)).join('')}</ol>`).join('');
const sheetTitle = (text) =>
  `<div class="row"><h2>${text}</h2><button type="button" class="x" data-act="close" aria-label="Закрыть">×</button></div>`;

/** back — шторка, из которой открыли исправление: после сохранения вернёмся в неё. */
function editSheet(id, back) {
  const s = data.sets.find((x) => x.id === id);
  if (!s) return render(); // удалили в другой вкладке
  ui.edit = { weight: num(s.weight), reps: String(s.reps), effort: s.effort };
  ui.afterEdit = back;
  openSheet(`<form id="edit-form" data-id="${esc(id)}" novalidate>${sheetTitle('Исправить подход')}
    <p class="hint">${esc(findExercise(s.exerciseId).name)}, ${niceDate(s.date)}</p>
    ${setFields(ui.edit, 'x')}
    <p class="error" role="alert"></p>
    <button class="primary">Сохранить</button>
    <button type="button" class="danger" data-act="del-edited" data-id="${esc(id)}">Удалить подход</button></form>`);
}

/** Закрывает исправление: возвращает прежнюю шторку, если её запись ещё есть. */
function leaveEdit() {
  const back = ui.afterEdit;
  ui.edit = ui.afterEdit = null;
  render();
  if (back && (back.kind !== 'workout' || data.workouts.some((w) => w.id === back.id))) {
    (back.kind === 'workout' ? workoutSheet : daySheet)(back.id);
  } else sheet.close();
}

function restSheet() {
  const { rest } = data.settings;
  const options = [60, 90, 120, 180, 240, 300];
  if (rest && !options.includes(rest)) options.push(rest);
  openSheet(`${sheetTitle('Отдых между подходами')}
    <p class="hint">Когда время выйдет, экран подсветится зелёным. Пока идёт отдых, экран сам не погаснет.</p>
    <div class="options">${options.sort((a, b) => a - b).map((s) =>
      `<button type="button" class="secondary" data-act="set-rest" data-id="${s}" aria-pressed="${s === rest}">${clock(s * 1000)}</button>`).join('')}</div>
    <button type="button" class="secondary again" data-act="set-rest" data-id="0" aria-pressed="${!rest}">Без цели</button>`);
}

function warmupSheet(id) {
  const ex = findExercise(id);
  ui.warm = { id, weight: parseNumber(ui.draft.weight) ? ui.draft.weight : '', bar: ex.bar ?? guessBar(ex.name) };
  openSheet(`${sheetTitle('Разминка и блины')}
    <p class="hint">${esc(ex.name)}</p>
    <div class="field"><label for="w-weight">Рабочий вес, кг</label><input id="w-weight" name="warm" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(ui.warm.weight)}"></div>
    <div id="warm-list"></div>`);
  warmupList();
}

/** Перерисовывает только расчёт, чтобы не сбивать ввод веса. */
function warmupList() {
  const { bar } = ui.warm;
  const weight = parseNumber(ui.warm.weight);
  const side = (w) => {
    if (!bar) return '';
    const { side: list, rest } = plates(w, bar);
    return `<small>${w === bar ? 'пустой гриф' : `на сторону: ${list.map(num).join(' + ') || '—'}${rest ? `, не хватает ${num(rest)}` : ''}`}</small>`;
  };
  const row = (s, i) => `<li><span class="n">${i}</span><b>${num(s.weight)}\u00a0кг${s.reps ? `\u00a0×\u00a0${s.reps}` : ''}</b>${side(s.weight)}</li>`;
  const options = BARS.includes(bar) ? BARS : [bar, ...BARS];
  sheet.querySelector('#warm-list').innerHTML = `<h3>Гриф</h3>
    ${segments('bar', options.map((b) => [b, b ? `${num(b)} кг` : 'Без грифа']), bar)}
    ${!weight || !validWeight(weight) ? '<p class="hint">Впиши рабочий вес числом до 1000.</p>'
    : weight < bar ? '<p class="hint">Рабочий вес меньше грифа. Выбери гриф полегче.</p>'
    : `<h3>Разминка</h3><ol class="sets plates">${warmup(weight, bar).map((s, i) => row(s, i + 1)).join('') || '<li>Не нужна</li>'}</ol>
      <h3>Рабочий вес</h3><ol class="sets plates">${row({ weight }, '')}</ol>
      <p class="hint">Разминку записывать не нужно.</p>`}`;
}

function noteSheet(id) {
  const ex = findExercise(id);
  openSheet(`<form id="note-form" data-id="${esc(id)}" novalidate>${sheetTitle('Заметка')}
    <div class="field"><label for="n-note">${esc(ex.name)}</label>
      <textarea id="n-note" name="note" rows="4" maxlength="300" placeholder="Сиденье на 4, узкий хват">${esc(ex.note ?? '')}</textarea></div>
    <p class="error" role="alert"></p>
    <button class="primary">Сохранить</button></form>`);
}

function measureSheet(date) {
  const entry = data.body.find((b) => b.date === date) ?? {};
  const last = (id) => data.body.findLast((b) => b.date < date && b[id] !== undefined)?.[id];
  openSheet(`<form id="measure-form" novalidate>${sheetTitle('Вес тела и замеры')}
    <div class="field"><label for="m-date">День</label><input id="m-date" name="date" type="date" max="${ui.today}" value="${date}"></div>
    <div class="two">${MEASURES.map((m) => `<div class="field"><label for="m-${m.id}">${m.name}, ${m.unit}</label>
      <input id="m-${m.id}" name="${m.id}" inputmode="decimal" autocomplete="off" placeholder="${last(m.id) !== undefined ? `было ${num(last(m.id))}` : ''}" value="${entry[m.id] !== undefined ? num(entry[m.id]) : ''}"></div>`).join('')}</div>
    <p class="hint">Заполни только то, что измерил. Чтобы удалить запись, сотри все числа за этот день.</p>
    <p class="error" role="alert"></p>
    <button class="primary">Сохранить</button></form>`);
}

/** Программа: порядок упражнений такой, в каком их выбирали. */
function programSheet() {
  const d = ui.program;
  const muscle = MUSCLES.find((m) => m.id === d.muscle);
  const own = data.exercises.filter((e) => e.muscle === d.muscle);
  const names = own.map((e) => e.name);
  const choice = [...own, ...muscle.ideas.filter((n) => !names.includes(n)).map((name) => ({ name }))];
  const top = sheet.open ? sheet.scrollTop : 0;
  const chips = sheet.querySelector('.chips')?.scrollLeft ?? 0;
  openSheet(`<form id="program-form" novalidate>${sheetTitle(d.id ? 'Изменить программу' : 'Новая программа')}
    <div class="field"><label for="p-name">Название</label><input id="p-name" name="program" maxlength="60" autocomplete="off" placeholder="День ног" value="${esc(d.name)}"></div>
    ${d.items.length ? `<h3>Упражнения по порядку</h3><ol class="sets">${d.items.map((x, i) => `<li><span class="n">${i + 1}</span><b>${esc(x.name)}</b>
      <button type="button" class="x up" data-act="program-up" data-id="${i}" aria-label="Выше: ${esc(x.name)}" ${i ? '' : 'disabled'}>↑</button>
      <button type="button" class="x" data-act="program-remove" data-id="${i}" aria-label="Убрать: ${esc(x.name)}">×</button></li>`).join('')}</ol>` : ''}
    <h3>Добавить упражнения</h3>
    ${chipsHtml('program-muscle', [d.muscle])}
    <div class="ideas">${choice.map((e) => `<button type="button" data-act="program-pick" data-id="${esc(e.name)}" aria-pressed="${d.items.some((x) => (e.id ? x.id === e.id : x.name === e.name && x.muscle === d.muscle))}">${esc(e.name)}</button>`).join('')}</div>
    <p class="error" role="alert"></p>
    <button class="primary">Сохранить</button>
    ${d.id ? '<button type="button" class="danger" data-act="del-program">Удалить программу</button>' : ''}</form>`);
  sheet.scrollTop = top;
  sheet.querySelector('.chips').scrollLeft = chips;
}

const newProgram = (name, exercises) => ({
  id: null, name, muscle: exercises[0]?.muscle ?? muscleIds[0], items: exercises.map(({ id, name: n, muscle }) => ({ id, name: n, muscle })),
});

function finishSheet() {
  const workout = activeWorkout(data);
  if (!workout) return render(); // завершили в другой вкладке
  const sets = setsOfWorkout(data, workout.id);
  const now = Date.now(), last = sets.at(-1)?.ts;
  const late = last && now - last > 15 * 60000; // похоже, завершить забыли сразу
  const button = (end, label, kind) => `<button type="button" class="${kind}" data-act="finish-at" data-id="${end}">${label}</button>`;
  openSheet(`${sheetTitle('Завершить тренировку?')}
    ${!sets.length ? `<p class="hint">Подходов ещё нет, поэтому тренировка не сохранится.</p>${button(now, 'Закончить без записи', 'primary')}`
    : late ? `${totalsHtml(sets, last - workout.start)}<p class="hint">Последний подход был в ${time(last)}. По умолчанию время считается до него.</p>
        ${button(last, `Завершить в ${time(last)}`, 'primary')}${button(now, `Завершить сейчас, ${duration(now - workout.start)}`, 'secondary again')}`
    : `${totalsHtml(sets, now - workout.start)}${button(now, 'Завершить', 'primary')}`}`);
}

function workoutSheet(id) {
  const workout = data.workouts.find((w) => w.id === id);
  const sets = setsOfWorkout(data, id);
  ui.sheetFrom = { kind: 'workout', id };
  openSheet(`${sheetTitle(niceDate(workoutDay(workout)))}
    <p class="hint">${workoutTitle(workout)}, ${time(workout.start)}–${time(workout.end)}</p>
    ${totalsHtml(sets, workout.end - workout.start)}${setsByExercise(sets)}
    <button type="button" class="secondary again" data-act="to-program" data-id="${esc(id)}">Сделать программой</button>
    <button type="button" class="danger" data-act="del-workout" data-id="${esc(id)}">Удалить тренировку</button>`);
}

function daySheet(key) {
  const sets = data.sets.filter((s) => s.date === key).sort((a, b) => a.ts - b.ts);
  const workouts = data.workouts.filter((w) => w.end && workoutDay(w) === key);
  const status = dayStatus(data, key, ui.today);
  ui.sheetFrom = { kind: 'day', id: key };
  const option = (mark, label, on) =>
    `<button type="button" class="secondary" data-act="mark" data-id="${mark}" data-day="${key}" aria-pressed="${on}">${label}</button>`;
  openSheet(`${sheetTitle(niceDate(key))}
    ${workouts.map((w) => `<p class="hint">Тренировка ${time(w.start)}–${time(w.end)}, ${duration(w.end - w.start)}</p>`).join('')}
    ${sets.length ? setsByExercise(sets)
    : `<div class="stack">${option('done', '✓ Тренировался', status === 'done')}${option('missed', '✕ Пропуск', status === 'missed')}${option('rest', 'День отдыха', !status || status === 'planned')}</div>`}`);
}

// ---------- Действия ----------

/** Подставляет в форму вес и повторы прошлого подхода. */
function fillDraft(id) {
  const last = setsOf(id).sort((a, b) => b.ts - a.ts)[0];
  const { comfort } = exerciseStats(findExercise(id), data.sets);
  ui.draft = {
    weight: last ? num(last.weight) : comfort ? num(comfort.weight) : '',
    reps: last ? String(last.reps) : '10',
    effort: 'medium',
  };
}

function openExercise(id) {
  ui.exerciseId = id;
  fillDraft(id);
  render();
  scrollTo(0, 0);
}

function begin(muscles, title, exercises) {
  if (!change((d) => Object.assign(d, startWorkout(d, { id: uid(), start: Date.now(), muscles, title, exercises })))) return;
  ui.pick = []; ui.liveId = null;
  render(); scrollTo(0, 0);
}

const actions = {
  tab: (id) => {
    ui.tab = id; ui.exerciseId = null;
    // Форма общая: после другой вкладки в ней остались бы вес и повторы чужого упражнения.
    if (id === 'workout' && findExercise(ui.liveId)) fillDraft(ui.liveId);
    render(); scrollTo(0, 0);
  },
  muscle: (id) => {
    if (ui.tab !== 'workout') { ui.muscle = id; ui.cell = null; }
    else ui.pick = ui.pick.includes(id) ? ui.pick.filter((m) => m !== id) : [...ui.pick, id];
    render();
  },
  start: () => begin(ui.pick),
  repeat: () => {
    const last = data.workouts.findLast((w) => w.end);
    if (last.exercises?.length) begin([], last.title, last.exercises); else begin(last.muscles);
  },
  'start-program': (id) => {
    const p = data.programs.find((x) => x.id === id);
    if (!p.exercises.length) return actions['edit-program'](id);
    begin([], p.name, p.exercises);
  },
  'new-program': () => { ui.program = newProgram('', []); programSheet(); },
  'edit-program': (id) => {
    const p = data.programs.find((x) => x.id === id);
    ui.program = { ...newProgram(p.name, p.exercises.map(findExercise)), id };
    programSheet();
  },
  'to-program': (id) => {
    const used = [...new Set(setsOfWorkout(data, id).map((s) => s.exerciseId))];
    ui.program = newProgram('', used.map(findExercise));
    programSheet();
  },
  'program-muscle': (id) => { ui.program.muscle = id; programSheet(); },
  'program-pick': (name) => {
    const d = ui.program;
    const own = data.exercises.find((e) => e.muscle === d.muscle && e.name === name);
    const at = d.items.findIndex((x) => (own ? x.id === own.id : x.name === name && x.muscle === d.muscle));
    if (at >= 0) d.items.splice(at, 1);
    else d.items.push({ id: own?.id ?? uid(), name, muscle: d.muscle });
    programSheet();
  },
  'program-up': (i) => { const { items } = ui.program; items.splice(i - 1, 0, ...items.splice(i, 1)); programSheet(); },
  'program-remove': (i) => { ui.program.items.splice(i, 1); programSheet(); },
  'del-program': () => {
    if (!confirm(`Удалить программу «${ui.program.name}»? Упражнения и записи останутся.`)) return;
    const saved = change((d) => { d.programs = d.programs.filter((p) => p.id !== ui.program.id); });
    sheet.close();
    if (saved) { render(); toast('Программа удалена'); }
  },
  warmup: warmupSheet,
  bar: (value) => {
    ui.warm.bar = Number(value);
    change((d) => { const ex = d.exercises.find((e) => e.id === ui.warm.id); if (ex) ex.bar = ui.warm.bar; });
    warmupList();
  },
  note: noteSheet,
  measure: () => measureSheet(ui.today),
  'measure-pick': (id) => { ui.measure = id; render(); },
  rest: restSheet,
  'set-rest': (seconds) => {
    const rest = Number(seconds);
    if (validRest(rest)) change((d) => { d.settings.rest = rest; });
    sheet.close(); render();
  },
  advice: (id) => {
    const tip = tipFor(findExercise(id));
    if (!tip) return;
    ui.draft.weight = num(tip.weight); ui.draft.reps = String(tip.reps);
    for (const f of ['weight', 'reps']) main.querySelector(`[data-draft=${f}]`).value = ui.draft[f];
  },
  view: (id) => { ui.view = id; ui.cell = null; ui.center = true; render(); },
  'table-exercise': (id) => { ui.tableId = id; ui.cell = null; ui.center = true; render(); },
  cell: (weight, el) => {
    const next = { weight: Number(weight), reps: Number(el.dataset.reps) };
    ui.cell = ui.cell?.weight === next.weight && ui.cell.reps === next.reps ? null : next;
    render();
  },
  metric: (id) => { ui.metric = id; render(); },
  range: (id) => { ui.range = Number(id); ui.center = true; render(); },
  'edit-set': (id) => editSheet(id, sheet.open ? ui.sheetFrom : null),
  'del-edited': (id) => { if (deleteSet(id)) leaveEdit(); },
  later: () => { change((d) => { d.settings.laterAt = Date.now(); }); render(); },
  'live-open': (id) => {
    ui.liveId = ui.liveId === id ? null : id;
    if (ui.liveId) fillDraft(id);
    render();
  },
  'live-muscle': (id) => {
    const live = activeWorkout(data);
    if (!live) return render();
    if (toggleMuscle(data, live.id, id) === data) return toast(`${muscleName(id)}: здесь уже есть подходы, убрать нельзя`);
    change((d) => Object.assign(d, toggleMuscle(d, live.id, id)));
    render();
  },
  finish: finishSheet,
  'finish-at': (end) => {
    const live = activeWorkout(data);
    const saved = live && change((d) => Object.assign(d, finishWorkout(d, live.id, Number(end))));
    sheet.close();
    if (live && !saved) return;
    ui.liveId = null;
    render(); scrollTo(0, 0);
    const done = live && data.workouts.find((w) => w.id === live.id);
    if (done) toast(`Тренировка сохранена: ${duration(done.end - done.start)}`);
  },
  workout: workoutSheet,
  'del-workout': (id) => {
    if (!confirm('Удалить тренировку и все её подходы? Вернуть их будет нельзя.')) return;
    const saved = change((d) => Object.assign(d, deleteWorkout(d, id)));
    sheet.close();
    if (!saved) return;
    render(); toast('Тренировка удалена');
  },
  open: openExercise,
  back: () => { ui.exerciseId = null; render(); scrollTo(0, 0); },
  close: () => sheet.close(),
  'new-exercise': (muscleId) => exerciseSheet(null, muscleId),
  'edit-exercise': () => exerciseSheet(findExercise(ui.exerciseId)),
  idea: (name) => { sheet.querySelector('[name=name]').value = name; },
  step: (_, el) => {
    const { field, step } = el.dataset;
    const d = draftOf(el);
    d[field] = num(stepValue(d[field], Number(step), field === 'reps' ? 1 : 0));
    el.closest('form').querySelector(`[data-draft=${field}]`).value = d[field];
  },
  'del-set': (id) => { if (deleteSet(id)) render(); },
  'del-exercise': () => {
    const ex = findExercise(ui.exerciseId);
    if (!confirm(`Удалить «${ex.name}» и все его подходы? Вернуть их будет нельзя. Дни тренировок в календаре останутся.`)) return;
    const saved = change((d) => Object.assign(d, removeExercise(d, ex.id)));
    sheet.close();
    if (!saved) return;
    ui.exerciseId = null;
    render(); toast('Упражнение удалено');
  },
  'check-in': () => { change((d) => { d.marks[ui.today] = 'done'; }); render(); },
  day: daySheet,
  mark: (mark, el) => { change((d) => { d.marks[el.dataset.day] = mark; }); sheet.close(); render(); },
  plan: (id) => { change((d) => { d.plan = togglePlanDay(d.plan, Number(id), ui.today); }); render(); },
  month: (_, el) => {
    const d = new Date(ui.year, ui.month + Number(el.dataset.step), 1);
    ui.year = d.getFullYear(); ui.month = d.getMonth(); render();
  },
  export: exportData,
  import: () => document.querySelector('#import-file').click(),
};

async function exportData() {
  const at = Date.now();
  try {
    if (!await shareFile(`trenirovki-${ui.today}.json`, JSON.stringify(data, null, 2))) return;
  } catch { return toast('Не получилось сохранить копию'); }
  if (change((d) => { d.settings.backupAt = at; })) render();
}

function deleteSet(id) {
  let undo;
  const saved = change((d) => { const r = removeSet(d, id); undo = r.undo; Object.assign(d, r.data); });
  if (saved) toast('Подход удалён', () => { change((d) => Object.assign(d, undo(d))); render(); });
  return saved;
}

/** Форма нового подхода и форма исправления хранят ввод отдельно. */
const draftOf = (el) => (el.closest('form')?.id === 'edit-form' ? ui.edit : ui.draft);

/** Мышцы на фигуре узкие: при промахе пальцем берём ближайшую рядом. */
function nearMuscle(x, y) {
  for (const r of [6, 12]) for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const hit = document.elementFromPoint(x + r * Math.cos(a), y + r * Math.sin(a))?.closest?.('.muscle');
    if (hit) return hit;
  }
  return null;
}

/** Поля шторки браузер тоже считает самой шторкой, поэтому смотрим, куда попал палец. */
function outsideSheet(e) {
  const r = sheet.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
}

document.addEventListener('click', (e) => {
  if (e.target === sheet) { if (outsideSheet(e)) sheet.close(); return; }
  const el = e.target.closest('[data-act]') ?? (e.target.closest('.body svg') && nearMuscle(e.clientX, e.clientY));
  if (!el) return;
  if (refreshToday()) render(); // приложение могло остаться открытым после полуночи
  actions[el.dataset.act](el.dataset.id, el);
});

document.addEventListener('input', (e) => {
  if (e.target.dataset.draft) draftOf(e.target)[e.target.dataset.draft] = e.target.value;
  if (e.target.name === 'effort') draftOf(e.target).effort = e.target.value;
  if (e.target.name === 'warm') { ui.warm.weight = e.target.value; warmupList(); }
  if (e.target.name === 'program') ui.program.name = e.target.value;
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'set-form') addSet(e.target.dataset.id);
  if (e.target.id === 'exercise-form') saveExercise(e.target);
  if (e.target.id === 'edit-form') saveEdit(e.target);
  if (e.target.id === 'program-form') saveProgram(e.target);
  if (e.target.id === 'note-form') saveNote(e.target);
  if (e.target.id === 'measure-form') saveMeasure(e.target);
});
// Выбрали другой день: показываем, что записано за него.
document.addEventListener('change', (e) => {
  if (e.target.id === 'm-date' && e.target.value && e.target.value <= ui.today) measureSheet(e.target.value);
});

function saveNote(form) {
  const note = form.elements.note.value.trim();
  if (!change((d) => { const ex = d.exercises.find((e) => e.id === form.dataset.id); if (ex) ex.note = note; })) {
    form.querySelector('.error').textContent = SAVE_ERROR;
    return;
  }
  sheet.close(); render(); toast(note ? 'Заметка сохранена' : 'Заметки нет');
}

function saveMeasure(form) {
  const fail = (text) => { form.querySelector('.error').textContent = text; };
  const date = form.elements.date.value;
  if (!date || date > ui.today) return fail('Выбери сегодняшний или прошедший день');
  const values = {};
  for (const m of MEASURES) {
    const text = form.elements[m.id].value.trim();
    values[m.id] = text ? parseNumber(text) : null;
    if (text && !validMeasure(m, values[m.id])) return fail(`${m.name}: нужно число от ${m.min} до ${m.max}`);
  }
  const existed = data.body.some((b) => b.date === date);
  if (!existed && Object.values(values).every((v) => v === null)) return fail('Впиши хотя бы одно число');
  if (!change((d) => { d.body = saveMeasures(d.body, date, values); })) return fail(SAVE_ERROR);
  sheet.close(); render(); toast(data.body.some((b) => b.date === date) ? 'Замеры сохранены' : 'Запись удалена');
}

/** График: палец или мышь выбирает ближайший день, с клавиатуры стрелки. */
for (const type of ['pointerdown', 'pointermove']) document.addEventListener(type, (e) => {
  const svg = chart && e.target.closest?.('.chart svg');
  if (!svg) return;
  const r = svg.getBoundingClientRect();
  pickDot(nearestDot(chart.dots, ((e.clientX - r.left) / r.width) * CHART.width));
});
document.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!step || !chart || !e.target.closest?.('.chart svg')) return;
  e.preventDefault();
  pickDot(chart.dots[chart.dots.indexOf(chart.picked) + step] ?? chart.picked);
});

/** Проверяет ввод. Вернёт подход или { error }. */
function readSet(d) {
  const weight = d.weight.trim() === '' ? 0 : parseNumber(d.weight);
  const reps = parseNumber(d.reps);
  if (weight === null || !validWeight(weight)) return { error: 'Вес должен быть числом от 0 до 1000' };
  if (reps === null || !validReps(reps)) return { error: 'Повторы должны быть целым числом от 1' };
  return { weight, reps, effort: d.effort };
}

function saveEdit(form) {
  const fail = (text) => { form.querySelector('.error').textContent = text; };
  const fields = readSet(ui.edit);
  if (fields.error) return fail(fields.error);
  if (!change((d) => { Object.assign(d.sets.find((s) => s.id === form.dataset.id) ?? {}, fields); })) return fail(SAVE_ERROR);
  leaveEdit();
  toast('Подход исправлен');
}

function saveProgram(form) {
  const fail = (text) => { form.querySelector('.error').textContent = text; };
  const { id, items } = ui.program;
  const name = ui.program.name.trim();
  if (!name) return fail('Впиши название программы');
  if (!items.length) return fail('Выбери хотя бы одно упражнение');
  const saved = change((d) => {
    // Упражнения из подсказок появляются в списке только вместе с программой.
    for (const x of items) if (!d.exercises.some((e) => e.id === x.id)) d.exercises.push({ ...x, record: null, comfort: null });
    const fields = { name, exercises: items.map((x) => x.id) };
    const existing = d.programs.find((p) => p.id === id);
    if (existing) Object.assign(existing, fields); else d.programs.push({ id: uid(), ...fields });
  });
  if (!saved) return fail(SAVE_ERROR);
  sheet.close(); render(); toast('Программа сохранена');
}

function addSet(exerciseId) {
  refreshToday();
  const fields = readSet(ui.draft);
  if (fields.error) return toast(fields.error);
  const ex = findExercise(exerciseId);
  const live = activeWorkout(data);
  const { record } = exerciseStats(ex, data.sets);
  const set = {
    id: uid(), exerciseId: ex.id, date: live ? workoutDay(live) : ui.today,
    ...fields, ts: Date.now(), ...(live && { workoutId: live.id }),
  };
  if (!change((d) => d.sets.push(set))) return;
  render();
  if (!findExercise(ex.id)) return toast('Это упражнение удалено в другой вкладке');
  toast(record && isBetter(set, record) ? `Новый рекорд: ${setText(set)}` : 'Подход записан');
}

function saveExercise(form) {
  const fail = (text) => { form.querySelector('.error').textContent = text; };
  const value = (n) => form.elements[n].value.trim();
  const name = value('name').slice(0, 60);
  if (!name) return fail('Впиши название упражнения');
  const optional = (n) => (value(n) === '' ? null : parseNumber(value(n)) ?? NaN);
  const weight = optional('weight'), comfort = optional('comfort');
  const reps = optional('reps') ?? 1;
  if (weight !== null && !validWeight(weight)) return fail('Рекорд должен быть числом от 0 до 1000');
  if (!validReps(reps)) return fail('Повторы должны быть целым числом от 1');
  if (weight === null && value('reps')) return fail('Впиши вес рекорда. Для упражнения без веса поставь 0');
  if (comfort !== null && !validWeight(comfort)) return fail('Комфортный вес должен быть числом от 0 до 1000');
  const fields = { name, record: weight === null ? null : { weight, reps }, comfort: comfort || null };
  const id = form.dataset.id || uid();
  const saved = change((d) => {
    const existing = d.exercises.find((e) => e.id === id);
    if (existing) Object.assign(existing, fields);
    else d.exercises.push({ id, muscle: form.dataset.muscle, ...fields });
  });
  if (!saved) return fail(SAVE_ERROR);
  if (ui.tab === 'workout') { ui.liveId = id; fillDraft(id); }
  sheet.close(); render();
}

document.querySelector('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const raw = JSON.parse(await file.text());
    const next = normalizeData(raw, muscleIds);
    const skipped = skippedCount(raw, next);
    const lost = [
      [skipped.exercises, 'упражнение', 'упражнения', 'упражнений'], [skipped.sets, 'подход', 'подхода', 'подходов'],
      [skipped.marks, 'отметка дня', 'отметки дней', 'отметок дней'], [skipped.plan, 'запись плана', 'записи плана', 'записей плана'],
      [skipped.workouts, 'тренировка', 'тренировки', 'тренировок'],
      [skipped.programs, 'программа', 'программы', 'программ'],
      [skipped.body, 'замер', 'замера', 'замеров'],
    ].filter(([n]) => n > 0).map((args) => plural(...args)).join(', ');
    if (!confirm(`Заменить текущие записи копией? В ней: ${plural(next.exercises.length, 'упражнение', 'упражнения', 'упражнений')}, ${plural(next.sets.length, 'подход', 'подхода', 'подходов')}.${lost ? ` Не загрузятся, потому что повреждены или не подходят: ${lost}.` : ''}`)) return;
    // Файл с копией уже есть, поэтому напоминать о ней рано. В старых копиях нет настроек: оставляем текущие.
    const settings = { ...(raw.settings ? next : data).settings, backupAt: Date.now() };
    if (change((d) => Object.assign(d, next, { settings }))) { render(); toast('Копия загружена'); }
  } catch { toast('Не получилось: это не резервная копия приложения'); }
});

function refreshToday() {
  const today = dateKey();
  if (today === ui.today) return false;
  ui.today = today;
  return true;
}
// Другая вкладка сохранила записи: показываем их и здесь.
addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  store.refresh();
  data = store.data;
  if (ui.exerciseId && !findExercise(ui.exerciseId)) { ui.exerciseId = null; sheet.close(); }
  render();
});
/** Тренировку забыли завершить: закрываем её временем последнего подхода. */
function tidyForgotten() {
  const old = activeWorkout(data);
  if (!old || closeForgotten(data, Date.now()) === data) return false;
  if (!change((d) => Object.assign(d, closeForgotten(d, Date.now())))) return false;
  const done = data.workouts.find((w) => w.id === old.id);
  if (done) toast(`Прошлая тренировка завершена по последнему подходу: ${duration(done.end - done.start)}`);
  return true;
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const changed = [refreshToday(), tidyForgotten()];
  if (changed.includes(true)) render(); else tick();
});
// Календарь открыт в полночь: кнопка «Сегодня отмечено» относилась бы ко вчерашнему дню.
setInterval(() => { if (ui.tab === 'calendar' && refreshToday()) render(); }, 30000);

tidyForgotten();
render();
setInterval(tick, 1000);
navigator.storage?.persist?.();
onBackButton(() => {
  if (sheet.open) sheet.close();
  else if (ui.exerciseId) actions.back();
  else if (ui.tab !== 'workout') actions.tab('workout');
  else return false;
  return true;
});
// В приложении файлы и так лежат на телефоне, а кэш подсовывал бы прошлую версию.
if (!isApp && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
