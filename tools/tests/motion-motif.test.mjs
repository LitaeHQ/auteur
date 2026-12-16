import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install,checks} from '../../mcp/lang/modules/motion_motif.mjs';

const ctx=new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');return o[k];
}});
const {motionMotif:{find,map}}=install(ctx).globals;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-8,x+' != '+y);
function scene() {
  const x=[-.24,-.04,.24,.31,.02];
  const template=x.map((x,i)=>({atMs:i*120,body:{pos:[0,0,0],yawDeg:0},
    markers:{hand:[x,.46,1],wrist:[x*.8,.4,.95]}}));
  const trace=template.map((r,i)=>({atMs:[100,240,395,560,780][i],body:{pos:[i*.25,2,1],yawDeg:90},
    markers:{hand:[i*.25-.46,2+r.markers.hand[0],2],wrist:[i*.25-.4,2+r.markers.wrist[0],1.95]}}));
  return {template,trace,fit:['hand'],holdout:['wrist']};
}
const row=(t,markers)=>({atMs:t,body:{pos:[0,0,0],yawDeg:0},markers});
function local(s=scene()) {
  return {...s,trace:structuredClone(s.template)};
}

test('geometric motif survives moving body references and unevenly retimed landmark intervals',()=>{
  const p=find(scene());
  assert.equal(p.state,'matched');
  const w=p.windows[0];
  assert.deepEqual(w.spanMs,[100,780]);
  assert.deepEqual(w.traceRows,[0,1,2,3,4]);
  near(w.fitRmsM,0);
  assert.equal(w.holdout.state,'sampled');
  assert.equal(w.mode,'direct');
  assert.equal(p.semanticVerdict,null);
  assert.equal(p.runtimeRecognition,null);
  assert.equal(p.executed,false);
  near(map(p,0,450).templateMs,280);
  assert.deepEqual(map(p,0,450).anchors.traceMs,[395,560]);
  assert.throws(()=>map(p,0,781),/outside/);
});

test('withheld data cannot steer the best fitting mapping or repair a false match',()=>{
  const s=scene(),good=find(s);
  s.trace[2].markers.wrist[0]+=.29;
  const bad=find(s);
  assert.equal(bad.state,'not-found');
  assert.equal(bad.windows[0].state,'contradicted');
  assert.equal(bad.windows[0].holdout.witness.why,'sample-position');
  assert.deepEqual(bad.windows[0].traceRows,good.windows[0].traceRows);
  near(bad.windows[0].fitRmsM,good.windows[0].fitRmsM);
  assert.throws(()=>map(bad,0,450),/matched window/);
  s.trace[1].markers.wrist=null;
  assert.equal(find(s).windows[0].holdout.state,'contradicted');
  s.trace[2]=scene().trace[2];
  const absent=find(s);
  assert.equal(absent.state,'inconclusive');
  assert.equal(absent.windows[0].holdout.state,'inconclusive');
});

test('the matcher checks every interior supplied row instead of skipping an inconvenient movement',()=>{
  const s=local();s.timeRatio=[1,1];
  s.trace.splice(2,0,row(180,{hand:[.1,.46,1],wrist:[.08,.4,.95]}));
  const a=find(s);assert.equal(a.state,'matched');
  assert.deepEqual(a.windows[0].traceRows,[0,1,3,4,5]);
  s.trace[2].markers.hand[2]+=.36;
  const b=find(s);
  assert.equal(b.state,'not-found');
  assert.equal(b.search.trainedWindows,0);
  s.trace[2].markers.hand=null;
  assert.equal(find(s).state,'inconclusive');
});

test('reject reversed and stationary motion even with a generous geometric radius',()=>{
  const T=[-.15,-.05,.05,.15];
  const template=T.map((x,i)=>row(i*120,{hand:[x,.4,1]}));
  const reversed=T.slice().reverse().map((x,i)=>row(i*120,{hand:[x,.4,1]}));
  const stationary=T.map((x,i)=>row(i*120,{hand:[0,.4,1]}));
  const spec={template,fit:['hand'],timeRatio:[1,1],tolM:.4};
  assert.equal(find({...spec,trace:reversed}).state,'not-found');
  assert.equal(find({...spec,trace:stationary}).state,'not-found');
  assert.equal(find({...spec,template:stationary,trace:template}).reason,'template-nearly-static-in-fit-landmarks');
});

test('a mirrored handed phrase needs explicit pair swapping while preserving holdout independence',()=>{
  const x=[-.3,-.13,.14,.24,.08];
  const template=x.map((v,i)=>row(i*110,{left:[v,.48,1],right:[.35,.17,1.3],brooch:[.19,.25,1.42]}));
  const flip=([x,y,z])=>[-x,y,z];
  const trace=template.map(({atMs,markers:m})=>row(atMs+130,{left:flip(m.right),right:flip(m.left),brooch:flip(m.brooch)}));
  const s={template,trace,fit:['left','right'],holdout:['brooch']};
  assert.equal(find(s).state,'not-found');
  const p=find({...s,mirror:{pairs:[['left','right']]}});
  assert.equal(p.state,'matched');
  assert.equal(p.windows[0].mode,'mirrored');
  assert.equal(p.windows[0].orientationAmbiguous,false);
  assert.throws(()=>find({...s,mirror:{pairs:[['left','brooch']]}}),/within one evidence partition/);
});

test('a symmetric trace does not manufacture evidence about orientation',()=>{
  const template=[-.25,-.08,.15,.25].map((y,i)=>row(i*120,{hand:[0,y,1]}));
  const p=find({template,trace:template,fit:['hand'],mirror:{}});
  assert.equal(p.state,'inconclusive');
  assert.equal(p.windows[0].orientationAmbiguous,true);
  assert.throws(()=>map(p,0,240),/matched window/);
});

test('two separated performances are found independently but overlapping warp variants are not extra repetitions',()=>{
  const s=local();
  s.trace=s.trace.concat(s.template.map(r=>({...r,atMs:r.atMs+700})));
  const p=find(s);
  assert.equal(p.state,'matched');
  assert.deepEqual(p.windows.map(w=>w.spanMs),[[0,480],[700,1180]]);
  assert.ok(p.windows.every(w=>w.holdout.state==='sampled'));
  const limited=find({...s,maxMatches:1});
  assert.equal(limited.windows.length,1);
  assert.ok(limited.search.overLimit);
});

test('a trace gap or exhausted bounded search does not turn partial computation into proof',()=>{
  const s=local();s.trace[2].atMs=250;
  s.maxGapMs=125;
  const p=find(s);
  assert.equal(p.state,'inconclusive');
  assert.ok(p.search.traceGaps);
  const a=local();
  a.trace=a.template.map((r,i)=>({...r,atMs:i*120}));
  a.trace=Array.from({length:60},(_,i)=>row(i*11,a.template[0].markers));
  a.maxWork=100;
  const q=find(a);
  assert.equal(q.state,'inconclusive');
  assert.equal(q.reason,'work-budget');
  assert.deepEqual(q.windows,[]);
});

test('the original timing map is retained privately even when input/display copies are mutated',()=>{
  const s=scene(),p=find(s),a=map(p,0,450);
  p.windows[0].traceRows[2]=0;p.windows[0].spanMs[0]=420;
  s.trace[2].atMs=0;s.template[2].atMs=0;
  assert.deepEqual(map(p,0,450),a);
  assert.throws(()=>map({...p},0,450),/original/);
  let called=false;
  const x=scene();Object.defineProperty(x.template[0].markers,'hand',{get(){called=true;}});
  assert.throws(()=>find(x),/plain values/);
  assert.equal(called,false);
});

test('real disconnected MCP returns an accepted original landmark alignment, with zero addon requests',async()=>{
  const key='auteur-motion-motif-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+key:join(tmpdir(),key);
  process.env.AUTEUR_DATA=join(tmpdir(),key+'-missing');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?motion-motif');
  async function run(code) {
    const r=await call('run',{code});
    const tx=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,tx);
    assert.equal(r._meta.requests,0);
    assert.doesNotMatch(tx,/nested too deep|\(cut:/);
    return JSON.parse(tx.slice(tx.indexOf('=> ')+3,tx.lastIndexOf('\n(')));
  }
  try {
    const h=await call('help',{goal:'motionMotif.find'});
    assert.match(h.content[0].text,/bounded monotone time map/);
    assert.equal(await run(checks[0].code),true);
    const out=await run(api[0].example.replace('return p','')+
      '\nreturn {found:p,at:motionMotif.map(p,0,450)};');
    assert.equal(out.found.windows[0].holdout.state,'sampled');
    assert.equal(out.at.templateMs,280);
    assert.equal(out.found.semanticVerdict,null);
  } finally { close(); }
});
