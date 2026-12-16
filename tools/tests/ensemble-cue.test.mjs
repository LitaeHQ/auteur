import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {install as stage} from '../../mcp/lang/modules/stage_match.mjs';
import {install as pose} from '../../mcp/lang/modules/pose_pins.mjs';
import {install as bridge,performanceDigest} from '../../mcp/lang/modules/performance_bridge.mjs';
import {install as transfer} from '../../mcp/lang/modules/set_performance.mjs';
import {install as casting} from '../../mcp/lang/modules/story_casting.mjs';
import {install as play} from '../../mcp/lang/modules/playblast.mjs';
import {install as ensemble} from '../../mcp/lang/modules/ensemble_cue.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const rad=Math.PI/180;
function actor(name,origin,deg,fps='24/1',stride=0){
  const [num,den]=fps.split('/').map(Number),rig={root:{parent:null},heel:{parent:'root',offset:[0,0,-1]},aim:{parent:'root',offset:[0,0,.4]}};
  const quaternion=[0,0,Math.sin(deg*rad/2),Math.cos(deg*rad/2)];
  const take=()=>({rig,frames:[0,11].map(f=>({atS:f*den/num,root:[f*stride,0,1],rotations:{root:quaternion}}))});
  const markers={one:{point:[0,0,0]},two:{point:[2,0,0]},three:{point:[0,2,0]},held:{point:[2,2,0],check:true}};
  const proxy=(x,y)=>({roles:{focus:{joint:'aim',min:[-.1,-.1,-.1],max:[.1,.1,.1]}},view:{pos:[x+.5,y-3,1.8],target:[x,y,1],fov:48}});
  const foot=(x,y)=>({heel:{keys:[[0,[x,y,0]],[11,[x+11*stride,y,0]]]}});
  const venue=(x,y,d)=>({marks:Object.fromEntries(Object.entries(markers).map(([k,v])=>[k,[x+v.point[0],y+v.point[1],0]])),
    sockets:foot(x,y),proxy:proxy(x,y),cueMarks:{ready:[x+d,y,1.4]}});
  return {name,clock:{fps,frames:12},marks:markers,source:{sockets:foot(0,0),proxy:proxy(0,0)},
    takes:{first:take(),reference:take()},contacts:[{id:'anchor',joint:'heel',socket:'heel'}],
    cues:[{id:'ready',joint:'aim',fromFrame:0,byFrame:2,holdFrames:stride?1:2,positionM:.06}],
    venues:{hall:venue(origin[0],origin[1],0),other:venue(origin[0]-4,origin[1]+4,.035)}};
}
function brief(){
  return {name:'Museum introduction',clock:{fps:'24/1',frames:21,firstFrame:20},
    actors:{guide:{venue:'hall',sourceSpan:[0,12],starts:[20],root:'root',aim:'aim',forward:[1,0,0]},
      guest:{venue:'hall',sourceSpan:[0,12],starts:[22,24,26],preferred:26,root:'root',aim:'aim',forward:[1,0,0]}},
    beats:[{id:'intro',actor:'guide',partner:'guest',fromFrame:22,byFrame:25,holdFrames:1,distanceM:[1,3],actorFacingDeg:4,partnerFacingDeg:4,
      actorSourceSpan:[2,6]},
      {id:'answer',actor:'guest',partner:'guide',fromFrame:23,byFrame:30,holdFrames:2,distanceM:[1,3],actorFacingDeg:4,partnerFacingDeg:4,
        actorSourceSpan:[1,7],after:[{id:'intro',minGapFrames:1,maxGapFrames:1}]}],
    minSeparationM:.4};
}
const view={roles:{guide:{actor:'guide',joint:'root',min:[-.13,-.1,-.28],max:[.13,.1,.28],colour:'#5e9aff'},
  guide_face:{actor:'guide',joint:'aim',min:[-.06,-.07,-.09],max:[.14,.07,.09],colour:'#71bdff'},
  guest:{actor:'guest',joint:'root',min:[-.12,-.1,-.27],max:[.12,.1,.27],colour:'#ffbf52'},
  guest_face:{actor:'guest',joint:'aim',min:[-.06,-.07,-.09],max:[.14,.07,.09],colour:'#ffd883'}},
  view:{pos:[1,-3,1.8],target:[1,0,1.2],fov:44},width:220,height:124};
function make(opt={}){
  const globals={},s={images:[]};for(const fn of [stage,pose,bridge,transfer,casting,play,ensemble])Object.assign(globals,fn({globals,s,GtaError:Error}).globals);
  const x=actor('Guide motion',opt.guide??[0,0],opt.guideYaw??0,opt.fps,opt.guideStride),y=actor('Guest motion',opt.guest??[2,0],opt.guestYaw??180,opt.fps,opt.guestStride);
  const guide=globals.storyCasting.audition(x),guest=globals.storyCasting.audition(y);
  assert.equal(guide.selected,'first');assert.equal(guest.selected,'first');
  return {P:globals.ensembleCue,images:s.images,globals,handles:{guide,guest},inputs:{guide:x,guest:y}};
}
test('uses real StoryCasting winner handles to find a causal introduction and answer in a common stage',()=>{
  const {P,handles}=make(),x=P.plan(handles,brief());
  assert.equal(x.state,'staged',JSON.stringify(x));
  assert.deepEqual(x.selected.starts,{guest:24,guide:20});
  assert.deepEqual(x.selected.beats.map(q=>[q.id,q.fromFrame,q.endFrame]),[['intro',24,24],['answer',26,27]]);
  assert.equal(x.search.tested,2);assert.equal(x.selected.minimumSeparation.distanceM,2);
  assert.equal(P.attempt(x,0).reason,'no-eligible-sampled-beat-hold');
  assert.equal(P.attempt(x,0).cues[0].firstRefusal.reason,'partner-not-co-present');
  const absent=P.frame(x,{attempt:0,frame:25});
  assert.equal(absent.actors.guest.phase,'absent');assert.equal(absent.actors.guest.sourceFrame,null);
  const f=P.frame(x,{frame:25});assert.equal(f.actors.guest.sourceFrame,1);assert.equal(f.actors.guide.sourceFrame,5);
  assert.equal(f.beats[0].actorAngleDeg,0);assert.equal(f.beats[0].partnerAngleDeg,0);
  assert.deepEqual(f.clock.editorial,{timeNumerator:25,timeDenominator:24});
  const h=P.handoff(x);assert.deepEqual(h.clipMap.map(c=>[c.id,c.sharedSpan]),[['guest',[24,36]],['guide',[20,32]]]);
  assert.match(h.frameEvidenceSha256,/^[a-f0-9]{64}$/);assert.equal(h.liveEvidence,null);
  const fresh=Array.from({length:21},(_,i)=>P.frame(x,{frame:20+i}).frameSha256);
  assert.equal(performanceDigest(fresh),h.frameEvidenceSha256);
});
test('backtracks to a later valid lead beat rather than greedily making the reply impossible',()=>{
  const {P,handles}=make(),b=brief();
  b.actors.guest.starts=[20];b.actors.guest.preferred=20;
  b.beats[0].fromFrame=21;b.beats[0].actorSourceSpan=[1,6];
  b.beats[1].fromFrame=21;b.beats[1].holdFrames=1;b.beats[1].actorSourceSpan=[5,6];
  b.beats[1].after=[{id:'intro',minGapFrames:0,maxGapFrames:0}];
  const p=P.plan(handles,b);
  assert.equal(p.state,'staged');assert.equal(P.attempt(p,0).cues[0].first,21);
  assert.deepEqual(p.selected.beats.map(x=>x.fromFrame),[24,25]);
  b.beats[1].actorSourceSpan=[9,10];
  const z=P.plan(handles,b);assert.equal(z.state,'blocked');
  assert.equal(P.attempt(z,0).reason,'no-compatible-causal-holds');
  assert.ok(P.attempt(z,0).cues.every(x=>x.eligibleStarts>0));assert.throws(()=>P.handoff(z),/fully staged/);
});
test('refuses incorrect eyelines and sampled cast overlap separately from clip absence',()=>{
  const d=make({guestYaw:0}),p=d.P.plan(d.handles,brief());
  assert.equal(p.state,'blocked');
  const w=d.P.frame(p,{frame:24,attempt:1});assert.equal(w.beats[0].reason,'partner-not-facing-actor');
  assert.equal(w.beats[0].partnerAngleDeg,180);
  const j=make({guest:[.2,0]}),b=brief();for(const e of b.beats)e.distanceM=[.05,3];
  const q=j.P.plan(j.handles,b);assert.equal(q.state,'blocked');
  const s=j.P.attempt(q,0);assert.equal(s.reason,'protected-cast-spacing-refused');assert.equal(s.firstSpacingFailure.distanceM,.2);
  assert.equal(s.firstSpacingFailure.frame,26);
});
test('delays an actor entrance to keep independently authored moving tracks out of each other’s sampled footprints',()=>{
  const {P,handles}=make({guideStride:.22,guestStride:-.22}),m=brief();
  m.actors.guide.sourceSpan=[0,6];m.actors.guest.sourceSpan=[0,6];
  m.actors.guest.starts=[20,24];m.actors.guest.preferred=20;
  m.beats=m.beats.slice(0,1);m.beats[0].distanceM=[.4,1.3];m.beats[0].fromFrame=22;m.beats[0].byFrame=25;
  const p=P.plan(handles,m);
  assert.equal(p.state,'staged',JSON.stringify(p));
  assert.equal(P.attempt(p,0).reason,'protected-cast-spacing-refused');
  assert.equal(P.attempt(p,0).firstSpacingFailure.frame,24);
  assert.equal(P.attempt(p,0).firstSpacingFailure.distanceM,.24);
  assert.equal(p.selected.starts.guest,24);
  assert.equal(p.selected.minimumSeparation.distanceM,.68);
  assert.deepEqual(P.frame(p,{frame:25}).actors.guest.joints.root.position,[1.78,0,1]);
});
test('compares accepted and refused proxies using exactly the scheduled co-present source hashes',()=>{
  const {P,handles,images}=make(),x=P.plan(handles,brief());
  assert.throws(()=>P.review(x,{attempt:0,frames:[27],proxy:view}),/explicit reviewFailed/);
  assert.throws(()=>P.review(x,{attempt:0,frames:[25],proxy:view,reviewFailed:true}),/does not invent an absent actor/);
  const a=P.review(x,{attempt:0,frames:[27,29],proxy:view,reviewFailed:true});
  const b=P.review(x,{frames:[24,26,27],proxy:view});
  assert.equal(a.state,'failed-ensemble-review');assert.equal(b.state,'staged-ensemble-review');
  assert.notEqual(a.sheetSha256,b.sheetSha256);
  for(const z of [a,b]){
    const im=images[z.image-1];assert.equal(im.via,'supplied-proxy');assert.equal(hash(Buffer.from(im.data,'base64')),z.sheetSha256);
    for(const t of z.tiles){
      const f=P.frame(x,{frame:t.frame,attempt:z.attempt});
      assert.equal(t.frameSha256,f.frameSha256);assert.equal(t.sources.guest,f.actors.guest.poseSha256);
    }
  }
});
test('held-out rotated stages and fractional clocks agree with an independent exhaustive timing oracle',()=>{
  const yaw=37,C=Math.cos(yaw*rad),U=Math.sin(yaw*rad),fps='24000/1001';
  const {P,handles}=make({guide:[-7,4],guest:[-7+2*C,4+2*U],guideYaw:yaw,guestYaw:180+yaw,fps});
  let seed=34191;
  const draw=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  let wins=0,misses=0;
  // Doesn't call EnsembleCue for expected results: independently exhaust both
  // raw phrase source mappings and both beat ranges incl. finish/gap boundaries.
  for(let k=0;k<48;k++){
    const m=brief(),N=20+k;
    m.clock.fps=fps;m.clock.firstFrame=N;
    m.actors.guide.starts=[N,N+1];m.actors.guide.preferred=N+1;
    m.actors.guest.starts=[N,N+2,N+4];m.actors.guest.preferred=N+4;
    const A=m.beats[0],B=m.beats[1],b2=draw(5)+2,g0=draw(3),g1=g0+draw(3);
    A.actorSourceSpan=[2,2+b2];A.fromFrame=N+draw(5);A.byFrame=A.fromFrame+draw(6)+1;A.holdFrames=1+draw(2);
    B.actorSourceSpan=[1,7];B.fromFrame=N+draw(6);B.byFrame=B.fromFrame+draw(7)+2;B.holdFrames=1+draw(2);
    B.after=[{id:'intro',minGapFrames:g0,maxGapFrames:g1}];
    const expected=[];
    for(const G of m.actors.guest.starts)for(const L of m.actors.guide.starts){
      function eligible(f,n,sourceStart,RANGES){
        for(let i=0;i<n;i++){
          const v=f+i,src=v-sourceStart;
          if(v<L||v>=L+12||v<G||v>=G+12||src<RANGES[0]||src>=RANGES[1])return false;
        }
        return true;
      }
      for(let f=A.fromFrame;f+A.holdFrames-1<=A.byFrame;f++)for(let q=B.fromFrame;q+B.holdFrames-1<=B.byFrame;q++){
        if(q-f-A.holdFrames<g0||q-f-A.holdFrames>g1)continue;
        if(!eligible(f,A.holdFrames,L,A.actorSourceSpan)||!eligible(q,B.holdFrames,G,B.actorSourceSpan))continue;
        expected.push({G,L,f,q,cost:(N+4-G)+(N+1-L)});
      }
    }
    expected.sort((a,b)=>a.cost-b.cost||a.G-b.G||a.L-b.L||a.f-b.f||a.q-b.q);
    const p=P.plan(handles,m),a=expected[0];
    if(!a){misses++;assert.equal(p.state,'blocked','held-out case '+k);continue;}
    wins++;assert.equal(p.state,'staged','held-out case '+k);
    assert.deepEqual([p.selected.starts.guest,p.selected.starts.guide,...p.selected.beats.map(x=>x.fromFrame)],[a.G,a.L,a.f,a.q]);
    const q=P.frame(p,{frame:a.f});assert.equal(q.clock.editorial.timeNumerator,a.f*1001);
    assert.equal(q.clock.editorial.timeDenominator,24000);assert.ok(q.beats[0].actorAngleDeg<1e-4);
  }
  assert.ok(wins>=10&&misses>=8,JSON.stringify({wins,misses}));
});
test('reports entrance budget exhaustion and rejects forged or mismatched actor receipts',()=>{
  const {P,handles}=make(),m=brief();m.limits={startTrials:1};
  const x=P.plan(handles,m);assert.equal(x.reason,'entrance-search-budget-exhausted');assert.equal(x.search.notTried,2);
  assert.throws(()=>P.frame({...x},{frame:24}),/original ensemble/);
  assert.throws(()=>P.plan({...handles,guest:{...handles.guest}},m),/original story audition/);
  assert.throws(()=>P.plan(new Proxy(handles,{ownKeys(){throw Error('must not run');}}),m),/actor handles/);
  m.clock.fps='25/1';assert.throws(()=>P.plan(handles,m),/same exact clock rate/);
});
test('public MCP composes two accepted roles and renders a bound co-presence sheet without game calls',async()=>{
  process.env.AUTEUR_PIPE='auteur-offline-ensemble-'+randomUUID();process.env.AUTEUR_DATA='/tmp/auteur-ensemble-data-'+randomUUID();process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?ensemble-cue');
  try{
    const h=await call('help',{goal:'ensembleCue.plan'});assert.match(h.content.map(x=>x.text??'').join('\n'),/ensembleCue\.plan/);
    const code='const actors={guide:storyCasting.audition('+JSON.stringify(actor('Guide motion',[0,0],0))+'),guest:storyCasting.audition('+
      JSON.stringify(actor('Guest motion',[2,0],180))+')}; const p=ensembleCue.plan(actors,'+JSON.stringify(brief())+'); if(p.state!=="staged")return p; const h=ensembleCue.handoff(p); const t=ensembleCue.review(p,{frames:[24,26,27],proxy:'+JSON.stringify(view)+'}); return {state:p.state,beats:h.beats.map(x=>x.fromFrame),sheet:t.sheetSha256,hash:h.sha256,executed:false};';
    const out=await call('run',{code});
    assert.equal(out._meta.requests,0);
    const s=out.content.find(c=>c.type==='text').text;assert.doesNotMatch(s,/truncated/i);
    assert.match(s,/"state":\s*"staged"/);
    const im=out.content.filter(c=>c.type==='image');assert.equal(im.length,1);
    assert.match(s,new RegExp(hash(Buffer.from(im[0].data,'base64'))));
  }finally{close();}
});
