import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/wipe_cut.mjs';
import {install as editInstall} from '../../mcp/lang/modules/edit_time.mjs';

const editTime=editInstall({GtaError:Error}).globals.editTime;
const plan=install({GtaError:Error,globals:{editTime}}).globals.wipeCut.plan;
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
const take=(id,offset=0,worldX=0,sign=1,velocity=.38)=>({id,frames:25+offset,trim:[offset,25+offset],
  box:{min:[-2.5,-.05,-1.5],max:[2.5,.05,1.5]},view:{pos:[worldX,0,1.4],target:[worldX,8,1.4],fov:48},
  opacity:'opaque',backgroundDepthM:8,rows:Array.from({length:25},(_,i)=>({frame:i+offset,pos:[worldX+(i-12)*velocity*sign,2,1.4]})),
});
const example=()=>({fps:24,outgoing:take('market'),incoming:take('gallery',13,22),direction:'right'});

test('matches full cover across disjoint trim clocks and exports exact half-open frames at 1×',()=>{
  const s=example(),p=plan(s);
  assert.equal(p.state,'planned',JSON.stringify(p.diagnostics));
  const r=p.selected;
  assert.equal(r.cutFrame,13);
  assert.deepEqual(r.outgoing.guard,[11,12]);assert.deepEqual(r.incoming.guard,[25,26]);
  assert.equal(r.direction,'right');close(r.jumpUV,0);close(r.speedRatio,1);
  assert.ok(r.outgoing.openFrame<r.outgoing.guard[0]&&r.incoming.openFrame>r.incoming.guard[1]);
  assert.ok(r.outgoing.cover>1-1e-9&&r.incoming.cover>1-1e-9);
  assert.equal(p.scope,'canvas');assert.equal(p.fullCanvasThreshold,true);assert.equal(p.visualVerdict,null);
  const e=editTime.plan(JSON.parse(JSON.stringify(p.edit)));
  assert.equal(e.state,'planned');assert.deepEqual(e.cuts,[{atFrame:13,from:'outgoing',to:'incoming'}]);
  const rows=editTime.sample(e,[0,12,12.9,13,14,25]).rows;
  assert.deepEqual(rows.map(x=>x.source),['market','market','market','gallery','gallery','gallery']);
  rows.map(x=>x.sourceFrame).forEach((n,k)=>close(n,[0,12,12.9,25,26,37][k]));
  assert.deepEqual(rows.map(x=>x.mode),['exact','exact','prior-only','exact','exact','exact']);
  rows.forEach(x=>close(x.rate,1));
});

test('uncertain opacity, wrong depth, and a missing adjacent frame do not count as cover',()=>{
  const s=example();s.incoming.window=[25,25];
  const a=plan({...s,incoming:{...s.incoming,opacity:'unknown'}});
  assert.equal(a.state,'blocked'); assert.equal(a.diagnostics.incoming.reasons.insufficientOpaqueCover,1);
  assert.ok(a.diagnostics.incoming.first.insufficientOpaqueCover.geometric>.999);
  const b=plan({...s,incoming:{...s.incoming,backgroundDepthM:1.75}});
  assert.equal(b.state,'blocked'); assert.equal(b.diagnostics.incoming.reasons.unknownGuard,1);
  assert.match(b.diagnostics.incoming.first.unknownGuard.reason,/not wholly ahead/);
  const c=plan({...s,incoming:{...s.incoming,rows:s.incoming.rows.filter(x=>x.frame!==26)}});
  assert.equal(c.state,'blocked');assert.equal(c.diagnostics.incoming.reasons.missingGuard,1);
  const d=plan({...s,incoming:{...s.incoming,rows:s.incoming.rows.filter(x=>x.frame!==31)}});
  assert.equal(d.state,'blocked');assert.equal(d.diagnostics.incoming.reasons.missingTransition,1);
});

test('both sides may have excellent occlusion but must continue one compatible screen sweep',()=>{
  const s=example(),r=plan({...s,direction:'auto',incoming:take('gallery',13,22,-1)});
  assert.equal(r.state,'blocked');
  assert.ok(r.diagnostics.outgoing.eligible>0&&r.diagnostics.incoming.eligible>0);
  assert.equal(r.diagnostics.pairs.reasons.directionMismatch,r.diagnostics.pairs.tried);
  const jump=plan({...s,outgoing:{...s.outgoing,window:[13,13]},incoming:{...s.incoming,window:[24,24]}});
  assert.equal(jump.state,'blocked');assert.equal(jump.diagnostics.pairs.reasons.screenJumpOrReset,1);
  const f=example();f.incoming=take('gallery',13,22,1,.65);f.maxSpeedRatio=1.3;
  const fast=plan(f);
  assert.equal(fast.state,'blocked');assert.ok(fast.diagnostics.pairs.reasons.speedRatio>0);
});

test('a diagonal rectangle whose screen bounds fill the viewport does not mask its empty corners',()=>{
  const s=example();s.aspect=1;
  for(const t of [s.outgoing,s.incoming]) {
    t.box={min:[-.75,-.05,-.75],max:[.75,.05,.75]};
    t.rows=t.rows.map(x=>({...x,rotDeg:[0,45,0]}));
  }
  s.outgoing.window=[12,12];s.incoming.window=[25,25];s.guardFrames=1;
  const full=plan(s);assert.equal(full.state,'blocked');
  const ratio=full.diagnostics.outgoing.first.insufficientOpaqueCover.geometric;
  assert.ok(ratio>.6&&ratio<.9,ratio);
  const patch=plan({...s,region:[.27,.27,.73,.73]});
  assert.equal(patch.state,'planned',JSON.stringify(patch.diagnostics));
  assert.equal(patch.scope,'region');assert.equal(patch.fullCanvasThreshold,false);
});

test('known original edit boundaries cannot be hidden inside a normal-speed exported source trim',()=>{
  const s=example(), p=plan({...s,outgoing:{...s.outgoing,cuts:[7]}});
  assert.equal(p.state,'blocked');assert.ok(p.diagnostics.outgoing.reasons.sourceCut>0);assert.equal(p.edit,null);
  const valid=plan({...s,outgoing:{...s.outgoing,cuts:[0+13],window:[12,12]}});
  assert.equal(valid.state,'planned');assert.equal(editTime.plan(valid.edit).cuts[0].atFrame,13);
  const first=example();Object.defineProperty(first.incoming.rows[0],'pos',{enumerable:true,get(){throw new Error('executed');}});
  assert.throws(()=>plan(first),/not getters/);
});

test('real disconnected MCP transfers two disparate stages through a geometry-guarded proxy animatic cut', {timeout:45_000},async()=>{
  const id='auteur-wipe-cut-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    assert.ok((await call('help',{goal:'wipeCut.plan'})).content[0].text.includes(api[0].sig));
    const result=await call('run',{code:'const s='+JSON.stringify(example())+';const w=wipeCut.plan(s);const p=editTime.plan(w.edit);'+
      'const pairs=[s.outgoing,s.incoming].map((t,index)=>{const a={origin:[0,0,0]};'+
      'const f=motionScore.fit({roles:[{id:"wall",radiusM:3}],anchor:a,frames:t.rows.map(r=>({startMs:(r.frame-t.trim[0])*1000/24,endMs:(r.frame-t.trim[0])*1000/24,poses:{wall:{pos:r.pos,rotDeg:[0,0,0]}}}))});'+
      'const motion=motionScore.place(f.draft,{anchor:a});'+
      'return [t.id,{view:t.view,motion,motionOffsetS:-t.trim[0]/24,boxes:{wall:{pos:t.rows[0].pos,...t.box,colour:"#203047"},'+
      'plate:{pos:[t.view.pos[0],8,1.4],min:[-4,-.08,-2],max:[4,.08,2],colour:index?"#fd6c59":"#54a2ef"}}}];});'+
      'const a=animatic.render(p,Object.fromEntries(pairs),{fps:8,width:160,height:90,strip:false});'+
      'const seam=a.samples.find(x=>x.frame===w.selected.cutFrame);'+
      'return {state:w.state,scope:w.scope,cover:[w.selected.outgoing.cover,w.selected.incoming.cover],'+
      'cut:w.selected.cutFrame,animatic:a.state,sources:[...new Set(a.samples.map(q=>q.source))],'+
      'hasIncomingCutSample:!!seam&&seam.source==="gallery",visual:[w.visualVerdict,a.visualConfirmed]};'});
    const t=result.content.find(c=>c.type==='text').text;
    assert.ok(!result.isError,t);assert.equal(result._meta.requests,0);
    const q=JSON.parse(t.slice(t.indexOf('=> ')+3,t.lastIndexOf('\n(')));
    assert.deepEqual(q,{state:'planned',scope:'canvas',cover:[1,1],cut:13,animatic:'proxy_rendered',sources:['market','gallery'],
      hasIncomingCutSample:true,visual:[null,null]});
    assert.equal(result.content.filter(c=>c.type==='image').length,1);
  } finally { close(); }
});
