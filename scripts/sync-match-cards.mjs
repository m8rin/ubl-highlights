import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseMatchStatsHtml} from './match-stats-parser.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const competitions={pretend:151286,razvitie:151287,start:151288};
const norm=value=>String(value).toLowerCase().replace(/ё/g,'е').trim().replace(/\s+/g,' ');
async function save(file,content){await mkdir(path.dirname(file),{recursive:true});await writeFile(file+'.tmp',content);await rename(file+'.tmp',file);}
const mediaWrites=new Map();
async function media(uri){
  if(!uri)return '';
  const match=/^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/.exec(uri);
  if(!match)return '';
  const bytes=Buffer.from(match[2],'base64'), png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if(bytes.length<100||bytes.length>8000000||!png&&!(bytes[0]===255&&bytes[1]===216))return '';
  const relative=`assets/cards/match/${createHash('sha256').update(bytes).digest('hex')}.${png?'png':'jpg'}`;
  if(!mediaWrites.has(relative))mediaWrites.set(relative,save(path.join(root,relative),bytes));
  await mediaWrites.get(relative);return relative;
}
export async function sync(){
  const index=JSON.parse(await readFile(path.join(root,'games/index.json'),'utf8'));
  const ids=process.argv.filter(arg=>/^--game=\d+$/.test(arg)).map(arg=>Number(arg.split('=')[1]));
  const queue=index.filter(e=>competitions[e.division]&&(!ids.length||ids.includes(Number(e.gameId))));
  let updated=0,failed=0;
  await Promise.all(Array.from({length:3},async()=>{while(queue.length){const entry=queue.shift();try{
    const url=new URL('https://infographic.ilovebasket.ru/game/');
    for(const [key,value] of Object.entries({region:16,tab:0,compID:competitions[entry.division],tag:`mlbl-02-${entry.division}`,id:entry.gameId}))url.searchParams.set(key,String(value));
    const response=await fetch(url,{signal:AbortSignal.timeout(45000)});if(!response.ok)throw Error(`HTTP ${response.status}`);
    const stats=parseMatchStatsHtml(await response.text());
    const official=JSON.parse(await readFile(path.join(root,`cards/${entry.gameId}.json`),'utf8'));
    const game=JSON.parse(await readFile(path.join(root,`games/${entry.gameId}.json`),'utf8'));
    if(official.date!==entry.date||stats.teams.some((t,i)=>norm(t.name)!==norm(official.teams[i].name)||t.score!==official.teams[i].score||norm(t.name)!==norm(game.teams[i].name)||t.score!==game.teams[i].score))throw Error('Статистика не совпадает с опубликованным матчем');
    for(const t of stats.teams)t.logo=await media(t.logo);
    for(const l of stats.leaders)for(const p of l.players)p.photo=await media(p.photo);
    await save(path.join(root,`match-cards/${entry.gameId}.json`),JSON.stringify({version:1,gameId:entry.gameId,date:entry.date,time:official.time,division:entry.division,stats},null,2)+'\n');
    updated++;console.log(`Инфографика: ${entry.gameId}`);
  }catch(error){failed++;console.error(`Инфографика ${entry.gameId}: ${error.message}. Прежние данные сохранены.`);}}}));
  console.log(JSON.stringify({updated,failed}));if(!updated&&failed)throw Error(`Не обновлена инфографика матчей: ${failed}`);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await sync();
