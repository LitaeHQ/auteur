import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as ensemble} from '../../mcp/lang/modules/ensemble_cue.mjs';
import {install as play} from '../../mcp/lang/modules/playblast.mjs';
import {install as custody,propFromGrip} from '../../mcp/lang/modules/prop_custody.mjs';
import {exhibit} from './fixtures/prop-custody.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
function make(adjust){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,ensemble,play,custody])Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  const a=exhibit();if(adjust)adjust(a);
  const courier=globals.storyCasting.audition(a.giver),conservator=globals.storyCasting.audition(a.receiver);
  assert.equal(courier.selected,'first');assert.equal(conservator.selected,'first');
  const p=globals.ensembleCue.plan({courier,conservator},a.scene);
  assert.equal(p.state,'staged',JSON.stringify(p));
  return {P:globals.propCustody,E:globals.ensembleCue,images:s.images,staged:p,prop:a.prop,proxy:a.proxy};
}
test('checks moving plaque, two-role overlap, protected withdrawal and stable docking in one directing brief',()=>{
  const {P,staged,prop}=make(),x=P.audit(staged,prop);
  assert.equal(x.state,'custody-checked',JSON.stringify(x));
  assert.deepEqual(x.switches.map(w=>[w.frame,w.giving,w.receiving,w.sharedFrames]),[
    [6,'carrying','receiving',[4,5]],[10,'receiving','stand',[8,9]]]);
  assert.deepEqual(x.verification,{exactFrames:12,holderEstimates:16,markerReads:12,withdrawalReads:4});
  assert.deepEqual(P.frame(x,0).prop.position,[0,0,1.2]);
  assert.deepEqual(P.frame(x,10).prop.position,[0,.5,1.2]);
  assert.ok(P.frame(x,5).claims.receiving.agrees);
  assert.ok(P.frame(x,11).withdrawals.every(w=>w.passed&&w.distanceM>.7));
  const h=P.handoff(x,{limit:8}),rest=P.handoff(x,{fromFrame:h.nextFrame});
  assert.equal(h.nextFrame,8);assert.equal(rest.nextFrame,null);
  assert.equal(rest.frames[3].primary,'stand');assert.equal(rest.evidenceSha256,x.evidenceSha256);
  const {sha256,...payload}=h;assert.equal(sha256,performanceDigest(payload));
  assert.equal(performanceDigest([...h.frames,...rest.frames].map(v=>v.frameSha256)),x.evidenceSha256);
  assert.equal(h.physicalSupport,null);
});
test('refuses a backward socket orientation despite two apparently aligned hand approaches',()=>{
  const {P,staged,prop,images,proxy}=make();
  prop.sockets.far.quatXYZW=[0,0,0,1];
  const p=P.audit(staged,prop);
  assert.equal(p.state,'blocked');assert.equal(p.firstFailure.frame,4);
  assert.equal(p.firstFailure.code,'independent-holder-pose-disagrees');
  const x=P.frame(p,4);
  assert.equal(x.claims.receiving.angleDeg,180);
  assert.ok(x.claims.receiving.markerM>.2);
  assert.equal(p.switches[0].passed,false);
  assert.throws(()=>P.review(p,{frames:[4,8],proxy}),/explicit reviewFailed/);
  const im=P.review(p,{frames:[4,8],proxy,reviewFailed:true});
  assert.equal(im.state,'failed-custody-review');assert.equal(im.tiles[0].frameSha256,x.frameSha256);
  assert.equal(hash(Buffer.from(images[im.image-1].data,'base64')),im.sheetSha256);
  assert.throws(()=>P.handoff(p),/every custody phase/);
});
test('rejects a seamless but unwitnessed authority switch instead of inferring contact from continuity',()=>{
  const {P,staged,prop}=make();
  prop.phases[1].primary='receiving';prop.phases[1].holders=['receiving'];
  const p=P.audit(staged,prop);
  assert.equal(p.firstFailure.code,'authority-switch-without-shared-witness');
  const f=P.frame(p,4);
  assert.equal(f.prop.position[1],.5);assert.equal(f.motion.speedMps,3);
  assert.equal(p.switches[0].sharedFrames.length,0);
});
test('does not equate release with loss of a visible actor, a close hand, or a missing phase witness',()=>{
  const a=make(w=>{w.scene.actors.conservator.sourceSpan=[0,11];});
  const z=a.P.audit(a.staged,a.prop);
  assert.equal(z.firstFailure.code,'withdrawal-unobserved');assert.equal(z.firstFailure.frame,11);
  const {P,staged,prop}=make();
  const x=structuredClone(prop);x.withdrawals[0].fromFrame=6;
  assert.equal(P.audit(staged,x).firstFailure.code,'released-hand-remained-on-socket');
  const y=structuredClone(prop);y.withdrawals.shift();
  assert.equal(P.audit(staged,y).firstFailure.code,'released-actor-has-no-withdrawal-window');
});
test('keeps independent marker, speed and translated dock residuals separate',()=>{
  const {P,staged,prop}=make(),m=structuredClone(prop),s=structuredClone(prop),d=structuredClone(prop);
  m.witnesses[0].keys[1][1][2]+=.08;
  assert.equal(P.audit(staged,m).firstFailure.code,'separate-marker-track-disagrees');
  s.limits={speedMps:2};
  assert.equal(P.audit(staged,s).firstFailure.code,'sampled-prop-pose-jump');
  d.claims.stand.mount.position[0]=.08;
  const q=P.audit(staged,d);
  assert.equal(q.firstFailure.claim,'stand');assert.equal(q.firstFailure.frame,8);
});
test('independent held-out rigid transform oracle matches reconstructed frames, including slot offsets and quaternion signs',()=>{
  let seed=81425;
  const u=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
  const matrix=(a,b,c)=>{const [A,B,C]=[a,b,c].map(x=>Math.cos(x)),[S,T,U]=[a,b,c].map(x=>Math.sin(x));
    return [[C*B,C*T*S-U*A,C*T*A+U*S],[U*B,U*T*S+C*A,U*T*A-C*S],[-T,B*S,B*A]];};
  const apply=(m,v)=>m.map(r=>r.reduce((n,x,i)=>n+x*v[i],0));
  const q=(a,b,c)=>{const [x,y,z]=[a,b,c].map(x=>x/2),[A,B,C]=[x,y,z].map(x=>Math.cos(x)),[S,T,U]=[x,y,z].map(x=>Math.sin(x));
    return [S*B*C-A*T*U,A*T*C+S*B*U,A*B*U-S*T*C,A*B*C+S*T*U];};
  const prod=(p,r)=>[p[3]*r[0]+p[0]*r[3]+p[1]*r[2]-p[2]*r[1],p[3]*r[1]+p[1]*r[3]+p[2]*r[0]-p[0]*r[2],
    p[3]*r[2]+p[2]*r[3]+p[0]*r[1]-p[1]*r[0],p[3]*r[3]-p[0]*r[0]-p[1]*r[1]-p[2]*r[2]];
  const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
  for(let i=0;i<101;i++){
    const angles=Array.from({length:3},()=>u()*6-3),localAngles=Array.from({length:3},()=>u()*6-3),
      translation=Array.from({length:3},()=>u()*8-4),local=Array.from({length:3},()=>u()-.5);
    const expectedQ=q(...angles),basis=q(...localAngles),observedQ=prod(expectedQ,basis).map(x=>i%2?-x:x);
    const p=propFromGrip({position:apply(matrix(...angles),local).map((x,j)=>x+translation[j]),quatXYZW:observedQ},
      {position:local,quatXYZW:basis});
    assert.ok(distance(p.position,translation)<1e-10);
    assert.ok(Math.min(distance(p.quatXYZW,expectedQ),distance(p.quatXYZW,expectedQ.map(x=>-x)))<1e-10);
  }
});
test('rejects shared grip aliases, marker collinearity and untrusted copied receipts',()=>{
  const {P,staged,prop}=make(),x=P.audit(staged,prop);
  assert.throws(()=>P.handoff({...x}),/original PropCustody/);
  assert.throws(()=>P.audit({...staged},prop),/original ensemble/);
  const z=structuredClone(prop);z.claims.receiving.socket='near';
  assert.throws(()=>P.audit(staged,z),/distinct prop sockets/);
  const n=structuredClone(prop);n.markers={a:[0,0,0],b:[0,.1,0],c:[0,.2,0]};
  assert.throws(()=>P.audit(staged,n),/noncollinear/);
});
test('preserves quaternion sign continuity of the exported prop when the authority basis flips representation',()=>{
  const {P,staged,prop}=make();
  prop.sockets.far.quatXYZW=prop.sockets.far.quatXYZW.map(x=>-x);
  const p=P.audit(staged,prop);
  assert.equal(p.state,'custody-checked');
  const rows=P.handoff(p,{limit:12}).frames;
  assert.equal(rows.length,12);
  assert.ok(rows.every((f,i)=>i===0||rows[i-1].prop.quatXYZW.reduce((v,n,j)=>v+n*f.prop.quatXYZW[j],0)>.99999));
  assert.equal(P.frame(p,6).motion.spinDegps,0);
});
test('real disconnected public MCP returns approved dock and refused reversed grip, with exact rendered proxy',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-prop-custody-'+randomUUID();process.env.AUTEUR_DATA='/tmp/auteur-prop-custody-data-'+randomUUID();process.env.AUTEUR_BENCH=1;
  const {call,close}=await import('../mcp-call.mjs?prop-custody');
  try{
    const h=await call('help',{goal:'propCustody.audit'});assert.match(h.content.map(x=>x.text??'').join('\n'),/propCustody\.audit/);
    const w=exhibit(),code='const a=storyCasting.audition('+JSON.stringify(w.giver)+'),b=storyCasting.audition('+JSON.stringify(w.receiver)+'); const e=ensembleCue.plan({courier:a,conservator:b},'+JSON.stringify(w.scene)+'); const o='+JSON.stringify(w.prop)+'; const p=propCustody.audit(e,o); const h=propCustody.handoff(p,{fromFrame:8}); const m=propCustody.review(p,{frames:[0,4,8,11],proxy:'+JSON.stringify(w.proxy)+'}); o.sockets.far.quatXYZW=[0,0,0,1];const n=propCustody.audit(e,o);return {state:h.state,dock:h.frames.at(-1).primary,negative:n.reason,after:m.sheetSha256,source:h.evidenceSha256,executed:false};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"authored"/);assert.match(s,/"dock":\s*"stand"/);assert.match(s,/"negative":\s*"independent-holder-pose-disagrees"/);
    const im=out.content.filter(c=>c.type==='image');assert.equal(im.length,1);
    assert.match(s,new RegExp(hash(Buffer.from(im[0].data,'base64'))));
  }finally{close();}
});
