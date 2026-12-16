// A layout draft over typed captions and supplied moving screen rectangles.
// No game, capture, fonts, media decode, image tracking or text synthesis.
import { isProxy } from 'node:util/types';
import { createHash } from 'node:crypto';

const example=`const spec={
  frame:[1920,1080],style:{maxGlyphPx:24,linePx:46},
  slots:[
    {id:"bottom",center:.5,top:.84,width:.84},
    {id:"top",center:.5,top:.09,width:.84}
  ],
  cues:[
    {id:"opening",fromMs:200,toMs:1800,text:"Wait for the lights."},
    {id:"reply",fromMs:1900,toMs:3400,text:"Now look at the floor."}
  ],
  protect:[{id:"player",boxes:[
    {atMs:1900,rect:[.35,.72,.55,.95]},
    {atMs:3400,rect:[.45,.72,.65,.95]}
  ]}]
};
const p=subtitleLayout.plan(spec);`;
const tags=['subtitle','caption','lower third','intertitles','safe area','on screen text','readability','video','VTT','offline'];
export const api=[{
  name:'subtitleLayout.plan',sig:'subtitleLayout.plan({frame,style,slots,cues,protect?,safe?,cuts?,jumpPenalty?,quietGapMs?})',tags,
  returns:'{state:"planned"|"blocked", cues, blocked, score, key, rendered:null, executed:false}',
  required:['state','cues','blocked','rendered','executed'],
  summary:'Offline. Lay out up to 24 authored, nonoverlapping caption cues. Fit plain text against caller-supplied pixel widths and a reading rate. Keep a cue in one safe slot, continuously check interpolated screen rectangles over its interval, and choose a low-jump sequence across short gaps without cuts. Returns a model only, not text generation, game pixels, rendered captions or verified playback. See docs/subtitle-layout.md.',
  example:example+'\nreturn p',
},{
  name:'subtitleLayout.vtt',sig:'subtitleLayout.vtt(plan,{from=0,limit=8,maxChars=5000}={})',tags,
  returns:'{key,count,from,next,text,rendered:null,executed:false}',
  required:['count','from','next','text','rendered','executed'],
  summary:'Export whole WebVTT cues from the original successful same-script plan, with frame-percent position, width and line. Page text in order with the same key; only page zero contains WEBVTT. Plain text escaped. Player fonts, wrapping and positioning can differ: preview the exact output target yourself.',
  example:example+'\nreturn subtitleLayout.vtt(p)',
}];

const meta=()=>({source:'supplied-caption-model',rendered:null,executed:false});
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const whole=(x,lo,hi)=>Number.isInteger(x)&&lo<=x&&x<=hi;
const named=x=>typeof x==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(x)&&!Object.hasOwn(Object.prototype,x);
const rec=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const list=(v,min,max)=>Array.isArray(v)&&v.length>=min&&v.length<=max;
const rect=r=>list(r,4,4)&&r.every(x=>num(x,0,1))&&r[0]<r[2]&&r[1]<r[3];
const stableU=(arr,id)=>new Set(arr.map(x=>x[id])).size===arr.length;

function copy(input,need) {
  let left=8500, chars=32000;
  function clone(v,d) {
    need(--left>=0&&d<=8,'oversized, cyclic or nested input');
    if(v===null||typeof v==='boolean'||Number.isFinite(v)) return v;
    if(typeof v==='string') {
      need(v.length<=2048&&(chars-=v.length)>=0,'text budget exceeded');
      return v;
    }
    need(typeof v==='object'&&!isProxy(v),'use plain JSON only');
    const arr=Array.isArray(v), p=Object.getPrototypeOf(v);
    need(arr||!p||(!isProxy(p)&&Object.getPrototypeOf(p)===null&&
      typeof Object.getOwnPropertyDescriptor(p,'constructor')?.value==='function'),'use plain objects');
    const out=arr?[]:{},k=Reflect.ownKeys(v);
    need(k.length<=900&&(!arr||k.length===v.length+1),'invalid collection');
    for(const id of k) {
      if(arr&&id==='length') continue;
      const item=Object.getOwnPropertyDescriptor(v,id);
      need(typeof id==='string'&&id.length<=40&&!['__proto__','constructor','prototype'].includes(id)&&
        (!arr||id===String(out.length))&&item.enumerable&&Object.hasOwn(item,'value'),
        'invalid key, hole or computed property');
      out[id]=clone(item.value,d+1);
    }
    return out;
  }
  return clone(input,0);
}

const fields=(x,keys)=>rec(x)&&Object.keys(x).every(k=>keys.includes(k));
const px=(r,w,h)=>[r[0]*w,r[1]*h,r[2]*w,r[3]*h];
const controls=/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069\p{Cs}]/u;
const stamp=ms=>[
  Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60,
].map(n=>String(n).padStart(2,'0')).join(':')+'.'+String(ms%1000).padStart(3,'0');
const escapeText=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const round=(x,p=4)=>Number(x.toFixed(p));
const pct=x=>round(x*100,5)+'%';

function parse(raw,need) {
  need(fields(raw,['frame','style','slots','cues','protect','safe','cuts','jumpPenalty','quietGapMs']),'unknown spec field');
  const {frame:f, style:o, slots, cues, protect=[], safe=[.05,.05,.95,.95], cuts=[],
    jumpPenalty=4, quietGapMs=1200}=raw;
  need(list(f,2,2)&&f.every(v=>whole(v,100,8192)),'frame needs integral [width,height] px (100–8192)');
  const [w,h]=f;
  need(rect(safe),'safe is [left,top,right,bottom] in normalized screen coordinates');
  need(fields(o,['maxGlyphPx','glyphPx','spacePx','linePx','padPx','gapPx','maxLines','maxCps','minReadMs']),
    'style needs supplied width and line metrics');
  const {maxGlyphPx,linePx,glyphPx={},spacePx=maxGlyphPx,padPx=12,gapPx=8,maxLines=2,maxCps=18,minReadMs=650}=o;
  need(num(maxGlyphPx,1,160)&&num(linePx,4,200)&&num(spacePx,1,160)&&num(padPx,0,80)&&num(gapPx,0,100)&&
    whole(maxLines,1,3)&&num(maxCps,4,60)&&whole(minReadMs,0,10000),'invalid style metrics or reading limits');
  need(rec(glyphPx)&&Object.keys(glyphPx).length<=256&&Object.entries(glyphPx).every(([k,v])=>
    [...k].length===1&&!/\s/u.test(k)&&!controls.test(k)&&num(v,0,160)),'glyphPx maps single code points to advances in pixels');
  const style={maxGlyphPx,linePx,glyphPx,spacePx,padPx,gapPx,maxLines,maxCps,minReadMs};
  need(list(slots,1,8)&&slots.every(s=>fields(s,['id','center','top','width','penalty'])&&named(s.id)&&
    num(s.center,0,1)&&num(s.top,0,1)&&num(s.width,.1,1)&&
    s.center-s.width/2>=-1e-10&&s.center+s.width/2<=1+1e-10&&num(s.penalty??0,0,10))&&stableU(slots,'id'),
    'use 1–8 distinct slots: {id, center, top, width, penalty?} inside the frame');
  const slotIds=new Set(slots.map(s=>s.id));
  need(list(cues,1,24)&&cues.every(c=>fields(c,['id','fromMs','toMs','text','slot','prefer'])&&named(c.id)&&
    whole(c.fromMs,0,3600000)&&whole(c.toMs,c.fromMs+1,3600000)&&typeof c.text==='string'&&
    c.text.length>0&&c.text.length<=240&&!controls.test(c.text)&&c.text.trim()&&
    (c.slot===undefined||slotIds.has(c.slot))&&(c.prefer===undefined||slotIds.has(c.prefer)))&&stableU(cues,'id'),
    'use 1–24 plain single-line cues with distinct IDs, integral times and valid slots');
  need(cues.every((c,i)=>!i||c.fromMs>=cues[i-1].toMs),'cues must be ordered and nonoverlapping');
  const prepared=cues.map(c=>({...c,words:c.text.trim().split(/\s+/u)}));
  need(list(protect,0,8)&&protect.every(g=>fields(g,['id','boxes'])&&named(g.id)&&list(g.boxes,2,48)&&
    g.boxes.every((b,i)=>fields(b,['atMs','rect'])&&whole(b.atMs,0,3600000)&&rect(b.rect)&&
      (!i||b.atMs>g.boxes[i-1].atMs)))&&stableU(protect,'id'),
    'use 0–8 distinct protected tracks of 2–48 increasing times and valid normalized rectangles');
  need(list(cuts,0,32)&&cuts.every((v,i)=>whole(v,0,3600000)&&(!i||v>cuts[i-1]))&&
    num(jumpPenalty,0,40)&&whole(quietGapMs,0,10000),'invalid cuts or jump policy');
  return {w,h,style,safe:px(safe,w,h),slots,prepared,cuts,jumpPenalty,quietGapMs,
    guards:protect.map(g=>({...g,boxes:g.boxes.map(b=>({...b,rect:px(b.rect,w,h)}))}))};
}

// Dynamic line breaks: fewer lines first, then balanced rather than a
// stretched first line with one trailing word. Never split a word.
function wrap(words,max,style) {
  const widths=[0];
  for(const word of words)
    widths.push([...word].reduce((n,c)=>n+(style.glyphPx[c]??style.maxGlyphPx),widths.at(-1)));
  const size=(a,b)=>widths[b]-widths[a]+style.spacePx*(b-a-1);
  const memo=new Map(), n=words.length;
  function find(at,lines) {
    const key=at+':'+lines;
    if(memo.has(key)) return memo.get(key);
    if(!lines) return at===n?{cost:0,lines:[]}:null;
    let best=null;
    for(let end=at+1;end<=n-lines+1;end++) {
      const px=size(at,end);
      if(px>max+1e-9) break;
      const tail=find(end,lines-1);
      if(!tail) continue;
      const cost=((max-px)/max)**2+tail.cost;
      if(best===null||cost<best.cost-1e-10) best={cost,lines:[words.slice(at,end).join(' '),...tail.lines]};
    }
    memo.set(key,best);
    return best;
  }
  if(max<=0) return null;
  for(let lines=1;lines<=style.maxLines;lines++) {
    const plan=find(0,lines);
    if(plan) return plan;
  }
  return null;
}

function meeting(a,b,from,to,box,pad) {
  const begin=Math.max(from,a.atMs), end=Math.min(to,b.atMs);
  if(begin>=end) return null;
  let lo=(begin-a.atMs)/(b.atMs-a.atMs), hi=(end-a.atMs)/(b.atMs-a.atMs);
  const endU=hi;
  // Four signed extents must all be >= 0 at the SAME time.
  const sides=r=>[
    r[2]+pad-box[0],box[2]+pad-r[0],r[3]+pad-box[1],box[3]+pad-r[1],
  ];
  const s=sides(a.rect), t=sides(b.rect);
  for(let i=0;i<4;i++) {
    const m=t[i]-s[i];
    if(m===0) {if(s[i]<0) return null;}
    else if(m>0) lo=Math.max(lo,-s[i]/m);
    else hi=Math.min(hi,-s[i]/m);
    if(lo>hi) return null;
  }
  // An entry only at the exclusive right endpoint is not a witness.
  return lo<endU?a.atMs+lo*(b.atMs-a.atMs):null;
}

function candidate(c,slot,p) {
  const {style,w,h,safe,guards}=p;
  const x=w*(slot.center-slot.width/2), y=h*slot.top, width=w*slot.width;
  const wrapped=wrap(c.words,width-2*style.padPx,style);
  if(!wrapped) return {slot:slot.id,kind:'wrap'};
  const box=[x,y,x+width,y+2*style.padPx+wrapped.lines.length*style.linePx];
  if(box[0]<safe[0]-1e-8||box[1]<safe[1]-1e-8||box[2]>safe[2]+1e-8||box[3]>safe[3]+1e-8)
    return {slot:slot.id,kind:'unsafe'};
  let fail=null,segments=0;
  for(const g of guards) for(let j=1;j<g.boxes.length;j++) {
    if(g.boxes[j-1].atMs>=c.toMs||g.boxes[j].atMs<=c.fromMs) continue;
    segments++;
    const t=meeting(g.boxes[j-1],g.boxes[j],c.fromMs,c.toMs,box,style.gapPx);
    if(t!==null&&(!fail||t<fail.atMs)) fail={slot:slot.id,kind:'protected',guard:g.id,atMs:t};
  }
  if(fail) return {...fail,atMs:round(fail.atMs)};
  return {slot,box,lines:wrapped.lines,segments,
    cost:(slot.penalty??0)+(c.prefer&&c.prefer!==slot.id?1:0)+wrapped.lines.length*.04+wrapped.cost*.02};
}

function layout(p) {
  const {w,h,prepared,slots,cuts,quietGapMs,jumpPenalty}=p;
  const layers=[], blocked=[];
  for(const c of prepared) {
    const requiredMs=Math.max(p.style.minReadMs,Math.ceil([...c.words.join(' ')].length*1000/p.style.maxCps));
    if(c.toMs-c.fromMs<requiredMs) {
      blocked.push({id:c.id,kind:'reading_rate',needMs:requiredMs,providedMs:c.toMs-c.fromMs});
      layers.push([]);
      continue;
    }
    const tried=slots.filter(s=>!c.slot||c.slot===s.id).map(s=>candidate(c,s,p));
    const valid=tried.filter(x=>!x.kind);
    layers.push(valid);
    if(!valid.length) blocked.push({id:c.id,kind:'no_safe_slot',tried});
  }
  if(blocked.length) return {...meta(),state:'blocked',blocked,cues:[],score:null,key:null};
  // Every layer is nonempty. Solve slot sequence globally; a locally
  // attractive slot can force a jump on the next line.
  const paths=layers.map((layer,i)=>layer.map(v=>({v,score:i===0?v.cost:Infinity,parent:null,jumps:0,paidJumps:0})));
  for(let i=1;i<layers.length;i++) {
    const a=prepared[i-1],b=prepared[i];
    const visibleJump=b.fromMs-a.toMs<quietGapMs&&!cuts.some(t=>a.toMs<=t&&t<=b.fromMs);
    for(const curr of paths[i]) for(const prev of paths[i-1]) {
      const different=prev.v.slot.id!==curr.v.slot.id;
      const jump=visibleJump&&different;
      const score=prev.score+curr.v.cost+(jump?jumpPenalty:0);
      if(score>=curr.score-1e-10) continue;
      curr.score=score; curr.parent=prev; curr.jumps=prev.jumps+(different?1:0);
      curr.paidJumps=prev.paidJumps+(jump?1:0);
    }
  }
  let best=paths.at(-1).reduce((a,b)=>b.score<a.score-1e-10?b:a);
  const score={cost:round(best.score),moves:best.jumps,visibleMoves:best.paidJumps};
  const cues=[];
  for(let i=layers.length-1;i>=0;i--) {
    const c=prepared[i],v=best.v, {slot,box}=v;
    cues.unshift({id:c.id,fromMs:c.fromMs,toMs:c.toMs,slot:slot.id,center:slot.center,top:slot.top,width:slot.width,
      rect:[box[0]/w,box[1]/h,box[2]/w,box[3]/h].map(x=>round(x,7)),
      lines:v.lines,protectedSegments:v.segments});
    best=best.parent;
  }
  const key=createHash('sha256').update('auteur/subtitle-layout/v1\n'+JSON.stringify(cues)).digest('hex');
  return {...meta(),state:'planned',cues,blocked:[],score,key};
}

const header='WEBVTT\n\n';
function vttCue(c) {
  return c.id+'\n'+stamp(c.fromMs)+' --> '+stamp(c.toMs)+
    ' line:'+pct(c.top)+',start position:'+pct(c.center)+',center size:'+pct(c.width)+
    ' align:center\n'+c.lines.map(escapeText).join('\n')+'\n\n';
}

export function install({GtaError,E}) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('subtitleLayout: '+why);};
  const plans=new WeakMap(), fallback={};
  const session=()=>E?.als?.getStore()??fallback;
  function plan(input) {
    const result=layout(parse(copy(input,need),need));
    if(result.state==='planned') plans.set(result,{session:session(),key:result.key,sections:result.cues.map(vttCue)});
    return result;
  }
  function vtt(plan,options={}) {
    const p=plans.get(plan), opts=copy(options,need);
    need(p&&p.session===session(),'keep the original successful plan in this script');
    need(fields(opts,['from','limit','maxChars']),'only from, limit and maxChars accepted');
    const {from=0,limit=8,maxChars=5000}=opts, count=p.sections.length;
    need(whole(from,0,count-1)&&whole(limit,1,12)&&whole(maxChars,1800,5500),
      'from is inside the cue list, limit 1–12, maxChars 1800–5500');
    let text=from===0?header:'', i=from;
    for(;i<count&&i-from<limit;i++) {
      const c=p.sections[i];
      if(c.length+text.length>maxChars) break;
      text+=c;
    }
    return {...meta(),key:p.key,count,from,next:i<count?i:null,text};
  }
  return {globals:{subtitleLayout:{plan,vtt}}};
}
