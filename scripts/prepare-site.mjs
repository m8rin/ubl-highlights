import {readFile,writeFile,readdir,mkdir,rm,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const media=/^assets\/cards\/(people\/[0-9]+-[0-9]+\.jpg|teams\/[0-9]+\.png|match\/[a-f0-9]{64}\.(?:jpg|png))$/;
async function files(root,relative=''){
  const result=[];
  for(const entry of await readdir(path.join(root,relative),{withFileTypes:true})){
    const name=relative?`${relative}/${entry.name}`:entry.name;
    if(entry.isDirectory())result.push(...await files(root,name));
    else if(entry.isFile())result.push(name);
    else throw Error(`Неожиданный тип файла: ${name}`);
  }
  return result.sort();
}
function transform(value,visit){
  if(typeof value==='string')return visit(value);
  if(Array.isArray(value))return value.map(item=>transform(item,visit));
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,transform(item,visit)]));
  return value;
}
async function optimized(bytes,relative,cache){
  const size=relative.includes('/people/')?960:relative.endsWith('.jpg')?512:384;
  const key=digest(Buffer.concat([Buffer.from(`site-images-v2:${size}:${JSON.stringify(sharp.versions)}:`),bytes]));
  const target=path.join(cache,key);
  try{return await readFile(target);}catch(error){if(error.code!=='ENOENT')throw error;}
  let result;
  try{
    const original=sharp(bytes,{limitInputPixels:40000000}),metadata=await original.metadata();
    const image=original.rotate().resize(size,size,{fit:'inside',withoutEnlargement:true});
    result=metadata.format==='png'
      ?await image.png({palette:true,quality:95,compressionLevel:9}).toBuffer()
      :await image.jpeg({quality:84,mozjpeg:true}).toBuffer();
    if(result.length>=bytes.length)result=bytes;
  }catch(error){console.warn(`Изображение ${relative}: оставлен исходный файл (${error.message})`);result=bytes;}
  await mkdir(cache,{recursive:true});await writeFile(target,result);
  return result;
}

/** Изменяет только _site и кэш оптимизации, исходные JSON и изображения сохраняются. */
export async function prepareSite({projectRoot=root}={}){
  const base=path.resolve(projectRoot),out=path.resolve(base,'_site'),cache=path.join(base,'.site-image-cache');
  if(path.dirname(out)!==base||path.basename(out)!=='_site')throw Error('Неверный каталог сборки');
  await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});
  const roots=(await readdir(base,{withFileTypes:true})).filter(e=>e.isFile()&&(e.name==='CNAME'||/\.(?:html|js|css|png)$/.test(e.name))).map(e=>e.name);
  const dataFiles=[];
  for(const dir of ['games','cards','match-cards','profiles'])dataFiles.push(...(await files(base,dir)).filter(f=>f.endsWith('.json')));
  const data=new Map(),references=new Set();
  for(const file of dataFiles){
    const json=JSON.parse(await readFile(path.join(base,file),'utf8'));
    transform(json,value=>{if(media.test(value))references.add(value);return value;});
    data.set(file,json);
  }
  const assets=await files(base,'assets'),selected=assets.filter(file=>!media.test(file)||references.has(file));
  const aliases=new Map(),byHash=new Map(),images=new Map();
  // Keep identity-specific player/team paths; only infographic copies may share them.
  const imageFiles=selected.filter(file=>media.test(file)).sort((a,b)=>Number(a.includes('/match/'))-Number(b.includes('/match/'))||a.localeCompare(b,'en'));
  for(const file of imageFiles){
    const bytes=await readFile(path.join(base,file)),hash=digest(bytes);
    if(file.includes('/match/')&&byHash.has(hash))aliases.set(file,byHash.get(hash));
    else{if(!byHash.has(hash))byHash.set(hash,file);images.set(file,bytes);}
  }
  const output=new Map();let originalBytes=0;
  for(const file of [...roots,...assets,...dataFiles])originalBytes+=(await stat(path.join(base,file))).size;
  for(const file of [...roots,...selected.filter(file=>!media.test(file))])output.set(file,await readFile(path.join(base,file)));
  for(const [file,json]of data)output.set(file,Buffer.from(JSON.stringify(transform(json,value=>aliases.get(value)||value))));
  const queue=[...images];
  await Promise.all(Array.from({length:Math.min(4,queue.length)},async()=>{
    while(queue.length){const [file,bytes]=queue.shift();output.set(file,await optimized(bytes,file,cache));}
  }));
  const hash=createHash('sha256');let bytes=0;
  for(const file of [...output.keys()].sort()){
    const content=output.get(file);bytes+=content.length;
    // Include paths and byte counts so moves/deletions cannot produce a false match.
    hash.update(JSON.stringify([file,content.length])+':').update(content);
    await mkdir(path.dirname(path.join(out,file)),{recursive:true});await writeFile(path.join(out,file),content);
  }
  const result={hash:hash.digest('hex'),files:output.size,originalBytes,bytes,deduplicated:aliases.size,unused:assets.filter(file=>media.test(file)&&!references.has(file)).length};
  console.log(JSON.stringify(result));return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=await prepareSite();
  if(process.env.GITHUB_OUTPUT)await writeFile(process.env.GITHUB_OUTPUT,`hash=${result.hash}\n`,{flag:'a'});
  if(process.env.GITHUB_STEP_SUMMARY)await writeFile(process.env.GITHUB_STEP_SUMMARY,`### Site package\n${(result.originalBytes/1048576).toFixed(2)} MiB → ${(result.bytes/1048576).toFixed(2)} MiB; ${result.deduplicated} duplicate images combined; ${result.unused} unused images omitted.\n`,{flag:'a'});
}
