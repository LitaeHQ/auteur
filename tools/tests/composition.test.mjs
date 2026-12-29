// Isolated clocks and supplied observations. No scene/game/Windows use.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/composition.mjs';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'auteur-composition-'));
process.env.AUTEUR_DATA=dir;
process.env.AUTEUR_PIPE=process.platform==='win32' ? '\\\\.\\pipe\\auteur-composition-'+randomUUID() : path.join(dir,'absent.sock');
process.env.AUTEUR_BENCH='1';
after(()=>fs.rmSync(dir,{recursive:true,force:true}));
const {plan,audit}=install({GtaError:Error}).globals.composition;

const input=()=>({durationMs:2000,maxGapMs:500,lanes:[
  {id:'tram-exits',kind:'travel',role:'tram',spanMs:[400,1600],metres:4},
  {id:'waiting-actor',kind:'hold',role:'reader',spanMs:[0,2000],metres:.1},
  {id:'frame-left',kind:'frame',role:'reader',spanMs:[0,2000],region:[.01,.05,.45,.95]},
  {id:'fixed-vantage',kind:'camera',spanMs:[0,2000],locked:{metres:.02,degrees:3,fovDeg:.2}},
  {id:'front-clearance',kind:'clearance',probe:'near-camera',spanMs:[600,1400]},
  {id:'read-the-clip',kind:'visual',role:'reader',spanMs:[0,2000]},
],together:[{lanes:['tram-exits','waiting-actor','frame-left','fixed-vantage','front-clearance','read-the-clip'],minMs:750}]});
const origin=12345;
function evidence(p,getX=t=>t*.01) {
  const withClock=p.windows.map(({spanMs:[a,b]})=>{
    const t=Math.floor((a+b)/2);
    return {startMs:origin+t-3,endMs:origin+t+3,t};
  });
  const bind=(s,fn)=>withClock.map(({t,...clock},i)=>({...clock,...fn(t,i,s)}));
  return {
    clock:{startMs:origin,endMs:origin+2000},
    poses:bind('pose',t=>({poses:{tram:{pos:[getX(t),0,0],rotDeg:[0,0,0]},reader:{pos:[-2,0,0],rotDeg:[0,0,0]}}})),
    camera:bind('cam',(_,i)=>({rendering:true,pos:[0,-8,1],rot:[0,0,i%2 ? -179:179],fov:48})),
    framing:bind('framing',()=>({roles:{reader:{basis:'all-corners',box:[.12,.18,.38,.9]}}})),
    probes:bind('probe',()=>({checks:{'near-camera':true}})),
    images:[{image:1,requestedMs:origin+800,clockMs:origin+821,fresh:true,repeated:false,issues:[],crop:'client',window:{minimized:false}}],
  };
}
const verdict=(r,id)=>r.lanes.find(l=>l.id===id);
const absentClaims=r=>{ assert.equal(r.semanticVerdict,null); assert.equal(r.visibility,null); assert.equal(r.clearance,null); assert.equal(r.executed,false); };

test('phase edges and shared windows interleave foreground, background and independent evidence',()=>{
  const p=plan(input());
  assert.equal(p.state,'planned');
  assert.deepEqual(p.overlaps[0].spanMs,[600,1400]);
  assert.equal(p.overlaps[0].sharedMs,800);
  const mid=p.windows.filter(w=>w.spanMs[0]>=600 && w.spanMs[1]<=1400);
  assert.ok(mid.length>=4);
  assert.ok(mid.every(w=>w.lanes.length===5 && !w.lanes.includes('read-the-clip')));
  assert.ok(p.windows.every((w,i)=>w.spanMs[0]<w.spanMs[1] && (!i || w.spanMs[0]>=p.windows[i-1].spanMs[1])));
  const r=audit(p,evidence(p));
  assert.equal(r.state,'sampled');
  assert.equal(r.overlaps[0].state,'sampled');
  assert.ok(verdict(r.overlaps[0],'tram-exits').maxDisplacementM>=4);
  assert.deepEqual(verdict(r,'read-the-clip'),{id:'read-the-clip',kind:'visual',state:'manual',images:[1]});
  absentClaims(r);
});

test('motion outside the shared interval cannot satisfy the synchronized composition',()=>{
  const p=plan(input());
  const r=audit(p,evidence(p,t=>t>=1400 ? 8 : 0));
  assert.equal(verdict(r,'tram-exits').state,'sampled');
  assert.equal(verdict(r.overlaps[0],'tram-exits').state,'not-observed');
  assert.equal(r.overlaps[0].state,'not-observed');
  assert.equal(r.state,'not-observed');
  absentClaims(r);
});

test('sparse endpoints, late starts and read brackets crossing a window withhold a sampled result',()=>{
  const p=plan(input());
  const samples=evidence(p);
  assert.equal(audit(p,{clock:samples.clock}).state,'inconclusive');
  samples.poses=samples.poses.filter((_,i)=>i===1 || i===samples.poses.length-2);
  const sparse=audit(p,samples);
  assert.equal(verdict(sparse,'tram-exits').state,'inconclusive');
  assert.ok(verdict(sparse,'tram-exits').missingWindows>0);
  const crossing=evidence(p);
  const i=p.windows.findIndex(w=>w.lanes.includes('front-clearance'));
  crossing.probes[i].startMs=origin+p.windows[i].spanMs[0]-1;
  const r=audit(p,crossing);
  assert.equal(verdict(r,'front-clearance').state,'inconclusive');
  assert.equal(verdict(r,'front-clearance').missingWindows,1);
  assert.equal(r.overlaps[0].state,'inconclusive');
  const short=audit(p,{...evidence(p),clock:{startMs:origin,endMs:origin+1600}});
  assert.equal(short.complete,false);
  assert.equal(short.state,'inconclusive');
});

test('direct counterevidence survives other missing lanes and cannot be replaced by media',()=>{
  const p=plan(input()), x=evidence(p);
  x.poses=[];
  x.framing[1].roles.reader.box=[.12,.18,.48,.9];
  x.camera[2].rot=[0,0,165];
  x.probes[p.windows.findIndex(w=>w.lanes.includes('front-clearance'))].checks['near-camera']=false;
  x.images.push({...x.images[0],requestedMs:origin+1000,clockMs:origin+1010});
  const r=audit(p,x);
  assert.equal(r.state,'contradicted');
  assert.equal(verdict(r,'waiting-actor').maxDisplacementM,null);
  assert.equal(verdict(r,'frame-left').firstProblem.reason,'projection-outside-region');
  assert.equal(verdict(r,'fixed-vantage').firstProblem.reason,'camera-lock-deviation');
  assert.equal(verdict(r,'front-clearance').firstProblem.reason,'reported-obstruction');
  assert.deepEqual(verdict(r,'read-the-clip').images,[]);
  absentClaims(r);
});

test('overlap evaluation keeps the original fixed mark and lens baselines',()=>{
  const p=plan(input()), x=evidence(p);
  for (const [i,r] of x.poses.entries()) {
    if (!i) continue; // opening point at x=-2
    r.poses.reader.pos[0] += i%2 ? .09 : -.09;
  }
  for (const [i,r] of x.camera.entries()) r.pos[0] = !i ? 0 : i%2 ? .019 : -.019;
  const r=audit(p,x);
  assert.equal(verdict(r,'waiting-actor').state,'sampled');
  assert.equal(verdict(r.overlaps[0],'waiting-actor').state,'sampled');
  assert.equal(verdict(r.overlaps[0],'fixed-vantage').state,'sampled');
  assert.deepEqual(r.manualLanes,['read-the-clip']);
});

test('all-corners only; an otherwise valid image does not clear an unknown framing or obstruction',()=>{
  const p=plan(input()), x=evidence(p);
  delete x.framing[0].roles.reader.basis;
  x.probes=[];
  const r=audit(p,x);
  assert.equal(r.state,'inconclusive');
  assert.equal(verdict(r,'frame-left').missingWindows,1);
  assert.equal(verdict(r,'front-clearance').state,'inconclusive');
  assert.deepEqual(verdict(r,'read-the-clip').images,[1]);
});

test('reject impossible overlaps, conflicting motion, over-budget slates and edited/copied contracts',()=>{
  const close=input();
  close.lanes[4].spanMs=[1500,1900];
  const blocked=plan(close);
  assert.equal(blocked.state,'blocked');
  assert.equal(blocked.blocked[0].reason,'insufficient-overlap');
  assert.deepEqual(blocked.windows,[]);
  assert.throws(()=>audit(blocked,{}),/original planned/);
  const conflicted=input();
  conflicted.lanes[1].role='tram';
  assert.ok(plan(conflicted).blocked.some(b=>b.reason==='travel-exceeds-hold-diameter'));
  assert.ok(plan({...input(),maxGapMs:80}).blocked.some(b=>b.reason==='window-budget'));
  const closeEdge=input();
  closeEdge.lanes[4].spanMs[0]=401;
  assert.ok(plan(closeEdge).blocked.some(b=>b.reason==='inseparable-sampling-windows'));
  const p=plan(input()), x=evidence(p);
  assert.throws(()=>audit(structuredClone(p),x),/original planned/);
  p.lanes=[]; p.windows=[]; p.overlaps=[];
  assert.equal(audit(p,x).lanes.length,6);
  assert.equal(audit(p,x).overlaps.length,1);
});

test('bounded data-only inputs and bounded maximal summaries',()=>{
  let touched=0;
  assert.throws(()=>plan({get lanes(){touched++;return[];}}),/enumerable data/);
  assert.throws(()=>plan({lanes:new Proxy([],{ownKeys(){touched++;return[];}})}),/plain data/);
  assert.equal(touched,0);
  const p=plan(input()), x=evidence(p);
  x.camera.reverse();
  assert.throws(()=>audit(p,x),/unordered/);
  const ids=Array.from({length:12},(_,i)=>'abcdefghijklmnopqrstuvwxyz-ab'+i);
  const maxSlate=plan({durationMs:600,maxGapMs:300,lanes:ids.map(id=>({id,kind:'clearance',spanMs:[0,600],probe:id})),
    together:[{lanes:ids,minMs:500},{lanes:ids,minMs:500},{lanes:ids.slice(0,8),minMs:500}]});
  const verdicts=audit(maxSlate,{clock:{startMs:1000,endMs:1600},probes:maxSlate.windows.map(({spanMs:[a]})=>
    ({startMs:1001+a,endMs:1002+a,checks:Object.fromEntries(ids.map(id=>[id,false]))}))});
  assert.equal(verdicts.state,'contradicted');
  assert.equal(verdicts.overlaps.flatMap(o=>o.lanes).length,32);
  assert.ok(JSON.stringify(verdicts,null,1).length<14000);
});

test('real MCP stdio compares coordinated tram/reader motion to a late departure', {timeout:300000}, async()=>{
  const {call,close}=await import('../mcp-call.mjs');
  async function ask(tool,args) {
    const r=await call(tool,args), msg=r?.content?.find(c=>c.type==='text')?.text;
    assert.ok(!r.isError,msg); assert.equal(r._meta?.requests,0);
    return msg;
  }
  try {
    assert.match(await ask('help',{goal:'composition.plan'}),/shared read windows/);
    const s=input(), p=plan(s), x=evidence(p), late=evidence(p,t=>t>=1400 ? 8:0);
    const msg=await ask('run',{code:[
      'const p=composition.plan('+JSON.stringify(s)+')',
      'const good=composition.audit(p,'+JSON.stringify(x)+')',
      'const bad=composition.audit(p,'+JSON.stringify(late)+')',
      'return {good:good.state,bad:bad.state,overlap:bad.overlaps[0].state,manual:good.lanes.at(-1),visibility:good.visibility}',
    ].join('\n')});
    const result=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(result,msg);
    assert.deepEqual(JSON.parse(result[1]),{good:'sampled',bad:'not-observed',overlap:'not-observed',
      manual:{id:'read-the-clip',kind:'visual',state:'manual',images:[1]},visibility:null});
  } finally { close(); }
});
