import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../store.js';

const KEY = 'k';
const ex = (id) => ({ id, name: id, muscle: 'chest', record: null, comfort: null });
const set = (id, exerciseId = 'a') => ({ id, exerciseId, date: '2026-12-01', weight: 50, reps: 5, effort: 'easy', ts: 1 });
const add = (id) => (d) => { d.exercises.push(ex(id)); };

function fakeStorage() {
  const map = new Map();
  return {
    full: false,
    getItem: (k) => map.get(k) ?? null,
    setItem(k, v) { if (this.full) throw new Error('QuotaExceededError'); map.set(k, v); },
  };
}
const open = (storage) => createStore(() => storage, KEY, ['chest']);
const names = (store) => store.data.exercises.map((e) => e.id);

test('записи переживают перезапуск', () => {
  const storage = fakeStorage();
  assert.equal(open(storage).change(add('a')), true);
  assert.deepEqual(names(open(storage)), ['a']);
});
test('память переполнена: change сообщает о сбое, лишнего на экране нет', () => {
  const storage = fakeStorage();
  const store = open(storage);
  store.change(add('a'));
  storage.full = true;
  assert.equal(store.change((d) => d.sets.push(set('s'))), false);
  assert.equal(store.data.sets.length, 0);
  storage.full = false;
  assert.equal(store.change((d) => d.sets.push(set('s'))), true);
  assert.equal(open(storage).data.sets.length, 1);
});
test('две вкладки не затирают записи друг друга', () => {
  const storage = fakeStorage();
  const one = open(storage), two = open(storage);
  one.change(add('a'));
  two.change(add('b'));
  assert.deepEqual(names(two), ['a', 'b']);
  one.refresh();
  assert.deepEqual(names(one), ['a', 'b']);
});
test('подход без упражнения не попадает в записи', () => {
  const store = open(fakeStorage());
  store.change((d) => d.sets.push(set('s', 'удалённое')));
  assert.equal(store.data.sets.length, 0);
});
test('повреждённые записи откладываются', () => {
  const storage = fakeStorage();
  storage.setItem(KEY, '{обрыв');
  const store = open(storage);
  assert.deepEqual(names(store), []);
  store.change(add('a'));
  assert.equal(storage.getItem(`${KEY}-broken`), '{обрыв');
});
test('память очистили при открытом приложении: записи с экрана сохраняются снова', () => {
  const storage = fakeStorage();
  const store = open(storage);
  store.change(add('a'));
  storage.setItem(KEY, '');
  store.refresh();
  store.change(add('b'));
  assert.deepEqual(names(open(storage)), ['a', 'b']);
});
test('память браузера запрещена: приложение открывается, change сообщает о сбое', () => {
  const store = createStore(() => { throw new Error('SecurityError'); }, KEY, ['chest']);
  assert.deepEqual(names(store), []);
  assert.equal(store.change(add('a')), false);
});
