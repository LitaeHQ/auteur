import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import test from 'node:test';
import {api,install} from '../../mcp/lang/modules/surface_inlay.mjs';
const {surfaceInlay:s}=install({GtaError:Error}).globals;
const exec=promisify(execFile);
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const basic=()=>({
  faces:{panel:{outer:[[0,0],[1,0],[1,1],[0,1]]}},
  pattern:{tile:[1,1],palette:{warm:'#B47858',sand:'#C6B893'},motif:[['warm','sand']]},
  phases:{zero:[0,0]},
});
const fold=()=>({
  faces:{
    riser:{outer:[[0,0],[2,0],[2,1.3],[0,1.3]],holes:[[[.7,.45],[1.3,.45],[1.3,.95],[.7,.95]]],
      frame:{pos:[0,0,0],rotDeg:[90,0,0]}},
    deck:{outer:[[0,-1],[2,-1],[2,0],[0,0]],frame:{pos:[0,0,0]}},
  },
  seams:{fold:{a:{face:'riser',edge:0},b:{face:'deck',edge:2}}},
  pattern:{tile:[.5,.4],joint:[.02,.02],palette:{warm:'#B47858',sand:'#C6B893'},motif:[['warm','sand'],['sand','warm']]},
  phases:{unfold:[0,.15]},limits:{strict:false},
});

test('one material tile is one connected piece, not an extra cut at a triangulation diagonal',()=>{
  const p=s.plan(basic());
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.totals.pieces,1);
  assert.equal(p.totals.full,1);
  const x=s.pieces(p).pieces[0];
  assert.equal(x.fragments.length,2);
  assert.equal(x.sliver,false);
  approx(x.areaM2,1);
  assert.equal(s.check(basic(),JSON.parse(JSON.stringify(p.draft))).state,'checked');
  assert.match(s.svg(p).svg,/data-piece="panel@0,0#0"/);
});

test('a square opening remains empty while the material around it stays one connected island',()=>{
  const a=basic();
  a.faces.panel={outer:[[0,0],[2,0],[2,2],[0,2]],holes:[[[.5,.5],[1.5,.5],[1.5,1.5],[.5,1.5]]]};
  a.pattern.tile=[2,2];
  const p=s.plan(a);
  assert.equal(p.state,'planned',JSON.stringify(p));
  approx(p.totals.surfaceM2,3);
  approx(p.totals.materialM2,3);
  assert.equal(p.totals.pieces,1);
  assert.equal(p.totals.full,0);
  const x=s.pieces(p).pieces[0];
  assert.ok(x.fragments.length>=4);
  for(const q of x.fragments){
    const c=q.uv.reduce(([x,y],[a,b])=>[x+a/q.uv.length,y+b/q.uv.length],[0,0]);
    assert.ok(c[0]<=.5||c[0]>=1.5||c[1]<=.5||c[1]>=1.5);
  }
  assert.match(s.svg(p).svg,/fill-rule="evenodd"/);
});

test('a concave U-shaped face can cut one nominal tile into multiple separately connected islands',()=>{
  const a=basic();
  a.faces.panel.outer=[[0,0],[3,0],[3,3],[2,3],[2,1],[1,1],[1,3],[0,3]];
  a.pattern.tile=[3,2];a.phases.zero=[0,1.1];
  const p=s.plan(a);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.totals.splitCells,1);
  assert.equal(p.totals.pieces,3);
  approx(p.totals.materialM2,7);
  const upper=s.pieces(p).pieces.filter(q=>q.tile==='0:0');
  assert.equal(upper.length,2);
  upper.forEach(q=>approx(q.areaM2,1.9));
});

test('a physically matching folded seam retains shared tile cells and material phase near its opening',()=>{
  const a=fold(),p=s.plan(a);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.seams[0].id,'fold');
  approx(p.seams[0].worldMismatchM,0);
  approx(p.faces.riser.surfaceM2,2.3);
  approx(p.faces.deck.surfaceM2,2);
  assert.ok(p.totals.sharedPatternCells>=3);
  const v=s.pieces(p,{face:'riser',limit:12}), other=s.pieces(p,{face:'deck',limit:12});
  const shared=v.pieces.find(k=>other.pieces.some(d=>d.tile===k.tile));
  assert.ok(shared);
  const match=other.pieces.find(k=>k.tile===shared.tile);
  assert.equal(shared.material,match.material);
  assert.ok(shared.fragments.some(f=>f.world.some(q=>q[2]>.01&&Math.abs(q[1])<1e-8)));
  assert.ok(match.fragments.every(f=>f.world.every(q=>Math.abs(q[2])<1e-8)));
  assert.equal(s.svg(p).state,'drafted');
});

test('seam edits cannot hide an unmatched world joint, atlas shift or overlapping atlas interior',()=>{
  const a=fold();
  a.faces.riser.frame.pos[2]=.04;
  assert.throws(()=>s.plan(a),/world endpoints do not meet/);
  const b=fold();b.faces.riser.uv={origin:[.01,0]};
  assert.throws(()=>s.plan(b),/pattern UV endpoints do not match/);
  const c=fold();c.faces.deck.uv={origin:[0,1.2]};
  assert.throws(()=>s.plan(c),/unfolded face interiors overlap/);
});

test('finite phase selection rejects detached slivers without shrinking the full scene geometry',()=>{
  const a=basic();
  a.faces.panel.outer=[[0,0],[2.05,0],[2.05,1],[0,1]];
  a.phases={thin:[0,0],shift:[.2,0]};
  a.limits={minWidthM:.1};
  const p=s.plan(a);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.draft.phase,'shift');
  assert.equal(p.candidates[0].totals.slivers,1);
  assert.equal(s.check(a,{phase:'thin'}).reason,'sliverLimit');
  approx(p.totals.materialM2,2.05);
  a.limits.strict=false;
  assert.equal(s.check(a,{phase:'thin'}).state,'checked');
});

test('grout area is distinguished from holes and a zero-material phase cannot defeat a useful finish',()=>{
  const a=basic();
  a.faces.panel.outer=[[0,0],[2,0],[2,2],[0,2]];
  a.pattern.tile=[.8,.8];a.pattern.joint=[.2,.2];
  const p=s.plan(a);
  approx(p.totals.materialM2,2.56);
  approx(p.totals.negativeSpaceM2,1.44);
  assert.equal(p.totals.full,4);
  const b=basic();
  b.faces.panel.outer=[[0,0],[.15,0],[.15,.15],[0,.15]];
  b.pattern.tile=[.1,.1];b.pattern.joint=[.7,.7];b.phases={empty:[.4,.4],useful:[0,0]};
  const q=s.plan(b);
  assert.equal(q.draft.phase,'useful');
  assert.equal(q.candidates[0].totals.pieces,0);
});

test('running-bond offsets repeat correctly into negative atlas rows',()=>{
  const a=basic();
  a.faces.panel.outer=[[-1,-1],[1,-1],[1,1],[-1,1]];
  a.pattern.tile=[.8,.8];a.pattern.joint=[.2,.2];a.pattern.rowOffsets=[0,.5];
  const p=s.plan(a);
  assert.equal(p.state,'planned',JSON.stringify(p));
  const q=s.pieces(p,{limit:12}).pieces;
  const under=q.find(t=>t.tile==='0:-1'),over=q.find(t=>t.tile==='0:0');
  assert.ok(under&&over);
  approx(Math.min(...under.fragments.flatMap(f=>f.uv.map(x=>x[0]))),.5);
  approx(Math.min(...over.fragments.flatMap(f=>f.uv.map(x=>x[0]))),0);
});

test('retained controls reject crossing and touching holes, forged receipts, getters and partial budget results',()=>{
  const a=basic();
  a.faces.panel.holes=[[[.3,.3],[1,.3],[1,.7],[.3,.7]]];
  assert.throws(()=>s.plan(a),/strictly inside/);
  const b=basic();b.faces.panel.outer=[[0,0],[1,1],[0,1],[1,0]];
  assert.throws(()=>s.plan(b),/invalid polygon|crossed/);
  const q=s.plan(basic());
  assert.throws(()=>s.pieces({...q}),/original/);
  const heavy=fold();heavy.limits.maxCells=1;
  assert.equal(s.plan(heavy).state,'inconclusive');
  assert.equal(s.check(heavy,{phase:'unfold'}).state,'inconclusive');
  const many=fold();many.limits.maxPieces=1;
  assert.equal(s.plan(many).reason,'pieceBudget');
  let worked=false;const getter={...basic()};
  Object.defineProperty(getter,'faces',{enumerable:true,get(){worked=true;return {};}});
  assert.throws(()=>s.plan(getter),/not getters/);
  assert.equal(worked,false);
});

test('portable exporter writes an editable SVG once and refuses to overwrite',async()=>{
  const root=await mkdtemp(join(tmpdir(),'auteur-inlay-'));
  try{
    const input=join(root,'brief.json'), out=join(root,'proxy.svg');
    await writeFile(input,JSON.stringify(fold()));
    const cli=fileURLToPath(new URL('../export/export-surface-inlay.mjs',import.meta.url));
    const a=await exec(process.execPath,[cli,input,out]);
    const q=JSON.parse(a.stdout);assert.equal(q.state,'exported');assert.equal(q.phase,'unfold');
    const before=await readFile(out,'utf8');
    assert.match(before,/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    assert.equal((before.match(/data-piece=/g)??[]).length,q.pieces);
    await assert.rejects(exec(process.execPath,[cli,input,out]),/EEXIST/);
    assert.equal(await readFile(out,'utf8'),before);
  }finally{await rm(root,{recursive:true,force:true});}
});

test('real disconnected MCP unfolds a folded seam, pages exact pieces and makes the SVG with no addon calls',{timeout:45_000},async()=>{
  const id='auteur-surface-inlay-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const p=await call('run',{code:'const b='+JSON.stringify(fold())+';const p=surfaceInlay.plan(b);const a=surfaceInlay.check(b,p.draft);'+
      'const q=surfaceInlay.pieces(p,{face:"riser",limit:1});const v=surfaceInlay.svg(p);const k=q.pieces[0];'+
      'return {mode:p.state,check:a.state,phase:p.draft.phase,seam:p.seams[0].id,face:k.face,world:k.fragments[0].world[0].length,'+
      'svg:v.svg.startsWith("<svg"),hole:v.svg.indexOf("evenodd")>0,visual:p.visualConfirmed};'});
    const msg=p.content.find(x=>x.type==='text')?.text??'';
    assert.ok(!p.isError,msg);
    assert.equal(p._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',check:'checked',phase:'unfold',seam:'fold',face:'riser',world:3,svg:true,hole:true,visual:null});
  }finally{close();}
});
