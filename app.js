'use strict';
/* Highlights УБЛ: список игр по дивизионам и датам, страница матча со статистикой. Данные: games/index.json и games/<id>.json (формат в README). */

/** Дивизионы УБЛ: цвет плашки и цвет текста на ней. */
const DIVS = {
  pretend: { name: 'Претенденты', color: '#2f6fe4', on: '#ffffff' },
  razvitie: { name: 'Развитие', color: '#22d3ee', on: '#062033' },
  start: { name: 'Старт', color: '#ff7a2f', on: '#062033' },
};
const NO_DIV = { name: 'Без дивизиона', color: '#8aa0bd', on: '#062033' };
const divOf = key => DIVS[key] ?? (key ? { ...NO_DIV, name: key } : NO_DIV);
const app = document.getElementById('app');
const state = { index: null, games: new Map(), query: '', sort: { key: 'points', dir: -1 }, listRoute: '#/', scroll: 0, all: null };

/** Создаёт элемент: `attrs` — атрибуты, `vars` — CSS-переменные, `on` — обработчики; строки-дети вставляются как текст. */
function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === 'vars') for (const [name, v] of Object.entries(value)) node.style.setProperty(name, v);
    else if (key === 'on') for (const [name, fn] of Object.entries(value)) node.addEventListener(name, fn);
    else if (key === 'class') node.className = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...kids.flat().filter(kid => kid != null && kid !== false));
  return node;
}
const colorVars = key => { const d = divOf(key); return { '--c': d.color, '--on': d.on }; };
const safeUrl = url => typeof url === 'string' && /^https:\/\//i.test(url);
const num = value => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const sum = (rows, pick) => rows.reduce((total, row) => total + (pick(row) ?? 0), 0);
const fold = text => String(text ?? '').toLowerCase().replace(/ё/g, 'е');

async function load(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}
/** Приводит JSON игры к безопасному виду: старые файлы (без счёта и статистики) допустимы. */
function normalize(raw, gameId) {
  const teams = (Array.isArray(raw?.teams) ? raw.teams : []).map(team => ({
    name: String(team?.name ?? ''), score: num(team?.score),
    players: (Array.isArray(team?.players) ? team.players : []).map(p => ({ ...p, number: String(p?.number ?? ''), name: String(p?.name ?? ''), missing: num(p?.missing) ?? 0 })),
  }));
  return { gameId: raw?.gameId ?? gameId, date: String(raw?.date ?? ''), title: String(raw?.title ?? ''), division: raw?.division || '', missing: num(raw?.missing) ?? 0, teams };
}
async function loadGame(id) {
  const key = String(id);
  if (!state.games.has(key)) state.games.set(key, normalize(await load(`games/${encodeURIComponent(key)}.json`), key));
  return state.games.get(key);
}
async function loadIndex() {
  if (state.index) return state.index;
  const rows = await load('games/index.json');
  state.index = (Array.isArray(rows) ? rows : []).map(row => ({
    gameId: row.gameId, date: String(row.date ?? ''), title: String(row.title ?? ''), division: row.division || '', missing: num(row.missing) ?? 0,
    teams: Array.isArray(row.teams) ? row.teams.map(t => ({ name: String(t.name ?? ''), score: num(t.score) })) : [],
  })).sort((a, b) => b.date.localeCompare(a.date) || b.gameId - a.gameId);
  return state.index;
}

/** «14 ноября, суббота» (год — только если не текущий). */
function dayTitle(date) {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return date || 'Без даты';
  const fmt = options => d.toLocaleDateString('ru-RU', { timeZone: 'UTC', ...options });
  const year = d.getUTCFullYear() === new Date().getFullYear() ? '' : ` ${d.getUTCFullYear()}`;
  return `${fmt({ day: 'numeric', month: 'long' })}${year}, ${fmt({ weekday: 'long' })}`;
}
const view = (...kids) => { app.replaceChildren(h('div', { class: 'view' }, ...kids)); };

function stateBox(title, text, button) {
  return h('div', { class: 'state' }, h('img', { src: 'logo.png', alt: '', width: 96, height: 104 }), h('h2', {}, title), h('p', {}, text), button);
}
const skeleton = rows => h('div', { class: 'games' }, ...Array.from({ length: rows }, () => h('div', { class: 'skel' })));
function failure(error) {
  console.error(error);
  view(stateBox('Не удалось загрузить данные', 'Проверьте соединение и попробуйте ещё раз.', h('button', { type: 'button', on: { click: () => { state.index = null; void render(); } } }, 'Обновить')));
}

/* ---------- Список игр ---------- */

function tabsFor(index) {
  const counts = new Map();
  for (const game of index) counts.set(game.division, (counts.get(game.division) ?? 0) + 1);
  const keys = [...Object.keys(DIVS).filter(key => counts.has(key)), ...[...counts.keys()].filter(key => key && !DIVS[key]), ...counts.has('') ? [''] : []];
  return [{ key: 'all', label: 'Все', count: index.length }, ...keys.map(key => ({ key: key || 'none', label: divOf(key).name, count: counts.get(key), div: key }))];
}
function gameCard(game, found) {
  const [a, b] = game.teams;
  const scored = a && b && a.score !== null && b.score !== null;
  const side = (team, other) => h('div', { class: `row${scored && team.score > other.score ? ' win' : ''}` }, h('span', {}, team.name), scored ? h('b', {}, String(team.score)) : null);
  return h('a', { class: 'card', href: `#/game/${game.gameId}`, vars: colorVars(game.division) },
    h('span', { class: 'badge' }, h('i'), divOf(game.division).name),
    a && b ? [side(a, b), side(b, a)] : h('p', { class: 'title' }, game.title || `Матч ${game.gameId}`),
    found ? h('p', { class: 'found' }, `Игрок: ${found}`) : null,
    game.missing > 0 ? h('p', { class: 'warn-tag' }, warnIcon(), 'часть хайлайтов отсутствует') : null,
    h('span', { class: 'go' }, 'Смотреть хайлайты ›'));
}
/** Совпадение запроса с командой/названием или (если игры уже загружены) с игроком; возвращает `true` или имя игрока. */
function matches(game, query) {
  if (!query) return true;
  if ([game.title, ...game.teams.map(team => team.name)].some(text => fold(text).includes(query))) return true;
  return state.games.get(String(game.gameId))?.teams.flatMap(team => team.players).find(p => fold(p.name).includes(query))?.name ?? false;
}
function renderResults(box, index, divKey) {
  const query = fold(state.query.trim());
  const rows = index.filter(game => divKey === 'all' || game.division === (divKey === 'none' ? '' : divKey)).map(game => ({ game, found: matches(game, query) })).filter(row => row.found);
  if (!rows.length) { box.replaceChildren(h('p', { class: 'note' }, query ? 'Ничего не найдено.' : 'В этом дивизионе пока нет игр.')); return; }
  const days = new Map();
  for (const row of rows) days.set(row.game.date, [...days.get(row.game.date) ?? [], row]);
  box.replaceChildren(...[...days].flatMap(([date, items]) => [h('h2', { class: 'day' }, dayTitle(date)), h('div', { class: 'games' }, ...items.map(({ game, found }) => gameCard(game, typeof found === 'string' ? found : '')))]));
}
async function ensureAllGames() {
  state.all ??= Promise.allSettled(state.index.map(game => loadGame(game.gameId)));
  await state.all;
}
function renderList(index, divKey) {
  if (!index.length) {
    view(stateBox('Игры появятся после первой публикации', 'Здесь будут матчи УБЛ со счётом, статистикой и хайлайтами игроков.'));
    return;
  }
  const known = tabsFor(index);
  if (!known.some(tab => tab.key === divKey)) divKey = 'all';
  state.listRoute = divKey === 'all' ? '#/' : `#/division/${divKey}`;
  const results = h('div', {});
  const input = h('input', { type: 'search', placeholder: 'Команда или игрок', 'aria-label': 'Поиск по команде или игроку', autocomplete: 'off', value: state.query });
  input.addEventListener('input', async () => {
    state.query = input.value;
    renderResults(results, index, divKey);
    if (fold(state.query.trim()).length >= 2 && !state.all) { await ensureAllGames(); if (input.isConnected) renderResults(results, index, divKey); }
  });
  view(
    h('nav', { class: 'tabs', 'aria-label': 'Дивизионы' }, ...known.map(tab => h('a', { class: 'tab', href: tab.key === 'all' ? '#/' : `#/division/${tab.key}`, vars: tab.key === 'all' ? { '--c': '#ff7a2f', '--on': '#062033' } : colorVars(tab.div), 'aria-current': tab.key === divKey ? 'page' : null },
      tab.key === 'all' ? null : h('i'), tab.label, h('em', {}, String(tab.count))))),
    h('label', { class: 'search' }, searchIcon(), input),
    results);
  renderResults(results, index, divKey);
  if (state.query.trim().length >= 2) void ensureAllGames().then(() => { if (results.isConnected) renderResults(results, index, divKey); });
  window.scrollTo(0, state.back ? state.scroll : 0);
  state.back = false;
}
/** Иконка-предупреждение (треугольник с восклицательным знаком). */
function warnIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'warn-icon');
  const path = document.createElementNS(ns, 'path'); path.setAttribute('d', 'M12 3 2 20h20L12 3Zm0 6v5m0 3v.5');
  svg.append(path);
  return svg;
}
function searchIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  const circle = document.createElementNS(ns, 'circle'); circle.setAttribute('cx', '11'); circle.setAttribute('cy', '11'); circle.setAttribute('r', '7');
  const line = document.createElementNS(ns, 'path'); line.setAttribute('d', 'm20 20-3.5-3.5');
  svg.append(circle, line);
  return svg;
}

/* ---------- Страница матча ---------- */

const COLUMNS = [
  { key: 'number', label: '№', get: p => parseInt(p.number, 10) },
  { key: 'name', label: 'Игрок', get: p => p.name },
  { key: 'points', label: 'Очки', get: p => num(p.points) },
  { key: 'fg2', label: '2-очк.', get: p => num(p.fg2) },
  { key: 'fg3', label: '3-очк.', get: p => num(p.fg3) },
  { key: 'fg', label: 'С игры', get: p => (num(p.fg2) === null && num(p.fg3) === null ? null : (p.fg2 ?? 0) + (p.fg3 ?? 0)) },
  { key: 'ft', label: 'Штр.', get: p => num(p.ft) },
];
/** Забитые и (если есть) попытки: «3» + «/5». */
function made(value, attempts) {
  if (value === null) return h('span', { class: 'dim' }, '—');
  return h('span', {}, String(value), attempts !== null && attempts !== undefined ? h('small', {}, `/${attempts}`) : null);
}
const attempts = (p, ...keys) => (keys.every(key => num(p[key]) === null) ? null : sum([p], row => keys.reduce((total, key) => total + (num(row[key]) ?? 0), 0)));
const cells = p => [
  [num(p.points) === null ? h('span', { class: 'dim' }, '—') : String(p.points), 'pts'],
  [made(num(p.fg2), attempts(p, 'fg2a')), ''], [made(num(p.fg3), attempts(p, 'fg3a')), ''],
  [made(COLUMNS[5].get(p), attempts(p, 'fg2a', 'fg3a')), ''], [made(num(p.ft), attempts(p, 'fta')), ''],
];
function sorted(players) {
  const { key, dir } = state.sort;
  const get = COLUMNS.find(col => col.key === key).get;
  const byNumber = (a, b) => (parseInt(a.number, 10) || 999) - (parseInt(b.number, 10) || 999);
  return [...players].sort((a, b) => {
    const [x, y] = [get(a), get(b)];
    if (x === y || (Number.isNaN(x) && Number.isNaN(y))) return byNumber(a, b);
    if (x === null || Number.isNaN(x)) return 1;
    if (y === null || Number.isNaN(y)) return -1;
    return (typeof x === 'string' ? x.localeCompare(y, 'ru') : x - y) * dir || byNumber(a, b);
  });
}
const missText = count => `часть бросков без видео (${count})`;
function teamTable(team, stats, redraw, game) {
  const best = Math.max(0, ...team.players.map(p => num(p.points) ?? 0));
  const cols = stats ? COLUMNS : COLUMNS.slice(0, 2);
  const head = h('tr', {}, ...cols.map(col => h('th', { scope: 'col', class: col.key === 'name' ? 'sticky p l' : col.key === 'number' ? 'sticky n' : '', 'aria-sort': state.sort.key === col.key ? (state.sort.dir > 0 ? 'ascending' : 'descending') : null },
    h('button', { type: 'button', on: { click: () => { state.sort = { key: col.key, dir: state.sort.key === col.key ? -state.sort.dir : col.key === 'name' || col.key === 'number' ? 1 : -1 }; redraw(); } } }, col.label))), h('th', { scope: 'col', class: 'vid' }, 'Видео'));
  const rows = sorted(team.players).map(p => h('tr', { class: stats && best > 0 && num(p.points) === best ? 'top' : '' },
    h('td', { class: 'num sticky n' }, p.number || '—'), h('td', { class: 'name l sticky p' }, h('span', { class: 'nm' }, p.name), p.missing > 0 ? h('small', { class: 'miss', title: missText(p.missing) }, warnIcon(), missText(p.missing)) : null),
    ...(stats ? cells(p).map(([content, cls]) => h('td', { class: cls }, content)) : []),
    h('td', { class: 'vid' }, safeUrl(p.url) ? h('a', { class: 'play', href: p.url, target: '_blank', rel: 'noopener', 'aria-label': `Смотреть хайлайты: ${p.name}`, on: { click: () => window.hlAnalytics?.video(game, team, p), auxclick: event => { if (event.button === 1) window.hlAnalytics?.video(game, team, p); } } }, '▶', h('span', {}, 'Смотреть'))
      : p.missing > 0 ? h('span', { class: 'nov', title: missText(p.missing), 'aria-label': missText(p.missing) }, warnIcon(), String(p.missing)) : null)));
  const all = team.players;
  const total = stats ? h('tfoot', {}, h('tr', {}, h('td', { class: 'sticky n' }), h('td', { class: 'l sticky p' }, 'Итого'),
    h('td', {}, String(sum(all, p => num(p.points)))),
    ...[['fg2', 'fg2a'], ['fg3', 'fg3a']].map(([k, a]) => h('td', {}, made(sum(all, p => num(p[k])), all.some(p => num(p[a]) !== null) ? sum(all, p => num(p[a])) : null))),
    h('td', {}, made(sum(all, p => COLUMNS[5].get(p)), all.some(p => attempts(p, 'fg2a', 'fg3a') !== null) ? sum(all, p => attempts(p, 'fg2a', 'fg3a')) : null)),
    h('td', {}, made(sum(all, p => num(p.ft)), all.some(p => num(p.fta) !== null) ? sum(all, p => num(p.fta)) : null)), h('td', { class: 'vid' }))) : null;
  return h('section', { class: 'team' },
    h('h3', {}, team.name, team.score === null ? null : h('span', {}, String(team.score))),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, head), h('tbody', {}, ...rows), total)));
}
function renderGame(game) {
  const stats = game.teams.some(team => team.players.some(p => num(p.points) !== null));
  const [a, b] = game.teams;
  const scored = a && b && a.score !== null && b.score !== null;
  const side = (team, other) => h('div', { class: `side${scored && team.score > other.score ? ' win' : ''}` }, h('h2', {}, team.name), h('div', { class: 'big' }, scored ? String(team.score) : '—'));
  const scorer = stats ? game.teams.flatMap(team => team.players.map(p => ({ ...p, team: team.name }))).sort((x, y) => (y.points ?? 0) - (x.points ?? 0))[0] : null;
  const tables = h('div', {});
  const draw = () => tables.replaceChildren(...game.teams.map(team => teamTable(team, stats, draw, game)));
  draw();
  document.title = `${game.title || 'Матч'} · УБЛ · Highlights`;
  state.back = true;
  view(
    h('a', { class: 'back', href: state.listRoute }, '← Все игры'),
    h('section', { class: 'hero', vars: colorVars(game.division) },
      h('div', { class: 'meta' }, h('span', { class: 'badge' }, h('i'), divOf(game.division).name), h('span', {}, dayTitle(game.date))),
      a && b ? h('div', { class: 'versus' }, side(a, b), h('div', { class: 'colon' }, ':'), side(b, a)) : h('h2', { class: 'title' }, game.title),
      scorer && scorer.points > 0 ? h('p', { class: 'best' }, 'Лучший скорер: ', h('b', {}, `${scorer.name} (${scorer.team})`), `, ${scorer.points} очк.`) : null),
    game.missing > 0 ? h('aside', { class: 'warn', role: 'note' }, warnIcon(), h('p', {}, h('b', {}, 'Части хайлайтов в этом матче нет: '),
      `в первом периоде были проблемы со статистикой, и таймкоды бросков не совпадают с видео. Бросков без видео: ${game.missing}`)) : null,
    tables);
  window.scrollTo(0, 0);
}

/* ---------- Маршруты ---------- */

async function render() {
  const [, kind, arg] = location.hash.split('/');
  document.title = 'УБЛ · Highlights';
  try {
    if (kind === 'game' && arg) {
      view(h('a', { class: 'back', href: state.listRoute }, '← Все игры'), h('div', { class: 'skel tall' }));
      const game = await loadGame(decodeURIComponent(arg));
      renderGame(game);
      window.hlAnalytics?.page(game);
      return;
    }
    if (!state.index) view(skeleton(6));
    renderList(await loadIndex(), kind === 'division' && arg ? decodeURIComponent(arg) : 'all');
    window.hlAnalytics?.page();
  } catch (error) {
    if (kind === 'game') view(stateBox('Матч не найден', 'Возможно, ссылка устарела.', h('a', { class: 'back', href: '#/' }, '← Все игры')));
    else failure(error);
  }
}
window.addEventListener('scroll', () => { if (!location.hash.startsWith('#/game')) state.scroll = window.scrollY; }, { passive: true });
window.addEventListener('hashchange', () => void render());
void render();
