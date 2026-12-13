import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const norm=v=>String(v??'').toLowerCase().replace(/ё/g,'е').trim().replace(/\s+/g,' ');
const id=v=>Number.isSafeInteger(Number(v))&&Number(v)>0?Number(v):null;
const number=v=>/^\d+$/.test(String(v).trim())?String(Number(v)):String(v??'').trim();
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export function attachIdentities(game, snapshot){
  if(!snapshot||String(snapshot.gameId)!==String(game.gameId)||snapshot.date!==game.date)return game;
  return {...game,time:game.time||snapshot.time,teams:game.teams.map(team=>{
    const sources=snapshot.teams.filter(t=>norm(t.name)===norm(team.name)||(id(team.teamId)&&id(t.teamId)===id(team.teamId)));
    if(sources.length!==1)return team;
    const source=sources[0];
    return {...team,teamId:source.teamId,logo:/^assets\/cards\/teams\/[0-9]+\.png$/.test(source.logo??'')?source.logo:team.logo,players:(team.players??[]).map(player=>{
      const found=source.players.filter(p=>id(player.personId)?id(p.personId)===id(player.personId):norm(`${p.lastName} ${p.firstName}`)===norm(player.name)&&(!player.number||number(p.number)===number(player.number)));
      if(found.length!==1||!id(found[0].personId))return player;
      const p=found[0], metric=label=>p.metrics?.find(m=>m.label===label)?.value??null;
      return {...player,personId:id(p.personId),displayName:`${p.lastName} ${p.firstName}`.trim(),firstName:p.firstName,lastName:p.lastName,photo:p.photo,
        rebounds:p.stats?.rebounds??metric('ПОДБОРЫ'),assists:p.stats?.assists??metric('ПЕРЕДАЧИ'),steals:p.stats?.steals??metric('ПЕРЕХВАТЫ'),blocks:p.stats?.blocks??metric('БЛОКШОТЫ')};
    })};
  })};
}
export function publicationMeta(game, previous, initialized, now){
  const videos=game.teams.flatMap(t=>(t.players??[]).filter(p=>/^https:\/\//.test(p.url??'')).map(p=>`${id(p.personId)||norm(p.name)}:${p.url}`)).sort();
  const hash=digest(game),oldVideos=new Set(previous?.videos??[]);
  return {hash,videos,publishedAt:previous?.publishedAt??(initialized&&!previous?now:null),
    updatedAt:previous?.hash===hash?previous.updatedAt??null:initialized?now:null,
    videosUpdatedAt:initialized&&previous&&videos.some(v=>!oldVideos.has(v))?now:previous?.videosUpdatedAt??null};
}
async function writeChanged(root, relative, value){
  const file=path.join(root,relative), content=JSON.stringify(value);
  if(await readFile(file,'utf8').catch(()=>null)===content)return false;
  await mkdir(path.dirname(file),{recursive:true});
  await writeFile(file+'.tmp',content);await rename(file+'.tmp',file);return true;
}
export async function build({projectRoot:root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),now=new Date().toISOString()}={}){
  const index=JSON.parse(await readFile(path.join(root,'games/index.json'),'utf8'));
  const old=await readFile(path.join(root,'profiles/index.json'),'utf8').then(JSON.parse).catch(()=>null);
  const oldGames=new Map((old?.games??[]).map(g=>[String(g.gameId),g]));
  const aliases=new Map();
  for(const g of old?.games??[])for(const t of g.teams)for(const p of t.players??[]){const key=id(p.personId);if(!key)continue;if(!aliases.has(key))aliases.set(key,new Set());for(const name of [p.name,p.displayName,...p.aliases??[]])if(name)aliases.get(key).add(name);}
  const games=[];let identified=0,total=0;
  for(const entry of index){
    let game=JSON.parse(await readFile(path.join(root,`games/${entry.gameId}.json`),'utf8'));
    const snapshot=await readFile(path.join(root,`cards/${entry.gameId}.json`),'utf8').then(JSON.parse).catch(()=>null);
    const prior=oldGames.get(String(game.gameId));
    if(prior)game={...game,teams:game.teams.map(t=>{const old=prior.teams.find(o=>norm(o.name)===norm(t.name));return {...t,teamId:t.teamId||old?.teamId,players:(t.players??[]).map(p=>{const matches=(old?.players??[]).filter(o=>norm(o.name)===norm(p.name)&&number(o.number)===number(p.number));return id(p.personId)||matches.length!==1?p:{...p,personId:matches[0].personId};})};})};
    game=attachIdentities({...game,division:entry.division||game.division},snapshot);
    game={...game,teams:game.teams.map(t=>({...t,players:(t.players??[]).map(p=>id(p.personId)?{...p,aliases:[...new Set([p.name,p.displayName,...aliases.get(id(p.personId))??[]].filter(Boolean))]}:p)}))};
    // Missing IDs remain separate legacy profiles; never guess across namesakes.
    for(const t of game.teams)for(const p of t.players??[]){total++;if(id(p.personId))identified++;}
    const publication=publicationMeta(game,oldGames.get(String(game.gameId))?.publication,!!old,now);
    games.push({...game,publication});
  }
  const unchanged=JSON.stringify(old?.games)===JSON.stringify(games);
  const result={version:1,generatedAt:unchanged?old.generatedAt:now,games};
  await writeChanged(root,'profiles/index.json',result);
  const matches=games.map(({gameId,date,time,title,division,missing,publication,teams})=>({gameId,date,time,title,division,missing,
    publication:{publishedAt:publication.publishedAt,updatedAt:publication.updatedAt,videosUpdatedAt:publication.videosUpdatedAt,videoCount:publication.videos.length},
    teams:teams.map(({name,score,teamId,logo})=>({name,score,teamId,logo}))}));
  await writeChanged(root,'profiles/matches.json',{version:1,games:matches});
  await writeChanged(root,'profiles/search.json',{version:1,games:games.map(({gameId,date,teams})=>({gameId,date,
    teams:teams.map(({name,players=[]})=>({name,players:players.map(({name,personId,displayName,aliases})=>({name,personId,displayName,aliases}))}))}))});
  console.log(`Профили: ${games.length} матчей, ID у ${identified}/${total} записей игроков.`);
  return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await build();
