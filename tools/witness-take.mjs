#!/usr/bin/env node
// Review an independently supplied original movie. No platform, capture or game calls.
import {createHash} from 'node:crypto';
import {createReadStream,lstatSync,readFileSync,realpathSync,linkSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {basename,dirname,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn,spawnSync} from 'node:child_process';
import {install,limits,witnessDigest} from '../mcp/lang/modules/take_witness.mjs';
const need=(v,why)=>{if(!v)throw new Error('witness take: '+why);};
const integer=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b;
const hex=b=>createHash('sha256').update(b).digest('hex');
const round=n=>+n.toFixed(5);
const rgbDelta=(p,q,i,j)=>Math.max(Math.abs(p[i]-q[j]),Math.abs(p[i+1]-q[j+1]),Math.abs(p[i+2]-q[j+2]));
const luma=(p,i)=>(77*p[i]+150*p[i+1]+29*p[i+2])>>8;
const bufferSize=256*1024*1024;
const tools=install({GtaError:Error});
function probe(file,dims){
  const q=spawnSync('ffprobe',['-v','error','-protocol_whitelist','file','-f','mov',
    '-enable_drefs','0','-use_absolute_path','0','-select_streams','v:0','-show_streams','-show_frames','-show_entries',
    'stream=time_base,width,height,codec_type:stream_disposition=attached_pic:stream_side_data=rotation:stream_tags=rotate:frame=best_effort_timestamp,width,height',
    '-of','json',file],{encoding:'utf8',timeout:45000,maxBuffer:2<<20,windowsHide:true});
  need(!q.error&&q.status===0,'offline source timestamp probe failed: '+String(q.error??q.stderr??'').trim().slice(0,240));
  const j=JSON.parse(q.stdout),[w,h]=dims,s=j.streams?.[0],frames=j.frames;
  need(j.streams?.length===1&&s.codec_type==='video'&&s.width===w&&s.height===h&&s.disposition?.attached_pic===0&&
    !s.side_data_list?.some(r=>r.rotation!==0)&&(!s.tags?.rotate||+s.tags.rotate===0),'declared native raster differs or source uses attached artwork/rotation');
  const ticks=String(s.time_base).split('/').map(Number);
  need(ticks.length===2&&ticks.every(x=>integer(x,1,1e9))&&Array.isArray(frames)&&integer(frames.length,2,1800),'need bounded native video frame timestamps');
  const pts=frames.map(x=>{const p=x.best_effort_timestamp;return typeof p==='number'||typeof p==='string'&&/^-?\d+$/.test(p)?+p:NaN;});
  need(pts.every((p,i)=>Number.isSafeInteger(p)&&frames[i].width===w&&frames[i].height===h&&(!i||p>pts[i-1])),
    'native presentation stamps must increase and the raster must not change');
  const elapsed=(pts.at(-1)-pts[0])*ticks[0]/ticks[1];
  need(elapsed>0&&elapsed<=75,'source span must be positive and no longer than 75 seconds');
  return {pts,timeBase:{num:ticks[0],den:ticks[1]},frameCount:pts.length};
}
function pixels(rect,width,fn){
  for(let y=rect[1];y<rect[3];y++)for(let x=rect[0];x<rect[2];x++)fn((y*width+x)*3,x,y);
}
function regionReference(b,c,w){
  const a=Buffer.alloc((c.rect[2]-c.rect[0])*(c.rect[3]-c.rect[1])*3),h=new Uint32Array(256);let at=0;
  pixels(c.rect,w,i=>{a[at++]=b[i];a[at++]=b[i+1];a[at++]=b[i+2];h[luma(b,i)]++;});
  const q=t=>{let n=0;for(let i=0;i<256;i++){n+=h[i];if(n>=Math.ceil(a.length*t/3))return i;}return 255;};
  return {a,texture:q(.90)-q(.10)};
}
function compareReference(b,c,w,r){
  let at=0,total=0,changed=0,sum=0;
  pixels(c.rect,w,i=>{const delta=rgbDelta(b,r.a,i,at);sum+=delta;changed+=delta>=c.pixelDelta?1:0;at+=3;total++;});
  const mean=sum/total,pct=1000*changed/total;
  return {id:c.id,texture:r.texture,meanDelta:round(mean),changedPermille:round(pct),pass:r.texture>=c.minTexture&&mean<=c.maxMeanDelta&&pct<=c.maxChangedPermille};
}
function component(b,w,t){
  const [x0,y0,x1,y1]=t.search,a=x1-x0,z=y1-y0,m=new Uint8Array(a*z),fifo=new Int32Array(a*z);
  let n=0;
  pixels(t.search,w,(i,x,y)=>{if(rgbDelta(b,t.rgb,i,0)<=t.tolerance){m[(y-y0)*a+x-x0]=1;n++;}});
  let lead=null,rivals=0;
  for(let i=0;i<m.length;i++){
    if(m[i]!==1)continue;
    let read=0,write=1,sx=0,sy=0,loX=a,loY=z,hiX=-1,hiY=-1;
    m[i]=2;fifo[0]=i;
    const add=j=>{if(m[j]===1){m[j]=2;fifo[write++]=j;}};
    while(read<write){
      const p=fifo[read++],x=p%a,y=Math.floor(p/a);
      sx+=x;sy+=y;loX=Math.min(loX,x);loY=Math.min(loY,y);hiX=Math.max(hiX,x);hiY=Math.max(hiY,y);
      if(x>0)add(p-1);if(x+1<a)add(p+1);if(y>0)add(p-a);if(y+1<z)add(p+a);
    }
    if(lead&&write<=lead.pixels){rivals=Math.max(rivals,write);continue;}
    if(lead)rivals=Math.max(rivals,lead.pixels);
    lead={pixels:write,centroid:[x0+sx/write+.5,y0+sy/write+.5],bounds:[x0+loX,y0+loY,x0+hiX+1,y0+hiY+1],
      touchesSearchEdge:loX===0||loY===0||hiX===a-1||hiY===z-1};
  }
  return {matchingPixels:n,largestRivalPixels:rivals,component:lead};
}
const within=(a,b)=>a[0]>=b[0]&&a[1]>=b[1]&&a[2]<=b[2]&&a[3]<=b[3];
function expected(row,w,s,refRows){
  const seen=row.target,c=seen.component,fail=[];
  if(row.controls.some(x=>!x.pass))fail.push('fixed-reference-changed-or-unusable');
  if(w.target==='absent'){
    if(seen.matchingPixels>=s.minPixels)fail.push('signature-present-or-ambiguous');
  }else if(!c||c.pixels<s.minPixels)fail.push('signature-not-observed');
  else {
    if(c.pixels>s.maxPixels||1000*(seen.matchingPixels-c.pixels)>s.maxRivalPermille*c.pixels)fail.push('signature-ambiguous');
    if(c.touchesSearchEdge||!within(c.bounds,w.inside))fail.push('component-outside-held-region');
    if(w.delta){
      if(!refRows?.length||refRows.some(x=>!x.pass))fail.push('earlier-movement-reference-failed');
      else {
        const ds=refRows.map(x=>c.centroid.map((a,i)=>a-x.target.component.centroid[i]));
        const range=[Math.min(...ds.map(x=>x[0])),Math.max(...ds.map(x=>x[0])),Math.min(...ds.map(x=>x[1])),Math.max(...ds.map(x=>x[1]))];
        row.actualDelta=range.map(round);
        if(range[0]<w.delta[0]||range[1]>w.delta[1]||range[2]<w.delta[2]||range[3]>w.delta[3])fail.push('signed-shift-mismatch');
      }
    }
  }
  row.pass=fail.length===0;row.issues=fail;
}
async function samples(file,s,fn){
  const frames=s.windows.flatMap(k=>Array.from({length:k.to-k.from},(_,i)=>[k.from+i,k]));
  const filter='select='+s.windows.map(k=>'between(n\\,'+k.from+'\\,'+(k.to-1)+')').join('+');
  const ch=spawn('ffmpeg',['-hide_banner','-v','error','-nostdin','-protocol_whitelist','file','-f','mov','-enable_drefs','0','-use_absolute_path','0',
    '-noautorotate','-i',file,'-map','0:v:0','-an','-sn','-dn','-vf',filter,'-fps_mode','passthrough','-pix_fmt','rgb24',
    '-threads:v','1','-f','rawvideo','pipe:1'],{stdio:['ignore','pipe','pipe'],windowsHide:true});
  let errors='',timed=false;
  ch.stderr.on('data',x=>{if(errors.length<2048)errors+=String(x).slice(0,2048-errors.length);});
  const begin=new Promise(resolveDone=>{ch.on('error',error=>resolveDone({error}));ch.on('close',(code,signal)=>resolveDone({code,signal}));});
  const timeout=setTimeout(()=>{timed=true;ch.kill();},60000);
  const b=Buffer.alloc(s.clip.size[0]*s.clip.size[1]*3);let i=0,used=0;
  try{
    for await(const part of ch.stdout){
      let at=0;
      while(at<part.length){
        const n=Math.min(part.length-at,b.length-used);part.copy(b,used,at,at+n);used+=n;at+=n;
        if(used===b.length){need(i<frames.length,'decoder emitted unexpected duplicate frames');fn(b,...frames[i++]);used=0;}
      }
    }
    const result=await begin;
    need(!timed&&!result.error&&result.code===0&&i===frames.length&&!used,'incomplete or failed native RGB decode: '+(errors.trim()||String(result.error??result.signal??result.code)).slice(0,280));
  }finally{clearTimeout(timeout);if(ch.exitCode===null&&ch.signalCode===null)ch.kill();}
}
async function fileDigest(p){
  const s=lstatSync(p);need(s.isFile()&&integer(s.size,64,bufferSize),'original clip is not a bounded regular file');
  const h=createHash('sha256');let n=0;
  for await(const b of createReadStream(p)){n+=b.length;need(n<=bufferSize,'original clip size changed');h.update(b);}
  need(n===s.size,'original clip size changed');return h.digest('hex');
}
export async function witnessTake(input,dir){
  const p=tools.globals.takeWitness.plan(input),s=tools.local(p),root=realpathSync(dir),wanted=join(root,s.clip.file),file=realpathSync(wanted);
  const rel=relative(root,file);
  need(file===wanted&&rel!==''&&rel!=='..'&&!rel.startsWith('..'+sep),'source clip must be explicit, local and not a symlink');
  need(await fileDigest(file)===s.clip.sha256,'source clip differs from the independently supplied SHA-256');
  const clock=probe(file,s.clip.size);
  need(s.windows.at(-1).to<=clock.frameCount,'last required presentation frame is not in this clip');
  const windows=new Map(s.windows.map(w=>[w.id,{id:w.id,from:w.from,to:w.to,target:w.target,rows:[]}])) , width=s.clip.size[0];
  let reference;
  await samples(file,s,(b,i,w)=>{
    reference??=s.controls.map(c=>regionReference(b,c,width));
    const row={frame:i,pts:clock.pts[i],rgbSha256:hex(b),target:component(b,width,s.track),controls:s.controls.map((c,j)=>compareReference(b,c,width,reference[j]))};
    expected(row,w,s.track,windows.get(w.relativeTo)?.rows);
    windows.get(w.id).rows.push(row);
  });
  need(await fileDigest(file)===s.clip.sha256,'source clip changed while it was inspected');
  const rows=[...windows.values()],pass=rows.every(w=>w.rows.every(r=>r.pass));
  for(const w of rows)for(const r of w.rows)if(r.target.component)r.target.component.centroid=r.target.component.centroid.map(round);
  const result={format:'auteur.take-witness-report/1',state:pass?'sampled-witnesses-met':'withheld',inputSha256:p.inputSha256,
    sourceSha256:s.clip.sha256,raster:s.clip.size,timeBase:clock.timeBase,firstPts:clock.pts[0],lastPts:clock.pts.at(-1),sourceFrames:clock.frameCount,
    windows:rows,controlBaselineFrame:s.windows[0].from,checkedFrames:p.sampledFrames,mediaInspected:true,
    actualEntityIdentity:null,worldMovement:null,cleanupVerified:null,opticalFocus:null,liveConfirmed:null,humanReview:null,limits};
  return {...result,sha256:witnessDigest(result)};
}
function cleanWrite(output,data){
  need(/\.json$/i.test(output),'new proof output must be JSON');const parent=dirname(output),tmp=mkdtempSync(join(parent,'.take-witness-'));
  try{const b=join(tmp,'proof.json');writeFileSync(b,data,{flag:'wx'});linkSync(b,output);}finally{rmSync(tmp,{force:true,recursive:true});}
}
function readLocal(path,limit){const s=lstatSync(path);need(s.isFile()&&integer(s.size,1,limit),'local JSON input is not a bounded regular file');return readFileSync(path);}
async function main(args){
  need([2,4].includes(args.length)&&args[0]==='--spec'&&(args.length===2||['--out','--verify'].includes(args[2])),
    'usage: node tools/witness-take.mjs --spec input.json [--out NEW.json | --verify PRIOR.json]');
  const spec=resolve(args[1]),input=JSON.parse(readLocal(spec,64<<10)),p=await witnessTake(input,dirname(spec));
  const bytes=Buffer.from(JSON.stringify(p,null,2)+'\n');
  if(p.state!=='sampled-witnesses-met')process.exitCode=2;
  else if(args[2]==='--out')cleanWrite(resolve(args[3]),bytes);
  else if(args[2]==='--verify')need(readLocal(resolve(args[3]),3<<20).equals(bytes),'prior report does not match local decode/replay');
  process.stdout.write(bytes);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{await main(process.argv.slice(2));}catch(e){process.stderr.write(String(e?.message??e)+'\n');process.exitCode=1;}
}
