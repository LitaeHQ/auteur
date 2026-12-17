#!/usr/bin/env node
// Measure explicitly named rehearsal-colour markers in two local source clips;
// never record, relink, warp footage, launch a game, or send content anywhere.
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,realpathSync,statSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname,relative,resolve,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {deflateSync,crc32} from 'node:zlib';
import {plateMatchPlan} from '../mcp/lang/modules/plate_match.mjs';
import {exportEditorialOtio} from '../mcp/lang/modules/turnover.mjs';
import {probeVideo} from './conform-edit-picture.mjs';

const schema='auteur.action-plate-match/1',MAX=96,MAX_FILE=64*1024*1024;
const sha=v=>createHash('sha256').update(v).digest('hex');
const need=(v,why)=>{if(!v)throw new Error('match action plates: '+why);};
const int=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b;
const id=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,20}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const pathName=x=>typeof x==='string'&&x.length<=160&&/\.(mov|mp4|m4v)$/i.test(x)&&
  x.split('/').every(k=>/^[A-Za-z0-9][A-Za-z0-9_.-]{0,64}$/.test(k)&&!k.endsWith('.'));
const srcOpts=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'];
function record(x,keys,label){
  need(x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k)),'invalid '+label+' fields');
  return x;
}
function inside(root,path){
  const child=relative(root,path);
  return child!==''&&child!=='..'&&!child.startsWith('..'+sep)&&!isAbsolute(child);
}
function markerSpec(m,hasUV){
  const row=record(m,hasUV?['id','rgb','uv']:['id','rgb'],'marker');
  need(id(row.id)&&Array.isArray(row.rgb)&&row.rgb.length===3&&row.rgb.every(i=>int(i,0,255))&&
    (!hasUV||Array.isArray(row.uv)&&row.uv.length===2&&row.uv.every(i=>Number.isFinite(i)&&i>=.02&&i<=.98)),
    'use distinct marker IDs and explicit RGB8 reference codes (with UV for withheld controls)');
  return row;
}
function parse(input){
  const v=record(input,['format','name','planeM','markers','detector','outputRate','outgoing','incoming','gates'],'spec');
  need(v.format===schema,'unsupported spec format');
  const m=record(v.markers,['corners','checks','pivot','tip','extentM'],'markers'),D=record(v.detector??{},
    ['tolerance8','minPixels','maxPixels','maxDiameter','minFill'],'detector');
  need(Array.isArray(m.corners)&&m.corners.length===4&&Array.isArray(m.checks)&&int(m.checks.length,2,4),'need four ordered corners and 2–4 withheld controls');
  const corners=m.corners.map(x=>markerSpec(x,false)),checks=m.checks.map(x=>markerSpec(x,true)),
    pivot=markerSpec(m.pivot,false),tip=markerSpec(m.tip,false),markers=[...corners,...checks,pivot,tip];
  need(new Set(markers.map(x=>x.id.toLowerCase())).size===markers.length,'duplicate marker ID');
  const {tolerance8=16,minPixels=5,maxPixels=160,maxDiameter=20,minFill=.38}=D;
  need(int(tolerance8,0,35)&&int(minPixels,3,200)&&int(maxPixels,minPixels,400)&&int(maxDiameter,2,28)&&
    Number.isFinite(minFill)&&minFill>=.25&&minFill<=1,'invalid marker detector bounds');
  for(const [i,x] of markers.entries())need(markers.every((y,j)=>j===i||x.rgb.some((v,k)=>Math.abs(v-y.rgb[k])>2*tolerance8)),
    'marker color tolerances overlap');
  return {v,corners,checks,pivot,tip,m,markers,detector:{tolerance8,minPixels,maxPixels,maxDiameter,minFill}};
}

function components(pixels,markers,frame,w,h,detector){
  const lists=markers.map(()=>[]),J=new Int8Array(w*h).fill(-1),{tolerance8,minPixels,maxPixels,maxDiameter,minFill}=detector;
  for(let i=0;i<J.length;i++){
    const L=i*3;
    for(const [j,z] of markers.entries()){
      if(Math.abs(pixels[L]-z.rgb[0])>tolerance8||Math.abs(pixels[L+1]-z.rgb[1])>tolerance8||
        Math.abs(pixels[L+2]-z.rgb[2])>tolerance8)continue;
      J[i]=j;
      if(lists[j].length<=maxPixels)lists[j].push(i);
      break;
    }
  }
  const points={},diagnostic={};
  for(const [j,list] of lists.entries()){
    const k=markers[j].id,n=list.length;
    const fail=reason=>{points[k]=null;diagnostic[k]={reason,count:n>maxPixels?null:n};};
    if(n<minPixels||n>maxPixels){fail('wrong-pixel-count');continue;}
    const queue=[list[0]];J[list[0]]=-2;
    let x0=w,x1=-1,y0=h,y1=-1,sx=0,sy=0;
    for(let i=0;i<queue.length;i++){
      const v=queue[i],x=v%w,y=Math.floor(v/w);
      sx+=x+.5;sy+=y+.5;
      x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
      const add=v=>{if(J[v]===j){J[v]=-2;queue.push(v);}};
      if(x>0)add(v-1);if(x+1<w)add(v+1);if(y>0)add(v-w);if(y+1<h)add(v+w);
    }
    if(queue.length!==n){fail('multiple-or-fragmented-markers');continue;}
    const dx=x1-x0+1,dy=y1-y0+1;
    if(x0<1||y0<1||x1+1>=w||y1+1>=h||Math.max(dx,dy)>maxDiameter||n<dx*dy*minFill){
      fail('clipped-or-noncompact-marker');continue;
    }
    points[k]=[sx/n,sy/n];diagnostic[k]={count:n,bbox:[x0,y0,x1+1,y1+1]};
  }
  return {frame,points,diagnostic};
}

function hashFile(path) {
  const x=statSync(path);need(x.isFile()&&x.size>0&&x.size<=MAX_FILE,'bounded regular media file required');
  return sha(readFileSync(path));
}
function loadTake(root,r,label,P){
  const spec=record(r,['file','rate','trim','window','anchorFrame'],label);
  need(pathName(spec.file)&&Array.isArray(spec.rate)&&spec.rate.length===2&&spec.rate.every(v=>int(v,1,100000))&&
    spec.rate[0]/spec.rate[1]>=10&&spec.rate[0]/spec.rate[1]<=120,label+' requires local movie and positive rational rate');
  const path=realpathSync(resolve(root,spec.file));
  need(inside(root,path),label+' source may not resolve outside the spec directory');
  const mediaHash=hashFile(path),[n,d]=spec.rate,v=probeVideo(path,n/d,null,true,MAX),{width:w,height:h}=v;
  need(w>=32&&h>=32&&w<=480&&h<=480&&w*h<=76800,label+' analysis viewport exceeds bounds; provide the supplied rehearsal crop as a separate media source');
  need(BigInt(v.frameRate[0])*BigInt(d)===BigInt(v.frameRate[1])*BigInt(n),label+' declared rational rate does not match the probed file exactly');
  need(v.firstTimestamp==='0',label+' requires unambiguous zero-based presentation origin for a linked editorial trim');
  const bytes=v.frames*w*h*3;
  const r0=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin','-threads','1',...srcOpts,'-noautorotate',
    '-i',path,'-map','0:v:0','-an','-sn','-dn','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads','1','-f','rawvideo','pipe:1'],{timeout:40000,maxBuffer:bytes+8192,windowsHide:true});
  need(!r0.error&&r0.status===0&&r0.stdout.length===bytes,
    label+' raw count, clock or decoder mismatch: '+String(r0.error??r0.stderr??'').trim().slice(0,320));
  need(hashFile(path)===mediaHash,label+' source changed while measuring');
  const stride=w*h*3,buffer=r0.stdout,at=i=>buffer.subarray(i*stride,(i+1)*stride),
    track=Array.from({length:v.frames},(_,i)=>components(at(i),P.markers,i,w,h,P.detector));
  const take={size:[w,h],rate:spec.rate,trim:spec.trim,window:spec.window,anchorFrame:spec.anchorFrame,
    frames:track.map(({frame,points})=>({frame,points}))};
  const description={file:spec.file,mediaHash,rate:v.frameRate,timeBase:v.timeBase,firstTimestamp:v.firstTimestamp,
    frames:v.frames,width:w,height:h,codec:v.codec,pixelFormat:v.pixelFormat,primitive:'fixed exact RGB24 decode, no resample/rotate'};
  return {take,description,track,at,path};
}
function field(name,payload){
  const b=Buffer.alloc(12+payload.length);
  b.writeUInt32BE(payload.length);b.write(name,4,'ascii');payload.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
}
function pngPair(A,B,x,y,title){
  const pad=4,w=A.description.width+B.description.width+3*pad,h=Math.max(A.description.height,B.description.height)+2*pad,
    stride=w*3+1,raw=Buffer.alloc(stride*h),corners=[[pad,pad],[A.description.width+2*pad,pad]];
  for(let y=0;y<h;y++)raw.fill(28,y*stride+1,(y+1)*stride);
  const a=[A,B],idx=[x,y],head=Buffer.alloc(13);
  for(const [i,v] of a.entries()){
    const [x0,y0]=corners[i],W=v.description.width,H=v.description.height,b=v.at(idx[i]);
    for(let y=0;y<H;y++)b.copy(raw,(y0+y)*stride+1+3*x0,y*W*3,(y+1)*W*3);
  }
  head.writeUInt32BE(w);head.writeUInt32BE(h,4);head[8]=8;head[9]=2;
  const image=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),field('IHDR',head),
    field('tEXt',Buffer.from('Comment\x00DECODED AUTHORED MARKER PLATES; '+title)),
    field('IDAT',deflateSync(raw)),field('IEND',Buffer.alloc(0))]);
  return {image,witness:{size:[w,h],tiles:corners,sourceIndices:idx,rawFrameSha256:[sha(A.at(x)),sha(B.at(y))],sha256:sha(image)}};
}
const json=x=>JSON.stringify(x,null,2)+'\n';
function publish(root,outputs){
  const expected=Object.keys(outputs).map(f=>resolve(root,f));
  need(expected.every(p=>inside(root,p)&&!existsSync(p)),'refusing to overwrite an existing report or artifact');
  const files=[];
  try {
    for(const [i,data] of Object.values(outputs).entries()){
      writeFileSync(expected[i],data,{flag:'wx'});
      files.push(expected[i]);
    }
  } catch(e) {for(const f of files.reverse())unlinkSync(f);throw e;}
}
export function runPlateMatch(specFile,prefix){
  need(/^[A-Za-z0-9][A-Za-z0-9_-]{0,43}$/.test(prefix),'use a simple new output-base name in the spec directory');
  const spec=realpathSync(specFile),root=dirname(spec),f=statSync(spec);
  need(f.isFile()&&f.size>0&&f.size<=256*1024,'bounded local JSON spec required');
  const P=parse(JSON.parse(readFileSync(spec,'utf8')));
  const a=loadTake(root,P.v.outgoing,'outgoing',P),b=loadTake(root,P.v.incoming,'incoming',P);
  need(a.path!==b.path&&a.description.mediaHash!==b.description.mediaHash,'two independently supplied source clips are required; byte-identical copies are not independent');
  const measured={name:P.v.name,planeM:P.v.planeM,outputRate:P.v.outputRate,
    corners:P.corners.map(x=>x.id),checks:Object.fromEntries(P.checks.map(x=>[x.id,x.uv])),
    moving:{pivot:P.pivot.id,tip:P.tip.id,extentM:P.m.extentM},outgoing:a.take,incoming:b.take,
    ...(P.v.gates?{gates:P.v.gates}:{})};
  const M=plateMatchPlan(measured);
  const output={...M,source:'decoded-local-rehearsal-plates',mediaVerified:{sourceClockAndBytes:true,editorPlayback:null,
    flags:'No media copied/approved, no semantic identity or physical 3D, no decoded edits, no synchronization over the whole scene.'},
    sourceFiles:{outgoing:a.description,incoming:b.description},detector:P.detector,
    measurementNotes:[a,b].map(k=>({file:k.description.file,issues:k.track.flatMap(f=>Object.entries(f.diagnostic)
      .filter(([,d])=>d.reason).map(([id,e])=>({frame:f.frame,id,reason:e.reason}))).slice(0,40)})),
    evidence:null};
  const files={};
  if(M.state==='matched'){
    const s=M.selected,d=pngPair(a,b,s.outgoingDisplay,s.incomingDisplay,'displayed cut reference: outgoing last source sample versus incoming first'),
      q=pngPair(a,b,s.outgoingBoundary,s.incomingBoundary,'phase control: outgoing exclusive boundary versus incoming first');
    const turnover={format:'auteur.editorial-turnover/1',name:M.name,edit:M.edit,media:{outgoing:{file:a.description.file,frames:a.description.frames},
      incoming:{file:b.description.file,frames:b.description.frames}}};
    const E=exportEditorialOtio(turnover);
    need(E.otio&&E.report.manifest.every(k=>k.mode==='native')&&E.report.manifest[1].atFrame===s.outputCutFrame,
      'linked native trims did not round-trip through real OTIO turnover');
    // Bind actual bytes without poisoning the existing portable native clock.
    const sourceHashes=[a.description.mediaHash,b.description.mediaHash],decodedFrameHashes={
      displayed:d.witness.rawFrameSha256,boundary:q.witness.rawFrameSha256},sourceEvidenceKey=sha(JSON.stringify({
      scope:'auteur.action-plate-native-evidence/1',matchKey:M.matchKey,sourceHashes,decodedFrameHashes,edit:M.edit
    }));
    output.sourceEvidenceKey=sourceEvidenceKey;
    E.otio.metadata.auteur.plateMatch={matchKey:M.matchKey,sourceEvidenceKey,sourceHashes,decodedFrameHashes,
      sourceClocks:[a.description,b.description].map(x=>({rate:x.rate,timeBase:x.timeBase,firstTimestamp:x.firstTimestamp})),
      outputRate:M.outputRate,selectedFrames:[s.outgoingBoundary,s.incomingBoundary],model:'decoded markers on supplied rehearsal plane',mediaApproval:null};
    const witness=(pair,file)=>({...pair.witness,file});
    output.evidence={displayed:witness(d,prefix+'-display.png'),boundary:witness(q,prefix+'-boundary.png'),
      otio:prefix+'.otio',turnover:prefix+'-turnover.json',nativeOnly:true,editorReadback:null};
    output.sourceMatches=M.selected;
    files[prefix+'-display.png']=d.image;files[prefix+'-boundary.png']=q.image;
    files[prefix+'.otio']=json(E.otio);files[prefix+'-turnover.json']=json(turnover);
  }
  files[prefix+'-report.json']=json(output);
  files[prefix+'-measured-points.json']=json(measured);
  need(hashFile(a.path)===a.description.mediaHash&&hashFile(b.path)===b.description.mediaHash,
    'source changed before the editable draft was saved');
  publish(root,files);
  return {state:M.state,reason:M.reason??null,matchKey:M.matchKey??null,report:prefix+'-report.json',otio:output.evidence?.otio??null,
    cut:M.selected?[M.selected.outgoingBoundary,M.selected.incomingBoundary]:null};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const x=process.argv.slice(2);
    need(x.length===4&&x[0]==='--spec'&&x[2]==='--name','usage: node tools/match-action-plates.mjs --spec plates.json --name cut-preview');
    const r=runPlateMatch(x[1],x[3]);process.stdout.write(json(r));
    if(r.state!=='matched')process.exitCode=2;
  }catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
