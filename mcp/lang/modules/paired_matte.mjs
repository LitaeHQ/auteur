// Compare four supplied aligned RGB rasters. Never load a file, capture a
// window, read an entity, classify a subject or assert visual semantics.
import { isProxy } from 'node:util/types';

export const api=[{
  name:'capture.matte', sig:'capture.matte({width,height,reference:{off,on},treatment:{off,on},target,controls,threshold=12,tolerance=20,minSupport=16,maxControlPct=2,maxNovelPct=5,maxUnknownPct=10,mask=false})',
  returns:'{state:"measured"|"inconclusive",source:"provided",executed:false,summary,counts,control,regions,issues,mask?,visibility:null,semanticVerdict:null}',
  tags:['paired matte','controlled reveal','experimental readout','difference mask','occlusion evidence','contrast','appearance evidence','pixel comparison'],
  summary:'Offline compare four aligned base64 RGB8 rasters: independently acquire off/on pairs in a clear reference and a staged treatment. Match signed pixel changes, map suppressed, novel and ambiguous regions, check unrelated controls and directional highlight/shadow headroom. No photo loading, fresh capture, alignment, subject recognition or proof of visibility. See docs/paired-matte.md.',
  example:'return capture.matte({width,height,reference:{off:clearOff,on:clearOn},treatment:{off:stagedOff,on:stagedOn},target:[4,4,36,36],controls:[[40,4,56,20]]}) // supply aligned RGB8 rasters and actual rectangle sizes',
}];

const maxPixels=16384;
const kinds=['matching','suppressed','different','no-headroom','novel'];
const integer=(n,a,b)=>Number.isSafeInteger(n) && n>=a && n<=b;
const pct=(n,total)=>total? n/total*100:null;
const round=n=>n===null?null:+n.toFixed(5);
const intersection=(a,b)=>a[0]<b[2] && b[0]<a[2] && a[1]<b[3] && b[1]<a[3];
const area=([l,t,r,b])=>(r-l)*(b-t);

export function pairedMatte(input, GtaError=Error) {
  const need=(ok,why)=>{ if(!ok) throw new GtaError('capture.matte: '+why); };
  // Only inspect own data properties. Never call toJSON/valueOf/iterators on
  // a caller object, nor decode arbitrarily long strings.
  function fields(x,keys,label) {
    need(x!==null && typeof x==='object' && !isProxy(x) && !Array.isArray(x),'expected '+label+' record');
    const proto=Object.getPrototypeOf(x);
    need(proto===null || !isProxy(proto) && Object.getPrototypeOf(proto)===null,'expected plain '+label+' record');
    const entries=Reflect.ownKeys(x).map(k=>{
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(typeof k==='string' && keys.includes(k) && d.enumerable && 'value' in d,'invalid '+label+' data fields');
      return [k,d.value];
    });
    return Object.assign(Object.create(null),Object.fromEntries(entries));
  }
  function array(x,min,max,where) {
    need(!isProxy(x) && Array.isArray(x) && integer(x.length,min,max),'invalid '+where+' array');
    const keys=Reflect.ownKeys(x);
    need(keys.pop()==='length' && keys.length===x.length,'expected dense '+where+' array');
    return keys.map((k,i)=>{
      const d=Object.getOwnPropertyDescriptor(x,k);
      need(k===String(i) && d.enumerable && 'value' in d,'invalid '+where+' element');
      return d.value;
    });
  }
  const spec=fields(input,['width','height','reference','treatment','target','controls','threshold','tolerance','minSupport',
    'maxControlPct','maxNovelPct','maxUnknownPct','mask'],'spec');
  const {width,height,threshold=12,tolerance=20,minSupport=16,maxControlPct=2,maxNovelPct=5,maxUnknownPct=10,mask=false}=spec;
  need(integer(width,8,192) && integer(height,8,192) && width*height<=maxPixels,'use RGB dimensions of 8..192 each and at most 16384 pixels');
  need(integer(threshold,1,128) && integer(tolerance,0,128),'threshold/tolerance must be integer channel levels');
  need([maxControlPct,maxNovelPct,maxUnknownPct].every((n,i)=>Number.isFinite(n) && n>=0 && n<=[15,35,49][i]),
    'control, novel and unknown caps must be within 0..15, 0..35 and 0..49 percent respectively');
  need(typeof mask==='boolean','mask must be boolean');
  function rect(input,title) {
    const p=array(input,4,4,title);
    need(p.every((n,i)=>integer(n,0,i%2?height:width)) && p[0]<p[2] && p[1]<p[3] && area(p)>=16,
      title+' needs [left,top,right,bottom] pixel edges inside the image (at least 16 pixels)');
    return p;
  }
  const target=rect(spec.target,'target');
  need(!mask || area(target)<=2048 && target[3]-target[1]<=64,'mask output limited to 2048 pixels and 64 rows; use bounding regions for a larger crop');
  need(integer(minSupport,16,area(target)),'minSupport must be between 16 and the target area');
  const controls=array(spec.controls,1,3,'controls').map(row=>rect(row,'control'));
  for(const [i,c] of controls.entries())
    need(!intersection(c,target) && !controls.slice(0,i).some(b=>intersection(b,c)),'target and control rectangles must not overlap');

  const byteCount=width*height*3, len=4*Math.ceil(byteCount/3);
  function raster(v,tag) {
    need(typeof v==='string' && v.length===len && /^[A-Za-z0-9+/]+={0,2}$/.test(v),'invalid '+tag+' RGB8 base64 length/format');
    const raw=Buffer.from(v,'base64');
    need(raw.length===byteCount && raw.toString('base64')===v,'noncanonical or wrong-sized '+tag+' raster');
    return raw;
  }
  function pair(p,tag) {
    const {off,on}=fields(p,['off','on'],tag);
    return [raster(off,tag+' off'),raster(on,tag+' on')];
  }
  const [ro,ri]=pair(spec.reference,'reference'), [to,ti]=pair(spec.treatment,'treatment');
  const channel=(a,b,i)=>[b[i]-a[i],b[i+1]-a[i+1],b[i+2]-a[i+2]];
  const strong=v=>v.some(n=>Math.abs(n)>=threshold);
  function loop([l,t,r,b],fn) {
    for(let y=t;y<b;y++) for(let x=l;x<r;x++) fn((y*width+x)*3,x,y);
  }
  const control=controls.map(rect=>{
    let referenceChanged=0,treatmentChanged=0,baselineChanged=0;
    loop(rect,i=>{
      if(strong(channel(ro,ri,i))) referenceChanged++;
      if(strong(channel(to,ti,i))) treatmentChanged++;
      if(strong(channel(ro,to,i))) baselineChanged++;
    });
    const pixels=area(rect), max=pct(Math.max(referenceChanged,treatmentChanged,baselineChanged),pixels);
    return {rect,pixels,referenceChanged,treatmentChanged,baselineChanged,maxChangedPct:round(max),ok:max<=maxControlPct};
  });
  const counts=Object.fromEntries(kinds.map(k=>[k,0])), boxes=Object.fromEntries(kinds.map(k=>[k,null]));
  const symbols={'matching':'+','suppressed':'-','different':'?','no-headroom':'c','novel':'!'};
  const grid=mask?Array.from({length:target[3]-target[1]},()=>Array(target[2]-target[0]).fill('.')):null;
  function count(kind,x,y) {
    if(grid) grid[y-target[1]][x-target[0]]=symbols[kind];
    counts[kind]++;
    const b=boxes[kind];
    boxes[kind]=b?[Math.min(b[0],x),Math.min(b[1],y),Math.max(b[2],x+1),Math.max(b[3],y+1)]:[x,y,x+1,y+1];
  }
  let support=0,outside=0;
  loop(target,(i,x,y)=>{
    const a=channel(ro,ri,i), b=channel(to,ti,i), hasReference=strong(a), hasTreatment=strong(b);
    if(!hasReference) {
      outside++;
      if(hasTreatment) count('novel',x,y);
      return;
    }
    support++;
    if(!hasTreatment) {
      // If the corresponding sign could not make it off a clipped
      // baseline by threshold levels, quiet pixels are not suppression.
      const detectable=a.some((d,k)=>d>=threshold?255-to[i+k]>=threshold:
        d<=-threshold?to[i+k]>=threshold:false);
      count(detectable?'suppressed':'no-headroom',x,y);
      return;
    }
    const agrees=a.every((d,k)=>Math.abs(d-b[k])<=tolerance &&
      (Math.abs(d)<threshold || Math.abs(b[k])<threshold || Math.sign(d)===Math.sign(b[k])));
    const witness=a.some((d,k)=>Math.abs(d)>=threshold && Math.abs(b[k])>=threshold && Math.sign(d)===Math.sign(b[k]));
    count(agrees && witness?'matching':'different',x,y);
  });

  const unknown=counts.different+counts['no-headroom'];
  const novelPct=pct(counts.novel,outside), unknownPct=pct(unknown,support);
  const issues=[
    ...(!control.every(c=>c.ok)?['control-drift']:[]),
    ...(support<minSupport?['insufficient-reference-signal']:[]),
    ...(support>=minSupport && support-unknown<minSupport?['insufficient-comparable-signal']:[]),
    ...(novelPct!==null && novelPct>maxNovelPct?['novel-treatment-change']:[]),
    ...(unknownPct!==null && unknownPct>maxUnknownPct?['ambiguous-reference-pixels']:[]),
  ];
  const measured=issues.length===0;
  return {
    state:measured?'measured':'inconclusive',source:'provided',executed:false,visibility:null,semanticVerdict:null,
    target, counts:{referenceSupport:support,outsideSupport:outside,...counts},
    summary:{
      matchingPct:measured?round(pct(counts.matching,support)):null,
      suppressedPct:measured?round(pct(counts.suppressed,support)):null,
      unknownPct:round(unknownPct),novelPct:round(novelPct),
    },
    control,regions:boxes,issues,...(grid&&{mask:{rows:grid.map(line=>line.join('')),legend:symbols}}),
    limits:[
      'Measures supplied encoded RGB differences only; assumes one aligned view, same subject/patch, stable exposure and independently timed original reads. No alignment, provenance or identity established.',
      'An unchanged treated signal is not proof of hidden geometry, nor is a matching perturbation proof of visibility, material, full-take continuity or cleanup. Review original media; keep changed control or unknown headroom inconclusive.',
    ],
  };
}

export function install({GtaError}) {
  return {into:{capture:{matte:spec=>pairedMatte(spec,GtaError)}}};
}
