// Plan a calibrated-marker stereo finishing pass over two supplied local RGB eyes.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';

const tags=['stereo finishing','stereoscopic','left eye','right eye','side-by-side','vertical rectification','convergence','parallax','offline'];
const example='const box=(x,y)=>[x,y,10,10]; const m=(id,rgb,x,y)=>({id,rgb,left:box(x,y),right:box(x,y)}); const t=[m("a",[255,40,40],14,12),m("b",[40,255,40],70,12),m("c",[40,40,255],14,46),m("d",[255,255,40],70,46)]; const n={...m("near",[255,40,255],38,24),disparity:[3,7]},f={...m("far",[40,255,255],50,34),disparity:[-7,-3]}; return stereoFinish.plan({format:"auteur.stereo-finish/1",title:"Night arrival",rate:"24/1",frames:24,transfer:"srgb",raster:[96,64],crop:[8,8,80,48],eyes:{left:{file:"left.mov",sha256:"a".repeat(64)},right:{file:"right.mov",sha256:"b".repeat(64)}},convergence:[{frame:0,px:0},{frame:23,px:2}],fit:t.map(mark=>({frame:0,...mark})),check:[0,12,23].map(frame=>({frame,marks:[n,f]}))});';
export const api=[{
  name:'stereoFinish.plan',tags,sig:'stereoFinish.plan({format,title,rate,frames,transfer,raster,crop,eyes,convergence,fit,check,maxVerticalPx?})',
  returns:'{state:"planned",clock,size,checkFrames,outputOrder,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan bounded vertical rectification and authored convergence from two independently identified, progressive RGB eye clips. Training marks fit only the vertical profile; decoded, distinct held-out near/far markers must prove signed disparities and registration before the local exporter writes the actual lossless side-by-side movie. Does not read picture or infer game/capture/comfort.',
  example,
}];

const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const named=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x);
const num=(x,a,b)=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isSafeInteger(x)&&num(x,a,b);
const rates=new Set(['24/1','25/1','30/1','48/1','50/1','60/1','24000/1001','30000/1001','60000/1001']);
export function install({GtaError}) {
  const hidden=new WeakMap(),need=(x,msg)=>{if(!x)throw new GtaError('stereoFinish: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields only');return d.value;}
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected own data record');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid stereo manifest fields');
    return Object.fromEntries(ks.map(k=>[k,value(o,k)]));
  }
  function list(v,a,b){
    need(Array.isArray(v)&&!isProxy(v)&&int(v.length,a,b)&&Reflect.ownKeys(v).length===v.length+1,'expected dense bounded array');
    return Array.from({length:v.length},(_,i)=>value(v,i));
  }
  function eye(o){
    const v=rec(o,['file','sha256']);
    need(portablePath(v.file)&&/\.(mov|mp4)$/i.test(v.file)&&hash(v.sha256),'need an explicit relative eye movie and known lowercase digest');
    return v;
  }
  function plan(x){
    const d=rec(x,['format','title','rate','frames','transfer','raster','crop','eyes','convergence','fit','check','maxVerticalPx']);
    const {format,title,rate,frames,transfer,maxVerticalPx=1.1}=d,[w,h]=list(d.raster,2,2);
    need(format==='auteur.stereo-finish/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,55}$/.test(title)&&
      rates.has(rate)&&int(frames,4,192)&&['rec709','srgb'].includes(transfer)&&int(w,64,480)&&int(h,48,270)&&num(maxVerticalPx,.35,1.8),
      'invalid title, bounded rate/raster or vertical acceptance budget');
    const [n,k]=rate.split('/').map(Number);
    need(frames*k<=6*n,'stereo-finish preview is capped at six seconds');
    const e=rec(d.eyes,['left','right']),left=eye(e.left),right=eye(e.right);
    need(left.file.toLowerCase()!==right.file.toLowerCase()&&left.sha256!==right.sha256,'two independently identified eye movies are required');
    const crop=list(d.crop,4,4);
    need(int(crop[0],0,w-32)&&int(crop[1],0,h-24)&&int(crop[2],32,w-crop[0])&&int(crop[3],24,h-crop[1]),
      'stereo crop must fit the supplied common raster');
    const convergence=list(d.convergence,2,12).map(r=>{
      const q=rec(r,['frame','px']);
      need(int(q.frame,0,frames-1)&&num(q.px,-14,14),'invalid authored convergence frame or shift');return q;
    });
    need(convergence[0].frame===0&&convergence.at(-1).frame===frames-1&&
      convergence.every((c,i)=>!i||c.frame>convergence[i-1].frame&&Math.abs(c.px-convergence[i-1].px)<=1.5*(c.frame-convergence[i-1].frame)),
      'convergence must span the full clip with ordered keys and at most 1.5 px/frame');
    const fitIDs=new Map(),fitColours=new Set(),checkIDs=new Map(),checkColours=new Map();
    function box(q){
      const [x,y,a,b]=list(q,4,4);
      need(int(x,0,w-6)&&int(y,0,h-6)&&int(a,6,Math.min(w-x,48))&&int(b,6,Math.min(h-y,48)),
        'marker search boxes must be local and at least 6×6');return [x,y,a,b];
    }
    function marker(o,held){
      const q=rec(o,held?['id','rgb','left','right','tolerance','disparity']:['frame','id','rgb','left','right','tolerance']);
      const {id,tolerance=36,frame}=q,rgb=list(q.rgb,3,3),color=rgb.join();
      need(named(id)&&rgb.every(v=>int(v,0,255))&&Math.max(...rgb)-Math.min(...rgb)>=90&&int(tolerance,10,52),
        'use named chromatic fiducials with controlled encoded-code tolerance');
      const l=box(q.left),r=box(q.right);
      if(held){
        const d=list(q.disparity,2,2);
        need(d.every(v=>num(v,-32,32))&&d[0]<d[1]&&!fitIDs.has(id)&&!fitColours.has(color)&&
          (!checkIDs.has(id)||checkIDs.get(id)===color)&&(!checkColours.has(color)||checkColours.get(color)===id),
          'held-out marker identity and color must remain distinct from all fit marks');
        checkIDs.set(id,color);checkColours.set(color,id);
        return {id,rgb,left:l,right:r,tolerance,disparity:d};
      }
      need(int(frame,0,frames-1)&&(!fitIDs.has(id)||fitIDs.get(id)===color),'invalid fitting frame or changed marker identity');
      fitIDs.set(id,color);fitColours.add(color);
      return {id,frame,rgb,left:l,right:r,tolerance};
    }
    const fit=list(d.fit,4,20).map(o=>marker(o,false));
    need(fitIDs.size>=4&&fitColours.size>=4&&new Set(fit.map(r=>r.id+':'+r.frame)).size===fit.length,
      'need distinct spatial fitting markers; repeat only at another frame');
    const checks=list(d.check,3,8).map(o=>{
      const a=rec(o,['frame','marks']);
      need(int(a.frame,0,frames-1),'invalid validation frame');
      const marks=list(a.marks,2,6).map(o=>marker(o,true));
      need(new Set(marks.map(m=>m.id)).size===marks.length&&marks.some(m=>m.disparity[0]>0)&&marks.some(m=>m.disparity[1]<0),
        'every validation frame needs distinct signed near/far disparity ranges');
      return {frame:a.frame,marks};
    });
    need(checks[0].frame===0&&checks.at(-1).frame===frames-1&&
      checks.every((x,i)=>!i||x.frame>checks[i-1].frame&&x.frame-checks[i-1].frame<=Math.ceil((frames-1)*.6)),
      'held-out samples must span start, interior and finish');
    const size={eye:[w,h],crop,sbs:[2*crop[2],crop[3]]},clock={rate,frames,fps:n/k};
    const r={state:'planned',title,clock,size,checkFrames:checks.map(x=>x.frame),
      outputOrder:['left','right'],fitMarks:fit.length,maxVerticalPx,filesRead:false,verified:null,gameVerified:null};
    hidden.set(r,{format,title,clock,size,eyes:{left,right},transfer,fit,checks,convergence,maxVerticalPx});
    return r;
  }
  function local(r){
    const p=hidden.get(r);need(p,'use the original stereo finishing plan');return structuredClone(p);
  }
  return {globals:{stereoFinish:{plan}},local};
}
