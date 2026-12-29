import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { python } from '../python.mjs';
import { createHash,randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/timecode_ingest.mjs';
import { ingestTimecode } from '../post/ingest-timecode.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../post/ingest-timecode.mjs',import.meta.url));
const p=install({GtaError:Error}).globals.timecodeIngest;
const epoch=2589408;
const clock={rate:'30000/1001',dropFrame:true};
const stamp=(code,day=0)=>({code,day});

function brackets(){
  return {format:'auteur.timecode-ingest/1',title:'Night arrival',clock,
    origin:stamp('23:59:59;27'),frames:12,minSharedFrames:5,
    clips:[
      {id:'wide',file:'wide.mov',start:stamp('23:59:59;25'),frames:18},
      {id:'close',file:'close.mov',start:stamp('00:00:00;00',1),frames:12},
    ]};
}
test('exact 29.97 DF labels skip only the permitted positions and cross shared midnight monotonically',()=>{
  const a=[1799,1800,17981,17982,107892,epoch-1,epoch];
  const r=p.label(clock,a);
  assert.deepEqual(r.rows.map(x=>[x.code,x.day]),[
    ['00:00:59;29',0],['00:01:00;02',0],['00:09:59;29',0],['00:10:00;00',0],['01:00:00;00',0],
    ['23:59:59;29',0],['00:00:00;00',1],
  ]);
  assert.equal(r.clock.dayFrames,epoch);
  assert.deepEqual(p.frame(clock,r.rows.map(x=>stamp(x.code,x.day))).rows.map(x=>x.absoluteFrame),a);
  assert.throws(()=>p.frame(clock,[stamp('00:01:00;01')]),/label does not exist/);
  assert.throws(()=>p.frame(clock,[stamp('00:01:00:02')]),/separator/);
  for(let m=0;m<1440;m++){
    const hour=String(Math.floor(m/60)).padStart(2,'0'),minute=String(m%60).padStart(2,'0'),a=hour+':'+minute+':00;'+(m%10?'02':'00');
    const n=p.frame(clock,[stamp(a)]).rows[0].absoluteFrame;
    assert.equal(p.label(clock,[n]).rows[0].code,a);
  }
  const ndf=p.label({rate:'24000/1001',dropFrame:false},[24*86400]);
  assert.equal(ndf.rows[0].day,1);assert.equal(ndf.rows[0].code,'00:00:00:00');
  assert.throws(()=>p.label({rate:'24000/1001',dropFrame:true},[55]),/drop only/);
  assert.throws(()=>p.label({rate:'29.97',dropFrame:true},[55]),/supported/);
});

test('same explicit day epoch produces a native multi-angle layout, with real address intersections and transparent gaps',()=>{
  const x=brackets(),a=p.plan(x);
  assert.equal(a.state,'planned');assert.equal(a.externalSyncVerified,null);
  assert.deepEqual(a.commonSpan,{startFrame:3,endFrame:12,frames:9});
  assert.equal(a.exclusiveEnd.code,'00:00:00;09');assert.equal(a.exclusiveEnd.day,1);
  assert.deepEqual(a.angles.map(r=>[r.firstEditFrame,r.firstSourceFrame,r.frames,r.gapBefore,r.gapAfter]),[[0,2,12,0,0],[3,0,9,3,0]]);
  const r=p.framesAt(a,[0,3,11]).rows;
  assert.deepEqual(r.map(q=>q.angles.map(x=>x.sourceFrame)),[[2,null],[5,0],[13,8]]);
  assert.deepEqual(r.map(q=>[q.code,q.day]),[['23:59:59;27',0],['00:00:00;00',1],['00:00:00;08',1]]);
  a.origin.absoluteFrame=0;x.clips[0].frames=2;
  assert.equal(p.framesAt(a,[0]).rows[0].angles[0].sourceFrame,2);
  assert.throws(()=>p.framesAt({...a},[0]),/original successful/);
  const old=brackets();old.clips[1].start.day=0;
  assert.equal(p.plan(old).reason,'insufficient-common-coded-frame-overlap');
  old.minSharedFrames=0;
  assert.equal(p.framesAt(p.plan(old),[4]).rows[0].angles[1].sourceFrame,null);
});

const mk=(out,code,n,drop=false)=>{
  return spawnSync('ffmpeg',['-hide_banner','-v','error','-y','-f','lavfi','-i','testsrc2=s=64x32:r=30000/1001',
    ...(drop?['-vf','select=not(eq(n\\,4))','-fps_mode','passthrough']:[]),
    '-frames:v',String(n),'-threads','1','-c:v','mpeg4',...(code?['-timecode',code]:['-write_tmcd','0']),out],
    {encoding:'utf8',timeout:300000});
};
const config=()=>{
  const {clips,...q}=brackets();
  return {...q,clips:clips.map(({id,file,start})=>({id,file,day:start.day,expectedCode:start.code}))};
};
const inspect=`
import sys
try:
    import opentimelineio as otio
except ModuleNotFoundError:
    sys.exit(42)
t=otio.adapters.read_from_file(sys.argv[1])
assert t.global_start_time.value==2589405
assert t.tracks[0][0].media_reference.target_url=="wide.mov"
assert t.tracks[1][0].duration().value==3
assert t.tracks[1][1].media_reference.target_url=="close.mov"
assert t.tracks[1][1].source_range.start_time.value==2589408
assert t.tracks[0].duration().value==t.tracks[1].duration().value==12
print("verified both angle lanes and native coded trims")
`;
test('real FFmpeg timecoded MOVs cross midnight into an actual editable OpenTimelineIO stack with exact gaps',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-timecode-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const wide=join(dir,'wide.mov'),close=join(dir,'close.mov'),none=join(dir,'none.mov'),vfr=join(dir,'vfr.mov');
  const spec=join(dir,'ingest.json'),out=join(dir,'aligned.otio'),rejected=join(dir,'rejected.otio'),py=join(dir,'inspect_angles.py');
  const a=mk(wide,'23:59:59;25',18);
  if(a.error?.code==='ENOENT') return t.diagnostic('FFmpeg not installed; exact label and clip range math independently exercised');
  assert.equal(a.status,0,a.stderr);
  const probe=spawnSync('ffprobe',['-version'],{encoding:'utf8'});
  if(probe.error?.code==='ENOENT')return t.diagnostic('FFprobe not installed; exact label and clip range math independently exercised');
  for(const [f,code,n,dr] of [[close,'00:00:00;00',12,false],[none,null,12,false],[vfr,'00:00:00;00',12,true]]){
    const r=mk(f,code,n,dr);assert.equal(r.status,0,r.stderr);
  }
  const q=config(),bad=structuredClone(q);bad.clips[1].day=0;
  const run=o=>spawnSync(process.execPath,[cli,'--spec',spec,'--out',o],{encoding:'utf8',timeout:300000});
  writeFileSync(spec,JSON.stringify(bad));
  const stop=run(rejected);assert.equal(stop.status,2,stop.stderr+stop.stdout);assert.ok(!existsSync(rejected));
  writeFileSync(spec,JSON.stringify(q));
  const r=run(out);assert.equal(r.status,0,r.stderr+r.stdout);
  const got=readFileSync(out),receipt=JSON.parse(r.stdout),o=JSON.parse(got);
  assert.equal(receipt.sha256,createHash('sha256').update(got).digest('hex'));
  assert.equal(receipt.probed[0].sha256,createHash('sha256').update(readFileSync(wide)).digest('hex'));
  assert.deepEqual(receipt.probed.map(a=>[a.code,a.day,a.frames]),[['23:59:59;25',0,18],['00:00:00;00',1,12]]);
  assert.equal(o.global_start_time.value,epoch-3);
  assert.equal(o.tracks.children[0].children[0].source_range.start_time.value,epoch-3);
  assert.equal(o.tracks.children[1].children[1].source_range.start_time.value,epoch);
  assert.equal(o.tracks.children[1].children[0].OTIO_SCHEMA,'Gap.1');
  assert.equal(run(out).status,1);sameData(got,readFileSync(out));
  assert.throws(()=>ingestTimecode({...q,clips:[q.clips[0],{...q.clips[1],file:'none.mov'}]},s=>join(dir,s)),/actual MOV tmcd/);
  assert.throws(()=>ingestTimecode({...q,clips:[q.clips[0],{...q.clips[1],file:'vfr.mov'}]},s=>join(dir,s)),/rates disagree|PTS not contiguous/);
  assert.throws(()=>ingestTimecode({...q,clips:[q.clips[0],{...q.clips[1],expectedCode:'00:00:00;01'}]},s=>join(dir,s)),/differs from expected/);
  writeFileSync(py,inspect);
  const x=spawnSync(python(),[py,out],{encoding:'utf8',timeout:300000});
  if(x.error?.code==='ENOENT'||x.status===42)return t.diagnostic('Official OpenTimelineIO not installed; real MOV metadata and structural OTIO checks passed');
  assert.equal(x.status,0,x.stderr+'\n'+x.stdout);assert.match(x.stdout,/verified both angle lanes/);
});

test('real disconnected MCP maps named angle ranges across an explicit day rollover without reading footage or the game',{timeout:300000},async t=>{
  const id='auteur-timecode-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'timecodeIngest.plan'})).content[0].text,/parallel angle tracks/);
  const r=await client.call('run',{code:'const p=timecodeIngest.plan('+JSON.stringify(brackets())+');const a=timecodeIngest.framesAt(p,[3]);'+
    'return [p.state,a.rows[0].code,a.rows[0].day,p.commonSpan.frames,a.externalSyncVerified];'});
  const txt=r.content.find(x=>x.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["planned","00:00:00;00",1,9,null\]/);
});
