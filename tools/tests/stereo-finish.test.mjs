import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { sha } from '../post/read-review-bag.mjs';

const cli=fileURLToPath(new URL('../post/stereo-finish.mjs',import.meta.url));
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const W=160,H=96,N=16,rate='24000/1001';
const chart=[
  ['alpha',[255,36,33],25,20,3],
  ['bravo',[32,252,31],125,20,3],
  ['charlie',[30,30,253],25,74,3],
  ['delta',[254,252,31],125,74,3],
  ['near',[249,30,247],60,38,8],
  ['far',[22,250,242],95,60,-6],
];
function pos(row,i,eye,drift=false){
  const [id,rgb,x,y,d]=row,lx=x+(id==='near'?Math.floor(i/2):id==='far'?-Math.floor(i/3):0);
  if(eye==='left')return [lx,y];
  const rx=lx-d;
  return [rx,y+3+Math.round(.018*(rx-(W-1)/2))+(drift&&i===N-1?3:0)];
}
function exec(bin,args,opts={}){
  const r=spawnSync(bin,args,{timeout:300000,maxBuffer:14<<20,...opts});
  assert.equal(r.status,0,String(r.error??r.stderr));return r.stdout;
}
function ready(t){
  if(['ffmpeg','ffprobe'].some(c=>spawnSync(c,['-version'],{timeout:300000}).status!==0)){t.skip('FFmpeg unavailable');return false;}
  return true;
}
function picture(i,eye,opts={}){
  const b=Buffer.alloc(W*H*3);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const at=3*(y*W+x),v=62+(x*7+y*13+i*11+(eye==='left'?0:5))%34;
    b[at]=v;b[at+1]=v+6;b[at+2]=v+2;
  }
  for(const row of chart){
    const c=row[1],[cx,cy]=pos(row,i,eye,opts.drift);
    function paint(px,py){
      for(let y=py-3;y<=py+3;y++)for(let x=px-3;x<=px+3;x++){
        const at=3*(y*W+x);b[at]=c[0];b[at+1]=c[1];b[at+2]=c[2];
      }
    }
    paint(cx,cy);
    if(opts.duplicate&&row[0]==='near'&&i===8)paint(cx+9,cy+3);
  }
  return b;
}
function source(dir,name,eye,opts={}){
  const path=join(dir,name);
  exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','rawvideo','-pixel_format','rgb24','-video_size',W+'x'+H,'-framerate',rate,
    '-i','pipe:0','-c:v','png','-threads:v','1','-pix_fmt','rgb24','-video_track_timescale','24000','-f','mov',path],
    {input:Buffer.concat(Array.from({length:N},(_,i)=>picture(i,eye,opts)))});
  return {file:name,sha256:sha(readFileSync(path))};
}
function marker(row,i){
  const [id,rgb]=row,a=pos(row,i,'left'),b=pos(row,i,'right');
  // Same generous physical search area can still find either eye if their
  // files were reversed; signed depth evidence must detect the reversal.
  const box=[Math.min(a[0],b[0])-12,Math.min(a[1],b[1])-9,Math.abs(a[0]-b[0])+25,Math.abs(a[1]-b[1])+19];
  return {id,rgb,left:box,right:box,tolerance:36};
}
function fixture(dir){
  return {format:'auteur.stereo-finish/1',title:'Night stereo pairs',rate,frames:N,raster:[W,H],
    transfer:'srgb',crop:[10,9,140,78],convergence:[{frame:0,px:0},{frame:N-1,px:2}],maxVerticalPx:1.1,
    eyes:{left:source(dir,'left.mov','left'),right:source(dir,'right.mov','right')},
    fit:chart.slice(0,4).map(row=>({frame:0,...marker(row,0)})),
    check:[0,8,N-1].map(frame=>({frame,marks:chart.slice(4).map(row=>({...marker(row,frame),
      disparity:row[0]==='near'?[5.5,8.5]:[-8.5,-5.5]}))}))};
}
function run(dir,spec,out){
  const p=join(dir,'pair.json');writeFileSync(p,json(spec));
  return spawnSync(process.execPath,[cli,'--spec',p,'--out',join(dir,out)],
    {encoding:'utf8',timeout:300000,maxBuffer:4<<20});
}
function raw(file){
  return exec('ffmpeg',['-hide_banner','-v','error','-nostdin','-i',file,'-map','0:v:0','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);
}
// Independent direct color sampling of a delivered eye, rather than relying
// on the planner's correction method or decoder receipt.
function colorCentroid(frame,width,height,eye,rgb){
  let x=0,y=0,n=0;const side=width/2;
  for(let j=0;j<height;j++)for(let i=0;i<side;i++){
    const at=3*(j*width+i+eye*side);
    if(Math.max(...rgb.map((v,k)=>Math.abs(v-frame[at+k])))<5){x+=i;y+=j;n++;}
  }
  assert.ok(n>12,'missing actual decoded marked center');
  return [x/n,y/n];
}
test('real stereo output is lossless at the exact clock with independently re-decoded held-out depth order and alignment',
  {timeout:300000},t=>{
  if(!ready(t))return;
  const dir=mkdtempSync(join(tmpdir(),'auteur-stereo-finish-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const spec=fixture(dir),r=run(dir,spec,'finished');
  assert.equal(r.status,0,r.stdout+r.stderr);
  const a=JSON.parse(r.stdout),p=join(dir,'finished','stereo-sbs.mov');
  assert.equal(a.state,'verified-stereo-preview');assert.equal(a.gameVerified,null);assert.equal(a.sourceSyncVerified,null);
  assert.equal(a.displayComfortVerified,null);assert.deepEqual(a.outputOrder,['left','right']);
  assert.deepEqual(a.size.sbs,[280,78]);assert.equal(a.independentlyChecked.losslessRGBFrames,N);
  assert.equal(a.independentlyChecked.reopenedHeldOut.length,6);
  assert.ok(a.independentlyChecked.reopenedHeldOut.every(g=>Math.abs(g.verticalPx)<=1.1));
  assert.equal(a.artifact.sha256,sha(readFileSync(p)));
  const meta=JSON.parse(exec('ffprobe',['-v','error','-show_entries','stream=codec_name,pix_fmt,color_transfer,color_primaries,avg_frame_rate,nb_frames,duration_ts','-of','json',p]));
  assert.deepEqual(meta.streams,[{codec_name:'png',pix_fmt:'rgb24',color_transfer:'iec61966-2-1',color_primaries:'bt709',
    avg_frame_rate:rate,duration_ts:16016,nb_frames:'16'}]);
  const width=280,height=78,bytes=3*width*height,decoded=raw(p);
  assert.equal(decoded.length,N*bytes);
  const list=Array.from({length:N},(_,i)=>sha(decoded.subarray(i*bytes,(i+1)*bytes)));
  assert.equal(sha(Buffer.from(list.join('\n')+'\n')),a.independentlyChecked.frameListSha256);
  const original=picture(0,'left'),at=3*(9*W+10);
  assert.deepEqual([...decoded.subarray(0,3)],[...original.subarray(at,at+3)]);
  const disparities=[];
  for(const i of [0,8,N-1]){
    const f=decoded.subarray(i*bytes,(i+1)*bytes),next=[];
    for(const row of chart.slice(4)){
      const L=colorCentroid(f,width,height,0,row[1]),R=colorCentroid(f,width,height,1,row[1]);
      assert.ok(Math.abs(L[1]-R[1])<1.1,'actual held-out marker not vertically aligned');
      next.push(L[0]-R[0]);
    }
    assert.ok(next[0]>5.5&&next[1]<-5.5,'left/right disparity order inverted');
    disparities.push(next);
  }
  assert.ok(Math.abs((disparities[0][0]-disparities[2][0])-2)<.5,'convergence ramp failed to move near disparity by 2 px');
  const dup=run(dir,spec,'finished');assert.equal(dup.status,1);assert.match(dup.stderr,/new local stereo directory/);
});
test('reversed eyes, late vertical drift, ambiguous marker and unsupported crop never emit an SBS movie',
  {timeout:300000},t=>{
  if(!ready(t))return;
  const dir=mkdtempSync(join(tmpdir(),'auteur-stereo-refuse-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const spec=fixture(dir);
  function no(s,reason,code=2){
    const r=run(dir,s,'blocked');assert.equal(r.status,code,r.stdout+r.stderr);
    if(code===2)assert.equal(JSON.parse(r.stdout).reason,reason,r.stdout);
    else assert.match(r.stderr,reason);
    assert.ok(!existsSync(join(dir,'blocked')));
  }
  const reversed=structuredClone(spec);[reversed.eyes.left,reversed.eyes.right]=[reversed.eyes.right,reversed.eyes.left];
  no(reversed,'input-held-out-signed-disparity-rejected');
  const drift=structuredClone(spec);drift.eyes.right=source(dir,'drift.mov','right',{drift:true});
  no(drift,'input-held-out-vertical-disagreement');
  const duplicate=structuredClone(spec);duplicate.eyes.right=source(dir,'duplicate.mov','right',{duplicate:true});
  no(duplicate,'ambiguous-actual-marker');
  const crop=structuredClone(spec);crop.crop=[0,0,W,H];
  no(crop,'crop-would-invent-unsupported-source-pixels');
  const stale=structuredClone(spec);stale.eyes.right.sha256='f'.repeat(64);
  no(stale,/declared file digest/,1);
});
test('real disconnected MCP plans explicit stereo checks with no media reads and no game calls',{timeout:300000},async t=>{
  const id='auteur-stereo-finish-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'stereoFinish.plan'});assert.match(h.content[0].text,/bounded vertical rectification/);
  const {api}=await import('../../mcp/lang/modules/stereo_finish.mjs');
  const code=api[0].example.replace('return stereoFinish.plan','const z=stereoFinish.plan')+
    'return [z.state,z.outputOrder,z.checkFrames,z.filesRead,z.gameVerified];';
  const r=await client.call('run',{code});
  assert.equal(!!r.isError,false,r.content[0].text);assert.equal(r._meta.requests,0);
  assert.match(r.content[0].text,/=> \["planned",\["left","right"\],\[0,12,23\],false,null\]/);
});
