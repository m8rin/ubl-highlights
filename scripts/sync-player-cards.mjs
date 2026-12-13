import { writeFile, mkdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { competitions, planCardSync } from './card-sync-plan.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const origin = 'https://reg.infobasket.su';
export const metrics = [['Points','ОЧКИ'],['Rebound','ПОДБОРЫ'],['Assist','ПЕРЕДАЧИ'],['Steal','ПЕРЕХВАТЫ'],['Blocks','БЛОКШОТЫ']];
const id = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
export function snapshot(raw, entry) {
  if (String(raw.Online?.GameID) !== String(entry.gameId) || raw.GameDate !== entry.date.split('-').reverse().join('.')) throw Error('Источник вернул другой матч или дату');
  if (!Array.isArray(raw.GameTeams) || raw.GameTeams.length !== 2) throw Error('Нет двух команд');
  const time = String(raw.GameTime ?? '').replace('.', ':');
  return { version: 1, gameId: entry.gameId, date: entry.date, time: raw.HasTime && /^\d{2}:\d{2}$/.test(time) ? time : null, division: entry.division,
    teams: raw.GameTeams.map(t => {
      if (!id(t.TeamID) || !Number.isFinite(t.Score) || !Array.isArray(t.Players)) throw Error('Нет счёта или состава');
      return { teamId: id(t.TeamID), name: String(t.TeamName?.CompTeamNameRu || ''), score: t.Score, logo: '',
        players: t.Players.filter(p => id(p.PersonID)).map(p => ({ personId: id(p.PersonID), number: String(p.DisplayNumber ?? p.PlayerNumber ?? '').trim(),
          firstName: String(p.FirstNameRu || '').trim(), lastName: String(p.LastNameRu || '').trim(), photo: '',
          metrics: metrics.flatMap(([field,label]) => typeof p[field] === 'number' && Number.isFinite(p[field]) && p[field] > 0 ? [{label,value:p[field]}] : []) })) };
    }) };
}
async function request(url) {
  let last;
  for (let i=0;i<3;i++) {
    try { const r = await fetch(url,{signal:AbortSignal.timeout(25000)}); if (!r.ok) throw Error(`HTTP ${r.status}`); return r; }
    catch(e) { last=e; if(i<2) await new Promise(r=>setTimeout(r,1000*(i+1))); }
  }
  throw last;
}
async function save(file, content) {
  await mkdir(path.dirname(file),{recursive:true});
  await writeFile(file+'.tmp',content); await rename(file+'.tmp',file);
}
const inFlight = new Map();
async function image(url, relative, projectRoot=root, refreshMedia=false) {
  const file=path.join(projectRoot,relative);
  if (inFlight.has(file)) return inFlight.get(file);
  const task = (async()=>{
    if (!refreshMedia && (await stat(file).catch(()=>null))?.size > 100) return relative;
    try {
      const r=await request(url), bytes=Buffer.from(await r.arrayBuffer());
      // Serve every downloaded image as PNG/JPEG, never save a remote SVG/HTML script.
      const valid=bytes[0]===0xff&&bytes[1]===0xd8 || bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
      if(!valid || bytes.length<100 || bytes.length>8000000) throw Error('Нет фотографии');
      await save(file,bytes); return relative;
    } catch { return (await stat(file).catch(()=>null))?.size > 100 ? relative : ''; }
  })();
  inFlight.set(file,task); return task;
}
export async function sync({projectRoot=root,args=process.argv.slice(2)}={}) {
  const {queue,skipped,seeded,mode}=await planCardSync({root:projectRoot,kind:'player',args});
  console.log(`Карточки игроков: режим ${mode}, к загрузке ${queue.length}, из кэша ${skipped}`);
  let updated=0, failed=0, missingPhotos=0;
  await Promise.all(Array.from({length:3},async()=>{
    while(queue.length) {
      const {entry,sourceHash}=queue.shift(), comp=competitions[entry.division];
      try {
        const raw=await (await request(`${origin}/Widget/GetOnline/${entry.gameId}?format=json&lang=ru`)).json();
        const game=snapshot(raw,entry);
        game.sourceHash=sourceHash;
        for(const t of game.teams) {
          t.logo=await image(`${origin}/Widget/GetTeamLogo/${t.teamId}?compId=${comp}`,`assets/cards/teams/${t.teamId}.png`,projectRoot,args.includes('--refresh-media'));
          for(const p of t.players) {
            p.photo=await image(`${origin}/Widget/GetPersonPhoto/${p.personId}?d=1&compId=${comp}&teamId=${t.teamId}`,`assets/cards/people/${p.personId}-${t.teamId}.jpg`,projectRoot,args.includes('--refresh-media'));
            if(!p.photo) missingPhotos++;
          }
        }
        await save(path.join(projectRoot,`cards/${entry.gameId}.json`),JSON.stringify(game,null,2)+'\n');
        updated++; console.log(`Карточки: ${entry.gameId}, ${game.teams.map(t=>t.players.length).join('+')} игроков`);
      } catch(e) { failed++; console.error(`Матч ${entry.gameId}: ${e.message}. Прежние данные сохранены.`); }
    }
  }));
  console.log(JSON.stringify({updated,failed,missingPhotos,skipped,seeded}));
  if(!updated && failed) throw Error('Не удалось обновить ни одного матча');
}
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) await sync();
