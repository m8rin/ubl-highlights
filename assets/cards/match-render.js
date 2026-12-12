import {asset, renderPoster} from './render.js';
import {matchStatsHtml} from './match-template.js';
import {DIVISIONS} from './model.js';

const norm=value=>String(value??'').toLowerCase().replace(/ё/g,'е').trim().replace(/\s+/g,' ');
export function selectMatch(snapshot, game) {
  if(snapshot?.version!==1 || String(snapshot.gameId)!==String(game.gameId) || snapshot.date!==game.date || snapshot.division!==game.division || !DIVISIONS[snapshot.division])throw Error('Для этого матча пока нет данных инфографики.');
  const data=snapshot.stats;
  if(!Array.isArray(data?.teams)||data.teams.length!==2 || !Array.isArray(game.teams)||game.teams.length!==2 ||
    data.teams.some((team,i)=>norm(team.name)!==norm(game.teams[i].name)||team.score!==game.teams[i].score) ||
    !Array.isArray(data.periods)||data.periods.length<4||data.periods.some(p=>!/^\d+\s*:\s*\d+$/.test(p))||
    !Array.isArray(data.metrics)||data.metrics.length!==5||data.metrics.some(m=>!m.label||m.values?.length!==2)||
    !Array.isArray(data.leaders)||data.leaders.length!==3||data.leaders.some(l=>!l.label||l.players?.length!==2))throw Error('Статистика инфографики не совпадает с матчем или ещё не обновлена. Попробуйте позже.');
  return data;
}
export async function generate(entry, signal) {
  const game=entry.game, id=Number(game.gameId);
  if(!Number.isSafeInteger(id)||id<=0)throw Error('Неверный номер матча.');
  const response=await fetch(new URL(`../../match-cards/${id}.json`,import.meta.url),{signal});
  if(!response.ok)throw Error('Инфографика этого матча ещё не опубликована. Попробуйте позже.');
  const snapshot=await response.json(), source=selectMatch(snapshot,game);
  const [teams,leaders,ublLogo,mlblLogo]=await Promise.all([
    Promise.all(source.teams.map(async team=>({...team,logo:await asset(team.logo,signal)}))),
    Promise.all(source.leaders.map(async leader=>({...leader,players:await Promise.all(leader.players.map(async player=>({...player,photo:await asset(player.photo,signal)})))}))),
    asset('assets/cards/ubl-logo.jpg',signal,true),asset('assets/cards/mlbl-logo.svg',signal,true),
  ]);
  signal.throwIfAborted();
  const html=matchStatsHtml({date:snapshot.date,time:snapshot.time,divisionKey:snapshot.division,homeTeam:teams[0].name,awayTeam:teams[1].name},{...source,teams,leaders},{ublLogo,mlblLogo});
  return {blob:await renderPoster(html,signal),filename:`ubl-match-${id}.png`};
}
