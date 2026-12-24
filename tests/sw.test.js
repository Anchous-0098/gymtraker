// Прогоняет sw.js с поддельными кэшем и сетью.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const source = readFileSync(new URL('sw.js', root), 'utf8');
const BASE = 'http://app/';
const PAGE = ['', 'styles.css', 'app.js', 'logic.js', 'body.js'];

class FakeRequest {
  constructor(url, { mode = 'cors' } = {}) { Object.assign(this, { url: new URL(url.url ?? url, BASE).href, method: 'GET', mode }); }
}

async function start() {
  const net = { version: 'v1', broken: null };
  const handlers = {}, stores = new Map();
  const fetch = async (r) => {
    const { url } = new FakeRequest(r);
    if (net.broken?.test(url)) throw new TypeError('нет сети');
    return { ok: true, version: net.version, body: net.version, clone() { return this; } };
  };
  const open = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const map = stores.get(name);
    return {
      addAll: async (list) => { // как в браузере: всё или ничего
        const got = await Promise.all(list.map(async (r) => [new FakeRequest(r).url, await fetch(r)]));
        for (const [url, response] of got) map.set(url, response);
      },
      match: async (r) => map.get(new FakeRequest(r).url),
      put: async (r, response) => { map.set(new FakeRequest(r).url, response); },
      keys: async () => [...map.keys()].map((url) => new FakeRequest(url)),
    };
  };
  vm.runInNewContext(source, {
    URL, fetch, Headers, Response: class { constructor(body, { headers }) { Object.assign(this, { version: body, headers }); } }, Request: FakeRequest, location: { origin: new URL(BASE).origin },
    caches: { open: async (n) => open(n), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) },
    self: { addEventListener: (name, fn) => { handlers[name] = fn; }, skipWaiting() {}, clients: { claim() {} } },
  });
  const fire = async (name, request) => {
    const work = []; let answer;
    handlers[name]({ request, waitUntil: (p) => work.push(p), respondWith: (p) => { answer = p; } });
    const response = await answer;
    await Promise.all(work);
    return response;
  };
  await fire('install'); await fire('activate');
  /** Открывает приложение и возвращает версии файлов, которые получила страница. */
  const launch = async () => {
    const versions = [];
    for (const f of PAGE) versions.push((await fire('fetch', new FakeRequest(f, { mode: f ? 'cors' : 'navigate' }))).version);
    return [...new Set(versions)];
  };
  return { net, launch, file: (f) => fire('fetch', new FakeRequest(f)) };
}

test('обрыв связи при обновлении не смешивает версии', async () => {
  const { net, launch } = await start();
  Object.assign(net, { version: 'v2', broken: /logic|body/ });
  assert.deepEqual(await launch(), ['v1']);
  net.broken = /./;
  assert.deepEqual(await launch(), ['v1']);
});
test('обновление включается целиком со следующего запуска', async () => {
  const { net, launch } = await start();
  net.version = 'v2';
  assert.deepEqual(await launch(), ['v1']);
  net.broken = /./;
  assert.deepEqual(await launch(), ['v2']);
  assert.deepEqual(await launch(), ['v2']);
});
test('браузер не держит файлы из кэша в своей памяти', async () => {
  const { file } = await start();
  assert.equal((await file('app.js')).headers.get('Cache-Control'), 'no-store');
});
test('все скрипты приложения доступны без интернета', () => {
  const files = source.match(/const FILES = \[(.*)\]/)[1];
  for (const f of readdirSync(root).filter((n) => n.endsWith('.js') && n !== 'sw.js')) assert.ok(files.includes(`'${f}'`), f);
});
