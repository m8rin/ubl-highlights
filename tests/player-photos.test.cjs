const test=require('node:test');const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const helper=source.slice(source.indexOf('const portraitGames ='),source.indexOf('function playerPortrait('));
const entry={game:{gameId:12,date:'2026-12-06'},team:{name:'Команда'},player:{name:'Иванов Павел',number:'22'}};
const player={personId:5,lastName:'Иванов',firstName:'Павел',number:'022',metrics:[],photo:'assets/cards/people/5-77.jpg'};
const snapshot=(p=player)=>({version:1,gameId:12,date:'2026-12-06',teams:[{name:'Команда',players:[p]}]});
function api(load){const c=vm.createContext({load,profileKey:x=>String(x).toLowerCase().trim().replace(/\s+/g,' ')});vm.runInContext(helper,c);return vm.runInContext('loadPlayerPhoto',c);}
test('фото: точное совпадение, отсутствие положительных показателей не мешает, выгрузка кэшируется',async()=>{let calls=0;const get=api(async()=>{calls++;return snapshot();});assert.equal(await get([entry]),player.photo);assert.equal(await get([entry]),player.photo);assert.equal(calls,1);});
test('фото: чужой матч, команда, номер, неоднозначное имя и путь с чужим ID не дают чужой снимок',async()=>{for(const data of [{...snapshot(),gameId:99},{...snapshot(),date:'2020-01-01'},{...snapshot(),teams:[{name:'Другая',players:[player]}]},snapshot({...player,number:'23'}),{...snapshot(),teams:[{name:'Команда',players:[player,{...player,personId:6}]}]},snapshot({...player,photo:'assets/cards/people/6-77.jpg'}),snapshot({...player,photo:'https://example.com/photo.jpg'})])assert.equal(await api(async()=>data)([entry]),null);});
test('фото: при отсутствии снимка не подставляется одноимённый игрок с другим ID из старого матча',async()=>{const older={...entry,game:{gameId:11,date:'2026-11-29'}};const get=api(async url=>url.includes('/12.')?snapshot({...player,photo:null}):{...snapshot({...player,personId:6,photo:'assets/cards/people/6-77.jpg'}),gameId:11,date:'2026-11-29'});assert.equal(await get([entry,older]),null);});

test('фото: известное отсутствие фото в индексе не загружает файлы каждого матча',async()=>{let calls=0;const get=api(async()=>{calls++;return snapshot();});assert.equal(await get([{...entry,player:{...entry.player,personId:5,photo:''}}]),null);assert.equal(calls,0);});
