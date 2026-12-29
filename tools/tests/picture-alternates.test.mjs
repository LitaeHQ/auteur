import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { api } from '../../mcp/lang/modules/picture_alternates.mjs';
import { movColor } from '../post/review-press.mjs';

const ready=['ffmpeg','ffprobe'].every(c=>spawnSync(c,['-version']).status===0);
const w=120,h=68,F=18,sz=w*h*3,rate='24000/1001';
const headers=['-hide_banner','-v','error','-nostdin'];
const sha=b=>createHash('sha256').update(b).digest('hex');
const rect=[7,8,31,16],pins=[2,8,15],ids=['detail','wide','safety'];
function exec(c,args,input,budget=24<<20){
  const r=spawnSync(c,args,{input,encoding:null,maxBuffer:budget,timeout:300000});
  if(r.error)throw r.error;return r;
}
function cmd(c,args,input){
  const r=exec(c,args,input);assert.equal(r.status,0,String(r.stderr.length?r.stderr:r.stdout));return r.stdout;
}
function stamp(f,x,y){
  return [(f*13+x*17+y*3)%256,(f*19+x*7+y*13)%256,(f*23+x*9+y*5)%256];
}
function independentlyApprovedPin(f){
  const a=[];
  for(let y=rect[1];y<rect[3];y++)for(let x=rect[0];x<rect[2];x++)a.push(...stamp(f,x,y));
  return {frame:f,rect,sha256RGB:sha(Buffer.from(a))};
}
function picture(k,variant){
  const b=Buffer.alloc(F*sz);
  for(let f=0;f<F;f++)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const p=f*sz+3*(y*w+x),
      roi=x>=rect[0]&&x<rect[2]&&y>=rect[1]&&y<rect[3],
      proofFrame=variant==='late-slip'&&f>=7?f-1:variant==='static-clock'&&f===1?2:f;
    if(roi){
      const a=stamp(proofFrame,x,y);
      b[p]=a[0];b[p+1]=a[1];b[p+2]=a[2];
    }else{
      const variation=f<3?0:k; // Ordinary editorial alternates can share the same opening slate.
      b[p]=(81*variation+7*x+3*y+f*7)%256;b[p+1]=(37*variation+12*x+3*y+13*f)%256;b[p+2]=(54*variation+4*x+11*y+f*9)%256;
    }
  }
  return b;
}
function movie(dir,name,raw){
  const p=join(dir,name);
  cmd('ffmpeg',[...headers,'-f','rawvideo','-pix_fmt','rgb24','-s',w+'x'+h,'-r',rate,'-i','pipe:0',
    '-map','0:v:0','-an','-c:v','png','-pix_fmt','rgb24','-threads:v','1','-video_track_timescale','24000','-movie_timescale','24000',
    '-color_range','pc','-color_primaries','bt709','-colorspace','rgb','-color_trc','iec61966-2-1','-movflags','+write_colr','-f','mov',p],raw);
  movColor(p,'srgb');
  return {file:name,sha256:sha(readFileSync(p))};
}
function fixture(dir,variant){
  const movies=ids.map((n,k)=>picture(k,k===2?variant:null));
  const spec={format:'auteur.picture-alternates/1',title:'Night arrival versions',clock:{rate,frames:F},raster:[w,h],transfer:'srgb',defaultId:'wide',
    tracks:ids.map((id,k)=>({id,...movie(dir,id+'.mov',movies[k])})),pins:pins.map(independentlyApprovedPin)};
  return {spec,movies};
}
function invoke(dir,s,flags){
  const spec=join(dir,'spec.json');writeFileSync(spec,JSON.stringify(s));
  return exec(process.execPath,['tools/post/picture-alternates.mjs','--spec',spec,...flags]);
}
function readRGB(p,track,one=false){
  return cmd('ffmpeg',[...headers,'-i',p,...(track===null?[]:['-map','0:v:'+track]),
    ...(one?['-frames:v','1']:['-fps_mode','passthrough']),'-an','-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);
}
// Read the standard fixed fields with an independently traversed QuickTime header.
function nativeTrackFlags(b){
  function boxes(a,z){
    const l=[];while(a<z){const n=b.readUInt32BE(a);assert.ok(n>=8&&a+n<=z);
      l.push({p:a+8,z:a+n,tag:b.toString('ascii',a+4,a+8)});a+=n;}
    return l;
  }
  const m=boxes(0,b.length).find(x=>x.tag==='moov');
  return boxes(m.p,m.z).filter(x=>x.tag==='trak').map(t=>{
    const a=boxes(t.p,t.z).find(x=>x.tag==='tkhd');
    return {p:a.p,groupAt:a.p+(b[a.p]===1?46:34),bits:b.readUIntBE(a.p+1,3)};
  });
}
function rejected(dir,s,flags,reason){
  const q=invoke(dir,s,flags);
  assert.equal(q.status,2,String(q.stderr.length?q.stderr:q.stdout));
  const r=JSON.parse(q.stdout);assert.equal(r.reason,reason);assert.equal(r.output,null);return r;
}

test('actual three-picture QuickTime master preserves every exact frame, independent visual pins and a default that is not first',
  {skip:!ready},t=>{
    const dir=mkdtempSync(join(tmpdir(),'picture-alternates-ready-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const {spec,movies}=fixture(dir),out=join(dir,'master'),q=invoke(dir,spec,['--out',out]);
    assert.equal(q.status,0,String(q.stderr.length?q.stderr:q.stdout));
    const p=join(out,'picture-alternates.mov'),f=readFileSync(p),
      r=JSON.parse(readFileSync(join(out,'alternate-proof.json'),'utf8'));
    assert.equal(r.output.sha256,sha(f));assert.equal(r.output.bytes,f.length);
    assert.deepEqual(r.alternateGroupTracks.map(x=>[x.id,x.group,x.enabled,x.durationTicks]),ids.map((x,i)=>[x,1,i===1,18018]));
    const header=nativeTrackFlags(f);
    assert.deepEqual(header.map(x=>[f.readUInt16BE(x.groupAt),x.bits]),[[1,2],[1,3],[1,2]]);
    for(let i=0;i<ids.length;i++){
      const actual=readRGB(p,i);
      assert.equal(actual.length,F*sz);assert.equal(sha(actual),sha(movies[i]));
      assert.deepEqual(r.alternateGroupTracks[i].pins.map(a=>[a.frame,a.matchedSHA256]),spec.pins.map(x=>[x.frame,x.sha256RGB]));
    }
    assert.equal(sha(movies[0].subarray(0,3*sz)),sha(movies[1].subarray(0,3*sz)),'variants have the same opening slate');
    assert.equal(sha(readRGB(p,null)),sha(movies[1]),'automatic external selection is physically proved over the whole variant, not the shared opener');
    assert.equal(r.destinationPlayerSupportVerified,null);assert.equal(r.captureSyncVerified,null);assert.equal(r.gameVerified,null);
    const seen=invoke(dir,spec,['--verify',p]);
    assert.equal(seen.status,0,String(seen.stderr.length?seen.stderr:seen.stdout));
    assert.equal(JSON.parse(seen.stdout).output.sha256,r.output.sha256);
    const out2=join(dir,'one'),selected=invoke(dir,spec,['--from',p,'--extract','detail','--out',out2]);
    assert.equal(selected.status,0,String(selected.stderr.length?selected.stderr:selected.stdout));
    const f2=join(out2,'selected-picture.mov'),data=readFileSync(f2);
    assert.equal(sha(readRGB(f2,null)),sha(movies[0]));
    assert.deepEqual(nativeTrackFlags(data).map(a=>[data.readUInt16BE(a.groupAt),a.bits]),[[0,3]]);
    assert.equal(invoke(dir,spec,['--out',out]).status,1,'confirmed output cannot be overwritten');
  });

test('same-clock late slip, local frozen anchor and a wrong exclusive-group header refuse while files are independently playable',
  {skip:!ready},t=>{
    const dir=mkdtempSync(join(tmpdir(),'picture-alternates-refuse-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const {spec,movies}=fixture(dir,'late-slip'),out=join(dir,'refuse');
    const slip=rejected(dir,spec,['--out',out],'shared-visual-timing-pin-does-not-match-native-frame');
    assert.equal(slip.details.role,'safety');assert.equal(slip.details.frame,8);assert.ok(!existsSync(out));
    spec.tracks[2]={id:'safety',...movie(dir,'repeated-clock-mark.mov',picture(2,'static-clock'))};
    const ambiguous=rejected(dir,spec,['--out',out],'shared-visual-timing-pin-is-not-distinct-from-neighbor');
    assert.equal(ambiguous.details.unsafeNeighbor,1);
    spec.tracks[2]={id:'safety',...movie(dir,'checked.mov',picture(2))};
    const g=invoke(dir,spec,['--out',out]);
    assert.equal(g.status,0,String(g.stderr.length?g.stderr:g.stdout));
    const prev=readFileSync(join(out,'picture-alternates.mov')),tks=nativeTrackFlags(prev),
      other=join(dir,'visually-unchanged-split-group.mov');
    prev.writeUInt16BE(2,tks[2].groupAt);writeFileSync(other,prev);
    assert.equal(sha(readRGB(other,0)),sha(movies[0]));assert.equal(sha(readRGB(other,null)),sha(movies[1]));
    rejected(dir,spec,['--verify',other],'enabled-default-flag-or-quicktime-alternate-group-is-not-the-approved-policy');
    prev.writeUInt16BE(1,tks[2].groupAt);
    prev.writeInt16BE(1,tks[2].groupAt-2); // different MOV presentation layer, no decoded pixel/packet change
    writeFileSync(other,prev);
    assert.equal(sha(readRGB(other,2)),sha(picture(2)));
    rejected(dir,spec,['--verify',other],'alternate-track-has-unapproved-presentation-transform');
  });

test('public disconnected plan names the authorized default and pins, with no media I/O or gameplay claims',t=>{
  const dir=mkdtempSync(join(tmpdir(),'picture-alternates-mcp-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const bridge="import {call,close} from './tools/mcp-call.mjs';const r=await call('run',{code:process.argv[1]});console.log(JSON.stringify(r));close();";
  const code=api[0].example.replace('return pictureAlternates.plan','const a=pictureAlternates.plan')+
    'return [a.state,a.defaultId,a.trackOrder,a.pinFrames,a.filesRead,a.verified,a.gameVerified];';
  const pipe='picture-alt-'+process.pid;
  const r=spawnSync(process.execPath,['--input-type=module','-e',bridge,code],
    {env:{...process.env,AUTEUR_PIPE:process.platform==='win32'?'\\\\.\\pipe\\'+pipe:join(dir,pipe),
      AUTEUR_DATA:join(dir,'missing'),AUTEUR_BENCH:'1'},encoding:'utf8',timeout:300000});
  assert.equal(r.status,0,r.stderr||r.stdout);
  const a=JSON.parse(r.stdout);assert.equal(!!a.isError,false,JSON.stringify(a));assert.equal(a._meta.requests,0);
  assert.match(a.content[0].text,/=> \["planned","wide",\["detail","wide"\],\[2,12,22\],false,null,null\]/);
});
