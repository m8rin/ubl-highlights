const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mkdtemp,mkdir,readFile,writeFile,rm,stat}=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');

test('пакет сжимает изображения, сохраняет прозрачность, объединяет копии и не меняет исходники',async t=>{
  const {default:sharp}=await import('sharp');
  const {prepareSite}=await import('../scripts/prepare-site.mjs');
  const root=await mkdtemp(path.join(os.tmpdir(),'ubl-package-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const put=async(file,value)=>{await mkdir(path.dirname(path.join(root,file)),{recursive:true});await writeFile(path.join(root,file),value);};
  for(const dir of ['games','cards','match-cards','profiles','assets/cards/people','assets/cards/teams','assets/cards/match'])await mkdir(path.join(root,dir),{recursive:true});
  const photo=await sharp({create:{width:1800,height:1600,channels:3,background:'#325bab'}}).jpeg({quality:100}).toBuffer();
  const logo=await sharp({create:{width:1800,height:1800,channels:4,background:{r:50,g:180,b:70,alpha:0.5}}}).png().toBuffer();
  const person='assets/cards/people/1-2.jpg',team='assets/cards/teams/2.png',copy=`assets/cards/match/${'a'.repeat(64)}.jpg`;
  await put(person,photo);await put(team,logo);await put(copy,photo);
  await put('assets/cards/people/99-2.jpg',photo);
  await put('assets/cards/template.js','export const template = true;');
  await put('index.html','<main>UBL</main>');await put('app.js','console.log("UBL")');
  await put('README.md','Internal docs');
  const json=JSON.stringify({photo:person,logo:team,leaders:[{photo:copy}]},null,2);
  await put('cards/1.json',json);
  const result=await prepareSite({projectRoot:root});
  assert.ok(result.bytes<result.originalBytes/2);
  assert.equal(result.deduplicated,1);assert.equal(result.unused,1);
  const optimized=await sharp(path.join(root,'_site',person)).metadata();
  assert.ok(optimized.width<=960&&optimized.height<=960);
  const alpha=await sharp(path.join(root,'_site',team)).metadata();
  assert.ok(alpha.width<=384&&alpha.height<=384);assert.equal(alpha.hasAlpha,true);
  assert.deepEqual(await readFile(path.join(root,person)),photo);
  assert.deepEqual(await readFile(path.join(root,team)),logo);
  assert.equal(await readFile(path.join(root,'cards/1.json'),'utf8'),json);
  const packaged=JSON.parse(await readFile(path.join(root,'_site/cards/1.json'),'utf8'));
  assert.equal(packaged.leaders[0].photo,person);
  for(const file of [copy,'assets/cards/people/99-2.jpg','README.md'])await assert.rejects(stat(path.join(root,'_site',file)),{code:'ENOENT'});
  const repeated=await prepareSite({projectRoot:root});assert.equal(repeated.hash,result.hash);
  await put('README.md','Changed internal docs');
  assert.equal((await prepareSite({projectRoot:root})).hash,result.hash);
  await put('app.js','console.log("New UBL")');
  const changed=await prepareSite({projectRoot:root});assert.notEqual(changed.hash,result.hash);
  await rm(path.join(root,'app.js'));
  assert.notEqual((await prepareSite({projectRoot:root})).hash,changed.hash,'удаление файла меняет контрольную сумму');
});

test('проверка деплоя учитывает только текущую успешную версию, включая откат и неудачную попытку',async()=>{
  const {deploymentChanged,recordDeployment}=await import('../scripts/deployment-state.mjs');
  const hash='a'.repeat(64),other='b'.repeat(64),sha='c'.repeat(40),calls=[];
  let latest={id:1,sha},status={state:'success',description:`Site sha256: ${hash}`,environment_url:'https://example.test',log_url:'https://github.com/run'};
  const api=async(resource,body)=>{calls.push({resource,body});if(resource.startsWith('deployments?'))return latest?[latest]:[];if(body)return body;return [status];};
  assert.equal(await deploymentChanged(hash,api),false);
  assert.equal(await deploymentChanged(other,api),true);
  status={...status,description:`Site sha256: ${other}`};
  assert.equal(await deploymentChanged(hash,api),true,'публикация ранее существовавшей версии при откате не пропускается');
  for(const state of ['failure','in_progress','inactive']){
    status={...status,state,description:`Site sha256: ${hash}`};
    assert.equal(await deploymentChanged(hash,api),true);
    await assert.rejects(recordDeployment(hash,sha,api,undefined,{attempts:1}),/не завершена/);
  }
  assert.equal(calls.filter(call=>call.body).length,0);
  status={...status,state:'success'};
  await recordDeployment(hash,sha,api);
  assert.equal(calls.at(-1).body.description,`Site sha256: ${hash}`);
  assert.equal(calls.at(-1).body.environment_url,'https://example.test');
  latest={id:2,sha:'d'.repeat(40)};await assert.rejects(recordDeployment(hash,sha,api),/другому коммиту/);
  latest=null;assert.equal(await deploymentChanged(hash,api),true);
  await assert.rejects(deploymentChanged('bad',api),/контрольная сумма/);
  await assert.rejects(deploymentChanged(hash,async()=>{throw Error('rate limit');}),/rate limit/);
});

test('метка публикации ожидает отложенный успех API; конечная ошибка не создаёт метку',async()=>{
  const {recordDeployment}=await import('../scripts/deployment-state.mjs');
  const hash='a'.repeat(64),sha='b'.repeat(40),posted=[];
  const states=['queued','in_progress','success'];let waits=0;
  const api=async(resource,body)=>{
    if(resource.startsWith('deployments?'))return [{id:1,sha}];
    if(body){posted.push(body);return body;}
    return [{state:states.shift(),environment_url:'https://example.test'}];
  };
  await recordDeployment(hash,sha,api,undefined,{wait:async()=>{waits++;}});
  assert.equal(waits,2);assert.equal(posted.length,1);
  assert.equal(posted[0].description,`Site sha256: ${hash}`);
  const failed=async(resource,body)=>{
    assert.equal(body,undefined,'неудачный деплой не получает метку успеха');
    return resource.startsWith('deployments?')?[{id:2,sha}]:[{state:'failure'}];
  };
  await assert.rejects(recordDeployment(hash,sha,failed,undefined,{wait:async()=>assert.fail('терминальная ошибка не требует ожидания')}),/не завершена/);
});
