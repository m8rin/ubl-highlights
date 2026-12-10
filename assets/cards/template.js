const PHOTO_PLACEHOLDER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"510\" height=\"780\" viewBox=\"0 0 510 780\"><rect width=\"510\" height=\"780\" fill=\"#d5e0e8\"/><circle cx=\"255\" cy=\"240\" r=\"105\" fill=\"#8ba1b2\"/><path d=\"M45 780V570a210 210 0 0 1 420 0v210\" fill=\"#8ba1b2\"/></svg>");
const escapeHtml = (value) => value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
/** Shared layout for UBL Hub and the static browser renderer. No server dependencies. */
export function playerCardHtml({ match, game, player, media, colors, division, ublLogo, mlblLogo, season }) {
    const teamIndex = game.teams.findIndex(team => team.players.some(p => p.personId === player.personId));
    const metrics = player.metrics;
    const date = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(match.date + 'T12:00:00Z')).replace(/\s*г\.$/, '').toUpperCase();
    const winner = game.teams[0].score === game.teams[1].score ? -1 : game.teams[0].score > game.teams[1].score ? 0 : 1;
    const teamBlock = (index) => {
        const t = game.teams[index];
        const onWhite = ['AVERS STONES', 'ВИТЯЗЬ-УАПО'].includes(t.name.toUpperCase());
        return `<div class="match-team${onWhite ? ' on-white' : ''}">${media.logos[index] ? `<img src="${escapeHtml(media.logos[index])}" alt="">` : '<span class="match-team-empty"></span>'}<strong>${escapeHtml(t.name.toUpperCase())}</strong></div>`;
    };
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtml(player.firstName)} ${escapeHtml(player.lastName)} · статистика за матч</title><style>
  * {
    box-sizing: border-box;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #101e3b;
    font-family: Arial, sans-serif;
  }
  #poster {
    width: 1080px;
    height: 1350px;
    padding: 32px 38px;
    color: #fff;
    position: relative;
    overflow: hidden;
    background:
      radial-gradient(ellipse at -8% 0%, ${colors.primary} 0%, transparent 49%),
      radial-gradient(ellipse at 99% 38%, #00a7b3 0%, transparent 58%),
      radial-gradient(ellipse at 12% 100%, #1d6db0 0%, transparent 58%),
      linear-gradient(140deg, #414168, #143552 60%, #122a4b);
  }
  #poster::before {
    content: '';
    position: absolute;
    inset: 0;
    opacity: .13;
    pointer-events: none;
    background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' opacity='.55' filter='url(%23n)'/%3E%3C/svg%3E");
  }
  .watermark {
    position: absolute;
    width: 950px;
    height: 950px;
    left: 440px;
    top: 380px;
    object-fit: cover;
    filter: grayscale(1) invert(1) brightness(3);
    mix-blend-mode: screen;
    opacity: .045;
  }
  .header {
    position: relative;
    z-index: 1;
  }
  .header {
    height: 92px;
    padding-bottom: 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-bottom: 1px solid #ffffff3d;
    mix-blend-mode: screen;
  }
  .identity {
    display: flex;
    align-items: center;
    gap: 20px;
  }
  .brand-logo {
    width: 180px;
    height: 125px;
    object-fit: cover;
    filter: grayscale(1) invert(1) brightness(3);
    mix-blend-mode: screen;
  }
  .league {
    font-size: 17px;
    font-weight: 700;
    line-height: 1.2;
    letter-spacing: 1px;
  }
  .mlbl-logo {
    width:192px;
    height:72px;
    object-fit:contain;
    filter:brightness(0) invert(1);
  }
  .player-main {
    position:relative;
    z-index:1;
    display:grid;
    grid-template-columns:510px minmax(0,1fr);
    gap:24px;
    height:780px;
  }
  .player-portrait {
    position:relative;
    height:780px;
    border:1px solid #ffffff42;
    overflow:hidden;
    border-radius:12px;
    background:#d7e3eb;
  }
  .player-photo {
    display:block;
    width:100%;
    height:100%;
    object-fit:cover;
    object-position:center 10%;
  }
  .player-portrait:after {
    content:'';
    position:absolute;
    inset:40% 0 0;
    background:linear-gradient(180deg,transparent,#102b45d9 53%,#102b45 100%);
    pointer-events:none;
  }
  .jersey {
    position:absolute;
    top:20px;
    left:20px;
    z-index:2;
    background:${colors.primary};
    color:${colors.onPrimary};
    padding:10px 15px;
    font-size:26px;
    font-weight:800;
    border-radius:6px;
    letter-spacing:1px;
  }
  .player-team-logo {
    position:absolute;
    top:20px;
    right:20px;
    width:78px;
    height:78px;
    object-fit:contain;
    z-index:2;
  }
  .player-identity {
    position:absolute;
    bottom:32px;
    left:28px;
    right:28px;
    z-index:3;
    color:white;
  }
  .player-first {
    font-size:27px;
    font-weight:700;
    letter-spacing:4px;
    margin-bottom:8px;
  }
  .player-last {
    font-size:58px;
    font-weight:800;
    letter-spacing:.5px;
    line-height:1.05;
  }
  .player-values {
    display:grid;
    grid-template-rows:repeat(${metrics.length},minmax(0,1fr));
    gap:16px;
  }
  .player-metric {
    display:flex;
    align-items:center;
    justify-content:space-between;
    padding:0 28px;
    border:1px solid #ffffff42;
    border-radius:12px;
    background:#ffffff17;
  }
  .player-metric strong {
    font-size:92px;
    font-weight:800;
    line-height:1;
    color:${colors.primary};
    letter-spacing:-3px;
    font-variant-numeric:tabular-nums;
  }
  .player-metric span {
    font-size:22px;
    font-weight:700;
    letter-spacing:1px;
    color:#fff;
  }
  .match-card {
    position:relative;
    z-index:1;
    height:238px;
    margin-top:24px;
    background:#ffffff17;
    border:1px solid #ffffff42;
    border-radius:12px;
    padding:20px 24px;
  }
  .match-label {
    font-size:15px;
    font-weight:700;
    letter-spacing:2px;
    color:#e1edf7;
    display:flex;
    justify-content:space-between;
  }
  .match-content {
    display:grid;
    grid-template-columns:minmax(0,1fr) 230px minmax(0,1fr);
    align-items:center;
    height:165px;
    gap:12px;
  }
  .match-team {
    display:flex;
    flex-direction:column;
    align-items:center;
    justify-content:center;
    gap:12px;
    min-width:0;
  }
  .match-team img {
    width:80px;
    height:80px;
    object-fit:contain;
    display:block;
  }
  .match-team strong {
    font-size:20px;
    font-weight:800;
    letter-spacing:.2px;
    text-align:center;
  }
  .match-score {
    font-size:60px;
    font-weight:800;
    text-align:center;
    letter-spacing:1px;
    white-space:nowrap;
  }
  .match-score .won {
    color:${colors.primary};
  }
  .match-score .sep {
    font-weight:400;
    color:#c5dce7;
    padding:0 7px;
  }
  .player-portrait:after {
    inset:auto 0 0;
    height:240px;
    background:linear-gradient(180deg,transparent 0%,#102b45d9 35%,#102b45 100%);
  }
  .header {
    border-bottom:0;
    margin-bottom:20px;
  }
  .match-card {
    height:262px;
  }
  .match-division {
    text-align:center;
    font-size:14px;
    font-weight:700;
    letter-spacing:1.5px;
    color:#d4e5ef;
    margin-top:3px;
  }
  #poster { padding: 64px 38px 32px; }
  .header { margin-bottom: 48px; }
  .player-identity { overflow-wrap: anywhere; }
  .player-last { white-space: nowrap; }
  .match-team.on-white img { background: white; border-radius: 50%; padding: 6px; }
  .match-team-empty { width: 80px; height: 80px; }
</style></head><body><main id="poster">
<img class="watermark" src="${ublLogo}" alt="">
<header class="header"><div class="identity"><img class="brand-logo" src="${ublLogo}" alt="УБЛ"><div class="league">УФИМСКАЯ<br>БАСКЕТБОЛЬНАЯ<br>ЛИГА</div></div><img class="mlbl-logo" src="${mlblLogo}" alt="МЛБЛ"></header>
<section class="player-main"><div class="player-portrait"><img class="player-photo" src="${escapeHtml(media.photo || PHOTO_PLACEHOLDER)}" alt="${media.photo ? escapeHtml(player.lastName) : 'Фото игрока отсутствует'}">${player.number ? `<span class="jersey">#${escapeHtml(player.number)}</span>` : ''}${media.logos[teamIndex] ? `<img class="player-team-logo" src="${escapeHtml(media.logos[teamIndex])}" alt="">` : ''}<div class="player-identity"><div class="player-first">${escapeHtml(player.firstName.toUpperCase())}</div><div class="player-last">${escapeHtml(player.lastName.toUpperCase())}</div></div></div><div class="player-values">${metrics.map(m => `<div class="player-metric"><strong>${m.value}</strong><span>${m.label}</span></div>`).join('')}</div></section>
<section class="match-card"><div class="match-label"><span>${escapeHtml(date)}${match.time ? ' · ' + escapeHtml(match.time) : ''}</span><span>${escapeHtml(season)}</span></div><div class="match-content">${teamBlock(0)}<div class="match-score"><span${winner === 0 ? ' class="won"' : ''}>${game.teams[0].score}</span><span class="sep">:</span><span${winner === 1 ? ' class="won"' : ''}>${game.teams[1].score}</span></div>${teamBlock(1)}</div><div class="match-division">ДИВИЗИОН «${escapeHtml(division.name.toUpperCase())}»</div></section>
</main><script>(() => {
const photo = document.querySelector('.player-photo');
const fallback = ${JSON.stringify(PHOTO_PLACEHOLDER)};
const repair = () => { photo.src = fallback; photo.alt = 'Фото игрока отсутствует'; };
photo.addEventListener('error', repair, { once: true }); photo.decode().catch(repair);
const name = document.querySelector('.player-last');
while (name.scrollWidth > name.clientWidth && parseFloat(getComputedStyle(name).fontSize) > 28) name.style.fontSize = (parseFloat(getComputedStyle(name).fontSize) - 1) + 'px';
})();</script></body></html>`;
}
