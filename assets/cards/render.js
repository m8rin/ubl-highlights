import { playerCardHtml } from './template.js';
import { DIVISIONS, selectPlayer, seasonLabel } from './model.js';

let library;
function renderer() {
  return library ??= new Promise((resolve,reject)=>{
    const script=document.createElement('script'); script.src=new URL('../vendor/html-to-image-1.11.13.js',import.meta.url).href;
    script.onload=()=>resolve(window.htmlToImage); script.onerror=()=>{library=null;script.remove();reject(Error('Не удалось загрузить генератор. Повторите попытку.'));};document.head.append(script);
  });
}
const base=new URL('../../',import.meta.url);
const assetCache=new Map();
export async function asset(relative,signal,required=false) {
  if(!relative) return '';
  if(!/^assets\/cards\/(?:people\/\d+-\d+\.jpg|teams\/\d+\.png|match\/[a-f0-9]{64}\.(?:jpg|png)|ubl-logo\.jpg|mlbl-logo\.svg)$/.test(relative)) throw Error('Некорректный адрес изображения.');
  if(assetCache.has(relative)) return assetCache.get(relative);
  try {
    const r=await fetch(new URL(relative,base),{signal}); if(!r.ok) throw Error('Файл изображения недоступен');
    const b=await r.blob(); if(b.size>8000000) throw Error('Слишком большое изображение');
    const value=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(b);});
    // Validate before caching: a successful HTTP response can still contain an
    // image the browser cannot decode. Optional media then uses the template fallback.
    const img=new Image();img.src=value;await img.decode();
    signal?.throwIfAborted();
    assetCache.set(relative,value); return value;
  } catch(e) { if(signal?.aborted) throw e; if(required) throw Error('Не удалось загрузить изображение оформления карточки. Повторите попытку.',{cause:e}); return ''; }
}
export async function generate(entry,signal) {
  const id=Number(entry.game.gameId); if(!Number.isSafeInteger(id)||id<=0) throw Error('Неверный номер матча.');
  const response=await fetch(new URL(`cards/${id}.json`,base),{signal});
  if(!response.ok) throw Error('Статистика для карточки этого матча ещё не опубликована. Попробуйте позже.');
  const game=await response.json(), player=selectPlayer(game,entry), division=DIVISIONS[game.division];
  const [photo,home,away,ublLogo,mlblLogo]=await Promise.all([
    asset(player.photo,signal), ...game.teams.map(t=>asset(t.logo,signal)),
    asset('assets/cards/ubl-logo.jpg',signal,true),asset('assets/cards/mlbl-logo.svg',signal,true),
  ]);
  signal.throwIfAborted();
  const html=playerCardHtml({match:game,game,player,media:{photo,logos:[home,away]},colors:division,division,ublLogo,mlblLogo,season:seasonLabel(game.date)});
  return {blob:await renderPoster(html,signal),hasPhoto:!!photo,filename:`ubl-player-${id}-${player.personId}.png`};
}
export async function renderPoster(html,signal) {
  const lib=await renderer();
  const parsed=new DOMParser().parseFromString(html,'text/html');
  parsed.querySelectorAll('script').forEach(node=>node.remove());
  const frame=document.createElement('iframe');frame.setAttribute('sandbox','allow-same-origin');frame.setAttribute('aria-hidden','true');frame.tabIndex=-1;
  frame.style.cssText='position:fixed;left:-12000px;top:0;width:1080px;height:1350px;border:0;pointer-events:none;';
  try {
    const loaded=new Promise((resolve,reject)=>{
      const done=()=>{signal.removeEventListener('abort',cancel);resolve();};
      const cancel=()=>reject(signal.reason);signal.addEventListener('abort',cancel,{once:true});frame.onload=done;
    });
    frame.srcdoc='<!doctype html>'+parsed.documentElement.outerHTML;document.body.append(frame);await loaded;signal.throwIfAborted();
    const doc=frame.contentDocument;await doc.fonts.ready;
    await Promise.all([...doc.images].map(img=>img.decode()));signal.throwIfAborted();
    const name=doc.querySelector('.player-last');
    while(name && name.scrollWidth>name.clientWidth && parseFloat(frame.contentWindow.getComputedStyle(name).fontSize)>28) name.style.fontSize=(parseFloat(frame.contentWindow.getComputedStyle(name).fontSize)-1)+'px';
    const blob=await lib.toBlob(doc.querySelector('#poster'),{width:1080,height:1350,canvasWidth:1080,canvasHeight:1350,pixelRatio:1,skipFonts:true});
    signal.throwIfAborted();if(!blob || blob.size<1000) throw Error('Не удалось сформировать PNG. Повторите попытку.');
    return blob;
  } finally {frame.remove();}
}
