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
  focus() { this.focused = true; }
  select() { this.selected = true; }
}
function app(fetch = async () => { throw new Error('offline'); }, browser = {}) {
  const root = new Element('main');
  const context = vm.createContext({
    document: { getElementById: () => root, createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag) },
    window: { addEventListener() {}, scrollTo() {} }, location: { hash: '#/' }, requestAnimationFrame() {}, fetch, AbortSignal, console, ...browser,
  });
  vm.runInContext(source, context);
  return { ...vm.runInContext('({ state, normalize, gameTime, compareGames, enrichGame, enrichGames, calendarFor, renderList, renderResults, renderGame, sorted, render, profileKey, profileRoute, collectProfiles, playerTotals, renderPlayer, renderTeam, renderDirectory, ensureAllGames, loadGame, shareProfile, ensureProfileIndex, ensureSearchIndex, matches, favoriteButton, favoriteGame, leaderboardRows, updateBadge })', context), root };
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

test('внутри даты дивизионы идут Претенденты → Развитие → Старт, каждый начинается отдельным рядом', () => {
  const api = app();
  const index = [
    game(1, { division: 'start', time: '09:00' }),
    game(2, { division: 'pretend', time: '16:00' }),
    game(3, { division: 'razvitie', time: '08:00' }),
    game(4, { division: 'pretend', time: '10:00' }),
    game(5, { division: 'pretend', time: null }),
    game(6, { division: 'start', time: '07:00', date: '2026-11-30' }),
    game(7, { division: '', time: '06:00' }),
  ].map(row => api.normalize(row, row.gameId));
  assert.deepEqual([...index].sort(api.compareGames).map(row => row.gameId), [6, 4, 2, 5, 3, 1, 7]);
  const box = new Element('div');
  api.state.date = '2026-11-29';
  api.renderResults(box, index, 'all', false);
  const groups = box.children.slice(1);
  assert.deepEqual(groups.map(group => group.attrs['aria-label']), ['Претенденты', 'Развитие', 'Старт', 'Без дивизиона']);
  assert.deepEqual(groups.map(group => group.children.map(card => card.attrs.href)), [['#/game/4', '#/game/2', '#/game/5'], ['#/game/3'], ['#/game/1'], ['#/game/7']]);
  api.renderResults(box, index, 'pretend', false);
  assert.equal(box.children.length, 2);
  assert.equal(box.children[1].children.length, 3);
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

const nodesIn = root => {
  const result = [];
  const visit = node => { if (!node || typeof node === 'string') return; result.push(node); node.children.forEach(visit); };
  visit(root);
  return result;
};
const textIn = node => typeof node === 'string' ? node : node.children.map(textIn).join('');
function profileFixture(api) {
  const rows = [
    game(1, { division: 'start', teams: [{ name: 'Дом', score: 20, players: [{ name: 'Фёдор Иванов', number: '1', points: 10, fg2: 2, fg2a: 4, fg3: 2, fg3a: 5, ft: 0, fta: 0, url: 'https://disk.yandex.ru/i/one' }] }, { name: 'Гости', score: 10 }] }),
    game(2, { date: '2026-11-28', teams: [{ name: 'Гости', score: 40, players: [{ name: '  федор   иванов ', number: '99', points: 20, fg2: 7, fg2a: 8, fg3: 2, fg3a: 4, ft: 0, fta: 0, url: 'javascript:alert(1)' }] }, { name: 'Дом', score: 30, players: [{ name: 'Другой Игрок', points: 30 }] }] }),
    game(3, { date: '2026-11-27', teams: [{ name: 'Дом', score: null, players: [{ name: 'Фёдор Иванов', number: '2' }] }, { name: 'Гости', score: null }] }),
  ];
  api.state.index = rows.map(row => api.normalize({ ...row, teams: row.teams.map(({ players, ...team }) => team) }, row.gameId));
  rows.forEach(row => api.state.games.set(String(row.gameId), api.normalize(row, row.gameId)));
  return api.collectProfiles();
}

test('профиль объединяет полное имя с разными номерами и командами, не завися от регистра и ё', () => {
  const api = app();
  const { players, teams } = profileFixture(api);
  assert.equal(players.size, 2);
  assert.equal(players.get('федор иванов').entries.length, 3);
  assert.deepEqual(plain(players.get('федор иванов').entries.map(entry => entry.game.gameId)), [1, 2, 3]);
  assert.equal(teams.get('дом').players.get('федор иванов').entries.length, 2);
  assert.equal(teams.get('гости').players.get('федор иванов').entries.length, 1);
  assert.equal(teams.get('дом').entries.length, 3);
  const route = api.profileRoute('player', '  Фёдор / Иванов & <x>  ');
  assert.equal(route.split('/').length, 3);
  assert.equal(decodeURIComponent(route.split('/')[2]), 'федор / иванов & <x>');
});

test('суммы, среднее, рекорд и процент считаются по доступным данным; нули не теряются', () => {
  const api = app();
  const profile = profileFixture(api).players.get('федор иванов');
  const stats = api.playerTotals(profile.entries);
  assert.equal(stats.games, 3);
  assert.equal(stats.total.points, 30);
  assert.equal(stats.average, 15, 'матч без статистики не считается нулевым');
  assert.equal(stats.best, 20);
  assert.equal(stats.videos, 1, 'опасные URL не становятся хайлайтами');
  assert.equal(stats.percentages[0], 75, '9 из 12, а не среднее процентов отдельных матчей');
  assert.equal(stats.percentages[3], null, 'ноль попыток — отсутствие процента');
  const empty = api.playerTotals([{ game: { gameId: 1 }, player: {} }]);
  assert.equal(empty.total.points, null);
  assert.equal(empty.average, null);
  const zero = api.playerTotals([{ game: { gameId: 1 }, player: { points: 0 } }]);
  assert.equal(zero.average, 0);
});

test('проценты используют только полные пары попаданий и попыток', () => {
  const api = app();
  const stats = api.playerTotals([
    { game: { gameId: 1 }, player: { fg2: 2, fg2a: 4 } },
    { game: { gameId: 2 }, player: { fg2: 20 } },
  ]);
  assert.equal(stats.percentages[0], 50);
  assert.equal(stats.percentages[2], null, 'без данных трёхочковых общий процент неизвестен');
});

test('профиль показывает все матчи и видео, ссылки на команды и предупреждения', () => {
  const api = app();
  const profile = profileFixture(api).players.get('федор иванов');
  profile.entries[0].player.missing = 2;
  api.renderPlayer(profile);
  const nodes = nodesIn(api.root);
  assert.ok(textIn(api.root).includes('Статистика по матчам'));
  assert.ok(textIn(api.root).includes('Все хайлайты'));
  assert.ok(textIn(api.root).includes('Часть хайлайтов отсутствует или нарезана неточно'));
  assert.ok(nodes.some(node => node.attrs.href === api.profileRoute('team', 'Дом')));
  assert.ok(nodes.some(node => node.attrs.href === '#/game/3'));
  assert.ok(nodes.every(node => !String(node.attrs.href).startsWith('javascript:')));
  assert.deepEqual(nodes.filter(node => node.className === 'metric').map(textIn), ['3Матча', '1Видео']);
  assert.deepEqual(nodes.find(node => node.className === 'section-nav').children.map(textIn), ['Матчи', 'Команды', 'Игроки']);
});

test('профиль команды показывает только количество матчей в сводке', () => {
  const api = app();
  const profile = profileFixture(api).teams.get('дом');
  api.renderTeam(profile);
  const metrics = nodesIn(api.root).filter(node => node.className === 'metric');
  assert.deepEqual(metrics.map(textIn), ['3Матчи']);
  assert.ok(nodesIn(api.root).some(node => node.attrs.href === api.profileRoute('player', 'Фёдор Иванов')));
  assert.ok(textIn(api.root).includes('Все матчи и хайлайты'));
});

test('команды фильтруются по дивизиону и поиску, счётчики учитывают уникальные команды', () => {
  const api = app();
  const rows = [
    game(1, { division: 'start', teams: [{ name: 'Дом' }, { name: 'Гости' }] }),
    game(2, { division: 'start', teams: [{ name: 'Дом' }, { name: 'Гости' }] }),
    game(3, { division: 'razvitie', teams: [{ name: 'Дом' }, { name: 'Новая' }] }),
    game(4, { teams: [{ name: 'Без дивизиона' }] }),
  ];
  api.state.index = rows.map(row => api.normalize(row, row.gameId));
  const { teams } = api.collectProfiles();
  api.renderDirectory('team', teams, 'start');
  let nodes = nodesIn(api.root);
  const tabs = nodes.find(node => node.attrs['aria-label'] === 'Дивизионы команд');
  assert.deepEqual(tabs.children.map(textIn), ['Все4', 'Развитие2', 'Старт2', 'Без дивизиона1']);
  assert.equal(tabs.children.find(node => node.attrs['aria-current'] === 'page').attrs.href, '#/teams/start');
  const box = nodes.find(node => node.className === 'profile-grid');
  assert.equal(box.children.length, 2);
  assert.ok(box.children.every(node => textIn(node).includes('Матчи: 2')));
  assert.ok(box.children.every(node => !textIn(node).includes('игроков')));
  const input = nodes.find(node => node.tag === 'input');
  input.value = 'новая'; input.events.input();
  assert.equal(textIn(box), 'Ничего не найдено.');
  input.value = 'дом'; input.events.input();
  assert.equal(box.children.length, 1);
  api.renderTeam(teams.get('дом'));
  assert.ok(nodesIn(api.root).some(node => node.className === 'back' && node.attrs.href === '#/teams/start'));
  api.renderDirectory('team', teams, 'none');
  assert.equal(nodesIn(api.root).find(node => node.className === 'profile-grid').children.length, 1);
  api.renderDirectory('team', teams, 'unknown');
  assert.equal(nodesIn(api.root).find(node => node.className === 'profile-grid').children.length, 4);
});

test('список игроков ищет по имени и команде, пустой поиск возвращает всех', () => {
  const api = app();
  const { players } = profileFixture(api);
  api.renderDirectory('player', players);
  const nodes = nodesIn(api.root);
  const input = nodes.find(node => node.tag === 'input');
  const box = nodes.find(node => node.className === 'profile-grid');
  input.value = ' Федор ';
  input.events.input();
  assert.equal(box.children.length, 1);
  input.value = 'гости';
  input.events.input();
  assert.equal(box.children.length, 1);
  input.value = 'нет такого';
  input.events.input();
  assert.equal(textIn(box), 'Ничего не найдено.');
  input.value = '';
  input.events.input();
  assert.equal(box.children.length, 2);
});

test('прямая ссылка открывает профиль при холодной загрузке, неизвестный профиль показывает понятное состояние', async () => {
  const route = '#/player/' + encodeURIComponent('федор иванов');
  const api = app(async path => json(path === 'games/index.json'
    ? [game()]
    : game(1, { teams: [{ name: 'Дом', players: [{ name: 'Фёдор Иванов', points: 5 }] }] })), { location: { hash: route } });
  await api.render();
  assert.ok(nodesIn(api.root).some(node => node.tag === 'h1' && textIn(node) === 'Фёдор Иванов'));
  assert.ok(!textIn(api.root).includes('Профиль игрока'));
  const missing = app(async () => json([]), { location: { hash: '#/player/unknown' } });
  await missing.render();
  assert.ok(textIn(missing.root).includes('Профиль не найден'));
});

test('неполная загрузка видна пользователю; повторный запрос загружает только пропущенные матчи', async () => {
  let unavailable = true;
  const requests = [];
  const api = app(async path => {
    requests.push(path);
    if (path === 'games/index.json') return json([game(1), game(2)]);
    if (path === 'games/2.json' && unavailable) throw new Error('offline');
    return json(game(path.includes('/2.') ? 2 : 1, { teams: [{ name: 'Дом', players: [{ name: 'Игрок', points: 0 }] }] }));
  }, { location: { hash: '#/players' } });
  await api.render();
  assert.ok(textIn(api.root).includes('Не удалось загрузить матчи: 1'));
  unavailable = false;
  await api.render();
  assert.ok(!textIn(api.root).includes('Не удалось загрузить матчи'));
  assert.equal(requests.filter(path => path === 'games/1.json').length, 1);
  assert.equal(requests.filter(path => path === 'games/2.json').length, 2);
});

test('общая загрузка ограничена четырьмя запросами и не дублирует одновременно открытый матч', async () => {
  let active = 0, peak = 0;
  const requests = [];
  const api = app(async path => {
    requests.push(path);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return json(game());
  });
  api.state.index = Array.from({ length: 12 }, (_, i) => api.normalize(game(i + 1), i + 1));
  await Promise.all([api.ensureAllGames(), api.loadGame(1)]);
  assert.ok(peak <= 4);
  assert.equal(requests.filter(path => path === 'games/1.json').length, 1);
  assert.equal(api.state.games.size, 12);
});

test('кнопка профиля копирует постоянную ссылку, при отказе даёт выделенное поле', async () => {
  let copied;
  const route = '#/player/' + encodeURIComponent('федор иванов');
  const browser = { location: { href: 'https://example.com/highlights/#/players', hash: '#/players' }, URL,
    navigator: { clipboard: { writeText: async value => { copied = value; } } } };
  const api = app(undefined, browser);
  const share = api.shareProfile(route);
  await share.children[0].events.click();
  assert.equal(copied, `https://example.com/highlights/${route}`);
  assert.ok(textIn(share).includes('Ссылка скопирована'));
  browser.navigator.clipboard.writeText = async () => { throw new Error('denied'); };
  await share.children[0].events.click();
  const input = nodesIn(share).find(node => node.tag === 'input');
  assert.equal(input.attrs.value, copied);
  assert.ok(input.selected && input.focused);
});

test('кнопка инфографики передаёт открытый матч генератору', () => {
  const calls=[];
  const api=app(undefined,{window:{addEventListener(){},scrollTo(){},ublMatchCards:{open:g=>calls.push(g)}}});
  const fixture=api.normalize(game(),1);
  api.renderGame(fixture);
  const button=nodesIn(api.root).find(node=>node.tag==='button'&&textIn(node)==='Инфографика матча');
  assert.ok(button);button.events.click();assert.equal(calls.length,1);assert.equal(calls[0],fixture);
});

test('ID: тёзки разделены, изменение имени не разделяет игрока, ссылки используют ID', () => {
  const api=app();
  const fixtures=[game(1,{teams:[{name:'Дом',players:[{name:'Иванов Иван',personId:11,points:5,aliases:['Старая фамилия Иван']},{name:'Иванов Иван',personId:22,points:8}]}]}),
    game(2,{date:'2026-11-28',teams:[{name:'Гости',players:[{name:'Иванов И.',personId:11,points:7}]}]})];
  api.state.index=fixtures.map(g=>api.normalize(g,g.gameId));
  for(const g of fixtures)api.state.games.set(String(g.gameId),api.normalize(g,g.gameId));
  const profiles=api.collectProfiles().players;
  assert.equal(api.profileRoute('player','Старая фамилия Иван'),'#/player/11');
  assert.equal(profiles.size,2);assert.equal(profiles.get('11').entries.length,2);assert.equal(profiles.get('22').entries.length,1);
  assert.equal(api.profileRoute('player','Иванов Иван',22),'#/player/22');
  assert.equal(api.profileRoute('player','Иванов И.'),'#/player/11');
  assert.notEqual(api.profileRoute('player','Иванов Иван'),'#/player/11','неоднозначное имя не выбирает одного тёзку');
});

test('индекс: профиль открывается двумя запросами, без загрузки отдельных файлов матчей', async()=>{
  const calls=[],raw=game(1,{teams:[{name:'Дом',players:[{personId:11,name:'Игрок Иван',points:7,photo:'assets/cards/people/11-1.jpg'}]}]});
  const api=app(async url=>{calls.push(url);if(url==='profiles/matches.json')return json({version:1,games:[game()]});if(url==='profiles/index.json')return json({version:1,games:[raw]});throw Error('Лишний запрос: '+url);},{location:{hash:'#/player/11'}});
  await api.render();
  assert.ok(textIn(api.root).includes('Игрок'));assert.deepEqual(calls,['profiles/matches.json','profiles/index.json']);
});

test('ID: старая ссылка полного тёзки показывает выбор, а не случайный профиль',async()=>{
  const raw=game(1,{teams:[{name:'Дом',players:[{personId:11,name:'Иванов Иван',points:7}]},{name:'Гости',players:[{personId:22,name:'Иванов Иван',points:8}]}]});
  const api=app(async url=>json(url==='games/index.json'?[game()]:{version:1,games:[raw]}),{location:{hash:'#/player/'+encodeURIComponent('иванов иван')}});
  await api.render();assert.ok(textIn(api.root).includes('Выберите игрока'));
  const links=nodesIn(api.root).filter(n=>n.className==='profile-card directory-card').map(n=>n.attrs.href);
  assert.deepEqual(links,['#/player/11','#/player/22']);
});

test('избранное: ID игрока сохраняется, Избранное фильтруют по игроку и команде',()=>{
  const storage=new Map();const api=app(undefined,{localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}});
  const control=api.favoriteButton('player',{name:'Иванов Иван',personId:11});const button=nodesIn(control).find(n=>n.tag==='button');button.events.click();
  assert.deepEqual(JSON.parse(storage.get('ubl-favorites-v1')).players,['11']);
  assert.equal(api.favoriteGame(game(1,{teams:[{name:'Дом',players:[{name:'Новое имя',personId:11}]}]})),true);
  assert.equal(api.favoriteGame(game(2,{teams:[{name:'Дом',players:[{name:'Иванов Иван',personId:22}]}]})),false);
  const second=app(undefined,{localStorage:{getItem:k=>storage.get(k)||null,setItem(){}}});
  assert.equal(second.favoriteGame(game(1,{teams:[{name:'Дом',players:[{personId:11,name:'Иванов Иван'}]}]})),true);
  button.events.click();assert.deepEqual(JSON.parse(storage.get('ubl-favorites-v1')).players,[]);
});

test('лидеры: отбор по дивизиону и сезону, средние по известным очкам, точность по сумме попыток',()=>{
  const api=app();
  const e=(id,division,date,player)=>({game:{gameId:id,division,date},team:{name:'Команда'},player});
  const profiles=new Map([['1',{key:'1',name:'А',entries:[e(1,'razvitie','2026-10-01',{points:10,fg2:1,fg2a:1,fg3:0,fg3a:0}),e(2,'razvitie','2026-11-01',{points:20,fg2:1,fg2a:9,fg3:0,fg3a:0}),e(3,'start','2026-11-01',{points:100}),e(4,'razvitie','2025-11-01',{points:200})]}],['2',{key:'2',name:'Б',entries:[e(5,'razvitie','2026-10-01',{points:30,fg2:1,fg2a:1,fg3:0,fg3a:0})]}]]);
  const opts={division:'razvitie',season:'2026',minGames:2,minAttempts:5};
  const avg=api.leaderboardRows(profiles,{...opts,metric:'average'});assert.equal(avg.length,1);assert.equal(avg[0].value,15);
  const fg=api.leaderboardRows(profiles,{...opts,metric:'fg'});assert.equal(fg.length,1);assert.equal(fg[0].value,20);assert.equal(fg[0].attempts,10);
  const total=api.leaderboardRows(profiles,{...opts,metric:'points'});assert.deepEqual(plain(total.map(r=>r.rank)),[1,1]);
});

test('метки обновления не появляются для неизвестной даты первой публикации',()=>{
  const api=app();assert.equal(api.updateBadge(game()),null);
  const updated=api.updateBadge(game(1,{publication:{videosUpdatedAt:new Date().toISOString()}}));assert.equal(textIn(updated),'Видео добавлено');
  const old=api.updateBadge(game(1,{publication:{videosUpdatedAt:'2020-01-01'}}));assert.equal(old,null);
});

test('главная использует один краткий индекс и локальные эмблемы без загрузки профилей и InfoBasket', async () => {
  const calls = [];
  const row = game(1, {time:'13:00', teams:[{name:'Дом',score:56,teamId:11,logo:'assets/cards/teams/11.png'}, {name:'Гости',score:87,teamId:22,logo:'assets/cards/teams/22.png'}]});
  const api = app(async url => { calls.push(url); if (url === 'profiles/matches.json') return json({version:1,games:[row]}); throw Error('Лишняя загрузка'); });
  await api.render();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['profiles/matches.json']);
  assert.deepEqual(nodesIn(api.root).filter(node => node.tag === 'img').map(node => node.attrs.src), ['assets/cards/teams/11.png','assets/cards/teams/22.png']);
  assert.ok(textIn(api.root).includes('13:00'));
});

test('поиск загружает компактные имена один раз, сохраняет ID избранного и не подменяет статистику', async () => {
  const calls = [], row = game();
  const search = {...row,teams:[{name:'Дом',players:[{name:'Иванов И.',personId:11,aliases:['Иванов Иван']}]}]};
  const api = app(async url => { calls.push(url); if (url === 'profiles/search.json') return json({version:1,games:[search]}); throw Error('Лишняя загрузка'); },
    {localStorage:{getItem:()=>JSON.stringify({players:['11'],teams:[]})}});
  api.state.index = [api.normalize(row,1)];
  await Promise.all([api.ensureSearchIndex(), api.ensureSearchIndex()]);
  assert.deepEqual(calls,['profiles/search.json']);
  assert.equal(api.matches(row,'иванов иван'),'Иванов И.');
  assert.equal(api.favoriteGame(row),true);
  assert.equal(api.state.games.size,0);
});

test('страница матча показывается до ответа дополнительных источников, поздний ответ не меняет другой маршрут', {timeout:1000}, async () => {
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  const location = {hash:'#/game/1'};
  const row = game(1,{title:'Готовый матч',teams:[{name:'Дом',score:56,players:[{name:'Игрок',points:7}]},{name:'Гости',score:87,players:[]}]});
  const api = app(async url => {
    if(url === 'games/1.json') return json(row);
    if(url === 'profiles/matches.json') return json({version:1,games:[row]});
    return delayed;
  },{location});
  await api.render();
  assert.ok(textIn(api.root).includes('Игрок'));
  location.hash='#/';
  await api.render();
  assert.ok(nodesIn(api.root).some(node=>node.className==='card'));
  release(json({}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(nodesIn(api.root).some(node=>node.className==='card'));
});
