import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseMatchStatsHtml} from './match-stats-parser.mjs';
import {competitions,planCardSync} from './card-sync-plan.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const norm=value=>String(value).toLowerCase().replace(/ё/g,'е').trim().replace(/\s+/g,' ');
async function save(file,content){await mkdir(path.dirname(file),{recursive:true});await writeFile(file+'.tmp',content);await rename(file+'.tmp',file);}
const mediaWrites=new Map();
async function media(uri,projectRoot=root){
  if(!uri)return '';
  const match=/^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/.exec(uri);
  if(!match)return '';
  const bytes=Buffer.from(match[2],'base64'), png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(bytes.length<100||bytes.length>8000000||!png&&!(bytes[0]===255&&bytes[1]===216))return '';
  const relative=`assets/cards/match/${createHash('sha256').update(bytes).digest('hex')}.${png?'png':'jpg'}`;
  const file=path.join(projectRoot,relative);
  if(!mediaWrites.has(file))mediaWrites.set(file,save(file,bytes));
  await mediaWrites.get(file);return relative;
}
export async function sync({projectRoot=root,args=process.argv.slice(2)}={}){
  const {queue,skipped,seeded,mode}=await planCardSync({root:projectRoot,kind:'match',args});
  console.log(`Инфографика: режим ${mode}, к загрузке ${queue.length}, из кэша ${skipped}`);
  let updated=0,failed=0;
  await Promise.all(Array.from({length:3},async()=>{while(queue.length){const {entry,sourceHash}=queue.shift();try{
    const url=new URL('https://infographic.ilovebasket.ru/game/');
    for(const [key,value] of Object.entries({region:16,tab:0,compID:competitions[entry.division],tag:`mlbl-02-${entry.division}`,id:entry.gameId}))url.searchParams.set(key,String(value));
    const response=await fetch(url,{signal:AbortSignal.timeout(45000)});if(!response.ok)throw Error(`HTTP ${response.status}`);
    const stats=parseMatchStatsHtml(await response.text());
    const official=JSON.parse(await readFile(path.join(projectRoot,`cards/${entry.gameId}.json`),'utf8'));
    const game=JSON.parse(await readFile(path.join(projectRoot,`games/${entry.gameId}.json`),'utf8'));
    if(official.date!==entry.date||stats.teams.some((t,i)=>norm(t.name)!==norm(official.teams[i].name)||t.score!==official.teams[i].score||norm(t.name)!==norm(game.teams[i].name)||t.score!==game.teams[i].score))throw Error('Статистика не совпадает с опубликованным матчем');
    for(const t of stats.teams)t.logo=await media(t.logo,projectRoot);
    for(const l of stats.leaders)for(const p of l.players)p.photo=await media(p.photo,projectRoot);
    await save(path.join(projectRoot,`match-cards/${entry.gameId}.json`),JSON.stringify({version:1,gameId:entry.gameId,date:entry.date,time:official.time,division:entry.division,stats,sourceHash},null,2)+'\n');
    updated++;console.log(`Инфографика: ${entry.gameId}`);
  }catch(error){failed++;console.error(`Инфографика ${entry.gameId}: ${error.message}. Прежние данные сохранены.`);}}}));
  console.log(JSON.stringify({updated,failed,skipped,seeded}));if(!updated&&failed)throw Error(`Не обновлена инфографика матчей: ${failed}`);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await sync();
