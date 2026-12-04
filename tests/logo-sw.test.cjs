const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const source = readFileSync(require('node:path').join(__dirname, '../logo-sw.js'), 'utf8');

function worker(fetch, entries = new Map(), storageDenied = false) {
  const handlers = {};
  const key = request => typeof request === 'string' ? request : request.url ?? request.href;
  const cache = {
    match: async request => entries.get(key(request))?.clone(),
    put: async (request, response) => entries.set(key(request), response.clone()),
    delete: async request => entries.delete(key(request)),
  };
  const context = vm.createContext({
    self: { registration: { scope: 'https://example.com/highlights/' }, location: { origin: 'https://example.com' }, addEventListener: (name, fn) => { handlers[name] = fn; } },
    caches: { open: async () => { if (storageDenied) throw new Error('denied'); return cache; } },
    URL, Response, AbortSignal, fetch, Date,
  });
  vm.runInContext(source, context);
  return {
    entries,
    forget(target) {
      let result;
      handlers.message({ data: { type: 'forget-team-logo', url: target }, waitUntil: value => { result = value; } });
      return result;
    },
    request(overrides = {}) {
      let result;
      handlers.fetch({ request: { url: 'https://example.com/highlights/__team-logo__?url=https%3A%2F%2Fufa.ilovebasket.ru%2Fteam-logo%2F11', method: 'GET', destination: 'image', ...overrides }, respondWith: value => { result = value; } });
      return result;
    },
  };
}

test('эмблема кэшируется с первого запроса и после нового запуска worker не требует сети', async () => {
  let requests = 0;
  const fetch = async (target, options) => {
    requests++;
    assert.equal(target, 'https://ufa.ilovebasket.ru/team-logo/11');
    assert.equal(options.mode, 'no-cors');
    return new Response('logo');
  };
  const first = worker(fetch);
  const results = await Promise.all([first.request(), first.request()]);
  assert.deepEqual(await Promise.all(results.map(response => response.text())), ['logo', 'logo']);
  assert.equal(requests, 1);
  const reload = worker(fetch, first.entries);
  assert.equal(await (await reload.request()).text(), 'logo');
  assert.equal(requests, 1);
});

test('просроченная эмблема обновляется, при отсутствии сети остаётся старый кэш', async () => {
  const api = worker(async () => new Response('old'));
  await api.request();
  const stamp = [...api.entries.keys()].find(key => key.includes('cached-at='));
  api.entries.set(stamp, new Response('0'));
  const offline = worker(async () => { throw new Error('offline'); }, api.entries);
  assert.equal(await (await offline.request()).text(), 'old');
  const online = worker(async () => new Response('new'), api.entries);
  assert.equal(await (await online.request()).text(), 'new');
});

test('при запрете Cache API эмблемы загружаются; данные, аналитика и прочие изображения не перехватываются', async () => {
  const api = worker(async () => new Response('logo'), new Map(), true);
  assert.equal(await (await api.request()).text(), 'logo');
  assert.equal(api.request({ url: 'https://example.com/highlights/games/index.json', destination: '' }), undefined);
  assert.equal(api.request({ url: 'https://mc.yandex.ru/watch/1', destination: 'image' }), undefined);
  assert.equal(api.request({ url: 'https://example.com/highlights/logo.png' }), undefined);
});

test('битая эмблема удаляется из кэша и при следующем показе запрашивается заново', async () => {
  let requests = 0;
  const api = worker(async () => { requests++; return new Response('logo'); });
  await api.request();
  assert.equal(api.entries.size, 2);
  await api.forget('https://ufa.ilovebasket.ru/team-logo/11');
  assert.equal(api.entries.size, 0);
  await api.request();
  assert.equal(requests, 2);
});
