import {
  EFFORTS, byDay, dateKey, dayStatus, exerciseStats, isBetter, monthCells, normalizeData, parseKey,
  parseNumber, planFor, removeExercise, skippedCount, stepValue, togglePlanDay, validReps, validWeight,
} from './logic.js';
import { MUSCLES, bodyHtml } from './body.js';
import { isApp, onBackButton, openStorage, shareFile } from './platform.js';
import { createStore } from './store.js';
import {
  activeWorkout, clock, closeForgotten, deleteWorkout, duration, finishWorkout, setsOfWorkout,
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

function statsHtml(ex) {
  const { record, maxWeight, comfort, estimated } = exerciseStats(ex, data.sets);
  const comfortText = !comfort ? '—' : comfort.weight > 0 ? `${num(comfort.weight)} кг` : `${comfort.reps} повт.`;
  return `<dl class="stats">
    <div><dt>Рекорд</dt><dd>${record ? setText(record) : '—'}</dd></div>
    <div><dt>Макс. вес</dt><dd>${maxWeight ? `${num(maxWeight)} кг` : '—'}</dd></div>
    <div><dt>Комфортный</dt><dd>${estimated ? '≈ ' : ''}${comfortText}</dd></div>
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
    ${!muscle ? '<p class="hint">Нажми на мышцу, чтобы открыть её упражнения.</p>' : `
    <section>
      <div class="row"><h2>${muscle.name}</h2><button type="button" class="link" data-act="new-exercise" data-id="${muscle.id}">Добавить упражнение</button></div>
      ${list.map((e) => `<button type="button" class="card" data-act="open" data-id="${esc(e.id)}">
        <strong>${esc(e.name)}</strong>${statsHtml(e)}</button>`).join('')
        || '<p class="hint">Здесь пока пусто. Добавь первое упражнение, и появятся рекорд и рабочие веса.</p>'}
    </section>`}`;
}

const setRow = (s, i, removable) => `<li><span class="n">${i + 1}</span><b>${setText(s)}</b>
  <span class="effort ${s.effort}">${EFFORTS.find((e) => e.id === s.effort).label}</span>
  ${removable ? `<button type="button" class="x" data-act="del-set" data-id="${esc(s.id)}" aria-label="Удалить подход ${i + 1}">×</button>` : ''}</li>`;

/** Форма записи подхода: одна и та же в упражнении и в тренировке. */
function setForm(ex, number) {
  const d = ui.draft;
  const stepper = (field, label, step, mode) => `<div class="field"><label for="f-${field}">${label}</label>
    <div class="stepper"><button type="button" data-act="step" data-field="${field}" data-step="${-step}" aria-label="${label}: меньше">−</button>
    <input id="f-${field}" data-draft="${field}" inputmode="${mode}" autocomplete="off" placeholder="0" value="${esc(d[field])}">
    <button type="button" data-act="step" data-field="${field}" data-step="${step}" aria-label="${label}: больше">+</button></div></div>`;
  return `<form id="set-form" data-id="${esc(ex.id)}" novalidate>
      <h2>Подход ${number}</h2>
      <div class="two">${stepper('weight', 'Вес, кг', 2.5, 'decimal')}${stepper('reps', 'Повторы', 1, 'numeric')}</div>
      <fieldset><legend>Как было</legend><div class="efforts">${EFFORTS.map((e) =>
        `<label class="${e.id}"><input type="radio" name="effort" value="${e.id}" ${d.effort === e.id ? 'checked' : ''}><span>${e.label}</span></label>`).join('')}</div></fieldset>
      <button class="primary">Записать подход</button>
    </form>`;
}

function exerciseScreen(ex) {
  const days = byDay(setsOf(ex.id));
  const today = days.find(([d]) => d === ui.today)?.[1] ?? [];
  const past = days.filter(([d]) => d !== ui.today).slice(0, 12);
  return `<header class="row"><button type="button" class="link" data-act="back">‹ Назад</button>
      <button type="button" class="link" data-act="edit-exercise">Изменить</button></header>
    <h1>${esc(ex.name)}</h1>
    ${statsHtml(ex)}
    <div class="panel">${setForm(ex, today.length + 1)}</div>
    <section><h2>Сегодня${today.length ? `: ${plural(today.length, 'подход', 'подхода', 'подходов')}` : ''}</h2>
      ${today.length ? `<ol class="sets">${today.map((s, i) => setRow(s, i, true)).join('')}</ol>` : '<p class="hint">Подходов ещё нет.</p>'}</section>
    ${past.length ? `<section><h2>История</h2>${past.map(([date, sets]) =>
      `<h3>${niceDate(date)}</h3><ol class="sets">${sets.map((s, i) => setRow(s, i, false)).join('')}</ol>`).join('')}</section>` : ''}`;
}

// ---------- Тренировка ----------

const workoutTitle = (w) => w.muscles.map(muscleName).join(', ') || 'Тренировка';
const totalsHtml = (sets, ms) => {
  const { count, volume } = totals(sets);
  return `<dl class="stats"><div><dt>Время</dt><dd>${duration(ms)}</dd></div>
    <div><dt>Подходы</dt><dd>${count}</dd></div>
    <div><dt>Поднято</dt><dd>${volume ? `${volume.toLocaleString('ru-RU')} кг` : '—'}</dd></div></dl>`;
};

function startScreen() {
  const past = data.workouts.filter((w) => w.end).reverse();
  return `<header><h1>Тренировка</h1></header>
    ${bodyHtml(ui.pick)}
    ${chipsHtml('muscle', ui.pick)}
    <button type="button" class="primary" data-act="start">Начать тренировку</button>
    ${past.length && !ui.pick.length && past[0].muscles.length
      ? `<button type="button" class="secondary again" data-act="repeat">Повторить: ${workoutTitle(past[0])}</button>`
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
  return `<header class="live"><h1 class="clock" role="timer" aria-label="Время тренировки" data-clock="${workout.start}"></h1>
      <button type="button" class="secondary" data-act="finish">Завершить</button>
      <p>${count ? `Отдых <b data-clock="${sets.at(-1).ts}"></b> · ${plural(count, 'подход', 'подхода', 'подходов')}${volume ? ` · ${volume.toLocaleString('ru-RU')} кг` : ''}` : `Началась в ${time(workout.start)}`}</p></header>
    ${sections.map(({ muscle, exercises }) => `<section>
      <div class="row"><h2>${muscleName(muscle)}</h2><button type="button" class="link" data-act="new-exercise" data-id="${muscle}">Добавить упражнение</button></div>
      ${exercises.map((x) => liveExercise(workout, x)).join('') || '<p class="hint">Здесь пока нет упражнений. Добавь первое.</p>'}</section>`).join('')}
    <section><h2>Группы мышц</h2>
      ${sections.length ? '' : '<p class="hint">Выбери, что тренируешь, и появятся упражнения.</p>'}
      ${chipsHtml('live-muscle', sections.map((s) => s.muscle))}</section>`;
}

/** Обновляет часы, не перерисовывая экран: иначе сбивался бы ввод. */
function tick() {
  const now = Date.now();
  document.querySelectorAll('[data-clock]').forEach((el) => { el.textContent = clock(now - el.dataset.clock); });
}

const WEEK = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const STATUS = { done: 'тренировка', missed: 'пропуск', planned: 'по плану', '': '' };
const MARK = { done: '✓', missed: '✕', planned: '•', '': '' };

function calendarScreen() {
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
    <section><h2>Резервная копия</h2>
      <div class="two"><button type="button" class="secondary" data-act="export">Сохранить</button>
      <button type="button" class="secondary" data-act="import">Загрузить</button></div>
      <p class="hint">Записи хранятся только на этом телефоне.</p></section>`;
}

function render() {
  const ex = ui.tab === 'train' && findExercise(ui.exerciseId);
  const chips = main.querySelector('.chips')?.scrollLeft ?? 0;
  const live = activeWorkout(data);
  main.innerHTML = ui.tab === 'calendar' ? calendarScreen()
    : ui.tab === 'workout' ? (live ? liveScreen(live) : startScreen())
    : ex ? exerciseScreen(ex) : trainScreen();
  if (main.querySelector('.chips')) main.querySelector('.chips').scrollLeft = chips;
  document.querySelectorAll('[data-act="tab"]').forEach((b) =>
    b.toggleAttribute('aria-current', b.dataset.id === ui.tab));
  document.querySelector('#tab-clock').innerHTML = live ? `<small data-clock="${live.start}"></small>` : '';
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
  openSheet(`${sheetTitle(niceDate(workoutDay(workout)))}
    <p class="hint">${workoutTitle(workout)}, ${time(workout.start)}–${time(workout.end)}</p>
    ${totalsHtml(sets, workout.end - workout.start)}${setsByExercise(sets)}
    <button type="button" class="danger" data-act="del-workout" data-id="${esc(id)}">Удалить тренировку</button>`);
}

function daySheet(key) {
  const sets = data.sets.filter((s) => s.date === key).sort((a, b) => a.ts - b.ts);
  const workouts = data.workouts.filter((w) => w.end && workoutDay(w) === key);
  const status = dayStatus(data, key, ui.today);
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

function begin(muscles) {
  if (!change((d) => Object.assign(d, startWorkout(d, { id: uid(), start: Date.now(), muscles })))) return;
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
    if (ui.tab !== 'workout') ui.muscle = id;
    else ui.pick = ui.pick.includes(id) ? ui.pick.filter((m) => m !== id) : [...ui.pick, id];
    render();
  },
  start: () => begin(ui.pick),
  repeat: () => begin(data.workouts.findLast((w) => w.end).muscles),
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
    ui.draft[field] = num(stepValue(ui.draft[field], Number(step), field === 'reps' ? 1 : 0));
    main.querySelector(`[data-draft=${field}]`).value = ui.draft[field];
  },
  'del-set': (id) => {
    const removed = data.sets.find((s) => s.id === id);
    if (!change((d) => { d.sets = d.sets.filter((s) => s.id !== id); })) return;
    render();
    toast('Подход удалён', () => { change((d) => d.sets.push(removed)); render(); });
  },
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
  try { await shareFile(`trenirovki-${ui.today}.json`, JSON.stringify(data, null, 2)); }
  catch { toast('Не получилось сохранить копию'); }
}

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
  if (e.target.dataset.draft) ui.draft[e.target.dataset.draft] = e.target.value;
  if (e.target.name === 'effort') ui.draft.effort = e.target.value;
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'set-form') addSet(e.target.dataset.id);
  if (e.target.id === 'exercise-form') saveExercise(e.target);
});

function addSet(exerciseId) {
  refreshToday();
  const weight = ui.draft.weight.trim() === '' ? 0 : parseNumber(ui.draft.weight);
  const reps = parseNumber(ui.draft.reps);
  if (weight === null || !validWeight(weight)) return toast('Вес должен быть числом от 0 до 1000');
  if (reps === null || !validReps(reps)) return toast('Повторы должны быть целым числом от 1');
  const ex = findExercise(exerciseId);
  const live = activeWorkout(data);
  const { record } = exerciseStats(ex, data.sets);
  const set = {
    id: uid(), exerciseId: ex.id, date: live ? workoutDay(live) : ui.today,
    weight, reps, effort: ui.draft.effort, ts: Date.now(), ...(live && { workoutId: live.id }),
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
    ].filter(([n]) => n > 0).map((args) => plural(...args)).join(', ');
    if (!confirm(`Заменить текущие записи копией? В ней: ${plural(next.exercises.length, 'упражнение', 'упражнения', 'упражнений')}, ${plural(next.sets.length, 'подход', 'подхода', 'подходов')}.${lost ? ` Не загрузятся, потому что повреждены или не подходят: ${lost}.` : ''}`)) return;
    if (change((d) => Object.assign(d, next))) { render(); toast('Копия загружена'); }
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
