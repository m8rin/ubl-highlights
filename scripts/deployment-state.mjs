import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const prefix='Site sha256: ';
const validHash=value=>/^[a-f0-9]{64}$/.test(value??'');

export function githubApi({repository=process.env.GITHUB_REPOSITORY,token=process.env.GH_TOKEN}={}){
  if(!/^[\w.-]+\/[\w.-]+$/.test(repository??'')||!token)throw Error('Нет доступа к GitHub deployments');
  return async(resource,body)=>{
    const response=await fetch(`https://api.github.com/repos/${repository}/${resource}`,{
      method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},
      ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000),
    });
    if(!response.ok)throw Error(`GitHub deployments: HTTP ${response.status}`);
    return response.json();
  };
}
/** Only the current successful deployment counts, never any historical hash. */
export async function deploymentChanged(hash,api){
  if(!validHash(hash))throw Error('Некорректная контрольная сумма сайта');
  const [deployment]=await api('deployments?environment=github-pages&per_page=1');
  if(!deployment)return true;
  const [status]=await api(`deployments/${deployment.id}/statuses?per_page=1`);
  return status?.state!=='success'||status.description!==prefix+hash;
}
export async function recordDeployment(hash,sha,api,pageUrl,{attempts=12,wait=()=>new Promise(resolve=>setTimeout(resolve,5000))}={}){
  if(!validHash(hash)||!/^[a-f0-9]{40}$/.test(sha??''))throw Error('Некорректные данные публикации');
  const [deployment]=await api('deployments?environment=github-pages&per_page=1');
  if(!deployment||deployment.sha!==sha)throw Error('Последняя публикация относится к другому коммиту');
  // Pages may finish before the deployments REST API exposes its success status.
  for(let attempt=0;attempt<attempts;attempt++){
    const [status]=await api(`deployments/${deployment.id}/statuses?per_page=1`);
    if(status?.state==='success'){
      await api(`deployments/${deployment.id}/statuses`,{state:'success',description:prefix+hash,environment:'github-pages',environment_url:pageUrl||status.environment_url,log_url:status.log_url,auto_inactive:false});
      return;
    }
    if(['failure','error','inactive'].includes(status?.state)||attempt===attempts-1)break;
    await wait();
  }
  throw Error('Публикация ещё не завершена успешно');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const mode=process.argv[2],hash=process.env.SITE_HASH;
  if(mode==='check'){
    let changed=true;
    try{if(process.env.FORCE_DEPLOY!=='true')changed=await deploymentChanged(hash,githubApi());}
    catch(error){console.warn(`::warning::${error.message}. Выполняем публикацию.`);}
    console.log(changed?'Содержимое сайта изменилось: публикуем.':'Сайт совпадает с опубликованной версией: деплой пропущен.');
    if(process.env.GITHUB_OUTPUT)await writeFile(process.env.GITHUB_OUTPUT,`changed=${changed}\n`,{flag:'a'});
    if(process.env.GITHUB_STEP_SUMMARY)await writeFile(process.env.GITHUB_STEP_SUMMARY,`\n${changed?'Site content changed (or previous deployment could not be verified): deploying.':'Site content matches the current successful deployment: upload and deploy skipped.'}\n`,{flag:'a'});
  }else if(mode==='record')await recordDeployment(hash,process.env.GITHUB_SHA,githubApi(),process.env.PAGE_URL);
  else throw Error('Укажите check или record');
}
