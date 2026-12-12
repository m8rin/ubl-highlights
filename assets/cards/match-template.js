// Generated from UBL Hub game-stats-graphic.ts. Run scripts/export-match-card-template.mjs to update.
import {DIVISIONS, seasonLabel as cardSeasonLabel} from './model.js';
const seasonLabel=date=>cardSeasonLabel(date.toISOString().slice(0,10));
const escapeHtml=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const PHOTO_PLACEHOLDER="data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxMjAiIGhlaWdodD0iMTQ0IiB2aWV3Qm94PSIwIDAgMTIwIDE0NCI+PHJlY3Qgd2lkdGg9IjEyMCIgaGVpZ2h0PSIxNDQiIGZpbGw9IiNkNWUwZTgiLz48Y2lyY2xlIGN4PSI2MCIgY3k9IjQ2IiByPSIyMyIgZmlsbD0iIzhiYTFiMiIvPjxwYXRoIGQ9Ik0xNiAxNDR2LTI1YTQ0IDQ0IDAgMCAxIDg4IDB2MjUiIGZpbGw9IiM4YmExYjIiLz48L3N2Zz4=";
export function matchStatsHtml(match, data, {ublLogo, mlblLogo}) {
    const colors = DIVISIONS[match.divisionKey];
    if (!colors) throw Error("Неизвестный дивизион матча.");
    const winner = data.teams[0].score === data.teams[1].score ? -1 : data.teams[0].score > data.teams[1].score ? 0 : 1;
    const date = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
        .format(new Date(match.date + 'T12:00:00Z')).replace(/\s*г\.$/, '').toUpperCase();
    const team = (index) => {
        const t = data.teams[index];
        const onWhite = ['AVERS STONES', 'ВИТЯЗЬ-УАПО'].includes(t.name.toUpperCase());
        return `<div class="result-team${onWhite ? ' on-white' : ''}">${t.logo ? `<img src="${escapeHtml(t.logo)}" alt="">` : '<span class="team-logo-empty"></span>'}<strong>${escapeHtml(t.name.toUpperCase())}</strong></div>`;
    };
    const player = (p, side) => `<div class="leader-person${side === 1 ? ' right' : ''}${side === winner ? ' winning-team' : ''}"><img class="leader-photo" src="${escapeHtml(p.photo || PHOTO_PLACEHOLDER)}" alt="${p.photo ? escapeHtml(p.lastName) : 'Фото игрока отсутствует'}"><div class="leader-name"><strong>${escapeHtml(p.lastName.toUpperCase())}</strong><span>${escapeHtml(p.firstName.toUpperCase())}</span></div><strong class="leader-value">${escapeHtml(p.value)}</strong></div>`;
    return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><title>УБЛ · ${escapeHtml(match.homeTeam)} — ${escapeHtml(match.awayTeam)} · статистика</title>
<style>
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
  .header, .hero {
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
    width: 150px;
    height: 104px;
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
  .season {
    font-size: 15px;
    letter-spacing: 2px;
    color: #deedf3;
  }
  .hero {
    height: 112px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 400px;
    gap: 12px;
    align-items: center;
  }
  .hero h1 {
    font-size: 64px;
    font-weight: 600;
    letter-spacing: 3px;
    line-height: 1.15;
    white-space: nowrap;
    margin: 0;
  }
  .hero {
    height:100px;
  }
  .hero h1 {
    font-size:60px;
    letter-spacing:2px;
  }
  .game-meta {
    position:relative;
    z-index:1;
    display:flex;
    align-items:center;
    justify-content:space-between;
    height:44px;
    margin-bottom:14px;
    border-top:1px solid #ffffff3d;
    border-bottom:1px solid #ffffff3d;
    font-size:17px;
    font-weight:700;
    letter-spacing:1px;
  }
  .result {
    position:relative;
    z-index:1;
    height:220px;
    display:grid;
    grid-template-columns:260px minmax(0,1fr) 260px;
    align-items:center;
  }
  .result-team {
    display:flex;
    flex-direction:column;
    align-items:center;
    gap:14px;
  }
  .result-team img {
    width:116px;
    height:116px;
    object-fit:contain;
    display:block;
  }
  .result-team strong {
    font-size:22px;
    font-weight:800;
    letter-spacing:.3px;
    text-align:center;
  }
  .result-center {
    text-align:center;
  }
  .score {
    font-size:100px;
    font-weight:800;
    letter-spacing:-3px;
    white-space:nowrap;
    line-height:1.15;
    font-variant-numeric:tabular-nums;
  }
  .score .winner {
    color:${colors.primary};
  }
  .score .colon {
    font-weight:400;
    font-size:66px;
    color:#c1d9e7;
    vertical-align:10px;
    padding:0 12px;
  }
  .quarters {
    position:relative;
    z-index:1;
    display:grid;
    grid-template-columns:repeat(4,1fr);
    gap:10px;
    margin-top:10px;
    height:64px;
  }
  .quarter {
    border:1px solid #ffffff42;
    background:#ffffff17;
    border-radius:10px;
    display:flex;
    align-items:center;
    justify-content:center;
    gap:14px;
  }
  .quarter strong {
    font-size:28px;
    letter-spacing:1px;
  }
  .team-comparison {
    position:relative;
    z-index:1;
    margin-top:22px;
  }
  .comparison-rows {
    display:flex;
    flex-direction:column;
    gap:8px;
  }
  .comparison-row {
    height:48px;
    display:grid;
    grid-template-columns:160px minmax(0,1fr) 160px;
    align-items:center;
    border:1px solid #ffffff42;
    border-radius:9px;
    background:#ffffff17;
    text-align:center;
  }
  .comparison-row strong {
    font-size:27px;
    font-weight:800;
  }
  .comparison-row span {
    font-size:17px;
    letter-spacing:1px;
    color:#e5f1f5;
  }
  .leaders {
    position:relative;
    z-index:1;
    margin-top:20px;
  }
  .leader-rows {
    display:flex;
    flex-direction:column;
    gap:8px;
  }
  .leader-row {
    height:92px;
    display:grid;
    grid-template-columns:minmax(0,1fr) 180px minmax(0,1fr);
    align-items:center;
    background:#ffffff17;
    border:1px solid #ffffff42;
    border-radius:10px;
    padding:0 20px;
    gap:12px;
  }
  .leader-person {
    display:flex;
    align-items:center;
    justify-content:space-between;
    gap:10px;
  }
  .leader-person.right {
    flex-direction:row-reverse;
    text-align:right;
  }
  .leader-name strong {
    display:block;
    font-size:21px;
    letter-spacing:.2px;
  }
  .leader-name span {
    display:block;
    font-size:14px;
    letter-spacing:1px;
    margin-top:6px;
    color:#d4e5ef;
  }
  .leader-value {
    font-size:35px;
    font-weight:800;
    color:${colors.primary};
  }
  .leader-category {
    text-align:center;
    font-size:15px;
    font-weight:700;
    letter-spacing:1px;
    color:#e5f1f5;
  }
  .mlbl-logo {
    width:160px;
    height:60px;
    object-fit:contain;
    filter:brightness(0) invert(1);
  }
  .quarter {
    gap:0;
  }
  .quarter strong {
    font-size:30px;
  }
  .leader-row {
    grid-template-columns:minmax(0,1fr) 150px minmax(0,1fr);
    padding:0 16px;
    gap:12px;
  }
  .leader-person {
    gap:12px;
    min-width:0;
  }
  .leader-photo {
    width:62px;
    height:72px;
    object-fit:cover;
    object-position:center 18%;
    border-radius:5px;
    flex-shrink:0;
  }
  .leader-name {
    min-width:0;
    flex:1;
  }
  .leader-name strong {
    font-size:18px;
    white-space:nowrap;
    letter-spacing:0;
  }
  .leader-name span {
    font-size:13px;
  }
  .leader-value {
    font-size:32px;
    flex-shrink:0;
  }
  .leader-category {
    font-size:14px;
    letter-spacing:.5px;
  }
  .hero {
    grid-template-columns:1fr;
  }
  .comparison-row {
    grid-template-columns:130px 310px 130px;
    justify-content:center;
  }
  .comparison-row span {
    text-align:center;
  }
  .comparison-row strong {
    text-align:center;
  }
  .result-center {
    display:flex;
    align-items:center;
    justify-content:center;
  }
  .result {
    height:240px;
  }
  .result-team img {
    width:136px;
    height:136px;
  }
  .result-team strong {
    font-size:24px;
  }
  .score {
    font-size:112px;
  }
  .score .colon {
    font-size:72px;
  }
  .quarters {
    height:72px;
  }
  .quarter strong {
    font-size:34px;
  }
  .comparison-row {
    height:56px;
    grid-template-columns:130px 310px 130px;
  }
  .comparison-row strong {
    font-size:31px;
  }
  .comparison-row span {
    font-size:19px;
  }
  .team-comparison {
    margin-top:20px;
  }
  .leaders {
    margin-top:20px;
  }
  .leader-row {
    height:110px;
  }
  .leader-photo {
    width:74px;
    height:90px;
  }
  .leader-name strong {
    font-size:19px;
  }
  .leader-name span {
    font-size:14px;
  }
  .leader-value {
    font-size:37px;
  }
  .leader-category {
    font-size:15px;
  }
  .comparison-row strong {
    color:#fff;
  }
  .leader-value {
    color:#fff;
  }
  .winning-team .leader-value {
    color:${colors.primary};
  }
  .score .winner, .winning-team .leader-value {
    color:#fff;
    background:${colors.primary};
    border-radius:6px;
    padding:0 6px;
  }
  .score .winner, .winning-team .leader-value {
    color:${colors.primary};
    background:transparent;
    border-radius:0;
    padding:0;
  }
  .quarters { grid-template-columns: repeat(${data.periods.length}, minmax(0, 1fr)); }
  .result-team.on-white img { background: #fff; border-radius: 50%; padding: 8px; }
  .leader-name strong { white-space: normal; overflow-wrap: anywhere; }
  .score .winner, .winning-team .leader-value { color: ${colors.primary}; background: transparent; padding: 0; border-radius: 0; }
  .team-logo-empty { width: 136px; height: 136px; }
</style></head><body><main id="poster">
<img class="watermark" src="${ublLogo}" alt="">
<header class="header"><div class="identity"><img class="brand-logo" src="${ublLogo}" alt="УБЛ"><div class="league">УФИМСКАЯ<br>БАСКЕТБОЛЬНАЯ<br>ЛИГА</div></div><img class="mlbl-logo" src="${mlblLogo}" alt="МЛБЛ"></header>
<section class="hero"><h1>СТАТИСТИКА</h1></section>
<div class="game-meta"><span>${escapeHtml(date)}${match.time ? ' · ' + escapeHtml(match.time) : ''}</span><span>${escapeHtml(seasonLabel(new Date(match.date + 'T12:00:00Z')))}</span></div>
<section class="result">${team(0)}<div class="result-center"><div class="score"><span${winner === 0 ? ' class="winner"' : ''}>${data.teams[0].score}</span><span class="colon">:</span><span${winner === 1 ? ' class="winner"' : ''}>${data.teams[1].score}</span></div></div>${team(1)}</section>
<div class="quarters">${data.periods.map(p => `<div class="quarter"><strong>${escapeHtml(p)}</strong></div>`).join('')}</div>
<section class="team-comparison"><div class="comparison-rows">${data.metrics.map(m => `<div class="comparison-row"><strong>${escapeHtml(m.values[0])}</strong><span>${escapeHtml(m.label)}</span><strong>${escapeHtml(m.values[1])}</strong></div>`).join('')}</div></section>
<section class="leaders"><div class="leader-rows">${data.leaders.map(l => `<div class="leader-row">${player(l.players[0], 0)}<div class="leader-category">${escapeHtml(l.label)}</div>${player(l.players[1], 1)}</div>`).join('')}</div></section>
</main><script>
(() => {
const fallback = ${JSON.stringify(PHOTO_PLACEHOLDER)};
for (const photo of document.querySelectorAll('.leader-photo')) {
  const repair = () => { photo.src = fallback; photo.alt = 'Фото игрока отсутствует'; };
  photo.addEventListener('error', repair, { once: true });
  photo.decode().catch(repair);
}
})();
</script></body></html>`;
}
