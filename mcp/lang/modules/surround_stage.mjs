// Plan a digital 5.1(side) stem mix. No WAVs, headphones, room model or game.
import { isProxy } from 'node:util/types';
import { portablePath } from './delivery_bag.mjs';

export const channels=['FL','FR','FC','LFE','SL','SR'];
const angles=[[0,2],[30,1],[110,5],[250,4],[330,0],[360,2]];
export const knee=1/Math.sqrt(2);
const tags=['surround sound','5.1','stem mixer','5.1 side','angular pan','stereo fold','LFE','audio delivery'];
const example='const p=surroundStage.plan({format:"auteur.surround-stage/1",title:"Night arrival",clock:{rate:"24/1",frames:72},stems:[{id:"steps",role:"object",asset:{file:"steps.wav",sha256:"a".repeat(64),samples:96000},at:0,keys:[{at:0,azimuth:-30},{at:96000,azimuth:-110}]}],checks:[{id:"opening-left",from:0,to:8000,channels:["FL"],minShare:.7}]}); ';
export const api=[{
  name:'surroundStage.plan',tags,sig:'surroundStage.plan({format,title,clock,stems,checks,peakCeilingDb?,foldGainDb?})',
  returns:'{state:"planned",clock,channelOrder,stems,checks,filesRead:false,verified:null,gameVerified:null}',
  summary:'Offline. Plan actual 5.1(side) and stereo fold-down from exact known isolated WAV stems, constant-power angular motion, explicit center/surround/LFE and held-out channel/phase checks. The local exporter then mixes and independently decodes before writing. No physical listening or game claim. See docs/surround-stage.md.',
  example:example+'return p;',
},{
  name:'surroundStage.at',tags,sig:'surroundStage.at(originalPlan,stem,relativeSample)',
  returns:'{state:"modeled",speakerGains,linearGain,needsStereoSource,filesRead:false}',
  summary:'Offline. Inspect the modeled authored gain weights at a sample within one stem. This is a routing model, not an observed loudspeaker value, channel measurement, or acoustic simulation.',
  example:example+'return surroundStage.at(p,"steps",48000);',
}];
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const named=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x);
const num=(x,a,b)=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isSafeInteger(x)&&num(x,a,b);
const rates=new Set(['24/1','25/1','30/1','48/1','50/1','60/1','24000/1001','30000/1001','60000/1001']);
const wrap=x=>((x%360)+360)%360;
const shortest=(a,b)=>wrap(b-a+180)-180;
const gain=db=>10**(db/20);
function pan(az){
  const n=wrap(az);let i=1;
  while(n>angles[i][0])i++;
  const [a,l]=angles[i-1],[b,r]=angles[i],u=(n-a)/(b-a)*Math.PI/2;
  return {l,r,left:Math.cos(u),right:Math.sin(u)};
}
export function sourceMix(stem,relative){
  const {role}=stem;
  if(role==='front-bed')return {l:0,r:1,left:gain(stem.gainDb),right:gain(stem.gainDb)};
  if(role==='speaker'||role==='lfe')return {l:role==='lfe'?3:channels.indexOf(stem.speaker),r:null,left:gain(stem.gainDb),right:0};
  const x=stem.keys;
  let i=1;
  while(relative>x[i].at)i++;
  const a=x[i-1],b=x[i],t=(relative-a.at)/(b.at-a.at),p=pan(a.azimuth+t*shortest(a.azimuth,b.azimuth)),
    db=stem.gainDb+a.trimDb+t*(b.trimDb-a.trimDb);
  return {...p,left:p.left*gain(db),right:p.right*gain(db)};
}

export function install({GtaError}) {
  const hidden=new WeakMap(),need=(x,msg)=>{if(!x)throw new GtaError('surroundStage: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields only');return d.value;}
  function rec(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected own data record');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid surround routing fields');
    return Object.fromEntries(ks.map(k=>[k,value(o,k)]));
  }
  function list(v,a,b){
    need(Array.isArray(v)&&!isProxy(v)&&int(v.length,a,b)&&Reflect.ownKeys(v).length===v.length+1,'expected dense bounded list');
    return Array.from({length:v.length},(_,i)=>value(v,i));
  }
  function plan(x){
    const d=rec(x,['format','title','clock','stems','checks','peakCeilingDb','foldGainDb']);
    const {format,title,peakCeilingDb=-1,foldGainDb=-6}=d,{rate,frames}=rec(d.clock,['rate','frames']);
    need(format==='auteur.surround-stage/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,55}$/.test(title)&&
      rates.has(rate)&&int(frames,4,576)&&num(peakCeilingDb,-12,0)&&num(foldGainDb,-15,0),'invalid title, supported rational clock or bounds');
    const [numRate,denRate]=rate.split('/').map(Number),hz=48000;
    need(frames*denRate<=18*numRate,'programme is capped at eighteen seconds');
    const samples=Math.ceil(frames*denRate*hz/numRate),ids=new Set(),paths=new Map();
    const stems=list(d.stems,1,8).map(o=>{
      const a=rec(o,['id','role','asset','at','gainDb','keys','speaker','lfeHz']);
      const {id,role,at,gainDb=0}=a;
      const asset=rec(a.asset,['file','sha256','from','samples']),{file,sha256,from=0,samples:count}=asset;
      need(named(id)&&!ids.has(id.toLowerCase())&&['object','speaker','front-bed','lfe'].includes(role)&&
        portablePath(file)&&/\.wav$/i.test(file)&&hash(sha256)&&int(at,0,samples-1)&&int(from,0,1440000)&&
        int(count,480,samples-at)&&num(gainDb,-36,3),'invalid stem identity, file digest, role, gain or half-open sample window');
      const kind=role==='front-bed'?'stereo':'mono';
      need(!paths.has(file)||paths.get(file)===kind+sha256,'shared WAV pin or channel format differs');
      paths.set(file,kind+sha256);ids.add(id.toLowerCase());
      if(role==='speaker')need(channels.includes(a.speaker)&&a.speaker!=='LFE','fixed speaker must be a named full-range channel');
      if(role==='lfe')need(num(Object.hasOwn(a,'lfeHz')?a.lfeHz:120,70,120),'LFE cutoff must be 70–120 Hz');
      need((role==='speaker')===Object.hasOwn(a,'speaker')&&(role==='object')===Object.hasOwn(a,'keys')&&
        (role==='lfe'||!Object.hasOwn(a,'lfeHz')),'routing fields are not applicable to this stem role');
      let keys;
      if(role==='object'){
        keys=list(a.keys,2,24).map(v=>{
          const {at,azimuth,trimDb=0}=rec(v,['at','azimuth','trimDb']);
          need(int(at,0,count)&&num(azimuth,-180,180)&&num(trimDb,-30,3)&&gainDb+trimDb<=3,
            'invalid object angular or level key');
          return {at,azimuth,trimDb};
        });
        need(keys[0].at===0&&keys.at(-1).at===count&&keys.every((v,i)=>!i||v.at>keys[i-1].at&&
          Math.abs(shortest(keys[i-1].azimuth,v.azimuth))<180),'pan keys must span the stem without 180-degree ambiguity');
      }
      return {id,role,at,gainDb,asset:{file,sha256,from,samples:count},...(keys?{keys}:{}),
        ...(role==='speaker'?{speaker:a.speaker}:{}),...(role==='lfe'?{lfeHz:a.lfeHz??120}:{})};
    });
    const checkIDs=new Set();
    const checks=list(d.checks,1,12).map(v=>{
      const {id,from,to,channels:required,minShare,minActiveDb=-55,minFoldDb,minMonoDb}=rec(v,
        ['id','from','to','channels','minShare','minActiveDb','minFoldDb','minMonoDb']);
      const selected=list(required,1,6);
      need(named(id)&&!checkIDs.has(id.toLowerCase())&&int(from,0,samples-960)&&int(to,from+960,samples)&&
        selected.every(k=>channels.includes(k))&&new Set(selected).size===selected.length&&num(minShare,.05,1)&&num(minActiveDb,-70,-6)&&
        (minFoldDb===undefined||num(minFoldDb,-36,0))&&(minMonoDb===undefined||num(minMonoDb,-36,0)),
        'invalid independent channel/phase window or activity threshold');
      checkIDs.add(id.toLowerCase());return {id,from,to,channels:selected,minShare,minActiveDb,
        ...(minFoldDb===undefined?{}:{minFoldDb}),...(minMonoDb===undefined?{}:{minMonoDb})};
    });
    const clock={rate,frames,sampleRate:hz,samples},r={state:'planned',title,clock,channelOrder:channels.slice(),
      stems:stems.map(s=>({id:s.id,role:s.role,at:s.at,samples:s.asset.samples})),checkWindows:checks.length,
      checks:{decodedLayout:true,independentFold:true,explicitLFE:true,peakCeilingDb,foldGainDb},
      filesRead:false,verified:null,gameVerified:null};
    hidden.set(r,{format,title,clock,stems,checks,peakCeilingDb,foldGainDb});
    return r;
  }
  function local(r){
    const p=hidden.get(r);need(p,'use the original soundtrack routing receipt');return structuredClone(p);
  }
  function at(receipt,id,i){
    const p=hidden.get(receipt),s=p?.stems.find(k=>k.id===id);
    need(s&&int(i,0,s.asset.samples-1),'need original receipt, named stem and supported relative sample');
    const q=sourceMix(s,i),values=Array(6).fill(0);
    values[q.l]=q.left;if(q.r!==null)values[q.r]=q.right;
    return {state:'modeled',speakerGains:Object.fromEntries(channels.map((c,j)=>[c,+values[j].toFixed(7)])),relativeSample:i,
      needsStereoSource:s.role==='front-bed',filesRead:false};
  }
  return {globals:{surroundStage:{plan,at}},local};
}
