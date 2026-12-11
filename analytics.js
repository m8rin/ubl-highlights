'use strict';
/* ID счётчика задаётся в meta yandex-metrica-id. До настройки запросов к Метрике нет. */
(() => {
  const id = Number(document.querySelector('meta[name="yandex-metrica-id"]')?.content);
  const enabled = Number.isSafeInteger(id) && id > 0 && ['highlights.ublufa.ru', 'ublufa.ru', 'www.ublufa.ru', 'm8rin.github.io'].includes(location.hostname);
  let previous;
  if (enabled) {
    window.ym = window.ym || function () { (window.ym.a = window.ym.a || []).push(arguments); };
    window.ym.l = Date.now();
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://mc.yandex.ru/metrika/tag.js?id=${id}`;
    document.head.append(script);
    // Все просмотры SPA отправляем сами, без двойного учёта первого открытия.
    window.ym(id, 'init', { defer: true, trackHash: false, trackLinks: true, accurateTrackBounce: true, webvisor: false, clickmap: false });
  }
  function send(method, ...args) {
    if (!enabled) return;
    try { window.ym(id, method, ...args); } catch { /* аналитика не мешает навигации */ }
  }
  const matchName = game => `${game.date || ''} · ${game.title || 'Матч'} (#${game.gameId})`;
  window.hlAnalytics = {
    page(game) {
      const url = location.href;
      if (url === previous) return;
      send('hit', url, { title: document.title, referer: previous || document.referrer });
      previous = url;
      if (game) send('reachGoal', 'game_open', { match_name: matchName(game) });
    },
    card(game, team, player) {
      send('reachGoal', 'player_card_open', {
        card_player: player.name,
        card_match: matchName(game),
        card_team: team.name,
        card_number: String(player.number || '—'),
      });
    },
    video(game, team, player) {
      send('reachGoal', 'video_open', { video_name: `${matchName(game)} · ${team.name} · №${player.number || '—'} ${player.name}` });
    },
  };
})();
