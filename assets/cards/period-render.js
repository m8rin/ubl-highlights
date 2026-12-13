import {playerCardHtml} from './template.js';
import {DIVISIONS,seasonLabel} from './model.js';
import {asset,renderPoster} from './render.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const season=date=>{const [y,m]=date.split('-').map(Number);return String(m>=9?y:y-1);};
export function periodEntries(profile,period){
  return profile.entries.filter(e=>e.game.division===period.division&&(!period.team||e.team.name===period.team)&&
    (period.kind==='month'?e.game.date.slice(0,7)===period.value:season(e.game.date)===period.value));
}
export function periodSummary(profile,period){
  const entries=periodEntries(profile,period);
  if(!entries.length)throw Error('В выбранном периоде нет опубликованных матчей игрока.');
  const metrics=[['points','ОЧКИ'],['rebounds','ПОДБОРЫ'],['assists','ПЕРЕДАЧИ'],['steals','ПЕРЕХВАТЫ'],['blocks','БЛОКШОТЫ']].flatMap(([key,label])=>{
    const known=entries.map(e=>e.player[key]).filter(v=>typeof v==='number'&&Number.isFinite(v));
    const value=known.reduce((a,b)=>a+b,0);return value>0?[{label,value}]:[];
  });
  if(!metrics.length)throw Error('За выбранный период нет положительных показателей.');
  const pointRows=entries.filter(e=>typeof e.player.points==='number'&&Number.isFinite(e.player.points));
  const average=pointRows.length?pointRows.reduce((n,e)=>n+e.player.points,0)/pointRows.length:null;
  const count=new Set(entries.map(e=>e.game.gameId)).size;
  return {entries,metrics,count,average,points:metrics.find(m=>m.label==='ОЧКИ')?.value??0};
}
export async function generate(entry,signal){
  const {profile,period}=entry,{entries,metrics,count,points,average}=periodSummary(profile,period),latest=entries[0];
  const division=DIVISIONS[period.division];if(!division)throw Error('Выберите дивизион.');
  const photoEntry=entries.find(e=>e.player.photo)||latest;
  const [photo,logo,ublLogo,mlblLogo]=await Promise.all([asset(photoEntry.player.photo,signal),
    new Set(entries.map(e=>e.team.name)).size===1?asset(`assets/cards/teams/${latest.team.teamId}.png`,signal):'',
    asset('assets/cards/ubl-logo.jpg',signal,true),asset('assets/cards/mlbl-logo.svg',signal,true)]);
  const parts=profile.name.trim().split(/\s+/);
  const player={personId:latest.player.personId,lastName:latest.player.lastName||parts[0],firstName:latest.player.firstName||parts.slice(1).join(' '),number:'',metrics};
  const game={teams:[{name:latest.team.name,score:0,players:[player]},{name:'',score:0,players:[]}]};
  let html=playerCardHtml({match:{date:latest.game.date},game,player,media:{photo,logos:[logo,'']},colors:division,division,ublLogo,mlblLogo,season:seasonLabel(latest.game.date)});
  const label=period.kind==='month'?new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(period.value+'-15T12:00:00Z')):`СЕЗОН ${period.value}–${String(Number(period.value)+1).slice(2)}`;
  const teams=[...new Set(entries.map(e=>e.team.name))].join(' · ');
  const matchWord=count%100>=11&&count%100<=14?'МАТЧЕЙ':count%10===1?'МАТЧ':count%10>=2&&count%10<=4?'МАТЧА':'МАТЧЕЙ';
  const block=`<section class="match-card period-card"><div class="match-label"><span>${period.kind==='month'?'ИТОГИ МЕСЯЦА':'ИТОГИ СЕЗОНА'}</span><span>${esc(division.name.toUpperCase())}</span></div><div class="period-title">${esc(label.toUpperCase())}</div><div class="period-summary"><span><b>${count}</b> ${matchWord}</span><span><b>${average===null?'—':average.toLocaleString('ru-RU',{maximumFractionDigits:1})}</b> ОЧКОВ ЗА МАТЧ</span></div><div class="period-teams">${esc(teams)}</div><div class="period-note">ПО ОПУБЛИКОВАННЫМ МАТЧАМ · ДОСТУПНАЯ СТАТИСТИКА</div></section>`;
  html=html.replace(/<section class="match-card">[\s\S]*?<\/section>/,()=>block).replace('</style>',` .period-title{font-size:30px;font-weight:800;margin:18px 0 12px}.period-summary{display:flex;gap:40px;align-items:center;font-size:17px}.period-summary b{font-size:40px;margin-right:8px}.period-teams{font-size:18px;margin-top:12px;max-height:48px;overflow:hidden}.period-note{font-size:12px;color:#d4e5ef;margin-top:12px}.period-card{height:270px;padding:20px 24px} </style>`);
  signal.throwIfAborted();
  return {blob:await renderPoster(html,signal),hasPhoto:!!photo,filename:`ubl-player-${player.personId||'legacy'}-${period.kind}-${period.value}-${period.division}.png`};
}
