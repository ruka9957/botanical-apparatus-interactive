import {cardAssets} from './card-asset-manifest.js';

const base=new URL('./scent-card-assets/',import.meta.url);
const images=new Map();
const cacheName='botanical-card-images-v1';
const cachePromise=typeof caches==='undefined'?Promise.resolve(null):caches.open(cacheName).catch(()=>null);

async function download(url,report){
 const cache=await cachePromise;
 const cached=await cache?.match(url).catch(()=>null);
 if(cached){const blob=await cached.blob();report(blob.size);return blob;}
 for(let attempt=0;attempt<2;attempt++){
  const controller=new AbortController();
  let timer;
  const touch=()=>{clearTimeout(timer);timer=setTimeout(()=>controller.abort(),30000);};
  touch();
  try{
   const response=await fetch(url,{signal:controller.signal});
   if(!response.ok)throw new Error('HTTP '+response.status);
   const type=response.headers.get('content-type')||'application/octet-stream';
   let blob;
   if(response.body){
    const reader=response.body.getReader(),chunks=[];let received=0;
    for(;;){const {done,value}=await reader.read();if(done)break;chunks.push(value);received+=value.byteLength;report(received);touch();}
    blob=new Blob(chunks,{type});
   }else{blob=await response.blob();report(blob.size);}
   // Keep complete downloads across page reloads and subsequent demo sessions.
   if(cache)await cache.put(url,new Response(blob,{headers:{'content-type':type}})).catch(()=>{});
   return blob;
  }catch(error){
   if(attempt===1)throw Object.assign(new Error('卡片素材下载中断，请点击“重新生成卡片”；已下载的素材会保留。'),{code:'ASSET_LOAD_FAILED',url,cause:error});
  }finally{clearTimeout(timer);}
 }
}

export function loadCardImage(path,onProgress=()=>{}){
 const url=new URL(cardAssets[path]?.path||path,base).href;
 let job=images.get(url);
 if(!job){
  job={listeners:new Set(),received:0,done:false};
  job.promise=(async()=>{
   const blob=await download(url,received=>{job.received=received;for(const listener of job.listeners)listener(received,false);});
   const image=new Image();image.decoding='async';
   const objectUrl=URL.createObjectURL(blob);
   try{await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(new Error('卡片图片解码失败，请重试。'));image.src=objectUrl;});}
   catch(error){const cache=await cachePromise;await cache?.delete?.(url).catch(()=>{});throw error;}
   finally{URL.revokeObjectURL(objectUrl);}
   job.done=true;job.received=blob.size;
   for(const listener of job.listeners)listener(blob.size,true);
   return image;
  })();
  images.set(url,job);
  job.promise.then(()=>job.listeners.clear(),()=>{job.listeners.clear();if(images.get(url)===job)images.delete(url);});
 }
 onProgress(job.received,job.done);
 if(!job.done)job.listeners.add(onProgress);
 return job.promise;
}
