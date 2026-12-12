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
const divisionRank = key => { const rank = Object.keys(DIVS).indexOf(key); return rank < 0 ? Object.keys(DIVS).length : rank; };
const compareGames = (a, b) => b.date.localeCompare(a.date) || divisionRank(a.division) - divisionRank(b.division)
  || String(a.division ?? '').localeCompare(String(b.division ?? ''), 'ru')
  || (a.time ?? '99:99').localeCompare(b.time ?? '99:99') || Number(a.gameId) - Number(b.gameId);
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
  if (!state.games.has(key)) {
    state.loading ??= new Map();
    if (!state.loading.has(key)) state.loading.set(key, (async () => {
      try { state.games.set(key, normalize(await load(`games/${encodeURIComponent(key)}.json`), key)); }
      finally { state.loading.delete(key); }
    })());
    await state.loading.get(key);
  }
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
  return h('div', { class: 'state' }, h('img', { src: 'assets/cards/ubl-mark.svg', alt: 'УБЛ', width: 120, height: 66 }), h('h2', {}, title), h('p', {}, text), button);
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
      found ? h('p', { class: 'found' }, `Игрок: ${found}`) : null));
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
  box.replaceChildren(...[...days].flatMap(([date, items]) => {
    const divisions = new Map();
    for (const row of items) divisions.set(row.game.division, [...divisions.get(row.game.division) ?? [], row]);
    return [h('h2', { class: 'day' }, dayTitle(date)), ...[...divisions].map(([division, games]) =>
      h('div', { class: 'games division-games', 'aria-label': divOf(division).name },
        ...games.map(({ game, found }) => gameCard(game, typeof found === 'string' ? found : ''))))];
  }));
}
async function ensureAllGames() {
  await loadIndex();
  state.all ??= (async () => {
    state.allSettled = false;
    const remaining = state.index.filter(game => !state.games.has(String(game.gameId)));
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(4, remaining.length) }, async () => {
      while (next < remaining.length) {
        try { await loadGame(remaining[next++].gameId); }
        catch { /* Показываем доступные матчи и предлагаем повторить загрузку. */ }
      }
    }));
  })().finally(() => { state.allSettled = true; });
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
    sectionNav('games'),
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
    h('button', { type: 'button', on: { click: () => { state.sort = { key: col.key, dir: state.sort.key === col.key ? -state.sort.dir : col.key === 'name' || col.key === 'number' ? 1 : -1 }; redraw(); } } }, col.label))), h('th', { scope: 'col', class: 'match-card-column' }, 'Карточка'), h('th', { scope: 'col', class: 'vid' }, 'Видео'));
  const rows = sorted(team.players).map(p => h('tr', {},
    h('td', { class: 'num sticky n' }, p.number || '—'), h('td', { class: 'name l sticky p' }, profileLink('player', p.name), p.missing > 0 ? h('small', { class: 'miss', title: missText(p.missing) }, warnIcon(), missText(p.missing)) : null,
      h('div', { class: 'match-card-mobile' }, playerCardButton({ game, team, player: p, opponent: game.teams.find(other => other !== team) }))),
    ...(stats ? cells(p).map(([content, cls]) => h('td', { class: cls }, content)) : []),
    h('td', { class: 'match-card-column' }, playerCardButton({ game, team, player: p, opponent: game.teams.find(other => other !== team) })),
    h('td', { class: 'vid' }, safeUrl(p.url) ? h('a', { class: 'play', href: p.url, target: '_blank', rel: 'noopener', 'aria-label': `Смотреть хайлайты: ${p.name}`, on: { click: () => window.hlAnalytics?.video(game, team, p), auxclick: event => { if (event.button === 1) window.hlAnalytics?.video(game, team, p); } } }, h('span', { 'aria-hidden': 'true' }, '▶'), 'Смотреть')
      : p.missing > 0 ? h('span', { class: 'nov', title: missText(p.missing), 'aria-label': missText(p.missing) }, warnIcon(), String(p.missing)) : null)));
  const all = team.players;
  const total = stats ? h('tfoot', {}, h('tr', {}, h('td', { class: 'sticky n' }), h('td', { class: 'l sticky p' }, 'Итого'),
    h('td', {}, String(sum(all, p => num(p.points)))),
    ...[['fg2', 'fg2a'], ['fg3', 'fg3a']].map(([k, a]) => h('td', {}, made(sum(all, p => num(p[k])), all.some(p => num(p[a]) !== null) ? sum(all, p => num(p[a])) : null))),
    h('td', {}, made(sum(all, p => COLUMNS[5].get(p)), all.some(p => attempts(p, 'fg2a', 'fg3a') !== null) ? sum(all, p => attempts(p, 'fg2a', 'fg3a')) : null)),
    h('td', {}, made(sum(all, p => num(p.ft)), all.some(p => num(p.fta) !== null) ? sum(all, p => num(p.fta)) : null)), h('td', { class: 'match-card-column' }), h('td', { class: 'vid' }))) : null;
  return h('section', { class: 'team' },
    h('h3', {}, h('a', { class: 'profile-link', href: profileRoute('team', team.name) }, teamName(team))),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, head), h('tbody', {}, ...rows), total)));
}
function renderGame(game) {
  const stats = game.teams.some(team => team.players.some(p => num(p.points) !== null));
  const [a, b] = game.teams;
  const scored = a && b && a.score !== null && b.score !== null;
  const side = (team, other) => h('div', { class: `side${scored && team.score > other.score ? ' win' : ''}` }, h('h2', {}, h('a', { class: 'profile-link', href: profileRoute('team', team.name) }, teamName(team))), h('div', { class: 'big' }, scored ? String(team.score) : '—'));
  const tables = h('div', {});
  const draw = () => tables.replaceChildren(...game.teams.map(team => teamTable(team, stats, draw, game)));
  draw();
  document.title = `${game.title || 'Матч'} · УБЛ · Highlights`;
  state.back = true;
  view(
    sectionNav('games'),
    h('a', { class: 'back', href: state.listRoute }, '← Все игры'),
    h('section', { class: 'hero', vars: colorVars(game.division) },
      h('div', { class: 'hero-head' }, h('span', { class: 'badge' }, h('i'), divOf(game.division).name), matchDateTime(game)),
      a && b ? h('div', { class: 'versus' }, side(a, b), h('div', { class: 'colon' }, ':'), side(b, a)) : h('h2', { class: 'title' }, game.title),
      h('div', { class: 'full-stats' }, h('a', {
        href: `https://ufa.ilovebasket.ru/games/${encodeURIComponent(game.gameId)}?apiUrl=https%3A%2F%2Freg.infobasket.su#protocol`,
        target: '_blank', rel: 'noopener noreferrer',
      }, 'Полная статистика на ufa.ilovebasket.ru ↗'),
      h('div', { class: 'match-infographic' }, h('button', { type: 'button', class: 'profile-button', on: { click: () => window.ublMatchCards?.open(game) } }, 'Инфографика матча')))),
    game.missing > 0 ? h('aside', { class: 'warn', role: 'note' }, warnIcon(), h('p', {}, h('b', {}, 'Часть хайлайтов отсутствует или нарезана неточно: '),
      'обнаружены проблемы со статистикой, таймкоды бросков не совпадают с трансляцией')) : null,
    tables);
  window.scrollTo(0, 0);
}

/* ---------- Игроки и команды ---------- */

const profileKey = name => fold(name).trim().replace(/\s+/g, ' ');
const profileRoute = (kind, name) => `#/${kind}/${encodeURIComponent(profileKey(name))}`;
const profileLink = (kind, name) => h('a', { class: 'profile-link', href: profileRoute(kind, name) }, name);
const formatStat = value => value == null ? '—' : value.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
function sectionNav(active) {
  return h('nav', { class: 'section-nav', 'aria-label': 'Разделы сайта' },
    ...[['games', '#/', 'Матчи'], ['teams', '#/teams', 'Команды'], ['players', '#/players', 'Игроки']].map(([key, href, label]) =>
      h('a', { href, 'aria-current': key === active ? 'page' : null }, label)));
}

/** Имена — единственный общий идентификатор в текущих выгрузках. Номер игрока может меняться. */
function collectProfiles() {
  const players = new Map(), teams = new Map();
  for (const summary of state.index ?? []) {
    const detail = state.games.get(String(summary.gameId));
    const game = detail ? { ...detail, division: detail.division || summary.division } : summary;
    game.teams.forEach((team, index) => {
      const source = summary.teams.find(item => profileKey(item.name) === profileKey(team.name));
      team = { ...team, teamId: team.teamId ?? source?.teamId, logo: team.logo ?? source?.logo };
      const key = profileKey(team.name);
      if (!key) return;
      if (!teams.has(key)) teams.set(key, { key, name: team.name, team, entries: [], players: new Map() });
      const club = teams.get(key);
      if (!club.team.teamId && team.teamId) club.team = team;
      const entry = { game, team, opponent: game.teams.find((_, other) => other !== index), loaded: !!detail };
      club.entries.push(entry);
      for (const player of detail ? team.players : []) {
        const id = profileKey(player.name);
        if (!id) continue;
        if (!players.has(id)) players.set(id, { key: id, name: player.name, entries: [] });
        const row = { ...entry, player };
        players.get(id).entries.push(row);
        if (!club.players.has(id)) club.players.set(id, { key: id, name: player.name, entries: [] });
        club.players.get(id).entries.push(row);
      }
    });
  }
  for (const collection of [players, teams]) for (const item of collection.values()) item.entries.sort((a, b) => compareGames(a.game, b.game));
  return { players, teams };
}

function playerTotals(entries) {
  const rows = entries.map(entry => entry.player);
  const keys = ['points', 'fg2', 'fg2a', 'fg3', 'fg3a', 'ft', 'fta'];
  const total = Object.fromEntries(keys.map(key => {
    const values = rows.map(row => num(row[key])).filter(value => value !== null);
    return [key, values.length ? values.reduce((a, b) => a + b, 0) : null];
  }));
  const knownPoints = rows.map(row => num(row.points)).filter(value => value !== null);
  const percent = pairs => {
    const complete = rows.filter(row => pairs.every(([made, attempts]) => num(row[made]) !== null && num(row[attempts]) !== null));
    const made = sum(complete, row => sum(pairs, pair => row[pair[0]]));
    const attempts = sum(complete, row => sum(pairs, pair => row[pair[1]]));
    return attempts > 0 ? made / attempts * 100 : null;
  };
  return { total, games: new Set(entries.map(entry => String(entry.game.gameId))).size,
    average: knownPoints.length ? total.points / knownPoints.length : null,
    best: knownPoints.length ? Math.max(...knownPoints) : null,
    videos: rows.filter(row => safeUrl(row.url)).length,
    percentages: [percent([['fg2', 'fg2a']]), percent([['fg3', 'fg3a']]), percent([['fg2', 'fg2a'], ['fg3', 'fg3a']]), percent([['ft', 'fta']])] };
}

function metric(label, value) { return h('div', { class: 'metric' }, h('strong', {}, formatStat(value)), h('span', {}, label)); }
function metrics(...items) { return h('div', { class: 'metrics' }, ...items.map(([label, value]) => metric(label, value))); }
function shareProfile(route) {
  const status = h('span', { class: 'share-status', role: 'status' });
  const manual = h('div', { class: 'share-manual' });
  const button = h('button', { type: 'button', class: 'profile-button', on: { click: async () => {
    const url = new URL(route, location.href).href;
    try {
      await navigator.clipboard.writeText(url);
      status.replaceChildren('Ссылка скопирована');
    } catch {
      status.replaceChildren('Скопируйте ссылку:');
      const input = h('input', { type: 'text', readonly: true, value: url, 'aria-label': 'Ссылка на профиль' });
      manual.replaceChildren(input);
      input.focus(); input.select();
    }
  } } }, 'Поделиться профилем');
  return h('div', { class: 'share' }, button, status, manual);
}

function coverageNotice() {
  const missing = (state.index ?? []).filter(game => !state.games.has(String(game.gameId))).length;
  if (!missing) return null;
  return h('aside', { class: 'warn', role: 'status' }, h('div', {},
    h('p', {}, `Не удалось загрузить матчи: ${missing}. Статистика и список игроков могут быть неполными.`),
    h('button', { type: 'button', class: 'profile-button', on: { click: () => { state.all = null; void render(); } } }, 'Повторить загрузку')));
}

const portraitGames = new Map();
async function loadPlayerPhoto(entries) {
  let personId;
  for (const entry of entries) {
    const id = Number(entry.game.gameId);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    try {
      if (!portraitGames.has(id)) portraitGames.set(id, load(`cards/${id}.json`).catch(error => { portraitGames.delete(id); throw error; }));
      const game = await portraitGames.get(id);
      if (game.version !== 1 || Number(game.gameId) !== id || game.date !== entry.game.date || !Array.isArray(game.teams)) continue;
      const team = game.teams.filter(team => profileKey(team.name) === profileKey(entry.team.name));
      if (team.length !== 1 || !Array.isArray(team[0].players)) return null;
      const knownId = Number(entry.player.personId);
      const matches = team[0].players.filter(player => Number.isSafeInteger(knownId) && knownId > 0
        ? Number(player.personId) === knownId
        : profileKey(`${player.lastName} ${player.firstName}`) === profileKey(entry.player.name)
          && (!entry.player.number || Number(player.number) === Number(entry.player.number)));
      if (matches.length !== 1) return null;
      const player = matches[0], foundId = Number(player.personId);
      if (!Number.isSafeInteger(foundId) || foundId <= 0) return null;
      personId ??= foundId;
      if (foundId !== personId) continue;
      if (typeof player.photo === 'string' && new RegExp(`^assets/cards/people/${personId}-[0-9]+\\.jpg$`).test(player.photo)) return player.photo;
    } catch { /* Нет выгрузки матча — пробуем более ранний матч игрока. */ }
  }
  return null;
}
function playerPortrait(profile) {
  const initials = profile.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const portrait = h('div', { class: 'player-portrait', role: 'img', 'aria-label': `Фото: ${profile.name}` }, h('span', { 'aria-hidden': 'true' }, initials));
  void loadPlayerPhoto(profile.entries).then(photo => {
    if (!photo || !portrait.isConnected) return;
    const image = h('img', { src: photo, alt: '', decoding: 'async', on: { error: () => { image.hidden = true; } } });
    portrait.append(image);
  });
  return portrait;
}

function profileHeader(kind, profile, ...content) {
  if (kind === 'player') {
    const [last, ...first] = profile.name.trim().split(/\s+/);
    const stats = playerTotals(profile.entries);
    return h('section', { class: 'profile-hero player-profile-hero' },
      h('div', { class: 'player-profile-heading' }, playerPortrait(profile), h('div', { class: 'player-profile-info' },
        h('h1', {}, h('span', { class: 'player-last-name' }, last), ' ', first.length ? h('span', { class: 'player-first-name' }, first.join(' ')) : null), ...content)),
      h('div', { class: 'player-profile-footer' }, metrics([stats.games % 100 >= 11 && stats.games % 100 <= 14 ? 'Матчей' : stats.games % 10 === 1 ? 'Матч' : stats.games % 10 >= 2 && stats.games % 10 <= 4 ? 'Матча' : 'Матчей', stats.games], ['Видео', stats.videos]), shareProfile(profileRoute(kind, profile.name))));
  }
  return h('section', { class: 'profile-hero' }, h('p', { class: 'eyebrow' }, 'Профиль команды'),
    h('h1', {}, kind === 'team' ? teamName(profile.team) : profile.name), ...content,
    shareProfile(profileRoute(kind, profile.name)));
}
function videoLink(entry) {
  const { game, team, player } = entry;
  return safeUrl(player.url) ? h('a', { class: 'play', href: player.url, target: '_blank', rel: 'noopener', 'aria-label': `Смотреть хайлайты: ${player.name}, ${shortDate(game.date)}`,
    on: { click: () => window.hlAnalytics?.video(game, team, player), auxclick: event => { if (event.button === 1) window.hlAnalytics?.video(game, team, player); } } }, '▶ Смотреть')
    : h('span', { class: 'dim' }, 'Нет видео');
}
function playerCardButton(entry) {
  const available = window.ublPlayerCards?.available;
  return h('button', { type: 'button', class: 'player-card-button', disabled: available === false,
    title: available === false ? 'Создание карточек временно недоступно' : 'Создать карточку игрока за этот матч',
    'aria-label': `Карточка: ${entry.player.name}, ${shortDate(entry.game.date)}`,
    on: { click: () => {
      window.hlAnalytics?.card?.(entry.game, entry.team, entry.player);
      window.ublPlayerCards?.open(entry);
    } } }, 'Карточка');
}
function historyMatch(entry, link = true) {
  return h('div', { class: 'history-match' }, h('span', { class: 'history-date' }, shortDate(entry.game.date)),
    link ? h('a', { class: 'profile-link history-opponent', href: `#/game/${encodeURIComponent(entry.game.gameId)}` }, entry.opponent?.name || 'Матч')
      : h('span', { class: 'history-opponent' }, entry.opponent?.name || 'Матч'),
    h('span', { class: 'history-team' }, link ? profileLink('team', entry.team.name) : entry.team.name, ` · №${entry.player.number || '—'}`));
}
function historyWarning(entry) {
  return entry.player.missing > 0 || entry.game.missing > 0
    ? h('small', { class: 'miss' }, warnIcon(), 'Часть хайлайтов отсутствует или нарезана неточно') : null;
}
function historyPercent(player, keys) {
  if (!keys.every(key => num(player[key]) !== null)) return null;
  const made = keys.length === 4 ? player.fg2 + player.fg3 : player.ft;
  const attempts = keys.length === 4 ? player.fg2a + player.fg3a : player.fta;
  return attempts > 0 ? made / attempts * 100 : null;
}
function historyTable(entries, total, percentages) {
  const headers = ['Матч / команда', 'Очки', 'С игры', '2-очк.', '3-очк.', 'Штрафные', 'Хайлайты', 'Карточка'];
  const percentCell = (value, fraction) => h('td', { class: 'history-percentage' },
    h('strong', {}, value === null ? '—' : `${formatStat(value)}%`), h('small', {}, fraction));
  const orderedCells = player => { const values = cells(player); return [values[0], values[3], values[1], values[2], values[4]]; };
  return h('div', { class: 'player-history' },
    h('div', { class: 'scroll history-desktop' }, h('table', { class: 'profile-history' },
      h('thead', {}, h('tr', {}, ...headers.map((label, index) => h('th', { scope: 'col', class: index === 0 ? 'l' : '' }, label)))),
      h('tbody', {}, ...entries.map(entry => {
        const values = cells(entry.player);
        return h('tr', {}, h('td', { class: 'l match-cell' }, historyMatch(entry)),
          h('td', { class: 'pts' }, values[0][0]),
          percentCell(historyPercent(entry.player, ['fg2','fg2a','fg3','fg3a']), values[3][0]),
          h('td', {}, values[1][0]), h('td', {}, values[2][0]),
          percentCell(historyPercent(entry.player, ['ft','fta']), values[4][0]),
          h('td', {}, videoLink(entry), historyWarning(entry)), h('td', {}, playerCardButton(entry)));
      })),
      h('tfoot', {}, h('tr', {}, h('th', { class: 'l', scope: 'row' }, 'Итого'), ...orderedCells(total).map(([content, cls]) => h('td', { class: cls }, content)), h('td'), h('td')),
        h('tr', {}, h('th', { class: 'l', scope: 'row' }, 'Попадания, %'), h('td', {}, '—'), ...[percentages[2], percentages[0], percentages[1], percentages[3]].map(value => h('td', {}, value === null ? '—' : `${formatStat(value)}%`)), h('td'), h('td'))))),
    h('div', { class: 'history-mobile' }, ...entries.map((entry, index) => {
      const values = cells(entry.player);
      return h('article', { class: 'history-game' },
        h('details', { open: index === 0 }, h('summary', {}, historyMatch(entry, false),
          h('span', { class: 'history-points' }, h('strong', {}, values[0][0]), h('small', {}, 'очк.')),
          h('span', { class: 'history-chevron', 'aria-hidden': 'true' }, '⌄')),
          h('div', { class: 'history-shots' }, ...['2-очк.', '3-очк.', 'С игры', 'Штр.'].map((label, i) =>
            h('div', {}, h('small', {}, label), h('strong', {}, values[i + 1][0])))),
          h('a', { class: 'history-game-link profile-link', href: `#/game/${encodeURIComponent(entry.game.gameId)}` }, 'Открыть матч')),
        h('div', { class: 'history-game-actions' }, videoLink(entry), playerCardButton(entry)), historyWarning(entry));
    }), h('div', { class: 'history-mobile-total' }, h('strong', {}, 'Итого'), h('span', {}, `Очки: ${formatStat(total.points)}`),
      ...['2-очк.', '3-очк.', 'С игры', 'Штр.'].map((label, i) => h('span', {}, label, ': ', cells(total)[i + 1][0],
        h('small', {}, percentages[i] === null ? '—' : `${formatStat(percentages[i])}%`))))));
}

function renderPlayer(profile) {
  const stats = playerTotals(profile.entries);
  const teams = [...new Map(profile.entries.map(entry => [profileKey(entry.team.name), entry.team])).values()];
  document.title = `${profile.name} · Игрок · УБЛ Highlights`;
  const videos = profile.entries.filter(entry => safeUrl(entry.player.url));
  view(sectionNav('players'), h('a', { class: 'back', href: '#/players' }, '← Все игроки'), coverageNotice(),
    profileHeader('player', profile, h('div', { class: 'profile-teams' }, ...teams.map(team => profileLink('team', team.name)))),
    h('section', { class: 'profile-section' }, h('h2', {}, 'Статистика по матчам'),
      h('p', { class: 'profile-note history-mobile-hint' }, 'Нажмите на матч, чтобы раскрыть броски.'), historyTable(profile.entries, stats.total, stats.percentages)),
    h('section', { class: 'profile-section' }, h('h2', {}, 'Все хайлайты'), videos.length ? h('div', { class: 'profile-grid' }, ...videos.map(entry =>
      h('article', { class: 'profile-card' }, h('p', { class: 'eyebrow' }, shortDate(entry.game.date)),
        h('h3', {}, `${entry.team.name} — ${entry.opponent?.name || 'Соперник'}`),
        h('p', { class: 'profile-note' }, `${formatStat(num(entry.player.points))} очков`),
        entry.player.missing > 0 || entry.game.missing > 0 ? h('p', { class: 'warn-tag' }, warnIcon(), 'Часть хайлайтов отсутствует или нарезана неточно') : null,
        videoLink(entry)))) : h('p', { class: 'note' }, 'Хайлайты игрока пока не опубликованы.')));
  window.scrollTo(0, 0);
}

function renderTeam(profile) {
  const members = [...profile.players.values()].map(player => ({ ...player, stats: playerTotals(player.entries) }))
    .sort((a, b) => (b.stats.total.points ?? -1) - (a.stats.total.points ?? -1) || a.name.localeCompare(b.name, 'ru'));
  document.title = `${profile.name} · Команда · УБЛ Highlights`;
  view(sectionNav('teams'), h('a', { class: 'back', href: state.teamListRoute || '#/teams' }, '← Все команды'), coverageNotice(), profileHeader('team', profile),
    metrics(['Матчи', profile.entries.length]),
    h('section', { class: 'profile-section' }, h('h2', {}, 'Игроки команды'),
      members.length ? h('div', { class: 'profile-grid' }, ...members.map(player => directoryCard('player', player))) : h('p', { class: 'note' }, 'Состав в опубликованных матчах пока не указан.')),
    h('section', { class: 'profile-section' }, h('h2', {}, 'Все матчи и хайлайты'), h('div', { class: 'games' }, ...profile.entries.map(entry => gameCard(entry.game)))));
  window.scrollTo(0, 0);
}

function directoryCard(kind, profile) {
  const stats = kind === 'player' ? profile.stats ?? playerTotals(profile.entries) : null;
  return h('a', { class: 'profile-card directory-card', href: profileRoute(kind, profile.name) },
    h('h2', {}, kind === 'team' ? teamName(profile.team) : profile.name),
    kind === 'player' ? h('p', { class: 'profile-note' }, [...new Set(profile.entries.map(entry => entry.team.name))].join(' · ')) : null,
    h('div', { class: 'directory-stats' }, h('span', {}, `Матчи: ${stats ? stats.games : profile.entries.length}`),
      stats ? h('span', {}, `Видео: ${stats.videos}`) : null));
}
function renderDirectory(kind, profiles, divKey = 'all') {
  const players = kind === 'player';
  const title = players ? 'Игроки' : 'Команды';
  const tabs = players ? [] : tabsFor(state.index ?? []).map(tab => ({ ...tab,
    count: [...profiles.values()].filter(profile => profile.entries.some(entry => inDivision(entry.game, tab.key))).length }));
  if (!players && !tabs.some(tab => tab.key === divKey)) divKey = 'all';
  if (!players) state.teamListRoute = divKey === 'all' ? '#/teams' : `#/teams/${encodeURIComponent(divKey)}`;
  document.title = `${title} · УБЛ Highlights`;
  const box = h('div', { class: 'profile-grid' });
  const count = h('p', { class: 'profile-note', role: 'status' });
  const input = h('input', { type: 'search', placeholder: players ? 'Найти игрока или его команду' : 'Найти команду', 'aria-label': players ? 'Поиск игроков' : 'Поиск команд' });
  const draw = () => {
    const query = profileKey(input.value ?? '');
    const rows = [...profiles.values()].filter(profile => (players || profile.entries.some(entry => inDivision(entry.game, divKey))) &&
      (profileKey(profile.name).includes(query) || (players && profile.entries.some(entry => profileKey(entry.team.name).includes(query)))))
      .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
    count.replaceChildren(`Найдено: ${rows.length}`);
    box.replaceChildren(...(rows.length ? rows.map(profile => directoryCard(kind, players ? profile : { ...profile,
      entries: profile.entries.filter(entry => inDivision(entry.game, divKey)) })) : [h('p', { class: 'note' }, 'Ничего не найдено.')]));
  };
  input.addEventListener('input', draw);
  view(sectionNav(players ? 'players' : 'teams'), h('div', { class: 'directory-heading' }, h('h1', {}, title),
    h('p', { class: 'profile-note' }, players ? 'Статистика и хайлайты за все опубликованные матчи' : 'Игроки, результаты и история опубликованных матчей')),
    coverageNotice(), players ? null : h('nav', { class: 'tabs', 'aria-label': 'Дивизионы команд' }, ...tabs.map(tab =>
      h('a', { class: 'tab', href: tab.key === 'all' ? '#/teams' : `#/teams/${encodeURIComponent(tab.key)}`,
        vars: tab.key === 'all' ? { '--c': '#ffffff', '--on': '#00244d' } : colorVars(tab.div), 'aria-current': tab.key === divKey ? 'page' : null },
      tab.key === 'all' ? null : h('i'), tab.label, h('em', {}, String(tab.count))))),
    h('label', { class: 'search' }, searchIcon(), input), count, box);
  draw();
  window.scrollTo(0, 0);
}

/* ---------- Маршруты ---------- */

let renderVersion = 0;
async function render() {
  const version = ++renderVersion;
  const [, kind, arg] = location.hash.split('/');
  document.title = 'УБЛ · Highlights';
  try {
    if (['player', 'team', 'players', 'teams'].includes(kind)) {
      const isPlayer = kind === 'player' || kind === 'players';
      view(sectionNav(isPlayer ? 'players' : 'teams'), h('p', { class: 'note', role: 'status' }, 'Загружаем статистику опубликованных матчей…'), skeleton(3));
      // При неполной прошлой загрузке повторяем только недоступные файлы.
      if (state.allSettled && state.index?.some(game => !state.games.has(String(game.gameId)))) state.all = null;
      await ensureAllGames();
      if (version !== renderVersion) return;
      const profiles = collectProfiles()[isPlayer ? 'players' : 'teams'];
      if (kind === 'players' || kind === 'teams') renderDirectory(isPlayer ? 'player' : 'team', profiles, kind === 'teams' && arg ? decodeURIComponent(arg) : 'all');
      else {
        const profile = profiles.get(profileKey(decodeURIComponent(arg ?? '')));
        if (profile) isPlayer ? renderPlayer(profile) : renderTeam(profile);
        else view(sectionNav(isPlayer ? 'players' : 'teams'), coverageNotice(), stateBox('Профиль не найден', 'Проверьте ссылку или найдите профиль в общем списке.', h('a', { class: 'back', href: isPlayer ? '#/players' : '#/teams' }, isPlayer ? '← Все игроки' : '← Все команды')));
      }
      window.hlAnalytics?.page();
      return;
    }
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
window.addEventListener('scroll', () => { if (!location.hash || location.hash === '#/' || location.hash.startsWith('#/division/')) state.scroll = window.scrollY; }, { passive: true });
window.addEventListener('hashchange', () => void render());
void render();
