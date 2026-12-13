'use strict';
(() => {
  let dialog,status,image,download,retry,activeRequest,objectUrl,revision=0;
  const modules={};
  const element=(tag,className,text)=>{const node=document.createElement(tag);node.className=className;if(text)node.textContent=text;return node;};
  function release(){if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}image?.removeAttribute('src');}
  function ensureDialog(){
    if(dialog)return;
    dialog=element('dialog','player-card-dialog');dialog.setAttribute('aria-label','Карточка игрока');
    const top=element('div','player-card-dialog-top');
    const close=element('button','player-card-close','×');close.type='button';close.setAttribute('aria-label','Закрыть');close.addEventListener('click',()=>dialog.close());top.append(close);
    status=element('p','player-card-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    image=element('img','player-card-image');image.hidden=true;
    const actions=element('div','player-card-actions');download=element('a','player-card-download','Скачать');download.hidden=true;
    retry=element('button','player-card-retry','Повторить');retry.type='button';retry.hidden=true;
    actions.append(download,retry);dialog.append(top,status,image,actions);document.body.append(dialog);
    dialog.addEventListener('close',()=>{if(dialog.open)return;revision++;activeRequest?.abort();release();dialog.removeAttribute('aria-busy');});
    window.addEventListener('hashchange',()=>{if(dialog.open)dialog.close();});
  }
  async function open(entry,kind='player'){
    ensureDialog();activeRequest?.abort();release();activeRequest=new AbortController();const current=++revision;
    image.hidden=true;download.hidden=true;download.removeAttribute('href');retry.hidden=true;
    dialog.setAttribute('aria-label',kind==='match'?'Инфографика матча':kind==='period'?'Карточка за период':'Карточка игрока');
    if(!dialog.open)dialog.showModal();status.textContent=kind==='match'?'Создаём инфографику матча…':kind==='period'?'Создаём карточку за период…':'Создаём карточку игрока…';dialog.setAttribute('aria-busy','true');
    try{
      modules[kind]??=import(kind==='match'?'./assets/cards/match-render.js':kind==='period'?'./assets/cards/period-render.js':'./assets/cards/render.js').catch(e=>{modules[kind]=null;throw e;});
      const {generate}=await modules[kind];
      const result=await generate(entry,AbortSignal.any([AbortSignal.timeout(60000),activeRequest.signal]));
      if(current!==revision)return;
      objectUrl=URL.createObjectURL(result.blob);image.alt=kind==='match'?'Инфографика матча':kind==='period'?`Статистика за период: ${entry.profile.name}`:`Статистика: ${entry.player.name} за матч`;image.src=objectUrl;await image.decode();
      if(current!==revision)return;
      image.hidden=false;download.href=objectUrl;download.download=result.filename;download.hidden=false;
      status.textContent=kind==='match'||result.hasPhoto?'':'Фото игрока в источнике отсутствует.';
    }catch(error){
      if(current!==revision)return;
      status.textContent=error.name==='TimeoutError'?'Создание заняло слишком много времени. Повторите попытку.':error instanceof TypeError?'Не удалось загрузить данные карточки. Проверьте подключение и повторите попытку.':error.message;
      retry.hidden=false;retry.onclick=()=>open(entry,kind);
    }finally{if(current===revision)dialog.removeAttribute('aria-busy');}
  }
  window.ublPlayerCards={available:true,open};
  window.ublMatchCards={open:game=>open({game},'match')};
  window.ublPeriodCards={open:entry=>open(entry,'period')};
})();
