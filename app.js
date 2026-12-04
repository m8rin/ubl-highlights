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
const state = { index: null, games: new Map(), metadata: new Map(), date: 'all', division: null, query: '', sort: { key: 'points', dir: -1 }, listRoute: '#/', scroll: 0, all: null };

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
const gameTime = value => {
  const time = String(value ?? '').trim().replace('.', ':');
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : null;
};
const compareGames = (a, b) => b.date.localeCompare(a.date) || (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || Number(a.gameId) - Number(b.gameId);
const shortDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.split('-').reverse().join('.') : 'Без даты';
function matchDateTime({ date, time }) {
  const dateLabel = time ? `${shortDate(date)} ${time}` : shortDate(date);
  const dateTime = date && time ? `${date}T${time}:00+05:00` : date;
  return h('time', { datetime: dateTime || null }, dateLabel);
}
const teamLogoUrl = id => Number.isSafeInteger(Number(id)) && Number(id) > 0 ? `https://ufa.ilovebasket.ru/team-logo/${Number(id)}?apiUrl=https%3A%2F%2Freg.infobasket.su` : null;

// На первом открытии дожидаемся управления страницей, чтобы первая эмблема тоже попала в кэш.
const logoCacheReady = (async () => {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return false;
  let timer, onController;
  try {
    const controlled = new Promise(resolve => {
      onController = () => { if (navigator.serviceWorker.controller) resolve(true); };
      navigator.serviceWorker.addEventListener('controllerchange', onController);
      timer = setTimeout(() => resolve(false), 2000);
    });
    void navigator.serviceWorker.register('logo-sw.js').catch(() => {});
    return navigator.serviceWorker.controller ? true : await controlled;
  } catch { return false; }
  finally {
    clearTimeout(timer);
    if (onController) navigator.serviceWorker.removeEventListener('controllerchange', onController);
  }
})();

const METADATA_TTL = 7 * 24 * 60 * 60 * 1000;
function readMetadata(key, date) {
  try {
    const entry = JSON.parse(localStorage.getItem(`ubl-metadata-v1:${key}`));
    if (entry?.date === date && Date.now() - entry.savedAt < METADATA_TTL && Array.isArray(entry.value?.teams)) return entry.value;
  } catch { /* Хранилище может быть недоступно или очищено. */ }
  return null;
}
function saveMetadata(key, date, value) {
  try { localStorage.setItem(`ubl-metadata-v1:${key}`, JSON.stringify({ date, savedAt: Date.now(), value })); }
  catch { /* При запрете хранения продолжаем работать без постоянного кэша. */ }
}

/** Неизвестная или недоступная эмблема оставляет аккуратную плашку с инициалами. */
function teamName(team, tag = 'span') {
  const initials = team.name.split(/[\s-]+/).filter(Boolean).map(word => [...word][0]).slice(0, 2).join('').toUpperCase();
  const logo = h('span', { class: 'team-logo', 'aria-hidden': 'true' }, h('span', { class: 'team-initials' }, initials));
  const src = safeUrl(team.logo) ? team.logo : teamLogoUrl(team.teamId);
  if (src) {
    const image = h('img', { alt: '', width: 28, height: 28, decoding: 'async', referrerpolicy: 'no-referrer', on: { error: event => {
      // Ответы стороннего сервера непрозрачны для worker: битую картинку определяет браузер.
      if (typeof navigator !== 'undefined') navigator.serviceWorker?.controller?.postMessage({ type: 'forget-team-logo', url: src });
      event.currentTarget.remove();
    } } });
    logo.append(image);
    void logoCacheReady.then(cached => image.setAttribute('src', cached ? `__team-logo__?url=${encodeURIComponent(src)}` : src));
  }
  return h(tag, { class: 'team-name' }, logo, h('span', {}, team.name));
}

async function load(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}
/** Приводит JSON игры к безопасному виду: старые файлы (без счёта и статистики) допустимы. */
function normalize(raw, gameId) {
  const teams = (Array.isArray(raw?.teams) ? raw.teams : []).map(team => ({
    name: String(team?.name ?? ''), score: num(team?.score), teamId: team?.teamId, logo: team?.logo,
    players: (Array.isArray(team?.players) ? team.players : []).map(p => ({ ...p, number: String(p?.number ?? ''), name: String(p?.name ?? ''), missing: num(p?.missing) ?? 0 })),
  }));
  return { gameId: raw?.gameId ?? gameId, date: String(raw?.date ?? ''), time: gameTime(raw?.time), title: String(raw?.title ?? ''), division: raw?.division || '', missing: num(raw?.missing) ?? 0, teams };
}
/** Дополняет старые публикации временем по Уфе и эмблемами, не меняя счёт и статистику. */
async function enrichGame(game) {
  if (game.time && game.teams.length && game.teams.every(team => safeUrl(team.logo) || teamLogoUrl(team.teamId))) return;
  const key = String(game.gameId);
  if (!state.metadata.has(key)) state.metadata.set(key, (async () => {
    const cached = readMetadata(key, game.date);
    if (cached) return cached;
    try {
      const response = await fetch(`https://reg.infobasket.su/Widget/GetOnline/${encodeURIComponent(key)}?format=json&lang=ru`, { signal: AbortSignal.timeout(6000) });
      if (!response.ok) return null;
      const raw = await response.json();
      // Не прикрепляем сведения от чужой игры при ошибке источника.
      if (String(raw.Online?.GameID) !== key || shortDate(game.date) !== raw.GameDate) return null;
      const value = { time: raw.HasTime ? gameTime(raw.GameTime) : null, teams: Array.isArray(raw.GameTeams) ? raw.GameTeams : [] };
      saveMetadata(key, game.date, value);
      return value;
    } catch { return null; }
  })());
  const metadata = await state.metadata.get(key);
  if (!metadata) return;
  game.time ??= metadata.time;
  for (const team of game.teams) {
    const source = metadata.teams.find(item => fold(item.TeamName?.CompTeamNameRu).trim() === fold(team.name).trim());
    if (source) team.teamId ??= source.TeamID;
  }
}
async function enrichGames(games) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, games.length) }, async () => {
    while (next < games.length) await enrichGame(games[next++]);
  }));
}
async function loadGame(id) {
  const key = String(id);
  if (!state.games.has(key)) state.games.set(key, normalize(await load(`games/${encodeURIComponent(key)}.json`), key));
  return state.games.get(key);
}
async function loadIndex() {
  if (state.index) return state.index;
  const rows = await load('games/index.json');
  state.index = (Array.isArray(rows) ? rows : []).map(row => normalize(row, row.gameId)).sort(compareGames);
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
  const side = (team, other) => h('div', { class: `row${scored && team.score > other.score ? ' win' : ''}` }, teamName(team), scored ? h('b', {}, String(team.score)) : null);
  return h('a', { class: 'card', href: `#/game/${game.gameId}`, vars: colorVars(game.division) },
    h('div', { class: 'card-head' }, h('span', {}, divOf(game.division).name), matchDateTime(game)),
    h('div', { class: 'card-body' },
      a && b ? [side(a, b), side(b, a)] : h('p', { class: 'title' }, game.title || `Матч ${game.gameId}`),
      found ? h('p', { class: 'found' }, `Игрок: ${found}`) : null,
      game.missing > 0 ? h('p', { class: 'warn-tag' }, warnIcon(), 'часть хайлайтов отсутствует') : null));
}
/** Совпадение запроса с командой/названием или (если игры уже загружены) с игроком; возвращает `true` или имя игрока. */
function matches(game, query) {
  if (!query) return true;
  if ([game.title, ...game.teams.map(team => team.name)].some(text => fold(text).includes(query))) return true;
  return state.games.get(String(game.gameId))?.teams.flatMap(team => team.players).find(p => fold(p.name).includes(query))?.name ?? false;
}
function inDivision(game, divKey) {
  return divKey === 'all' || game.division === (divKey === 'none' ? '' : divKey);
}
function calendarFor(index, divKey, select) {
  const dates = [...new Set(index.filter(game => inDivision(game, divKey)).map(game => game.date))].filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date)).sort();
  if (state.date !== 'all' && !dates.includes(state.date)) state.date = 'all';
  const position = dates.indexOf(state.date);
  const calendar = h('nav', { class: 'calendar', 'aria-label': 'Игровые даты' });
  const rail = h('div', { class: 'calendar-dates' }, ...dates.map(date => {
    const d = new Date(`${date}T00:00:00Z`);
    const fmt = options => d.toLocaleDateString('ru-RU', { timeZone: 'UTC', ...options });
    return h('button', { type: 'button', class: 'calendar-date', 'aria-pressed': state.date === date ? 'true' : 'false', 'aria-label': dayTitle(date), title: shortDate(date), on: { click: () => select(date) } },
      h('span', { class: 'calendar-weekday' }, fmt({ weekday: 'short' })), h('b', {}, fmt({ day: 'numeric' })), h('span', {}, fmt({ month: 'short' }).replace('.', '')), h('small', {}, String(d.getUTCFullYear())));
  }));
  calendar.append(
    h('button', { type: 'button', class: 'calendar-all', 'aria-pressed': state.date === 'all' ? 'true' : 'false', on: { click: () => select('all') } }, 'Все даты'),
    h('button', { type: 'button', class: 'calendar-arrow', 'aria-label': 'Предыдущая игровая дата', disabled: !dates.length || position === 0, on: { click: () => select(dates[position < 0 ? dates.length - 1 : position - 1]) } }, '‹'), rail,
    h('button', { type: 'button', class: 'calendar-arrow', 'aria-label': 'Следующая игровая дата', disabled: position < 0 || position === dates.length - 1, on: { click: () => select(dates[position + 1]) } }, '›'));
  return calendar;
}
function renderResults(box, index, divKey, hydrate = true) {
  const query = fold(state.query.trim());
  const available = index.filter(game => inDivision(game, divKey) && (state.date === 'all' || game.date === state.date)).sort(compareGames);
  const rows = available.map(game => ({ game, found: matches(game, query) })).filter(row => row.found);
  if (hydrate) void enrichGames(available).then(() => { if (box.isConnected) renderResults(box, index, divKey, false); });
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
  if (state.division !== divKey) state.date = 'all';
  state.division = divKey;
  state.listRoute = divKey === 'all' ? '#/' : `#/division/${divKey}`;
  const results = h('div', {});
  const calendarBox = h('div', {});
  const drawCalendar = (focus = false) => {
    calendarBox.replaceChildren(calendarFor(index, divKey, date => {
      state.date = date;
      drawCalendar(true);
      renderResults(results, index, divKey);
    }));
    requestAnimationFrame(() => {
      const rail = calendarBox.querySelector('.calendar-dates');
      const selected = rail?.querySelector('[aria-pressed="true"]');
      if (selected) rail.scrollLeft = selected.offsetLeft - (rail.clientWidth - selected.clientWidth) / 2;
      if (focus) calendarBox.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    });
  };
  drawCalendar();
  const input = h('input', { type: 'search', placeholder: 'Команда или игрок', 'aria-label': 'Поиск по команде или игроку', autocomplete: 'off', value: state.query });
  input.addEventListener('input', async () => {
    state.query = input.value;
    renderResults(results, index, divKey);
    if (fold(state.query.trim()).length >= 2 && !state.all) { await ensureAllGames(); if (input.isConnected) renderResults(results, index, divKey); }
  });
  view(
    h('nav', { class: 'tabs', 'aria-label': 'Дивизионы' }, ...known.map(tab => h('a', { class: 'tab', href: tab.key === 'all' ? '#/' : `#/division/${tab.key}`, vars: tab.key === 'all' ? { '--c': '#ffffff', '--on': '#00244d' } : colorVars(tab.div), 'aria-current': tab.key === divKey ? 'page' : null },
      tab.key === 'all' ? null : h('i'), tab.label, h('em', {}, String(tab.count))))),
    calendarBox,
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
  const cols = stats ? COLUMNS : COLUMNS.slice(0, 2);
  const head = h('tr', {}, ...cols.map(col => h('th', { scope: 'col', class: col.key === 'name' ? 'sticky p l' : col.key === 'number' ? 'sticky n' : '', 'aria-sort': state.sort.key === col.key ? (state.sort.dir > 0 ? 'ascending' : 'descending') : null },
    h('button', { type: 'button', on: { click: () => { state.sort = { key: col.key, dir: state.sort.key === col.key ? -state.sort.dir : col.key === 'name' || col.key === 'number' ? 1 : -1 }; redraw(); } } }, col.label))), h('th', { scope: 'col', class: 'vid' }, 'Видео'));
  const rows = sorted(team.players).map(p => h('tr', {},
    h('td', { class: 'num sticky n' }, p.number || '—'), h('td', { class: 'name l sticky p' }, h('span', { class: 'nm' }, p.name), p.missing > 0 ? h('small', { class: 'miss', title: missText(p.missing) }, warnIcon(), missText(p.missing)) : null),
    ...(stats ? cells(p).map(([content, cls]) => h('td', { class: cls }, content)) : []),
    h('td', { class: 'vid' }, safeUrl(p.url) ? h('a', { class: 'play', href: p.url, target: '_blank', rel: 'noopener', 'aria-label': `Смотреть хайлайты: ${p.name}`, on: { click: () => window.hlAnalytics?.video(game, team, p), auxclick: event => { if (event.button === 1) window.hlAnalytics?.video(game, team, p); } } }, h('span', { 'aria-hidden': 'true' }, '▶'), 'Смотреть')
      : p.missing > 0 ? h('span', { class: 'nov', title: missText(p.missing), 'aria-label': missText(p.missing) }, warnIcon(), String(p.missing)) : null)));
  const all = team.players;
  const total = stats ? h('tfoot', {}, h('tr', {}, h('td', { class: 'sticky n' }), h('td', { class: 'l sticky p' }, 'Итого'),
    h('td', {}, String(sum(all, p => num(p.points)))),
    ...[['fg2', 'fg2a'], ['fg3', 'fg3a']].map(([k, a]) => h('td', {}, made(sum(all, p => num(p[k])), all.some(p => num(p[a]) !== null) ? sum(all, p => num(p[a])) : null))),
    h('td', {}, made(sum(all, p => COLUMNS[5].get(p)), all.some(p => attempts(p, 'fg2a', 'fg3a') !== null) ? sum(all, p => attempts(p, 'fg2a', 'fg3a')) : null)),
    h('td', {}, made(sum(all, p => num(p.ft)), all.some(p => num(p.fta) !== null) ? sum(all, p => num(p.fta)) : null)), h('td', { class: 'vid' }))) : null;
  return h('section', { class: 'team' },
    h('h3', {}, teamName(team)),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, head), h('tbody', {}, ...rows), total)));
}
function renderGame(game) {
  const stats = game.teams.some(team => team.players.some(p => num(p.points) !== null));
  const [a, b] = game.teams;
  const scored = a && b && a.score !== null && b.score !== null;
  const side = (team, other) => h('div', { class: `side${scored && team.score > other.score ? ' win' : ''}` }, teamName(team, 'h2'), h('div', { class: 'big' }, scored ? String(team.score) : '—'));
  const tables = h('div', {});
  const draw = () => tables.replaceChildren(...game.teams.map(team => teamTable(team, stats, draw, game)));
  draw();
  document.title = `${game.title || 'Матч'} · УБЛ · Highlights`;
  state.back = true;
  view(
    h('a', { class: 'back', href: state.listRoute }, '← Все игры'),
    h('section', { class: 'hero', vars: colorVars(game.division) },
      h('div', { class: 'hero-head' }, h('span', { class: 'badge' }, h('i'), divOf(game.division).name), matchDateTime(game)),
      a && b ? h('div', { class: 'versus' }, side(a, b), h('div', { class: 'colon' }, ':'), side(b, a)) : h('h2', { class: 'title' }, game.title)),
    game.missing > 0 ? h('aside', { class: 'warn', role: 'note' }, warnIcon(), h('p', {}, h('b', {}, 'Часть хайлайтов отсутствует или нарезана неточно: '),
      'обнаружены проблемы со статистикой, таймкоды бросков не совпадают с трансляцией')) : null,
    tables);
  window.scrollTo(0, 0);
}

/* ---------- Маршруты ---------- */

let renderVersion = 0;
async function render() {
  const version = ++renderVersion;
  const [, kind, arg] = location.hash.split('/');
  document.title = 'УБЛ · Highlights';
  try {
    if (kind === 'game' && arg) {
      view(h('a', { class: 'back', href: state.listRoute }, '← Все игры'), h('div', { class: 'skel tall' }));
      const game = await loadGame(decodeURIComponent(arg));
      await enrichGame(game);
      if (version !== renderVersion) return;
      renderGame(game);
      window.hlAnalytics?.page(game);
      return;
    }
    if (!state.index) view(skeleton(6));
    const index = await loadIndex();
    if (version !== renderVersion) return;
    renderList(index, kind === 'division' && arg ? decodeURIComponent(arg) : 'all');
    window.hlAnalytics?.page();
  } catch (error) {
    if (version !== renderVersion) return;
    if (kind === 'game') view(stateBox('Матч не найден', 'Возможно, ссылка устарела.', h('a', { class: 'back', href: '#/' }, '← Все игры')));
    else failure(error);
  }
}
window.addEventListener('scroll', () => { if (!location.hash.startsWith('#/game')) state.scroll = window.scrollY; }, { passive: true });
window.addEventListener('hashchange', () => void render());
void render();
