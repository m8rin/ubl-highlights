const {test}=require('node:test');const assert=require('node:assert/strict');const path=require('node:path');const {pathToFileURL}=require('node:url');
const mod=relative=>import(pathToFileURL(path.resolve(__dirname,'..',relative)).href);
test('ID: сопоставление проверяет команду и номер; неоднозначность и чужой матч не дают ID',async()=>{
  const {attachIdentities}=await mod('scripts/build-profile-index.mjs');
  const game={gameId:1,date:'2026-12-01',teams:[{name:'А',players:[{name:'Иванов Иван',number:'7'}]}]};
  const p={personId:11,lastName:'Иванов',firstName:'Иван',number:'07'};
  const snapshot={gameId:1,date:game.date,teams:[{name:'А',players:[p]}]};
  assert.equal(attachIdentities(game,snapshot).teams[0].players[0].personId,11);
  for(const bad of [{...snapshot,gameId:2},{...snapshot,date:'2000-01-01'},{...snapshot,teams:[{name:'Б',players:[p]}]},{...snapshot,teams:[{name:'А',players:[{...p,number:'8'}]}]},{...snapshot,teams:[{name:'А',players:[p,{...p,personId:22}]}]}])assert.equal(attachIdentities(game,bad).teams[0].players[0].personId,undefined);
  const known={...game,teams:[{name:'А',players:[{personId:11,name:'Старое имя',number:'7'}]}]};
  assert.equal(attachIdentities(known,snapshot).teams[0].players[0].displayName,'Иванов Иван');
});
test('публикация: существующий архив не помечается новым, новые видео и матчи получают реальные метки',async()=>{
  const {publicationMeta}=await mod('scripts/build-profile-index.mjs');const now='2026-12-13T10:00:00Z';
  const game={teams:[{players:[{name:'А',personId:1,url:'https://example.test/a'}]}]};
  const baseline=publicationMeta(game,null,false,now);assert.equal(baseline.publishedAt,null);assert.equal(baseline.videosUpdatedAt,null);
  assert.deepEqual(publicationMeta(game,baseline,true,'2026-12-14T10:00:00Z'),baseline);
  const next=publicationMeta({teams:[{players:[{name:'А',personId:1,url:'https://example.test/new'}]}]},baseline,true,now);assert.equal(next.videosUpdatedAt,now);
  assert.equal(publicationMeta(game,null,true,now).publishedAt,now);
});
test('период: сезон начинается в сентябре, статистика не смешивает команды и дивизионы, нули не теряются',async()=>{
  const {periodSummary}=await mod('assets/cards/period-render.js');
  const e=(id,date,division,team,points)=>({game:{gameId:id,date,division},team:{name:team},player:{points,assists:0}});
  const profile={entries:[e(1,'2026-12-01','razvitie','А',10),e(2,'2026-10-01','razvitie','Б',0),e(3,'2026-08-01','razvitie','А',100),e(4,'2026-12-01','start','А',100)]};
  const period={kind:'season',value:'2026',division:'razvitie'};
  const s=periodSummary(profile,period);assert.equal(s.count,2);assert.equal(s.points,10);assert.equal(s.metrics.length,1);
  assert.equal(periodSummary(profile,{...period,team:'А'}).count,1);
  assert.equal(periodSummary(profile,{kind:'month',value:'2026-12',division:'razvitie'}).points,10);
  assert.throws(()=>periodSummary(profile,{...period,value:'2030'}),/нет опубликованных/);
});
