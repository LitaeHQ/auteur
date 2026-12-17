// Render a short offline edit of synthetic proxies into an animated PNG.
// No game/capture/session control, media decoding, or file/network access.
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {install as makeProxy} from './playblast.mjs';

const tags=['animatic','edit preview','storyboard','speed ramp','freeze','cut','APNG','proxy animation','previsualization'];
const ex=`const edit=editTime.plan({fps:24,sources:{wide:{fps:24,frames:25}},
  segments:[{id:"start",source:"wide",outputFrames:12,pins:[{at:0,frame:0},{at:12,frame:12}]}]});
const box={pos:[0,0,1.5],min:[-.4,-.4,-.4],max:[.4,.4,.4],colour:"#be8751"};
return animatic.render(edit,{wide:{boxes:{parcel:box},view:{pos:[0,-6,2],target:[0,0,1.5],fov:48}}});`;
export const api=[{
  name:'animatic.render',
  sig:'animatic.render(edit, sources, {fromFrame=0,toFrame?,fps=12,width=160,height=90,strip=true}={})',
  returns:'{state:"proxy_rendered"|"proxy_partial"|"blocked",image,stripImage,scenes,samples,encodedDurationS,reason?,visualConfirmed:null}',
  required:['state','image','visualConfirmed'],
  tags,example:ex,
  summary:'Offline. Produce one animated PNG of supplied proxy boxes and an optional static strip. Use the original editTime map for fractional source-time poses, frozen frames and exact cut boundaries. Sources can use static/checked offline camera plans and a rig spec or modeled pose score. No footage, media editing, game calls, or assurance a viewer plays APNG. See docs/animatic.md.',
}];

const meta={source:'supplied-proxy-edit',executed:false,visualConfirmed:null,mediaVerdict:null};
const lim='Synthetic solid boxes only. No original media, motion-blurred frames, real performance, audio, lighting, game pixels, or viewer playback verified.';
const mark='AUTEUR OFFLINE PROXY ONLY; NOT GAME CAPTURE';
const PNG=Buffer.from('89504e470d0a1a0a','hex'), clockHz=50000, maxFrames=60;
const countLimit=12, byteLimit=8*1024*1024;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const inRange=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&inRange(x,a,b);
const named=s=>typeof s==='string'&&/^[a-z][\w-]{0,31}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const round=n=>+n.toFixed(7);

function chunk(type,bytes) {
  const b=Buffer.alloc(bytes.length+12);
  b.writeUInt32BE(bytes.length);b.write(type,4);
  bytes.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);
  return b;
}
const end=()=>chunk('IEND',Buffer.alloc(0));
const comment=()=>chunk('tEXt',Buffer.from('Comment\x00'+mark));
const header=(width,height)=>{
  const b=Buffer.alloc(13);
  b.writeUInt32BE(width);b.writeUInt32BE(height,4);b[8]=8;b[9]=2;return b;
};
function proxySource(data) {
  // Read only the PNG written by the pure playblast renderer in this call.
  const bytes=Buffer.from(data,'base64');
  if(!bytes.subarray(0,8).equals(PNG)) throw Error('animatic: proxy PNG signature missing');
  let head=null;
  const scans=[];
  for(let i=8;i+12<=bytes.length;) {
    const n=bytes.readUInt32BE(i),t=bytes.toString('ascii',i+4,i+8),p=i+8+n;
    if(p+4>bytes.length||crc32(bytes.subarray(i+4,p))!==bytes.readUInt32BE(p)) throw Error('animatic: invalid internal PNG chunk');
    if(t==='IHDR') head=bytes.subarray(i+8,p);
    if(t==='IDAT') scans.push(bytes.subarray(i+8,p));
    if(t==='IEND') break;
    i=p+4;
  }
  if(head?.length!==13||!scans.length||head[8]!==8||head[9]!==2) throw Error('animatic: unexpected internal proxy PNG encoding');
  return {head,scan:Buffer.concat(scans)};
}

function apng(frames,endTick) {
  const {head}=frames[0].png, w=head.readUInt32BE(0), h=head.readUInt32BE(4);
  const a=Buffer.alloc(8);
  a.writeUInt32BE(frames.length);a.writeUInt32BE(1,4); // Play the edit once.
  const chunks=[PNG,chunk('IHDR',head),comment(),chunk('acTL',a)];
  let seq=0;
  for(const [i,f] of frames.entries()) {
    if(!f.png.head.equals(head)) throw Error('animatic: differing internal proxy dimensions');
    const dt=(frames[i+1]?.tick??endTick)-f.tick;
    if(!int(dt,1,65535)) throw Error('animatic: unrepresentable frame delay');
    const c=Buffer.alloc(26);
    c.writeUInt32BE(seq++);c.writeUInt32BE(w,4);c.writeUInt32BE(h,8);
    c.writeUInt16BE(dt,20);c.writeUInt16BE(clockHz,22);
    // Offset zero, dispose none, blend source: every hard cut replaces the
    // entire opaque canvas, rather than compositing a preceding source.
    chunks.push(chunk('fcTL',c));
    if(i===0) chunks.push(chunk('IDAT',f.png.scan));
    else {
      const d=Buffer.alloc(f.png.scan.length+4);
      d.writeUInt32BE(seq++);f.png.scan.copy(d,4);
      chunks.push(chunk('fdAT',d));
    }
  }
  chunks.push(end());
  return Buffer.concat(chunks);
}

function contact(frames,indices) {
  const {head}=frames[0].png,w=head.readUInt32BE(0),h=head.readUInt32BE(4);
  const gap=4,columns=Math.min(indices.length,3),width=columns*(w+gap)+gap,
    height=Math.ceil(indices.length/columns)*(h+gap)+gap;
  const stride=1+3*width,srcStride=1+3*w,raw=Buffer.alloc(stride*height,25);
  for(let y=0;y<height;y++) raw[y*stride]=0;
  for(const [i,j] of indices.entries()) {
    const frame=inflateSync(frames[j].png.scan,{maxOutputLength:srcStride*h});
    if(frame.length!==srcStride*h) throw Error('animatic: unexpected internal proxy scan height');
    const x=gap+(i%columns)*(w+gap), y=gap+Math.floor(i/columns)*(h+gap);
    for(let k=0;k<h;k++) {
      if(frame[k*srcStride]!==0) throw Error('animatic: unexpected internal proxy row filter');
      frame.copy(raw,(y+k)*stride+1+3*x,k*srcStride+1,(k+1)*srcStride);
    }
  }
  return Buffer.concat([PNG,chunk('IHDR',header(width,height)),comment(),chunk('IDAT',deflateSync(raw)),end()]);
}

export function install({globals,s,GtaError}) {
  const need=(ok,why)=>{if(!ok) throw new GtaError('animatic: '+why);};
  const fields=(x,ks,label)=>need(plain(x)&&Object.keys(x).every(k=>ks.includes(k)),'unexpected '+label+' fields');
  function render(edit,sources,options={}) {
    fields(options,['fromFrame','toFrame','fps','width','height','strip','cueFrames'],'render option');
    need(typeof globals.editTime?.boundaries==='function','edit boundary helper unavailable');
    const E=globals.editTime.boundaries(edit); // Original receipt, not exposed properties.
    const {fromFrame=0,toFrame=E.outputFrames,fps=12,width=160,height=90,strip=true,cueFrames=[]}=options;
    need(int(fromFrame,0,E.outputFrames-1)&&int(toFrame,fromFrame+1,E.outputFrames),'choose an integer, half-open edit frame range');
    need(Array.isArray(cueFrames)&&cueFrames.length<=16&&[...cueFrames].every(n=>int(n,0,E.outputFrames-1)),'choose up to sixteen integer editorial cue frames');
    const duration=(toFrame-fromFrame)/E.fps;
    need(duration<=6+1e-8,'select at most six seconds of the edit for one animatic');
    need(int(fps,4,16)&&int(width,96,240)&&int(height,64,180)&&width*height<=32400&&typeof strip==='boolean',
      'proxy bounds are 4..16 fps, 96..240 × 64..180 pixels, at most 32400 pixels, and boolean strip');
    need(plain(sources)&&Object.keys(sources).length<=8&&Object.keys(sources).every(named),'sources must be a named bank of at most eight proxy scenes');

    const sourcesUsed=[...new Set(E.segments.filter(seg=>seg.atFrame<toFrame&&seg.endFrame>fromFrame).map(seg=>seg.source))];
    for(const id of sourcesUsed) need(Object.hasOwn(sources,id),'missing proxy source '+id);
    const bank=new Map();
    for(const id of sourcesUsed) {
      const d=sources[id];
      fields(d,['boxes','view','camera','rig','rigColours','motion','motionOffsetS','background'],id+' source');
      need((d.view!==undefined)!==(d.camera!==undefined),id+' needs either a static view or original camera plan');
      if(d.camera!==undefined) {
        fields(d.camera,['kind','plan'],id+' camera');
        need(['tracking','rigShot','procession','cameraEditorial','chaseRoute'].includes(d.camera.kind),id+' camera can be tracking, rigShot, procession, cameraEditorial or chaseRoute');
        need(typeof globals[d.camera.kind]?.[d.camera.kind==='chaseRoute'?'sourceFrame':'frame']==='function',id+' camera planner unavailable');
      }
      need(d.motion===undefined||d.rig===undefined,id+' uses a rig or a motion score, not both');
      if(['cameraEditorial','chaseRoute'].includes(d.camera?.kind))
        need(d.motion===undefined&&d.rig===undefined,id+' moving camera source owns its authored static-box motion');
      need(d.motionOffsetS===undefined||d.motion!==undefined&&inRange(d.motionOffsetS,-60,60),id+' motionOffsetS needs a motion score and bounded seconds');
      need(d.rigColours===undefined||d.rig!==undefined,id+' rigColours requires a rig spec');
      const boxes=structuredClone(d.boxes===undefined?{}:d.boxes);
      const tiny=d.rig===undefined?null:structuredClone(d.rig);
      const colors=d.rigColours===undefined?{}:structuredClone(d.rigColours);
      need(plain(boxes)&&plain(colors)&&(d.rig===undefined||plain(tiny)),id+' boxes/rig need supplied maps');
      const rig=tiny!==null?globals.rig.plan(tiny):null;
      if(rig) {
        const ids=Object.keys(tiny.parts);
        need(ids.every(name=>!Object.hasOwn(boxes,name))&&Object.keys(colors).every(name=>ids.includes(name)),
          id+' rig colours or part names overlap static boxes');
        for(const [name,part] of Object.entries(tiny.parts)) boxes[name]={...part.box,pos:[0,0,0],
          ...(Object.hasOwn(colors,name)?{colour:colors[name]}:{})};
      }
      if(d.motion!==undefined) {
        const poses=globals.motionScore.at(d.motion,0).poses;
        need(Object.keys(poses).every(role=>Object.hasOwn(boxes,role)),id+' motion roles need supplied proxy boxes');
      }
      need(int(Object.keys(boxes).length,1,12),id+' needs 1..12 total boxes');
      bank.set(id,{...d,boxes,rig,staticView:d.view===undefined?null:structuredClone(d.view)});
    }

    const deadline=Math.round(duration*clockHz), scheduled=new Map();
    function schedule(atFrame,kind) {
      const tick=Math.round((atFrame-fromFrame)/E.fps*clockHz);
      if(tick<0||tick>=deadline) return;
      if(!scheduled.has(tick)||kind!=='grid') scheduled.set(tick,{tick,atFrame,kind});
    }
    const gridStep=E.fps/fps;
    for(let i=0;i/fps<duration;i++) schedule(fromFrame+i*gridStep,'grid');
    for(const frame of cueFrames) if(frame>=fromFrame&&frame<toFrame) schedule(frame,'cue');
    for(const seg of E.segments) if(seg.atFrame>=fromFrame&&seg.atFrame<toFrame)
      schedule(seg.atFrame,seg.join==='cut'?'cut':seg.kind==='freeze'?'freeze':'join');
    // Keep an explicit crop-start marker, even when opening mid-segment.
    if(!scheduled.has(0)) schedule(fromFrame,'start');
    const windows=[...scheduled.values()].sort((a,b)=>a.tick-b.tick);
    if(windows.length>maxFrames) return {...meta,state:'blocked',reason:'proxy frame budget; lower preview fps or shorten range',
      neededFrames:windows.length,image:null,stripImage:null,limits:lim};
    const mapping=[];
    for(let i=0;i<windows.length;i+=12) mapping.push(...globals.editTime.sample(edit,windows.slice(i,i+12).map(x=>x.atFrame)).rows);
    if(!Array.isArray(s.images)) throw new GtaError('animatic: image attachments unavailable');
    const privateState={images:[]}, renderer=makeProxy({globals,s:privateState,GtaError}).globals.playblast.sheet;
    const rendered=[];
    const fpsBySource=new Map(E.segments.map(x=>[x.source,x.sourceFps]));
    for(const [i,row] of mapping.entries()) {
      // A modeled source can interpolate continuous poses only where its
      // authoritative edit sample permits a bracket. Never reach across a
      // declared source cut/trim when the mapper gives prior-only.
      const sourceFrame=row.mode==='prior-only'?row.frames[0]:row.sourceFrame;
      const atS=sourceFrame/fpsBySource.get(row.source), d=bank.get(row.source);
      need(inRange(atS,0,600),'proxy source sample must be within its first 600 seconds: '+row.source);
      let view=d.staticView, poses={};
      if(d.camera!==undefined) {
        const f=globals[d.camera.kind][d.camera.kind==='chaseRoute'?'sourceFrame':'frame'](d.camera.plan,atS);
        view=f.view;
        if(['cameraEditorial','chaseRoute'].includes(d.camera.kind))poses=f.poses;
      }
      if(d.motion!==undefined) poses=globals.motionScore.at(d.motion,1000*(atS+(d.motionOffsetS??0))).poses;
      if(d.rig) poses=Object.fromEntries(Object.entries(globals.rig.at(d.rig,atS).parts).map(([id,q])=>[id,{pos:q.pos,rotDeg:q.rotDeg}]));
      need(view,'no camera pose in selected source '+row.source);
      const r=renderer({width,height,boxes:d.boxes,view,frames:[{atS,poses}],
        ...(d.background===undefined?{}:{background:d.background})});
      need(r.image===1,'internal proxy picture unavailable');
      const png=proxySource(privateState.images.pop().data);
      rendered.push({png,tick:windows[i].tick,summary:{
        frame:round(row.atFrame),source:row.source,sourceFrame:round(row.sourceFrame),renderedFrame:round(sourceFrame),
        segment:row.segment,mode:row.mode,marker:windows[i].kind,delayS:((windows[i+1]?.tick??deadline)-windows[i].tick)/clockHz,
      }});
    }
    const attach=(png,note)=>{
      const data=png.toString('base64'), used=s.images.reduce((n,x)=>n+(x.data?.length??0),0);
      if(s.images.length>=countLimit||used+data.length>byteLimit) return null;
      s.images.push({data,mimeType:'image/png',via:'supplied-proxy-edit',note});
      return s.images.length;
    };
    const animation=apng(rendered,deadline);
    const image=attach(animation,mark+'; timing-bearing APNG, static first frame in still-only viewers.');
    const indices=new Set([0,rendered.length-1]);
    for(const [i,x] of windows.entries()) if(x.kind==='cut'&&indices.size<6) {
      indices.add(i);
      if(i>0&&indices.size<6) indices.add(i-1);
    }
    for(const [i,x] of windows.entries())if(x.kind==='cue'&&indices.size<6)indices.add(i);
    for(let j=1;j<=6&&indices.size<Math.min(6,rendered.length);j++)
      indices.add(Math.round(j*(rendered.length-1)/5));
    const selected=[...indices].filter(i=>i<rendered.length).sort((a,b)=>a-b);
    const stripImage=strip?attach(contact(rendered,selected),mark+'; static selection of the edit samples.'):null;
    const result={...meta,state:image!==null&&(!strip||stripImage!==null)?'proxy_rendered':'proxy_partial',image,stripImage,
      scenes:sourcesUsed,samples:rendered.map(f=>f.summary),
      stripFrames:strip?selected.map(i=>rendered[i].summary.frame):[],encodedDurationS:deadline/clockHz,
      outputFps:E.fps,frameWidth:rendered[0].png.head.readUInt32BE(0),frameHeight:rendered[0].png.head.readUInt32BE(4),
      ...(image===null||strip&&stripImage===null?{reason:'attachment budget; render a shorter or smaller window'}:{}),limits:lim};
    return result;
  }
  return {globals:{animatic:{render}}};
}
