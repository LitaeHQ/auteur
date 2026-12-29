import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync,readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { api } from '../../mcp/lang/modules/credit_roll_bench.mjs';

const font='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const ready=existsSync(font)&&['ffmpeg','ffprobe','tesseract'].every(c=>spawnSync(c,['--version']).status===0||spawnSync(c,['-version']).status===0)&&
  spawnSync('python',['-c','from PIL import features; import fontTools; assert features.check("raqm")']).status===0;
const w=560,h=270;
const sha=b=>createHash('sha256').update(b).digest('hex');
const rows=[
  {id:'director',role:'DIRECTOR',name:'ADA WELLS'},
  {id:'editor',role:'EDITOR',name:'DANA REED'},
  {id:'producer',role:'PRODUCER',name:'MIRA HOLT'},
];
function exec(c,args,input,budget=60<<20){
  const r=spawnSync(c,args,{input,encoding:null,timeout:300000,maxBuffer:budget});if(r.error)throw r.error;return r;
}
function run(c,args,input){
  const r=exec(c,args,input);assert.equal(r.status,0,String(r.stderr.length?r.stderr:r.stdout));return r.stdout;
}
function fixture(root,overrides={}){
  const tf=readFileSync(font),a=Buffer.from(JSON.stringify({format:'auteur.approved-credit-roster/1',rows}));
  writeFileSync(join(root,'font.ttf'),tf);writeFileSync(join(root,'approved-credits.json'),a);
  return {format:'auteur.credit-roll-bench/1',title:'Night arrival credits',clock:{rate:'24000/1001'},raster:[w,h],safe:[24,26,536,234],
    design:{rolePx:24,namePx:31,linePx:58,gutterPx:24,speedPx:7,headBlank:3,tailBlank:3,minFullyVisibleFrames:17,dividerX:254,...overrides},
    font:{file:'font.ttf',sha256:sha(tf)},approved:{file:'approved-credits.json',sha256:sha(a)},rows:structuredClone(rows)};
}
function invoke(dir,s,out){
  const p=join(dir,'spec.json');writeFileSync(p,JSON.stringify(s));return exec(process.execPath,['tools/bench/credit-roll-bench.mjs','--spec',p,'--out',out]);
}
function refused(dir,s,out,why){
  const r=invoke(dir,s,out);assert.equal(r.status,2,String(r.stderr.length?r.stderr:r.stdout));
  const q=JSON.parse(r.stdout);assert.equal(q.reason,why);assert.equal(q.output,null);assert.ok(!existsSync(out));return q;
}
function ocrIndependent(frame,bounds){
  const [l,t,r,b]=bounds,a=r-l,c=b-t,extra=9,xDim=(a+extra*2)*2,yDim=(c+extra*2)*2,
    gray=Buffer.alloc(xDim*yDim,255);
  for(let y=t;y<b;y++)for(let x=l;x<r;x++){
    const ink=frame[3*(y*w+x)],pos=2*((y-t+extra)*xDim+x-l+extra);
    gray[pos]=255-ink;gray[pos+1]=255-ink;gray[pos+xDim]=255-ink;gray[pos+xDim+1]=255-ink;
  }
  return run('tesseract',['stdin','stdout','-l','eng','--psm','7','--dpi','200'],
    Buffer.concat([Buffer.from('P5\n'+xDim+' '+yDim+'\n255\n'),gray])).toString().trim();
}
function actualMovie(p){
  return run('ffmpeg',['-hide_banner','-v','error','-i',p,'-fps_mode','passthrough',
    '-map','0:v:0','-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);
}
function actualTimeline(dir){
  const py=String.raw`import json,os,sys,opentimelineio as otio
base=sys.argv[1]
t=otio.adapters.read_from_file(os.path.join(base,"credits-review.otio"))
assert len(t.tracks)==1 and len(t.tracks[0])==1
c=t.tracks[0][0]
assert os.path.isfile(os.path.join(base,c.media_reference.target_url))
print(json.dumps({"duration":c.duration().value, "rate":c.duration().rate,
                  "markers":[(m.name,m.marked_range.start_time.value,m.marked_range.duration.value) for m in c.markers]}))`;
  return JSON.parse(run('python',['-c',py,dir]).toString());
}

test('actual native credit roll reads the separately approved roles/names at two real decoded times with exact held-out aperture and editable markers',
  {skip:!ready},t=>{
    const dir=mkdtempSync(join(tmpdir(),'credit-roll-bench-real-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const s=fixture(dir),out=join(dir,'delivered'),res=invoke(dir,s,out);
    assert.equal(res.status,0,String(res.stderr.length?res.stderr:res.stdout));
    assert.deepEqual(readdirSync(out).sort(),['credit-proof.json','credit-roll.mov','credits-review.otio']);
    const p=join(out,'credit-roll.mov'),a=JSON.parse(readFileSync(join(out,'credit-proof.json'),'utf8')),media=actualMovie(p),sz=w*h*3;
    const frame=f=>media.subarray(f*sz,(f+1)*sz),F=a.clock.frames;
    assert.equal(media.length,F*sz);assert.equal(a.output.film.sha256,sha(readFileSync(p)));
    const probe=JSON.parse(run('ffprobe',['-v','error','-show_streams','-show_frames','-show_entries',
      'stream=codec_name,avg_frame_rate,duration_ts,color_transfer:frame=pts,duration','-of','json',p]));
    assert.deepEqual(probe.frames.map(x=>[x.pts,x.duration]),Array.from({length:F},(_,i)=>[1001*i,1001]));
    assert.equal(probe.streams.length,1);const q=probe.streams[0];
    assert.deepEqual([q.codec_name,q.avg_frame_rate,q.duration_ts,q.color_transfer],['png','24000/1001',1001*F,'iec61966-2-1']);
    assert.equal(a.proof.nativeFrameListSHA256,sha(Buffer.from(Array.from({length:F},(_,i)=>sha(frame(i))).join('\n')+'\n')));
    assert.ok(frame(2).every(p=>p===0)&&frame(F-2).every(p=>p===0));
    const [l,t0,r,b]=s.safe;
    for(const f of [15,F-14]){
      const raw=frame(f);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++)
        if(x<l||x>=r||y<t0||y>=b)assert.equal(raw[3*(y*w+x)],0);
    }
    for(const [i,row] of a.letterReadback.entries()){
      assert.equal(row.observations.length,2);
      assert.ok(row.fullyVisible[1]-row.fullyVisible[0]>=s.design.minFullyVisibleFrames);
      for(const obs of row.observations){
        for(const k of ['role','name'])assert.equal(ocrIndependent(frame(obs.frame),obs[k].nativeInk),rows[i][k]);
      }
    }
    assert.equal(a.recipientCreditAttributionVerified,null);assert.equal(a.subjectiveReadabilityVerified,null);assert.equal(a.gameVerified,null);
    if(exec('python',['-c','import opentimelineio']).status===0){
      const o=actualTimeline(out);assert.equal(o.duration,F);assert.ok(Math.abs(o.rate-24000/1001)<1e-10);
      assert.deepEqual(o.markers,a.letterReadback.map(r=>[r.id,r.fullyVisible[0],r.fullyVisible[1]-r.fullyVisible[0]]));
    }else t.diagnostic('Official OpenTimelineIO Python is unavailable; native FFmpeg and actual OCR tests still executed');
  });

test('credible but unapproved delivered surname is recognized from the actual MOV and prevents any handoff',
  {skip:!ready},t=>{
    const dir=mkdtempSync(join(tmpdir(),'credit-roll-bench-failed-name-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const s=fixture(dir);s.rows[1].name='DANA RHODES';
    const a=refused(dir,s,join(dir,'must-not-go-out'),'independent-rendered-credit-disagrees-with-approved-wording');
    assert.equal(a.details.id,'editor');assert.equal(a.details.field,'name');
    assert.equal(a.details.observed,'DANA RHODES');assert.equal(a.details.expected,'DANA REED');
  });

test('actual oversize measured lettering, inadequate fully visible dwell and stale wording receipts are withheld',
  {skip:!ready},t=>{
    const dir=mkdtempSync(join(tmpdir(),'credit-roll-bench-bounds-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const s=fixture(dir),out=join(dir,'must-not-go-out');
    s.rows[0].role='PRODUCTION DESIGN COORDINATOR';
    const long=refused(dir,s,out,'actual-font-ink-does-not-fit-credit-cell');
    assert.equal(long.details.component,'role');
    s.rows[0].role=rows[0].role;s.design.speedPx=16;
    refused(dir,s,out,'actual-row-has-insufficient-full-safe-aperture-dwell');
    s.approved.sha256='f'.repeat(64);
    refused(dir,s,out,'font-or-wording-digest-mismatch');
  });

test('fresh public MCP plans exact native endpoints without consulting a font, approved roster, picture or game',t=>{
  const dir=mkdtempSync(join(tmpdir(),'credit-roll-bench-mcp-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const bridge="import {call,close} from './tools/mcp-call.mjs';const r=await call('run',{code:process.argv[1]});console.log(JSON.stringify(r));close();";
  const code=api[0].example.replace('return creditRollBench.plan','const a=creditRollBench.plan')+
    'return [a.state,a.clock.rate,a.nominalFrames,a.rows,a.filesRead,a.verified,a.gameVerified];';
  const pipe='credit-roll-'+process.pid;
  const r=spawnSync(process.execPath,['--input-type=module','-e',bridge,code],
    {env:{...process.env,AUTEUR_PIPE:process.platform==='win32'?'\\\\.\\pipe\\'+pipe:join(dir,pipe),
      AUTEUR_DATA:join(dir,'missing'),AUTEUR_BENCH:'1'},encoding:'utf8',timeout:300000});
  assert.equal(r.status,0,r.stderr||r.stdout);
  const a=JSON.parse(r.stdout);assert.equal(!!a.isError,false,JSON.stringify(a));assert.equal(a._meta.requests,0);
  assert.match(a.content[0].text,/=> \["planned","24000\/1001",87,\["dir","edit"\],false,null,null\]/);
});
