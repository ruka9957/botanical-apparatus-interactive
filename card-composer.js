import {resolveScentCard} from './resolve-scent-card.js';
import {cardPlantIds,extraPlant} from './card-selection.js';
import {prepareMasks,generatePlantLayout} from './card-layout.js';
import {loadCardImage} from './card-assets.js';

const base=new URL('./scent-card-assets/',import.meta.url),cards=new Map(),maskCache=new Map();
let rulesPromise;

export function loadCardRules(){
 if(!rulesPromise)rulesPromise=fetch(new URL('scent-card-rules-v4.json',base))
  .then(r=>{if(!r.ok)throw new Error('卡片规则未能加载。');return r.json();})
  .then(r=>({...r,plants:[...r.plants,{...extraPlant}]}))
  .catch(e=>{rulesPromise=null;throw e;});
 return rulesPromise;
}
function alphaBounds(image){
 const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
 const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(image,0,0);
 const d=x.getImageData(0,0,c.width,c.height).data;
 let l=c.width,t=c.height,r=0,b=0;
 for(let y=0;y<c.height;y++)for(let xx=0;xx<c.width;xx++)if(d[(y*c.width+xx)*4+3]>=8){l=Math.min(l,xx);t=Math.min(t,y);r=Math.max(r,xx+1);b=Math.max(b,y+1);}
 if(r<=l||b<=t)throw new Error('植物图片没有可见内容。');
 return [l,t,r,b];
}
async function masksFor(template,rules,loadImage){
 const [allowed,protect,ink]=await Promise.all([
  loadImage(template.plantAllowedMaskPath),
  loadImage(template.smallTextProtectionPath),
  loadImage(template.textInkMaskPath)
 ]);
 if(maskCache.has(template.id))return maskCache.get(template.id);
 const masks=prepareMasks({allowed,protect,ink},rules.canvas.width,rules.canvas.height);
 maskCache.set(template.id,masks);
 if(maskCache.size>3)maskCache.delete(maskCache.keys().next().value);
 return masks;
}
export function renderScentCard({rules,background,text,plants,layout,scale=2}){
 const canvas=document.createElement('canvas');
 canvas.width=rules.canvas.width*scale;canvas.height=rules.canvas.height*scale;
 const ctx=canvas.getContext('2d');ctx.scale(scale,scale);
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 ctx.drawImage(background,0,0,rules.canvas.width,rules.canvas.height);
 const byId=new Map(plants.map(p=>[p.id,p]));
 for(const p of layout){
  const plant=byId.get(p.plantId),[l,t,r,b]=p.cropBox;
  ctx.save();ctx.translate(p.centerX,p.centerY);ctx.rotate(p.rotationDeg*Math.PI/180);
  ctx.drawImage(plant.image,l,t,r-l,b-t,-p.width/2,-p.height/2,p.width,p.height);ctx.restore();
 }
 ctx.drawImage(text,0,0,rules.canvas.width,rules.canvas.height);
 return canvas;
}
export async function composeScentCard(plantIds,{seed,allowSingle=true,onProgress=()=>{}}={}){
 const rules=await loadCardRules(),ids=[...new Set(plantIds)];
 // Preserve the project's existing 1–8 specimen selection.
 const card=resolveScentCard(ids,rules,{allowSingleForDebug:allowSingle,seed:seed||`${rules.designVersion}:${ids.join(',')}`});
 const key=JSON.stringify([card.selectedPlantIds,card.seed]);
 if(cards.has(key)){
  const entry=cards.get(key);entry.listeners.add(onProgress);
  if(entry.progress)onProgress(entry.progress);
  return entry.promise;
 }
 const entry={listeners:new Set([onProgress]),progress:''};
 const report=message=>{entry.progress=message;for(const listener of entry.listeners)listener(message);};
 const pending=(async()=>{
  const template=rules.templates.find(t=>t.id===card.templateId);
  const progress=new Map(),total=ids.length+5;
  const loadImage=path=>loadCardImage(path,(received,done)=>{
   progress.set(path,{received,done});
   const states=[...progress.values()],completed=states.filter(p=>p.done).length,bytes=states.reduce((n,p)=>n+p.received,0);
   report(`正在下载卡片素材 · ${completed}/${total} · 已收到 ${(bytes/1048576).toFixed(1)} MB`);
  });
  const [background,text,plants,masks]=await Promise.all([
   loadImage(template.backgroundPath),
   loadImage(template.textLayerPath),
   Promise.all(ids.map(async id=>{
    const p=rules.plants.find(p=>p.id===id),image=await loadImage(p.assetPath);
    return {...p,image,cropBox:p.cropBox||alphaBounds(image)};
   })),
   masksFor(template,rules,loadImage)
  ]);
  report('素材已备齐，正在排布植物…');
  const layout=await generatePlantLayout({plants,template,masks,seed:card.seed});
  report('正在合成高清人格卡…');
  const canvas=renderScentCard({rules,background,text,plants,layout,scale:2});
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('卡片图片合成失败，请重试。')),'image/png'));
  return {card,layout,blob,url:URL.createObjectURL(blob),width:canvas.width,height:canvas.height,layoutVersion:'v4-silhouette-1'};
 })();
 entry.promise=pending;cards.set(key,entry);
 pending.then(()=>entry.listeners.clear(),()=>{entry.listeners.clear();if(cards.get(key)===entry)cards.delete(key);});
 if(cards.size>4){
  const oldest=cards.keys().next().value,entry=cards.get(oldest);
  cards.delete(oldest);
  entry.promise.then(r=>URL.revokeObjectURL(r.url)).catch(()=>{});
 }
 return pending;
}
export function composeChimeCard(assets,options){return composeScentCard(cardPlantIds(assets),options);}
