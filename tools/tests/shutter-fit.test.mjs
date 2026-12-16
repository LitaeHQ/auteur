import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/shutter_fit.mjs';

const sf=install({GtaError:Error}).globals.shutterFit;
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const RGB=x=>[x,x,x],band=(lo,hi,rest={})=>({min:RGB(lo),max:RGB(hi),...rest});
const A=(id='one',angle=90,iso=200,extra={})=>({id,angle,iso,fNumber:4,...extra});
const basic=()=>({fps:30,frames:6,readoutS:.007,reference:{shutterS:1/120,fNumber:4,iso:200},
  ambient:{sign:[.1,.2,.3]},pulses:{},targets:{sign:band(0,4)},settings:[A()]});

test('one whole shutter period removes unknown-phase banding without accepting long smear',()=>{
  const ex=api.find(x=>x.name==='shutterFit.plan').example;
  const p=new Function('shutterFit',ex)(sf);
  assert.equal(p.state,'planned');assert.equal(p.choice.id,'steady');
  assert.equal(p.choice.shutterUs,8333);
  assert.deepEqual(p.choice.patches.sign.band,RGB(0));
  assert.deepEqual(p.choice.patches.sign.step,RGB(0));
  assert.ok(p.attempts[0].failureCount>0);
  assert.equal(p.attempts[2].failures[0].edge,'smear');
  const r=sf.row(p,'steady',0,.66);
  assert.equal(r.exactWithinModel,true);
  near(r.range.sign[0][0],.6);assert.deepEqual(r.range.sign[0],r.range.sign[1]);
  assert.equal(sf.row(p,'sharp',0,.5).exactWithinModel,false);
});

test('known phase agrees with independent analytic integration for negative sinc and a reversed readout',()=>{
  const s=basic();s.direction='up';
  s.pulses.lamp={hz:180,depth:.8,phaseDeg:25,mean:{sign:[.3,.4,.5]}};
  const p=sf.plan(s);
  for(const frame of [0,1,3,5])for(const y of [0,.08,.42,.71,1]){
    const q=sf.row(p,'one',frame,y),T=1/120,a=frame/30+(1-y)*.007,phase=25*Math.PI/180,w=2*Math.PI*180;
    const gain=1+.8*(Math.cos(w*a+phase)-Math.cos(w*(a+T)+phase))/(w*T);
    near(q.openS,a);near(q.closeS,a+T);assert.equal(q.exactWithinModel,true);
    q.range.sign[0].forEach((v,k)=>near(v,s.ambient.sign[k]+s.pulses.lamp.mean.sign[k]*gain));
    assert.deepEqual(q.range.sign[0],q.range.sign[1]);
  }
});

test('stationary phase from frame to frame can still leave rolling bands within each frame',()=>{
  const s=basic();s.settings=[A('one',45,400)];s.pulses.lamp={hz:120,depth:1,mean:{sign:RGB(.5)}};
  let p=sf.plan(s);
  assert.equal(p.state,'planned');
  assert.ok(p.choice.patches.sign.band[0]>.3);
  near(p.choice.patches.sign.step[0],0);
  s.targets.sign=band(0,4,{maxBand:.1,maxStep:0});p=sf.plan(s);
  assert.equal(p.state,'blocked');assert.equal(p.attempts[0].failures[0].edge,'row-band');
  s.readoutS=0;p=sf.plan(s);assert.equal(p.state,'planned');
  assert.deepEqual(p.choice.patches.sign.band,RGB(0));
  near(p.choice.patches.sign.signal[0][0],.6-1/Math.PI);
});

test('different phase changes sampled on a global shutter are flicker, not row banding',()=>{
  const s=basic();s.settings=[A('one',45,400)];s.readoutS=0;
  s.pulses.lamp={hz:102,depth:.9,mean:{sign:RGB(.5)}};
  let p=sf.plan(s);assert.equal(p.state,'planned');
  assert.deepEqual(p.choice.patches.sign.band,RGB(0));
  assert.ok(p.choice.patches.sign.step[0]>.4);
  s.targets.sign=band(0,4,{maxStep:.2,maxBand:0});
  p=sf.plan(s);assert.equal(p.state,'blocked');assert.equal(p.attempts[0].failures[0].edge,'frame-step');
});

test('known same-frequency anti-phase cancellation is not treated as an unknown phase',()=>{
  const s=basic();
  s.pulses={low:{hz:96,depth:.82,phaseDeg:0,mean:{sign:RGB(.4)}},
    high:{hz:96,depth:.82,phaseDeg:180,mean:{sign:RGB(.4)}}};
  s.targets.sign=band(.89,1.11,{maxStep:0,maxBand:0});
  const p=sf.plan(s);
  assert.equal(p.state,'planned');
  p.choice.patches.sign.step.forEach(v=>near(v,0));
  p.choice.patches.sign.band.forEach(v=>near(v,0));
  const q=sf.row(p,'one',4,.82);
  q.range.sign[0].forEach((v,i)=>near(v,s.ambient.sign[i]+.8));
  delete s.pulses.high.phaseDeg;
  assert.equal(sf.plan(s).state,'blocked');
});

test('analytic whole-row and step bounds enclose dense independent mixed-frequency samples',()=>{
  const s=basic(),ph=[[63,.4,-.17,[.4,.15,.68]],[87,.76,1.4,[.14,.44,.24]],[120,.4,0,[.1,.1,.1]]];
  s.pulses=Object.fromEntries(ph.map(([hz,depth,phase,mean],i)=>['lamp'+i,{hz,depth,phaseDeg:phase*180/Math.PI,mean:{sign:mean}}]));
  const p=sf.plan(s),{signal,step,band}=p.choice.patches.sign,T=1/120;
  const oracle=(frame,y,k)=>{
    const a=frame/30+y*.007;
    return s.ambient.sign[k]+ph.reduce((v,[hz,m,phi,mean])=>{
      const w=2*Math.PI*hz;
      return v+mean[k]*(1+m*(Math.cos(w*a+phi)-Math.cos(w*(a+T)+phi))/(w*T));
    },0);
  };
  for(let f=0;f<6;f++)for(let k=0;k<3;k++){
    const ys=Array.from({length:301},(_,i)=>oracle(f,i/300,k));
    assert.ok(Math.max(...ys)-Math.min(...ys)<=band[k]+1e-8);
    assert.ok(Math.min(...ys)>=signal[0][k]-1e-8&&Math.max(...ys)<=signal[1][k]+1e-8);
    for(let i=0;i<ys.length;i++){
      if(f<5) assert.ok(Math.abs(oracle(f+1,i/300,k)-ys[i])<=step[k]+1e-8);
      near(ys[i],sf.row(p,'one',f,i/300).range.sign[1][k]);
    }
  }
});

test('exposure reference, neutral density, readout skew and original-plan constraints apply independently',()=>{
  const s=basic();s.settings=[A('one',90,800,{fNumber:8,ndStops:1})];
  s.motion={walker:{speedPxS:100,maxSmearPx:1,maxSkewPx:1}};
  let p=sf.plan(s);assert.equal(p.state,'planned');near(p.choice.gain,.5);
  near(p.choice.motion.walker.skewPx,.7);near(p.choice.motion.walker.smearPx,100/120);
  const x=sf.row(p,'one',0,.5);
  p.choice.gain=999;s.ambient.sign[0]=10;
  assert.deepEqual(sf.row(p,'one',0,.5),x);
  assert.throws(()=>sf.row({...p},'one',0,.5),/original/);
  s.motion.walker.maxSkewPx=.5;
  p=sf.plan(s);assert.equal(p.state,'blocked');assert.ok(p.attempts[0].failures.some(f=>f.edge==='readout-skew'));
  assert.throws(()=>sf.plan({...s,frames:1,targets:{sign:band(0,4,{maxStep:.2})}}),/more than one frame/);
  let ran=false;
  const t=basic();Object.defineProperty(t.ambient,'sign',{get(){ran=true;return RGB(1);}});
  assert.throws(()=>sf.plan(t),/data fields/);assert.equal(ran,false);
});

test('real disconnected MCP screens a modeled practical cue, preserving harmless shutter and phase limits',async()=>{
  const n='auteur-shutter-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='shutterFit.plan').example.replace('return p','');
    const r=await call('run',{code:src+`
      const p2=lightCue.plan({durationS:4,base:{sign:[.1,.1,.1]},fixtures:{lamp:{
        levels:[0,1],draw:1,full:{sign:[.5,.4,.3]}}},
        beats:[{id:"reveal",fromS:1.5,toS:2.5,patches:{sign:{min:[.58,.48,.38],max:[.62,.52,.42]}}}]});
      const cue=lightCue.frame(p2,2);
      const row=shutterFit.row(p,p.choice.id,3,.75);
      return {id:p.choice.id,proof:p.attempts.map(t=>t.state),us:p.choice.shutterUs,
        observed:row.range.sign[0],expected:cue.patches.sign.linearRGB,exact:row.exactWithinModel,live:p.visualConfirmed};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.live,null);
    assert.equal(q.id,'steady');assert.equal(q.us,8333);
    assert.deepEqual(q.proof,['blocked','planned','blocked']);
    assert.equal(q.exact,true);assert.deepEqual(q.observed,q.expected);
  } finally {close();}
});
