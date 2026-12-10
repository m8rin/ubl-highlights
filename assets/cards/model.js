export const DIVISIONS = {
  pretend: { name: 'Претенденты', primary: '#00244d', onPrimary: '#fff' },
  razvitie: { name: 'Развитие', primary: '#22d3ee', onPrimary: '#062033' },
  start: { name: 'Старт', primary: '#ff7a2f', onPrimary: '#062033' },
};
const norm = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[«»"“”]/g,'').trim().replace(/\s+/g,' ');
const number = value => /^\d+$/.test(String(value).trim()) ? String(Number(value)) : String(value).trim();
export function selectPlayer(game, entry) {
  if (game.version!==1 || String(game.gameId)!==String(entry.game.gameId) || game.date!==entry.game.date || !DIVISIONS[game.division] || !Array.isArray(game.teams) || game.teams.length!==2) throw Error('Для этого матча пока нет данных карточки.');
  const found = game.teams.filter(t=>norm(t.name)===norm(entry.team.name)).flatMap(t=>t.players).filter(p=> {
    if(Number.isSafeInteger(Number(entry.player.personId)) && Number(entry.player.personId)>0) return p.personId===Number(entry.player.personId);
    return norm(`${p.lastName} ${p.firstName}`)===norm(entry.player.name) && (!entry.player.number || number(p.number)===number(entry.player.number));
  });
  if(found.length!==1) throw Error('Не удалось однозначно определить игрока в этом матче.');
  const player=found[0];
  if(!Array.isArray(player.metrics) || !player.metrics.length) throw Error('У игрока нет положительных показателей за этот матч.');
  return player;
}
export function seasonLabel(date) {
  const [year,month]=date.split('-').map(Number), start=month>=9?year:year-1;
  return `СЕЗОН ${start}-${String(start+1).slice(2)}`;
}
