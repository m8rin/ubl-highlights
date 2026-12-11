const{test}=require('node:test');const assert=require('node:assert/strict');const{readFileSync}=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const analytics=readFileSync(path.join(__dirname,'../analytics.js'),'utf8');
const game={date:'2026-12-06',title:'Динамо-юниор – Бк Чемпион',gameId:1125852},team={name:'Динамо-юниор'},player={name:'Жаданов Максим',number:'22'};
const plain=value=>JSON.parse(JSON.stringify(value));
function tracker(hostname='highlights.ublufa.ru'){
 const scripts=[],window={};vm.runInNewContext(analytics,{window,location:{hostname,href:`https://${hostname}/`},document:{querySelector:()=>({content:'114835249'}),createElement:()=>({}),head:{append:s=>scripts.push(s)}}});return{window,scripts};
}
test('Карточка: одно событие на вызов с игроком, матчем, командой и номером',()=>{
 const{window,scripts}=tracker();assert.equal(scripts.length,1);
 window.hlAnalytics.card(game,team,player);window.hlAnalytics.card(game,team,player);
 const calls=window.ym.a.filter(a=>a[1]==='reachGoal');assert.equal(calls.length,2);
 assert.deepEqual(plain(Array.from(calls[0])),[114835249,'reachGoal','player_card_open',{card_player:'Жаданов Максим',card_match:'2026-12-06 · Динамо-юниор – Бк Чемпион (#1125852)',card_team:'Динамо-юниор',card_number:'22'}]);
 assert.ok(!('match_name' in calls[0][3])&&!('video_name' in calls[0][3]),'новые события не примешиваются к прежним отчётам матчей и видео');
});
test('Карточка: на localhost и чужом домене Метрика не загружается и события не отправляются',()=>{
 for(const host of ['127.0.0.1','localhost','example.com']){const{window,scripts}=tracker(host);window.hlAnalytics.card(game,team,player);assert.equal(scripts.length,0);assert.equal(window.ym,undefined);}
});
test('Карточка: отказ ym не мешает пользователю открыть генератор',()=>{
 const{window}=tracker();window.ym=()=>{throw Error('blocked')};assert.doesNotThrow(()=>window.hlAnalytics.card(game,team,player));
});
test('Кнопка «Карточка»: нажатие учитывается один раз, генератор открывается и без аналитики',()=>{
 const source=readFileSync(path.join(__dirname,'../app.js'),'utf8');const fn=source.slice(source.indexOf('function playerCardButton('),source.indexOf('\nfunction historyTable('));
 const opened=[],events=[],context={window:{ublPlayerCards:{available:true,open:e=>opened.push(e)},hlAnalytics:{card:(...args)=>events.push(args)}},shortDate:d=>d,h:(tag,attrs,text)=>({tag,attrs,text})};vm.createContext(context);vm.runInContext(fn,context);
 const entry={game,team,player},button=context.playerCardButton(entry);button.attrs.on.click();assert.equal(events.length,1);assert.equal(opened.length,1);assert.equal(events[0][2],player);
 delete context.window.hlAnalytics;assert.doesNotThrow(()=>button.attrs.on.click());assert.equal(opened.length,2);
});
