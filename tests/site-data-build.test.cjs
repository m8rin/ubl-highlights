const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mkdtemp,mkdir,writeFile,readFile,stat,rm}=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');

test('сборка готовит локальные метаданные и поиск, повторный запуск не меняет ни данные, ни время файлов',async t=>{
  const {build}=await import('../scripts/build-profile-index.mjs');
  const root=await mkdtemp(path.join(os.tmpdir(),'ubl-site-build-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const put=async(file,value)=>{await mkdir(path.dirname(path.join(root,file)),{recursive:true});await writeFile(path.join(root,file),JSON.stringify(value));};
  const entry={gameId:1,date:'2026-12-01',division:'pretend'};
  const teams=[{name:'Дом',score:70,players:[{name:'Иванов Иван',number:'7',points:10,url:'https://example.test/video'}]}, {name:'Гости',score:60,players:[]}];
  await put('games/index.json',[{...entry,teams:teams.map(({name,score})=>({name,score}))}]);
  await put('games/1.json',{...entry,title:'Дом — Гости',teams});
  await put('cards/1.json',{...entry,time:'13:00',teams:teams.map((team,i)=>({...team,teamId:i+11,logo:`assets/cards/teams/${i+11}.png`,players:i?[]:[{personId:42,firstName:'Иван',lastName:'Иванов',number:7,photo:'assets/cards/people/42-11.jpg',metrics:[]}]}))});
  const first=await build({projectRoot:root,now:'2026-12-14T01:00:00Z'});
  const files=['profiles/index.json','profiles/matches.json','profiles/search.json'];
  const before=await Promise.all(files.map(async file=>({content:await readFile(path.join(root,file),'utf8'),mtime:(await stat(path.join(root,file))).mtimeMs})));
  const summary=JSON.parse(before[1].content).games[0];
  assert.equal(summary.time,'13:00');
  assert.equal(summary.teams[0].logo,'assets/cards/teams/11.png');
  assert.equal(summary.teams[0].teamId,11);
  assert.equal(summary.teams[0].players,undefined);
  const search=JSON.parse(before[2].content).games[0].teams[0].players[0];
  assert.equal(search.personId,42);
  assert.equal(search.points,undefined);
  assert.equal(search.url,undefined);
  assert.equal(search.photo,undefined);
  const second=await build({projectRoot:root,now:'2026-12-15T01:00:00Z'});
  assert.deepEqual(second,first);
  for(const [i,file] of files.entries()){
    assert.equal(await readFile(path.join(root,file),'utf8'),before[i].content);
    assert.equal((await stat(path.join(root,file))).mtimeMs,before[i].mtime);
  }
  teams[0].players[0].points=15;
  await put('games/1.json',{...entry,title:'Дом — Гости',teams});
  const changed=await build({projectRoot:root,now:'2026-12-16T01:00:00Z'});
  assert.equal(changed.games[0].teams[0].players[0].points,15);
  assert.equal(changed.generatedAt,'2026-12-16T01:00:00Z');
  assert.equal(changed.games[0].publication.updatedAt,'2026-12-16T01:00:00Z');
  assert.equal(await readFile(path.join(root,'profiles/search.json'),'utf8'),before[2].content);
  await rm(path.join(root,'cards/1.json'));
  const unavailable=await build({projectRoot:root,now:'2026-12-17T01:00:00Z'});
  assert.equal(unavailable.games[0].teams[0].players[0].points,15,'публикация продолжается без выгрузки статистики');
});
