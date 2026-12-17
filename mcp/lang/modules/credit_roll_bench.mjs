// Plan a bounded native-credit title asset. The local renderer/reader verifies actual glyphs.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';

export const api=[{
  name:'creditRollBench.plan',tags:['credit roll','end titles','typography','approved credits','editorial','offline'],
  sig:'creditRollBench.plan({format,title,clock,raster,safe,design,font,approved,rows:[{id,role,name}]})',
  returns:'{state:"planned",clock,raster,safe,nominalFrames,rows,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan a fixed-clock opaque credit roll from measured font layouts and separately approved wording. The local exporter measures complete safe-zone exposure and independently reads text from a reopened delivery. This public plan reads no font, approval or movie.',
  example:'return creditRollBench.plan({format:"auteur.credit-roll-bench/1",title:"Night arrival",clock:{rate:"24000/1001"},raster:[640,360],safe:[32,36,608,324],design:{rolePx:25,namePx:32,linePx:58,gutterPx:24,speedPx:5,headBlank:3,tailBlank:3,minFullyVisibleFrames:21,dividerX:286},font:{file:"fonts/credit.ttf",sha256:"a".repeat(64)},approved:{file:"approved-credits.json",sha256:"b".repeat(64)},rows:[{id:"dir",role:"DIRECTOR",name:"ADA WELLS"},{id:"edit",role:"EDITOR",name:"DAN REED"}]});',
}];

const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,26}$/.test(x);
const rates=new Set(['24000/1001','24/1','25/1','30000/1001','30/1']);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export const eligibleText=x=>typeof x==='string'&&x.length>=1&&x.length<=60&&x===x.trim()&&x===x.normalize('NFC')&&
  /^[\p{Script=Latin}0-9 .,()'’&-]+$/u.test(x)&&!/ {2,}/.test(x)&&/[\p{Script=Latin}0-9]/u.test(x);
export function install({GtaError}){
  const plans=new WeakMap(),need=(ok,s)=>{if(!ok)throw new GtaError('creditRollBench: '+s);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'require own data fields');return d.value;}
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected own data record');
    const p=Object.getPrototypeOf(o),k=Reflect.ownKeys(o);
    need((p===null||p&&!isProxy(p)&&Object.getPrototypeOf(p)===null)&&k.every(x=>typeof x==='string'&&keys.includes(x)),
      'invalid manifest field');
    return Object.fromEntries(k.map(x=>[x,value(o,x)]));
  }
  function list(o,min,max){
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,'expected dense bounded array');
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function input(x,re){
    const y=rec(x,['file','sha256']);
    need(typeof y.file==='string'&&portablePath(y.file)&&re.test(y.file)&&hash(y.sha256),'need an explicit relative file with known lowercase digest');
    return y;
  }
  function plan(x){
    const o=rec(x,['format','title','clock','raster','safe','design','font','approved','rows']),
      {format,title}=o,clock=rec(o.clock,['rate']),{rate}=clock,[w,h]=list(o.raster,2,2),safe=list(o.safe,4,4);
    need(format==='auteur.credit-roll-bench/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,59}$/.test(title)&&
      rates.has(rate)&&int(w,380,1280)&&int(h,190,720),'invalid credits manifest, native rate or bounded raster');
    const [l,t,r,b]=safe;
    need(int(l,0,w-260)&&int(t,0,h-100)&&int(r,l+260,w)&&int(b,t+100,h),
      'safe aperture must be a true sufficiently large half-open rectangle');
    const d=rec(o.design,['rolePx','namePx','linePx','gutterPx','speedPx','headBlank','tailBlank','minFullyVisibleFrames','dividerX']),
      {rolePx,namePx,linePx,gutterPx,speedPx,headBlank,tailBlank,minFullyVisibleFrames,dividerX}=d;
    need(int(rolePx,18,77)&&int(namePx,19,88)&&int(linePx,Math.max(rolePx,namePx)+10,122)&&int(gutterPx,10,78)&&
      int(speedPx,1,16)&&int(headBlank,1,48)&&int(tailBlank,1,48)&&int(minFullyVisibleFrames,7,160)&&
      int(dividerX,l+96+Math.ceil(gutterPx/2),r-96-Math.ceil(gutterPx/2)),
      'invalid typography, divider, dwell or motion bounds');
    const ids=new Set(),rows=list(o.rows,2,24).map(v=>{
      const q=rec(v,['id','role','name']);
      need(id(q.id)&&!ids.has(q.id)&&eligibleText(q.role)&&eligibleText(q.name),
        'each credit needs a distinct id and controlled single-line Latin text with no hidden controls');
      ids.add(q.id);return q;
    });
    const font=input(o.font,/\.ttf$/i),approved=input(o.approved,/\.json$/i),scrollFrames=Math.ceil((rows.length*linePx+b-t)/speedPx),
      frames=headBlank+scrollFrames+tailBlank;
    need(frames<=560&&frames*w*h*3<=258*1024*1024,'credits roll exceeds bounded movie or decoded budget');
    const cfg={format,title,clock:{rate,frames},raster:[w,h],safe,design:d,font,approved,rows,scrollFrames};
    const out={state:'planned',title,clock:cfg.clock,raster:cfg.raster,safe,nominalFrames:frames,rows:rows.map(q=>q.id),
      filesRead:false,verified:null,gameVerified:null};
    plans.set(out,structuredClone(cfg));
    return out;
  }
  function local(o){need(plans.has(o),'use the original credit roll plan');return structuredClone(plans.get(o));}
  return {globals:{creditRollBench:{plan}},local};
}
