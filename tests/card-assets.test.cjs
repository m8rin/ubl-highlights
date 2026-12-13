const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

test('карточка: повреждённое фото не кэшируется и допускает повторную загрузку',async()=>{
  const source=fs.readFileSync(require('node:path').join(__dirname,'../assets/cards/render.js'),'utf8');
  let broken=true,calls=0;
  const context=vm.createContext({URL,base:new URL('https://example.test/'),
    fetch:async()=>{calls++;return {ok:true,blob:async()=>({size:200})};},
    FileReader:class {readAsDataURL(){this.result='data:image/jpeg;base64,test';this.onload();}},
    Image:class {async decode(){if(broken)throw Error('The source image cannot be decoded');}}
  });
  vm.runInContext(source.slice(source.indexOf('const assetCache='),source.indexOf('export async function generate')).replace('export async function asset','async function asset'),context);
  const asset=vm.runInContext('asset',context),signal=new AbortController().signal;
  const photo='assets/cards/people/246088-18689.jpg';
  assert.equal(await asset(photo,signal),'');
  broken=false;
  assert.match(await asset(photo,signal),/^data:image/);
  await asset(photo,signal);
  assert.equal(calls,2);
});

test('карточка: ошибка обязательного логотипа понятна пользователю, отмена сохраняется',async()=>{
  const source=fs.readFileSync(require('node:path').join(__dirname,'../assets/cards/render.js'),'utf8');
  const context=vm.createContext({URL,base:new URL('https://example.test/'),fetch:async()=>{throw Error('network');}});
  vm.runInContext(source.slice(source.indexOf('const assetCache='),source.indexOf('export async function generate')).replace('export async function asset','async function asset'),context);
  const asset=vm.runInContext('asset',context);
  await assert.rejects(asset('assets/cards/ubl-logo.jpg',new AbortController().signal,true),/изображение оформления/);
  const controller=new AbortController();controller.abort();
  await assert.rejects(asset('assets/cards/people/246088-18689.jpg',controller.signal),/network/);
});
