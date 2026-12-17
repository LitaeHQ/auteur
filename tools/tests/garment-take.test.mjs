import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as ensemble} from '../../mcp/lang/modules/ensemble_cue.mjs';
import {install as fabric} from '../../mcp/lang/modules/fabric.mjs';
import {install as garment,screenGarmentTriangle} from '../../mcp/lang/modules/garment_take.mjs';
import {wardrobe} from './fixtures/garment-take.mjs';
function make(edit){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,ensemble,fabric,garment])
    Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  const a=wardrobe();if(edit)edit(a);
  const courier=globals.storyCasting.audition(a.guide),conservator=globals.storyCasting.audition(a.guest);
  assert.equal(courier.selected,'first');assert.equal(conservator.selected,'first');
  const staged=globals.ensembleCue.plan({courier,conservator},a.scene);
  assert.equal(staged.state,'staged',JSON.stringify(staged));
  return {P:globals.garmentTake,staged,globals,...a};
}
test('pins a carried and turning outfit to two actual authored shoulders at a fractional editorial rate',()=>{
  const {P,staged,outfit}=make(),x=P.plan(staged,outfit);
  assert.equal(x.state,'garment-checked',JSON.stringify(x));
  assert.equal(x.anchor.state,'fitted');assert.ok(x.anchor.keys.length>=3&&x.anchor.keys.length<=12);
  assert.ok(x.anchor.actualFabricPinMaximumM<=outfit.limits.maxPinErrorM);
  assert.ok(x.anchor.checkedPoints>=120);
  assert.equal(x.clock.msNumeratorPerEditorialFrame,1001000);assert.equal(x.clock.msDenominator,24000);
  assert.ok(x.clock.heldPaddingMs>=40&&x.clock.heldPaddingMs<50);
  assert.equal(x.bodyScreen.state,'clear');assert.ok(x.bodyScreen.triangleIntervals>100);
  assert.ok(x.bodyScreen.conservativeMinimumMarginM>0);
  const f=P.mesh(x,{editorialFrame:64});
  assert.deepEqual(f.clock,{editorialFrame:64,msNumerator:4004000,msDenominator:24000,gridBracket:[16,17]});
  const m=P.mesh(x,{gridIndex:16}),b=P.mesh(x,{gridIndex:17}),u=(4004000/24000-160)/10;
  for(let i=0;i<f.vertices.length;i++)for(let j=0;j<3;j++)
    assert.ok(Math.abs(f.vertices[i][j]-(m.vertices[i][j]+u*(b.vertices[i][j]-m.vertices[i][j])))<2e-8);
  assert.equal(f.triangles.length,24);
  assert.equal(x.actualBodyClearance,null);
});
test('refuses penetration through a triangle interior even though all modeled vertices are clear',()=>{
  const {P,staged,outfit}=make();
  outfit.cloth.grid=[2,2];
  outfit.spheres={elbow:{actor:'courier',joint:'root',offset:[-.055,-.21,.19],radiusM:.025}};
  const p=P.plan(staged,outfit);
  assert.equal(p.state,'blocked',JSON.stringify(p));
  assert.equal(p.reason,'body-envelope-contact');
  assert.equal(p.fabric.state,'modeled');
  assert.equal(p.bodyScreen.witness.atMs,0);
  assert.ok(p.bodyScreen.witness.barycentric.every(q=>q>.02));
  const f=P.mesh(p,{gridIndex:0}),c=p.bodyScreen.witness.center;
  assert.ok(f.vertices.every(x=>Math.hypot(...x.map((v,j)=>v-c[j]))>.20));
  assert.throws(()=>P.review(p,{gridIndex:0}),/explicit reviewFailed/);
  const sheet=P.review(p,{gridIndex:0,reviewFailed:true});assert.equal(sheet.state,'failed-garment-schematic');assert.match(sheet.svg,/^<svg/);
  assert.equal(f.vertexSha256,sheet.meshSha256);
  assert.throws(()=>P.handoff(p),/body-envelope screen/);
});
test('maintains separate refusal reasons for tilted pin mismatch and unobserved body counterpart',()=>{
  const {P,staged,outfit}=make(),a=structuredClone(outfit);a.pins.left.offset=[0,0,.25];
  const x=P.plan(staged,a);assert.equal(x.reason,'two-pin-fit-refused');assert.equal(x.fabric,null);
  const b=make(w=>{w.scene.actors.conservator.sourceSpan=[0,10];});
  const y=b.P.plan(b.staged,b.outfit);assert.equal(y.reason,'body-envelope-actor-absent');assert.equal(y.sourceRefusal.sphere,'other');
});
test('linearly sweeping cloth finds a sphere hit strictly between two clear endpoints',()=>{
  const A=[[-1,-1,0],[1,-1,0],[0,1,0]],B=A.map(x=>[x[0]+.1,x[1],x[2]]);
  const r=screenGarmentTriangle(A,B,[0,0,-.8],[0,0,.8],{radiusM:.09,maxDepth:8});
  assert.equal(r.state,'blocked');assert.equal(r.witness.t,.5);
  assert.ok(r.witness.barycentric.every(x=>x>.1));
  assert.ok(r.witness.distanceM<.001);
  const q=screenGarmentTriangle(A,B,[0,0,.091],[0,0,.091],{radiusM:.09,maxDepth:0});
  assert.equal(q.state,'inconclusive');assert.equal(q.reason,'triangle-sweep-unresolved');
  const t=screenGarmentTriangle(A,B,[0,0,.091],[0,0,.091],{radiusM:.09,maxDepth:9});
  assert.equal(t.state,'clear');assert.ok(t.lowerM>.09);
});
test('exhausting the garment triangle work budget stays inconclusive without releasing a mesh handoff',()=>{
  const {P,staged,outfit}=make();outfit.limits.screenWork=100;
  const p=P.plan(staged,outfit);
  assert.equal(p.state,'inconclusive');
  assert.equal(p.reason,'body-envelope-clearance-unresolved');
  assert.equal(p.bodyScreen.reason,'triangle-screen-work-budget');
  assert.equal(P.mesh(p,{gridIndex:1}).state,'modeled');
  assert.throws(()=>P.handoff(p),/body-envelope screen/);
});
test('independent held-out rotated analytic plane fixtures agree on strictly interior sphere sweep hit and miss',()=>{
  let seed=2177;
  const u=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  for(let i=0;i<101;i++){
    const t=u()*Math.PI,offset=[u()*4,u()*4,u()*4],scale=.8+u(),C=Math.cos(t),S=Math.sin(t);
    const world=([x,y,z])=>[offset[0]+x,offset[1]+y*C-z*S,offset[2]+y*S+z*C];
    const A=[[-scale,-scale,0],[scale,-scale,0],[0,scale,0]].map(world);
    const B=[[-scale+.2,-scale,0],[scale+.2,-scale,0],[.2,scale,0]].map(world);
    const xy=[(u()-.5)*.24,(u()-.5)*.24],d0=.35+u(),d1=.35+u(),r=.035+u()*.11;
    const c=world([...xy,-d0]),d=world([...xy,d1]),g=screenGarmentTriangle(A,B,c,d,{radiusM:r,maxDepth:10});
    // In this independently constructed rotating basis, z changes sign
    // while XY is guaranteed inside the moving triangle at the crossing.
    assert.equal(g.state,'blocked');assert.ok(g.witness.t>0&&g.witness.t<1);
    const h=.08+r,p=screenGarmentTriangle(A,B,world([...xy,h]),world([...xy,h+.2]),{radiusM:r,maxDepth:10});
    assert.equal(p.state,'clear');assert.ok(p.lowerM>r);
  }
});
test('handoff can be replayed as exact linear mesh pages and rejects forged receipts',()=>{
  const {P,staged,outfit}=make(),p=P.plan(staged,outfit);
  const a=P.handoff(p,{fromIndex:0,limit:4}),all=[...a.frames];let n=a.nextIndex;
  while(n!==null){const x=P.handoff(p,{fromIndex:n});all.push(...x.frames);n=x.nextIndex;}
  assert.equal(performanceDigest({triangles:a.triangles,frames:all.map(f=>performanceDigest(f.vertices))}),p.meshEvidenceSha256);
  const {sha256,...payload}=a;assert.equal(sha256,performanceDigest(payload));
  assert.throws(()=>P.handoff({...p}),/original GarmentTake/);
  assert.throws(()=>P.plan({...staged},outfit),/original ensemble/);
});
test('real disconnected public MCP exports an accepted garment and a refused interior-time body envelope',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-garment-take-'+randomUUID();process.env.AUTEUR_DATA='/tmp/auteur-garment-take-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?garment-take');
  try{
    const h=await call('help',{goal:'garmentTake.plan'});assert.match(h.content.map(x=>x.text??'').join('\n'),/garmentTake\.plan/);
    const a=wardrobe(),code='const g=storyCasting.audition('+JSON.stringify(a.guide)+'),h=storyCasting.audition('+JSON.stringify(a.guest)+'); const s=ensembleCue.plan({courier:g,conservator:h},'+JSON.stringify(a.scene)+'); const o='+JSON.stringify(a.outfit)+'; const p=garmentTake.plan(s,o); if(p.state!=="garment-checked")return p; const c=garmentTake.handoff(p,{limit:2});const im=garmentTake.review(p,{gridIndex:5});o.cloth.grid=[2,2];o.spheres={collision:{actor:"courier",joint:"root",offset:[-.055,-.21,.19],radiusM:.025}};const b=garmentTake.plan(s,o);return {state:c.state,mesh:c.meshEvidenceSha256,review:im.svg.startsWith("<svg"),refusal:b.reason,triangle:b.bodyScreen.triangle,executed:false};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"authored"/);assert.match(s,/"review":\s*true/);assert.match(s,/"refusal":\s*"body-envelope-contact"/);
  }finally{close();}
});
