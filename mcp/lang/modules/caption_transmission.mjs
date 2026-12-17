// Author only preserve-timing CC1 field-one pop-on CEA-608 carrier data. No media or game I/O.
import { isProxy } from 'node:util/types';
import { install as clockInstall } from './timecode_ingest.mjs';

export const ntscCaptionClock={rate:'30000/1001',dropFrame:true};
export const ccControl={load:0x1420,show:0x142f,erase:0x142c,clear:0x142e};
// One-byte CEA-608 basic character positions not equal to the written ASCII code point.
const replacements=new Map([[0x27,'’'],[0x2a,'á'],[0x5c,'é'],[0x5e,'í'],[0x5f,'ó'],[0x60,'ú'],[0x7b,'ç'],[0x7c,'÷'],[0x7d,'Ñ'],[0x7e,'ñ'],[0x7f,'█']]);
export const ccBasic=Object.fromEntries(Array.from({length:96},(_,i)=>[i+32,replacements.get(i+32)??String.fromCodePoint(i+32)]));
const ccode=new Map(Object.entries(ccBasic).map(([k,v])=>[v,+k]));
export const captionRows={upper:[2,3],lower:[14,15]};
export const pacByRow={2:0x1170,3:0x1250,14:0x1450,15:0x1470};
const tags=['closed captions','CEA-608','SCC','CC1','caption transmission','drop-frame','pop-on','editorial','offline'];
const example='return captionTransmission.plan({format:"auteur.caption-transmission/1",title:"Night arrival",origin:"01:00:00;00",frames:190,cues:[{id:"walk",fromFrame:26,toFrame:87,slot:"lower",lines:["Don’t open the gate."]},{id:"reply",fromFrame:87,toFrame:157,slot:"upper",lines:["No one’s here.","The room is empty."]}],transmissionHoles:[[49,54]]});';
export const api=[{
  name:'captionTransmission.plan',tags,
  sig:'captionTransmission.plan({format,title,origin,frames,cues:[{id,fromFrame,toFrame,lines,slot?,indent?}],transmissionHoles?})',
  returns:'{state:"planned"|"blocked",clock,budget,preview,filesWritten:false,decoded:null,gameVerified:null}',
  summary:'Offline. Schedule actual one-pair-per-frame CC1 pop-on transmission from exact 29.97 DF display cues. Preload hidden memory without moving display times, reserve clear/show repeats and honor blocked transmission frames. Only the local SCC command emits and independently reads media.',
  example,
}];

function pac(r,col){return pacByRow[r]+col/2;}
function pairs(s){
  const codes=[...s].map(x=>ccode.get(x)),words=[];
  for(let i=0;i<codes.length;i+=2)words.push((codes[i]<<8)|(codes[i+1]??0));
  return words;
}
const int=(x,a,b)=>Number.isSafeInteger(x)&&x>=a&&x<=b;
const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,20}$/.test(x);
export function install({GtaError}){
  const codec=clockInstall({GtaError}).globals.timecodeIngest,saved=new WeakMap(),
    need=(ok,s)=>{if(!ok)throw new GtaError('captionTransmission: '+s);};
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
  function plan(x){
    const o=rec(x,['format','title','origin','frames','cues','transmissionHoles']);
    const {format,title,origin,frames}=o;
    need(format==='auteur.caption-transmission/1'&&typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.(),-]{0,59}$/.test(title)&&
      typeof origin==='string'&&int(frames,30,216000),'need a named bounded DF CC1 programme');
    const start=codec.frame(ntscCaptionClock,[{code:origin,day:0}]).rows[0].absoluteFrame,
      end=codec.label(ntscCaptionClock,[start+frames-1]).rows[0];
    need(end.day===0,'crossing midnight cannot be expressed as a single SCC day; split the programme');
    const protectedFrames=list(o.transmissionHoles??[],0,32).map(v=>{
      const [a,b]=list(v,2,2);
      need(int(a,0,frames-1)&&int(b,a+1,frames),'invalid no-transmission frame span');return [a,b];
    });
    need(protectedFrames.every((x,i)=>!i||x[0]>=protectedFrames[i-1][1]),'transmission holes must be ordered and cannot overlap');

    const ids=new Set(),cues=list(o.cues,1,80).map(y=>{
      const d=rec(y,['id','fromFrame','toFrame','lines','slot','indent']),
        {id:name,fromFrame,toFrame,slot='lower',indent=4}=d,strings=list(d.lines,1,2);
      need(id(name)&&!ids.has(name)&&int(fromFrame,0,frames-2)&&int(toFrame,fromFrame+1,frames-2)&&
        (slot==='lower'||slot==='upper')&&int(indent,0,16)&&indent%4===0,
        'invalid exact display span, distinct cue id, row slot, indent or clear tail');
      need(strings.every(s=>typeof s==='string'&&s.length>0&&s.length<=32-indent&&s===s.trim()&&[...s].every(v=>ccode.has(v))),
        'line does not fit the supported basic CC608 glyphs/columns; explicitly revise instead of silently rewriting it');
      ids.add(name);
      const rows=captionRows[slot].slice(slot==='lower'&&strings.length===1?1:0).slice(0,strings.length);
      return {id:name,fromFrame,toFrame,slot,indent,lines:strings.map((text,i)=>({text,row:rows[i],column:indent}))};
    });
    need(cues.every((x,i)=>!i||x.fromFrame>=cues[i-1].toFrame),'CC1 pop-on display spans must be ordered and cannot overlap');
    const clock={...ntscCaptionClock,origin,frames,end:end.code,field:1,service:'CC1',displayMode:'pop-on'};
    const overview=cues.map(c=>({id:c.id,display:[c.fromFrame,c.toFrame],rows:c.lines.map(y=>y.row)}));
    const result={state:'planned',title,clock,preview:overview,filesWritten:false,decoded:null,gameVerified:null};
    const ordinary={format,title,clock,start,cues,holes:protectedFrames},packet=new Map();
    const available=f=>f>=0&&f<frames&&!packet.has(f)&&!protectedFrames.some(h=>f>=h[0]&&f<h[1]);
    function block(reason,details){
      const p={...result,state:'blocked',reason,details};saved.set(p,{...ordinary,blocked:{reason,details}});return p;
    }
    function write(f,w,phase,name,dupe){
      for(let k=0;k<(dupe?2:1);k++)packet.set(f+k,{frame:f+k,word:w,phase,id:name,duplicate:k===1});
    }
    function critical(f,w,phase,name){
      if(!available(f)||!available(f+1))return false;
      write(f,w,phase,name,true);return true;
    }
    if(!critical(0,ccControl.erase,'reset','head'))return block('initial-clear-has-no-packet-space',{frames:[0,1]});
    for(const [i,c] of cues.entries()){
      if(!critical(c.fromFrame,ccControl.show,'display',c.id))return block('display-transition-has-no-packet-space',{cue:c.id,frames:[c.fromFrame,c.fromFrame+1]});
      if(cues[i+1]?.fromFrame!==c.toFrame&&!critical(c.toFrame,ccControl.erase,'erase',c.id))
        return block('display-clear-has-no-packet-space',{cue:c.id,frames:[c.toFrame,c.toFrame+1]});
    }
    const terminal=cues.at(-1),at=terminal.toFrame+2;
    let tail=at;
    while(tail+1<frames&&(!available(tail)||!available(tail+1)))tail++;
    if(!critical(tail,ccControl.clear,'reset','tail'))return block('terminal-hidden-memory-clear-has-no-packet-space',
      {cue:terminal.id,firstEligibleFrame:at,programmeEnd:frames});
    for(const [i,c] of cues.entries()){
      const low=i?cues[i-1].fromFrame+2:2,high=c.fromFrame,groups=[[ccControl.load,true],[ccControl.clear,true]];
      for(const row of c.lines){
        groups.push([pac(row.row,row.column),true]);
        for(const m of pairs(row.text))groups.push([m,false]);
      }
      const locations=[];
      let pointer=high;
      for(let k=groups.length-1;k>=0;k--){
        const [word,d]=groups[k],l=d?2:1;
        let f=pointer-l;
        while(f>=low&&(!available(f)||d&&!available(f+1)))f--;
        if(f<low)return block('not-enough-hidden-memory-transmission-time',{cue:c.id,earliestClearToLoad:low,
          mustDisplayAt:high,packetFramesRequired:groups.reduce((a,g)=>a+(g[1]?2:1),0),
          availableFrames:Array.from({length:Math.max(0,high-low)},(_,n)=>n+low).filter(available).length+
            locations.reduce((s,p)=>s+(p[1]?2:1),0)});
        write(f,word,'preload',c.id,d);locations.push([f,d]);pointer=f;
      }
      overview[i].preload=[pointer,high];overview[i].packets=groups.reduce((s,g)=>s+(g[1]?2:1),0);
    }
    const packets=[...packet.values()].sort((a,b)=>a.frame-b.frame);
    result.budget={packets:packets.length,capacityPerFrame:1,explicitHoleFrames:protectedFrames.reduce((a,p)=>a+p[1]-p[0],0),
      playbackFramesUnchanged:true};
    saved.set(result,{...ordinary,packets});
    return result;
  }
  function local(o){need(saved.has(o),'use original caption transmission plan');return structuredClone(saved.get(o));}
  return {globals:{captionTransmission:{plan}},local};
}
