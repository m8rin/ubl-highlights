const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

// Запускаем функции приложения без стартового HTTP-запроса и браузера.
const source = readFileSync(require('node:path').join(__dirname, '../app.js'), 'utf8').replace(/\nvoid render\(\);\s*$/, '');
class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.events = {}; this.style = { setProperty() {} }; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(key, value) { this.attrs[key] = value; }
  addEventListener(key, callback) { this.events[key] = callback; }
}
function app(fetch = async () => { throw new Error('offline'); }, browser = {}) {
  const root = new Element('main');
  const context = vm.createContext({
    document: { getElementById: () => root, createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag) },
    window: { addEventListener() {}, scrollTo() {} }, location: { hash: '#/' }, requestAnimationFrame() {}, fetch, AbortSignal, console, ...browser,
  });
  vm.runInContext(source, context);
  return { ...vm.runInContext('({ state, normalize, gameTime, compareGames, enrichGame, enrichGames, calendarFor, renderList, renderResults, renderGame, sorted, render })', context), root };
}
const json = value => ({ ok: true, json: async () => value });
const game = (gameId = 1, extra = {}) => ({ gameId, date: '2026-11-29', teams: [{ name: 'Дом', score: 56 }, { name: 'Гости', score: 87 }], ...extra });
const online = (extra = {}) => ({ Online: { GameID: 1 }, GameDate: '29.11.2026', HasTime: true, GameTime: '13.00', GameTeams: [
  { TeamID: 22, TeamName: { CompTeamNameRu: 'Гости' } }, { TeamID: 11, TeamName: { CompTeamNameRu: 'Дом' } },
], ...extra });
const plain = value => JSON.parse(JSON.stringify(value));

test('время: полночь, формат источника и некорректные значения', () => {
  const { gameTime } = app();
  assert.equal(gameTime('00:00'), '00:00');
  assert.equal(gameTime(' 13.00 '), '13:00');
  for (const value of ['24:00', '13:60', '', null, '13:00:00']) assert.equal(gameTime(value), null);
});

test('даты идут от новых к старым, внутри дня — по времени; неизвестное время последнее', () => {
  const { compareGames } = app();
  const rows = [game(1, { time: null }), game(2, { time: '16:00' }), game(3, { time: '09:00' }), game(4, { date: '2026-11-28', time: '08:00' }), game(5, { time: '16:00' })];
  assert.deepEqual(rows.sort(compareGames).map(row => row.gameId), [3, 2, 5, 1, 4]);
});

test('старые JSON и явно переданные метаданные остаются совместимыми', () => {
  const { normalize } = app();
  const old = normalize(game(), 1);
  assert.equal(old.time, null);
  assert.deepEqual(plain(old.teams[0].players), []);
  const current = normalize(game(1, { time: '16:00', teams: [{ name: 'Дом', score: 0, teamId: 11, logo: 'https://example.com/logo.png' }] }), 1);
  assert.equal(current.time, '16:00');
  assert.equal(current.teams[0].score, 0);
  assert.equal(current.teams[0].teamId, 11);
  assert.equal(current.teams[0].logo, 'https://example.com/logo.png');
});

test('метаданные кэшируются между списком и матчем; порядок команд источника не меняет эмблемы', async () => {
  let requests = 0;
  const api = app(async () => { requests++; return json(online()); });
  const list = api.normalize(game(), 1);
  const detail = api.normalize(game(1, { time: '14:00' }), 1);
  await Promise.all([api.enrichGame(list), api.enrichGame(detail)]);
  assert.equal(requests, 1);
  assert.equal(list.time, '13:00');
  assert.equal(detail.time, '14:00');
  assert.deepEqual(plain(list.teams.map(team => [team.teamId, team.score])), [[11, 56], [22, 87]]);
});

test('ID команд и время сохраняются после перезагрузки; просроченный кэш обновляется', async () => {
  const entries = new Map();
  const browser = { localStorage: { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) } };
  let requests = 0;
  const fetch = async () => { requests++; return json(online()); };
  for (let reload = 0; reload < 2; reload++) {
    const api = app(fetch, browser);
    const row = api.normalize(game(), 1);
    await api.enrichGame(row);
    assert.equal(row.time, '13:00');
    assert.equal(row.teams[0].teamId, 11);
  }
  assert.equal(requests, 1);
  const entry = JSON.parse(entries.get('ubl-metadata-v1:1'));
  entries.set('ubl-metadata-v1:1', JSON.stringify({ ...entry, savedAt: 0 }));
  const api = app(fetch, browser);
  await api.enrichGame(api.normalize(game(), 1));
  assert.equal(requests, 2);
});

test('повреждённое или запрещённое хранилище не мешает загрузке метаданных', async () => {
  for (const localStorage of [
    { getItem: () => '{broken', setItem() {} },
    { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } },
  ]) {
    const api = app(async () => json(online()), { localStorage });
    const row = api.normalize(game(), 1);
    await api.enrichGame(row);
    assert.equal(row.teams[0].teamId, 11);
  }
});

test('чужая игра/дата, отсутствие времени и недоступный источник не подставляют ложные данные', async () => {
  for (const payload of [online({ Online: { GameID: 2 } }), online({ GameDate: '28.11.2026' }), online({ HasTime: false })]) {
    const api = app(async () => json(payload));
    const row = api.normalize(game(), 1);
    await api.enrichGame(row);
    assert.equal(row.time, null);
    assert.equal(row.teams[0].score, 56);
  }
  const api = app();
  const row = api.normalize(game(), 1);
  await api.enrichGame(row);
  assert.equal(row.time, null);
  assert.equal(row.teams[0].name, 'Дом');
});

test('подгрузка большого игрового дня ограничена четырьмя запросами одновременно', async () => {
  let active = 0, peak = 0;
  const api = app(async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return json(online());
  });
  await api.enrichGames(Array.from({ length: 12 }, (_, i) => api.normalize(game(i + 1), i + 1)));
  assert.equal(peak, 4);
});

test('календарь содержит только игровые даты дивизиона, пропускает пустые дни и сохраняет выбор', () => {
  const api = app();
  const index = [game(1, { date: '2026-12-01', division: 'start' }), game(2, { date: '2026-12-05', division: 'start' }), game(3, { date: '2026-12-05', division: 'start' }), game(4, { date: '2026-12-03', division: 'razvitie' })];
  let selected;
  let calendar = api.calendarFor(index, 'start', date => { selected = date; });
  assert.equal(api.state.date, 'all');
  assert.deepEqual(calendar.children[2].children.map(button => button.attrs.title), ['01.12.2026', '05.12.2026']);
  assert.equal(calendar.children[0].attrs['aria-pressed'], 'true');
  assert.equal(calendar.children[3].attrs.disabled, '');
  calendar.children[1].events.click();
  assert.equal(selected, '2026-12-05');
  calendar.children[2].children[0].events.click();
  assert.equal(selected, '2026-12-01');
  api.state.date = selected;
  calendar = api.calendarFor(index, 'start', () => {});
  assert.equal(api.state.date, '2026-12-01');
  assert.equal(calendar.children[1].attrs.disabled, '');
  api.calendarFor(index, 'razvitie', () => {});
  assert.equal(api.state.date, 'all');
});

test('выбор дивизиона сбрасывает дату на все, возврат к тому же дивизиону сохраняет дату', () => {
  const api = app();
  const index = [api.normalize(game(1, { division: 'start' }), 1), api.normalize(game(2, { division: 'razvitie' }), 2)];
  api.renderList(index, 'start');
  assert.equal(api.state.date, 'all');
  api.state.date = '2026-11-29';
  api.renderList(index, 'start');
  assert.equal(api.state.date, '2026-11-29');
  api.renderList(index, 'razvitie');
  assert.equal(api.state.date, 'all', 'даже общая для двух дивизионов дата сбрасывается');
});

test('фильтры даты, дивизиона и поиска применяются вместе; все даты возвращают оба дня', () => {
  const api = app();
  const index = [api.normalize(game(1, { division: 'start' }), 1), api.normalize(game(2, { division: 'start', date: '2026-11-28' }), 2), api.normalize(game(3, { division: 'razvitie' }), 3)];
  const box = new Element('div');
  api.state.date = '2026-11-29';
  api.renderResults(box, index, 'start', false);
  assert.equal(box.children[1].children.length, 1);
  assert.equal(box.children[1].children[0].attrs.href, '#/game/1');
  api.state.date = 'all';
  api.renderResults(box, index, 'start', false);
  assert.equal(box.children.length, 4);
  api.state.query = 'Несуществующая команда';
  api.renderResults(box, index, 'start', false);
  assert.equal(box.children[0].children[0], 'Ничего не найдено.');
});

test('сортировка игроков по очкам сохранена, при равенстве — по номеру', () => {
  const { sorted } = app();
  assert.deepEqual(plain(sorted([{ number: '9', points: 10 }, { number: '3', points: 10 }, { number: '4', points: 20 }, { number: '1' }]).map(p => p.number)), ['4', '3', '9', '1']);
});

test('предупреждение содержит новый текст, лучший скорер и выделение игроков удалены', () => {
  const api = app();
  const fixture = api.normalize(game(1, { missing: 5, teams: [{ name: 'Дом', score: 20, players: [{ name: 'Игрок', number: '1', points: 20 }] }, { name: 'Гости', score: 10 }] }), 1);
  api.renderGame(fixture);
  const nodes = [];
  const walk = node => { if (typeof node === 'string') return node; nodes.push(node); return node.children.map(walk).join(''); };
  const text = walk(api.root);
  assert.ok(text.includes('Часть хайлайтов отсутствует или нарезана неточно: обнаружены проблемы со статистикой, таймкоды бросков не совпадают с трансляцией'));
  assert.ok(!text.includes('Лучший скорер'));
  assert.ok(!text.includes('Бросков без видео:'));
  assert.ok(nodes.filter(node => node.tag === 'tr').every(node => !node.className));
});
