import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { install } from '../../mcp/lang/modules/coverage.mjs';

const {edit,audit,cutWindows,auditCuts}=install({GtaError:Error}).globals.coverage;
const view = (x,y,fov=48) => ({pos:[x,y,1],target:[x,0,1],fov,clearance:{clear:true}});
const views = [view(0,-6),view(0,-9,58),view(0,-5,50)];
const spec = {duration:3,boxes:{guest:{min:[-.25,-.25,0],max:[.25,.25,2],frame:{pos:[0,0,0],rot:[0,0,0]}}},
  views,beats:[{at:0,roles:['guest'],view:0},{at:1,roles:['guest'],view:1},{at:2,roles:['guest'],view:2}]};
const clock = {playingMs:1000,endedMs:4000};
const frame = (image,clockMs,view) => ({
  image,index:100+image,clockMs,requestedMs:clockMs-10,receivedMs:clockMs+4,ageMs:2,
  window:{hwnd:10,minimized:false},sourceWidth:1280,sourceHeight:720,crop:'client',fresh:true,issues:[],
  camera:{status:'verified',camId:1,rendering:true,exists:true,pos:[...view.pos],rot:[0,0,0],fov:view.fov},
  sha256:image.toString(16).padStart(64,'0'),
});
const report = (...frames) => ({state:'captured',via:'helper',process:{pid:12,build:10},settings:{maxAgeMs:200},
  frames,attached:frames.length,requested:frames.length});
const good = () => report(frame(1,1910,views[0]),frame(2,2090,views[1]),frame(3,2930,views[1]),frame(4,3070,views[2]));

test('bracket both cuts independently; a beat-coverage pass can still miss a boundary', () => {
  const e=edit(spec);
  const old=report(frame(1,1200,views[0]),frame(2,2440,views[1]),frame(3,3300,views[2]));
  assert.equal(audit(e,{clock,observation:old}).state,'sampled');
  assert.equal(auditCuts(e,{clock,observation:old}).state,'inconclusive');
  const r=auditCuts(e,{clock,observation:good()});
  assert.equal(r.state,'sampled');
  assert.equal(r.source,'provided');
  assert.equal(r.semanticVerdict,null);
  assert.equal(r.continuity,'not_assessed');
  assert.deepEqual(r.cuts.map(c=>[c.old.image,c.new.image,c.frameGapMs]),[[1,2,180],[3,4,140]]);
  assert.ok(JSON.stringify(r,null,1).length<14000);
});

test('windows respect short adjacent beats, support a single cut and use the original edit', () => {
  const e=edit(spec);
  const plan=cutWindows(e,{windowMs:1500,beat:2});
  assert.equal(plan.scope,'beat');
  assert.deepEqual(plan.cuts.map(c=>[c.before,c.after]),[[{fromMs:1000,beforeMs:2000},{fromMs:2000,beforeMs:3000}]]);
  e.beats[2].view=0; // external display updates cannot change audited plan
  const r=auditCuts(e,{clock,observation:report(frame(3,2930,views[1]),frame(4,3070,views[2])),beat:2});
  assert.equal(r.state,'sampled');
  assert.equal(r.scope,'beat');
  assert.equal(r.cuts[0].afterView,2);
  assert.throws(()=>auditCuts(e,{clock,observation:good(),beat:0}),/cut enters/);
  assert.throws(()=>cutWindows(structuredClone(e)),/original/);
  assert.throws(()=>cutWindows(e,{windowMs:2}),/windowMs/);
  const no=edit({...spec,beats:[spec.beats[0]]});
  assert.equal(cutWindows(no).state,'no_cuts');
  assert.equal(auditCuts(no,{clock,observation:{state:'partial',frames:[]}}).state,'no_cuts');
});

test('effects of replayed bytes, missing digests, late frame requests and ambiguous comparators', () => {
  const e=edit(spec);
  const r0=good(), check=r=>auditCuts(e,{clock,observation:r,beat:1});
  r0.frames[1].sha256 = r0.frames[0].sha256.toUpperCase();
  assert.equal(check(r0).cuts[0].state,'reused-picture');
  const r1=good();
  delete r1.frames[1].sha256;
  assert.deepEqual(check(r1).cuts[0].excluded.after.missingDigest,[2]);
  const r2=good();
  r2.frames[1].requestedMs=1990;
  assert.equal(check(r2).frames[1].issue,'request spans beat boundary');
  const split = [good(),good()];
  assert.equal(auditCuts(e,{clock,observation:split}).state,'inconclusive');

  const left=view(0,-6), right=view(.08,-6), middle=view(.04,-6);
  const close=edit({...spec,views:[left,right],beats:spec.beats.slice(0,2)});
  assert.equal(cutWindows(close).cuts[0].distinguishable,true);
  const r=auditCuts(close,{clock,observation:report(frame(1,1910,middle),frame(2,2090,middle))});
  assert.equal(r.state,'inconclusive');
  assert.deepEqual(r.cuts[0].excluded.before.ambiguousPose,[1]);
  assert.deepEqual(r.cuts[0].excluded.after.ambiguousPose,[2]);
  const same=edit({...spec,views:[left,middle],beats:spec.beats.slice(0,2)});
  assert.equal(cutWindows(same).cuts[0].distinguishable,false);
  assert.equal(auditCuts(same,{clock,observation:report(frame(1,1910,left),frame(2,2090,middle))}).cuts[0].state,
    'indistinguishable-views');
});

test('exact boundaries and attachment budget stay explicit', () => {
  const e=edit(spec);
  const review = (...f) => auditCuts(e,{clock,observation:report(...f),beat:1,windowMs:100});
  assert.equal(review(frame(1,1910,views[0]),frame(2,2010,views[1])).state,'sampled'); // requests on both lower bounds
  assert.equal(review(frame(1,1909,views[0]),frame(2,2010,views[1])).cuts[0].old,null);
  assert.equal(review(frame(1,1910,views[0]),frame(2,2100,views[1])).cuts[0].new,null);
  const substitute=frame(2,2010,views[1]);
  substitute.sha256=frame(1,1910,views[0]).sha256;
  assert.equal(review(frame(1,1910,views[0]),substitute,frame(3,2050,views[1])).cuts[0].new.image,3);

  const long=edit({...spec,duration:12,beats:Array.from({length:12},(_,i)=>({...spec.beats[0],at:i,view:i%2}))});
  const rows=Array.from({length:12},(_,i)=>frame(i+1,1050+i*1000,views[i%2]));
  const batched=Array.from({length:3},(_,i)=>report(...rows.slice(i*4,i*4+4)));
  const r=auditCuts(long,{clock:{playingMs:1000,endedMs:13000},observation:batched});
  assert.equal(r.state,'inconclusive');
  assert.equal(r.cuts.length,11);
  assert.ok(JSON.stringify(r,null,1).length<14000);
});

test('real disconnected MCP separates in-beat evidence from a bounded edit witness', {timeout:300000}, async()=>{
  const text = randomUUID();
  process.env.AUTEUR_PIPE = process.platform==='win32'?'\\\\.\\pipe\\cut-witness-'+text:join(tmpdir(),'cut-witness-'+text);
  process.env.AUTEUR_DATA = join(tmpdir(),'cut-witness-'+text+'-absent');
  process.env.AUTEUR_BENCH = '1';
  const client=await import('../mcp-call.mjs');
  try {
    const ready=await client.call('help',{goal:'coverage.auditCuts'});
    assert.match(ready.content[0].text,/one uninterrupted 1x take/i);
    const r=await client.call('run',{code:`
      const e=coverage.edit(${JSON.stringify(spec)});
      const clock=${JSON.stringify(clock)}, known=${JSON.stringify(good())};
      const missing=JSON.parse(JSON.stringify(known)); missing.frames[1].requestedMs=1990;
      const before=coverage.auditCuts(e,{clock,observation:known});
      const after=coverage.auditCuts(e,{clock,observation:missing});
      return [before.state,before.source,before.semanticVerdict,before.cuts.map(c=>c.frameGapMs),
        after.state,after.cuts.map(c=>c.state),after.frames[1].issue];`});
    const message=r.content[0].text;
    assert.equal(!!r.isError,false,message);
    assert.equal(r._meta.requests,0);
    assert.match(message,/=> \["sampled","provided",null,\[180,140\],"inconclusive",\["missing-witness","sampled"\],"request spans beat boundary"\]/);
  } finally { client.close(); }
});
