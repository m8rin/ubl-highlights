const test=require('node:test');const assert=require('node:assert/strict');const{readFile}=require('node:fs/promises');const path=require('node:path');
const load=async file=>import('data:text/javascript;base64,'+Buffer.from(await readFile(path.join(__dirname,'..',file),'utf8')).toString('base64'));
const entry={game:{gameId:12,date:'2026-12-06'},team:{name:'Команда А'},player:{name:'Иванов Павел',number:'022'}};
const p={personId:5,firstName:'Павел',lastName:'Иванов',number:'22',metrics:[{label:'ОЧКИ',value:7}]};
const game={version:1,gameId:12,date:'2026-12-06',division:'pretend',teams:[{name:'Команда А',players:[p]},{name:'Команда Б',players:[]}]};
test('карточка: точное сопоставление матча, команды, имени и номера; неоднозначность отклоняется',async()=>{
 const {selectPlayer}=await load('assets/cards/model.js');assert.equal(selectPlayer(game,entry).personId,5);
 assert.throws(()=>selectPlayer({...game,gameId:13},entry),/данных/);assert.throws(()=>selectPlayer({...game,date:'2026-12-05'},entry),/данных/);
 assert.throws(()=>selectPlayer(game,{...entry,team:{name:'Команда Б'}}),/однозначно/);
 assert.throws(()=>selectPlayer({...game,teams:[{name:'Команда А',players:[p,{...p,personId:6}]},game.teams[1]]},entry),/однозначно/);
 assert.throws(()=>selectPlayer({...game,teams:[{name:'Команда А',players:[{...p,metrics:[]}]},game.teams[1]]},entry),/положительных/);
});
test('карточка: фирменные акценты и сезон определяются по матчу',async()=>{
 const {DIVISIONS,seasonLabel}=await load('assets/cards/model.js');assert.deepEqual(Object.values(DIVISIONS).map(d=>d.primary),['#00244d','#22d3ee','#ff7a2f']);
 assert.equal(seasonLabel('2026-12-06'),'СЕЗОН 2026-27');assert.equal(seasonLabel('2027-01-01'),'СЕЗОН 2026-27');
});
test('экспорт статистики: только положительные показатели, дата и GameID проверяются, время нормализовано',async()=>{
 const {snapshot}=await import('../scripts/sync-player-cards.mjs');
 const team={TeamID:1,TeamName:{CompTeamNameRu:'Команда А'},Score:5,Players:[{PersonID:5,FirstNameRu:'Павел',LastNameRu:'Иванов',Points:5,Rebound:0,Assist:2,Steal:null,Blocks:-1}]};
 const raw={Online:{GameID:12},GameDate:'06.12.2026',HasTime:true,GameTime:'14.30',GameTeams:[team,{...team,TeamID:2}]};
 const s=snapshot(raw, {...entry.game,division:'pretend'});assert.equal(s.time,'14:30');assert.deepEqual(s.teams[0].players[0].metrics,[{label:'ОЧКИ',value:5},{label:'ПЕРЕДАЧИ',value:2}]);
 assert.throws(()=>snapshot({...raw,GameDate:'05.12.2026'},entry.game),/другой матч/);assert.throws(()=>snapshot({...raw,Online:{GameID:99}},entry.game),/другой матч/);
});
