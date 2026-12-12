const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.join(__dirname,'..');
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const moduleAt=p=>import(pathToFileURL(path.join(root,p)).href);

test('инфографика: все опубликованные снимки соответствуют матчу и используют локальные изображения',async()=>{
  const {selectMatch}=await moduleAt('assets/cards/match-render.js');
  const files=fs.readdirSync(path.join(root,'match-cards')).filter(f=>f.endsWith('.json'));
  assert.ok(files.length>0);
  for(const file of files){
    const snapshot=read('match-cards/'+file),game=read('games/'+file);
    assert.equal(selectMatch(snapshot,{...game,division:snapshot.division}),snapshot.stats);
    const images=[...snapshot.stats.teams.map(t=>t.logo),...snapshot.stats.leaders.flatMap(l=>l.players.map(p=>p.photo))];
    for(const image of images.filter(Boolean)){assert.match(image,/^assets\/cards\/match\/[a-f0-9]{64}\.(png|jpg)$/);assert.ok(fs.statSync(path.join(root,image)).size>100);}
  }
});

test('инфографика: чужой матч, дата, дивизион, команды и изменившийся счёт отклоняются',async()=>{
  const {selectMatch}=await moduleAt('assets/cards/match-render.js');
  const s=read('match-cards/1125852.json'),g={...read('games/1125852.json'),division:s.division};
  for(const bad of [{...s,gameId:1},{...s,date:'2000-01-01'},{...s,division:'start'},
    {...s,stats:{...s.stats,teams:[...s.stats.teams].reverse()}},
    {...s,stats:{...s.stats,teams:s.stats.teams.map(t=>({...t,score:t.score+1}))}},
    {...s,stats:{...s.stats,periods:['20:10']}}])assert.throws(()=>selectMatch(bad,g));
});

test('инфографика: фирменный шаблон трёх дивизионов, четверти и лидеры, текст экранируется',async()=>{
  const {matchStatsHtml}=await moduleAt('assets/cards/match-template.js');
  const {DIVISIONS}=await moduleAt('assets/cards/model.js');
  const s=read('match-cards/1125852.json');
  for(const divisionKey of Object.keys(DIVISIONS)){
    const html=matchStatsHtml({date:s.date,time:s.time,divisionKey,homeTeam:'<img onerror=alert(1)>',awayTeam:'Гости'},s.stats,{ublLogo:'',mlblLogo:''});
    assert.ok(html.includes('width: 1080px;'));assert.ok(html.includes('height: 1350px;'));
    assert.ok(html.includes(DIVISIONS[divisionKey].primary));assert.ok(html.includes('&lt;img onerror=alert(1)&gt;'));
    assert.equal((html.match(/class="quarter"/g)||[]).length,4);assert.equal((html.match(/class="leader-photo"/g)||[]).length,6);
  }
});
