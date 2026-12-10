'use strict';
(() => {
  let dialog,status,image,download,retry,heading,detail,activeRequest,objectUrl,revision=0;
  let module;
  const element=(tag,className,text)=>{const node=document.createElement(tag);node.className=className;if(text)node.textContent=text;return node;};
  function release(){if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}image?.removeAttribute('src');}
  function ensureDialog(){
    if(dialog)return;
    dialog=element('dialog','player-card-dialog');dialog.setAttribute('aria-labelledby','player-card-heading');
    const top=element('div','player-card-dialog-top');heading=element('h2','','Карточка игрока');heading.id='player-card-heading';
    const close=element('button','player-card-close','×');close.type='button';close.setAttribute('aria-label','Закрыть');close.addEventListener('click',()=>dialog.close());top.append(heading,close);
    detail=element('p','player-card-detail');status=element('p','player-card-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    image=element('img','player-card-image');image.hidden=true;
    const actions=element('div','player-card-actions');download=element('a','player-card-download','Скачать PNG');download.hidden=true;
    retry=element('button','player-card-retry','Повторить');retry.type='button';retry.hidden=true;
    actions.append(download,retry);dialog.append(top,detail,status,image,actions);document.body.append(dialog);
    dialog.addEventListener('close',()=>{if(dialog.open)return;revision++;activeRequest?.abort();release();dialog.removeAttribute('aria-busy');});
    window.addEventListener('hashchange',()=>{if(dialog.open)dialog.close();});
  }
  async function open(entry){
    ensureDialog();activeRequest?.abort();release();activeRequest=new AbortController();const current=++revision;
    heading.textContent=entry.player.name;detail.textContent=`${entry.game.date.split('-').reverse().join('.')} · ${entry.team.name} — ${entry.opponent?.name||'Соперник'}`;
    image.hidden=true;download.hidden=true;download.removeAttribute('href');retry.hidden=true;
    if(!dialog.open)dialog.showModal();status.textContent='Создаём карточку игрока…';dialog.setAttribute('aria-busy','true');
    try{
      module??=import('./assets/cards/render.js').catch(e=>{module=null;throw e;});
      const {generate}=await module;
      const result=await generate(entry,AbortSignal.any([AbortSignal.timeout(60000),activeRequest.signal]));
      if(current!==revision)return;
      objectUrl=URL.createObjectURL(result.blob);image.alt=`Статистика: ${entry.player.name} за матч`;image.src=objectUrl;await image.decode();
      if(current!==revision)return;
      image.hidden=false;download.href=objectUrl;download.download=result.filename;download.hidden=false;
      status.textContent=result.hasPhoto?'Карточка готова.':'Карточка готова. Фото игрока в источнике отсутствует.';
    }catch(error){
      if(current!==revision)return;
      status.textContent=error.name==='TimeoutError'?'Создание заняло слишком много времени. Повторите попытку.':error instanceof TypeError?'Не удалось загрузить данные карточки. Проверьте подключение и повторите попытку.':error.message;
      retry.hidden=false;retry.onclick=()=>open(entry);
    }finally{if(current===revision)dialog.removeAttribute('aria-busy');}
  }
  window.ublPlayerCards={available:true,open};
})();
