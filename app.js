'use strict';
const select = document.getElementById('game');
const message = document.getElementById('message');
const teams = document.getElementById('teams');

const load = async path => {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(path);
  return response.json();
};
/** Создаёт элемент с заданными свойствами и дочерними узлами. */
function make(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const formatDate = date => date.split('-').reverse().join('.');

async function show(gameId) {
  teams.replaceChildren();
  message.textContent = 'Загрузка…';
  try {
    const game = await load(`games/${encodeURIComponent(gameId)}.json`);
    message.textContent = '';
    for (const team of game.teams) {
      const list = make('ul');
      for (const player of team.players) {
        if (!/^https:\/\//.test(player.url)) continue;
        const link = make('a', { className: 'player', href: player.url, target: '_blank', rel: 'noopener' },
          make('span', { className: 'number', textContent: player.number }),
          make('span', { textContent: player.name }),
          make('span', { className: 'go', textContent: 'Смотреть ›' }));
        list.append(make('li', {}, link));
      }
      teams.append(make('h2', { textContent: team.name }), list);
    }
  } catch {
    message.textContent = 'Не удалось загрузить матч.';
  }
}

async function init() {
  try {
    const games = await load('games/index.json');
    if (!games.length) { select.replaceChildren(make('option', { textContent: 'Матчей пока нет' })); return; }
    select.replaceChildren(...games.map(game => make('option', { value: String(game.gameId), textContent: `${formatDate(game.date)} · ${game.title}` })));
    const wanted = location.hash.slice(1);
    if (games.some(game => String(game.gameId) === wanted)) select.value = wanted;
    select.disabled = false;
    select.addEventListener('change', () => { location.hash = select.value; void show(select.value); });
    void show(select.value);
  } catch {
    select.replaceChildren(make('option', { textContent: 'Матчей пока нет' }));
  }
}

void init();
