import test from 'node:test';
import assert from 'node:assert/strict';

let copy = 0;
/** Загружает platform.js так, будто он запущен в приложении с такими плагинами. */
async function inApp(Plugins) {
  globalThis.Capacitor = { isNativePlatform: () => true, Plugins };
  try { return await import(`../platform.js?${copy++}`); } finally { delete globalThis.Capacitor; }
}

test('приложение: записи читаются из Preferences и сохраняются туда же', async () => {
  const saved = new Map([['k', 'старое']]);
  const p = await inApp({ Preferences: {
    get: async ({ key }) => ({ value: saved.get(key) ?? null }), set: async ({ key, value }) => { saved.set(key, value); } } });
  const storage = (await p.openStorage('k', assert.fail))();
  assert.equal(storage.getItem('k'), 'старое');
  storage.setItem('k', 'новое');
  assert.deepEqual([storage.getItem('k'), saved.get('k'), storage.getItem('нет')], ['новое', 'новое', null]);
});
test('приложение: сбой записи доходит до пользователя', async () => {
  let failed = 0;
  const p = await inApp({ Preferences: { get: async () => ({ value: null }), set: async () => { throw new Error('нет места'); } } });
  (await p.openStorage('k', () => { failed++; }))().setItem('k', '1');
  await new Promise((r) => setTimeout(r));
  assert.equal(failed, 1);
});
test('приложение: если записи не прочитались, пустые их не затрут', async () => {
  const p = await inApp({ Preferences: { get: async () => { throw new Error('сбой'); }, set: async () => assert.fail('запись запрещена') } });
  assert.throws(await p.openStorage('k', () => {}));
});
test('приложение: отмена «Поделиться» не ошибка, настоящая ошибка видна', async () => {
  const app = (message) => inApp({ Filesystem: { writeFile: async () => ({ uri: 'file://x' }) }, Share: { share: async () => { throw new Error(message); } } });
  await (await app('Share canceled')).shareFile('a.json', '{}');
  await assert.rejects(async () => (await app('No activity')).shareFile('a.json', '{}'));
});
test('сайт: обычная память браузера', async () => {
  const p = await import(`../platform.js?${copy++}`);
  assert.equal(p.isApp, false);
});
