import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/action_match.mjs';

const {actionMatch:{suggest}}=install(new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');
  return o[k];
}})).globals;
const pose=(x,rz=0,y=0,z=1)=>({pos:[x,y,z],rotDeg:[0,0,rz]});
const frame=(x,t,{read=4,rz=0,y=0,z=1,other,point}={})=>({
  startMs:t,endMs:t+read,poses:{lead:pose(x,rz,y,z),...other},...(point===undefined?{}:{point})
});
const view={pos:[0,-6,1],target:[0,0,1],fov:48};
const near={pos:[2,-5,2],target:[0,0,1],fov:38};
const opposite={pos:[0,5,1],target:[0,0,1],fov:48};
const shots=(a,b,options={})=>({
  roles:['lead'],lead:'lead',outgoing:{view,frames:a},incoming:{view:near,frames:b},...options
});
function exact(a,b,options={}) {
  const x=shots(a,b,options);
  x.outgoing.window=[a[1].startMs,a[1].endMs+1];
  x.incoming.window=[b[0].startMs,b[0].endMs+1];
  return x;
}
const pair=(oa={},ia={})=>[[frame(-.4,100,oa),frame(0,200,oa)],[frame(0,1200,ia),frame(.4,1300,ia)]];

test('choose matching action between independent takes and keep footage/reliability conclusions open',()=>{
  const [a,b]=pair();
  const t=suggest(exact(a,b));
  assert.equal(t.state,'candidates');
  assert.equal(t.evidence.clockAlignment,'separate-original-timebases');
  assert.equal(t.runtimeTrusted,false);
  assert.equal(t.executed,false);
  assert.equal(t.manualVerdict,null);
  assert.equal(t.semanticVerdict,null);
  const c=t.candidates[0];
  assert.deepEqual(c.outgoing,{index:1,timeMs:[200,204],supportIndex:0,motionSpanMs:[96,104],speedMps:[3.84615,4.16667]});
  assert.deepEqual(c.incoming.timeMs,[1200,1204]);
  assert.equal(c.metrics.worldAngleDeg,0);
  assert.ok(c.metrics.screenAngleDeg>0&&c.metrics.screenAngleDeg<10);
  assert.ok(c.metrics.incomingOutgoingSpeed[0]<1&&c.metrics.incomingOutgoingSpeed[1]>1);
  assert.equal(t.comparisons.supported,1);
});

test('same world action can reverse screen direction with a camera on the wrong side',()=>{
  const s=exact(...pair()); s.incoming.view=opposite;
  const r=suggest(s);
  assert.equal(r.state,'contradicted');
  assert.equal(r.comparisons.counts['world-direction'],0);
  assert.equal(r.comparisons.counts['screen-direction'],1);
  assert.equal(r.comparisons.first['screen-direction'].metric,180);
});

test('opposing world action is not rescued by the incoming camera reversing it a second time',()=>{
  const [a]=pair();
  const s=exact(a,[frame(0,1200),frame(-.4,1300)]);
  s.incoming.view=opposite;
  const r=suggest(s);
  assert.equal(r.state,'contradicted');
  assert.deepEqual(r.comparisons.first['world-direction'],{outgoing:1,incoming:0,metric:180});
  assert.equal(r.comparisons.counts['screen-direction'],0);
});

test('unread support, overlong gaps and offscreen endpoints do not become matches',()=>{
  for(const [mutate,key] of [
    [s=>delete s.outgoing.frames[0].poses,'missing-read'],
    [s=>{s.outgoing.frames[0].startMs=0;s.outgoing.frames[0].endMs=2;s.limits={maxBracketMs:150};},'motion-gap'],
    [s=>{s.outgoing.frames[0].poses.lead.pos[0]=-50;},'screen-point-outside'],
    [s=>{s.outgoing.frames[0].poses.lead.pos=[0,0,1];},'world-motion-too-small'],
    [s=>{s.outgoing.frames[0].poses.lead.pos=[0,-.8,1];},'screen-motion-too-small'],
    [s=>{s.outgoing.frames[0].endMs=199.9;},'motion-time-uncertain'],
  ]) {
    const s=exact(...pair()); mutate(s);
    const r=suggest(s);
    assert.equal(r.state,'inconclusive',key);
    assert.equal(r.evidence.outgoing.issues[key],1,key);
    assert.equal(r.comparisons.compared,0,key);
  }
});

test('cut windows do not adopt straddling samples or assume an unavailable side',()=>{
  const s = exact(...pair());
  s.outgoing.window=[201,210];
  assert.equal(suggest(s).evidence.outgoing.issues['cut-window-boundary'],1);
  s.outgoing.window=[99,105];
  assert.equal(suggest(s).evidence.outgoing.issues['missing-neighbor'],1);
  s.outgoing.window=[150,160];
  assert.equal(suggest(s).comparisons.possible,0);
  assert.equal(suggest(s).state,'inconclusive');
});

test('bracketed speed overlap is undecided while disjoint speeds give a specific contradiction',()=>{
  let s=exact(...pair({read:25},{read:25}));
  let r=suggest(s);
  assert.equal(r.state,'inconclusive');
  assert.equal(r.comparisons.counts['speed-uncertain'],1);
  assert.deepEqual(r.comparisons.first['speed-uncertain'].metric,[.6,1.66667]);
  s=exact(...pair());
  s.incoming.frames[1].startMs=1220; s.incoming.frames[1].endMs=1220;
  r=suggest(s);
  assert.equal(r.state,'contradicted');
  assert.equal(r.comparisons.counts['speed-ratio'],1);
  assert.equal(r.comparisons.counts['speed-uncertain'],0);
});

test('match whole supplied role poses and compare circular heading with a proper rotation',()=>{
  const otherA={prop:pose(.6,179,3)},otherB={prop:pose(.6,-179,3)};
  let s=exact(...pair({other:otherA},{other:otherB}),{roles:['lead','prop']});
  let r=suggest(s);
  assert.equal(r.state,'candidates');
  assert.equal(r.candidates[0].metrics.maxRotationDeg,2);
  assert.equal(r.candidates[0].metrics.rotationRoleIndex,1);
  otherB.prop=pose(.6,25,-.2);
  s.incoming.frames[0].poses.prop=otherB.prop;
  r=suggest(s);
  assert.equal(r.state,'contradicted');
  assert.equal(r.comparisons.counts['role-position'],1);
  assert.equal(r.comparisons.counts['role-rotation'],1);
  assert.equal(r.comparisons.first['role-position'].metric,3.2);
});

test('a gesture landmark enables a cut while the actor root stays stationary',()=>{
  const a=[frame(0,100,{point:[-.3,.2,1.4]}),frame(0,200,{point:[0,.2,1.4]})];
  const b=[frame(0,1200,{point:[0,.2,1.4]}),frame(0,1300,{point:[.3,.2,1.4]})];
  const s=exact(a,b);
  assert.equal(suggest(s).state,'inconclusive');
  s.pointSource='landmark';
  assert.equal(suggest(s).state,'candidates');
  b[0].point[1]+=.22; b[1].point[1]+=.22;
  const jump=suggest(s);
  assert.equal(jump.state,'contradicted');
  assert.equal(jump.comparisons.first['landmark-position'].metric,.22);
  delete b[0].point;
  assert.equal(suggest(s).evidence.incoming.issues['missing-read'],1);
});

test('position along the screen can optionally disqualify an otherwise usable angle change',()=>{
  const s=exact(...pair());
  s.incoming.view={pos:[0,-6,1],target:[1,0,1],fov:48};
  const u=suggest(s);
  assert.equal(u.state,'candidates');
  assert.ok(u.candidates[0].metrics.screenJump>.09);
  s.limits={screenJumpMax:.05};
  assert.equal(suggest(s).comparisons.counts['screen-jump'],1);
});

test('bounded wire format retains choices and preserves unknown gaps even with contrary measured alternatives',()=>{
  const [a,b]=pair();
  const s=shots(a,b);
  s.incoming.view=opposite;
  const t=suggest(s);
  assert.equal(t.state,'inconclusive');
  assert.equal(t.comparisons.contradictions,1);
  assert.equal(t.comparisons.possible,4);
  const make=(offset)=>Array.from({length:32},(_,i)=>frame((i-16)*.08,offset+i*100));
  const large=suggest(shots(make(200),make(5000),{limit:8,limits:{positionM:1}}));
  assert.equal(large.state,'candidates');
  assert.equal(large.comparisons.possible,1024);
  assert.equal(large.comparisons.compared,961);
  assert.equal(large.candidates.length,8);
  assert.ok(JSON.stringify(large,null,2).length<12000);
});

test('reject malformed or excessive inputs without echoing private fields',()=>{
  const fail=(mutate,issue)=>{
    const s=exact(...pair()); mutate(s);
    assert.throws(()=>suggest(s),e=>issue.test(e.message)&&!e.message.includes('PRIVATE'));
  };
  fail(s=>{s.outgoing.frames[0].PRIVATE=true;},/unexpected frame/);
  fail(s=>{s.outgoing.frames.push(...Array(32));},/2\.\.32 frames/);
  fail(s=>{s.outgoing.frames[1].startMs=104;},/ordered and non-overlapping/);
  fail(s=>{s.outgoing.view={...view,roll:12};},/zero-roll/);
  fail(s=>{s.outgoing.view={...view,target:[0,-6,12]};},/nonvertical/);
  fail(s=>{s.outgoing.frames[0].poses.lead.pos=[0,,0];},/bounded pos/);
  fail(s=>{s.limit=9;},/1\.\.8/);
  fail(s=>{s.roles=['lead','constructor'];},/distinct named roles/);
  let accessed=0;
  fail(s=>{Object.defineProperty(s.outgoing.frames[0],'poses',{get(){accessed++}});},/plain value/);
  fail(s=>{s.incoming.frames=new Proxy(s.incoming.frames,{get(){accessed++}});},/2\.\.32 frames/);
  assert.equal(accessed,0);
});

test('use real offline MCP to carry a newly authored coverage angle into an action matching decision',async()=>{
  const name='auteur-action-match-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?action-match');
  try {
    const help=await call('help',{goal:'actionMatch.suggest'});
    assert.match(help.content[0].text,/Rank editorial cut pairs/);
    const code=`
      // A stage manager opens a gate just as a groundskeeper picks up
      // the moving swing in another angle. These are invented origins.
      const views=[
        {pos:[0,-6,1],target:[0,0,1],fov:48},
        {pos:[2,-5,2],target:[0,0,1],fov:38},
        {pos:[0,5,1],target:[0,0,1],fov:48}
      ];
      const edit=coverage.edit({boxes:{keeper:{min:[-.25,-.25,0],max:[.25,.25,1.8],frame:{pos:[0,0,0],rot:[0,0,0]}}},views,
        beats:[{at:0,roles:["keeper"],view:0},{at:1,roles:["keeper"],view:1,join:"cut"}],duration:2});
      const row=(x,t)=>({startMs:t,endMs:t+4,poses:{keeper:{pos:[x,0,1],rotDeg:[0,0,0]}}});
      const outgoing={view:views[edit.beats[0].view],frames:[row(-.4,900),row(0,1000)],window:[995,1015]};
      const incoming={view:views[edit.beats[1].view],frames:[row(0,5700),row(.4,5800)],window:[5695,5715]};
      const args={roles:["keeper"],lead:"keeper",outgoing,incoming};
      return { edit:edit.state, choices:actionMatch.suggest(args),
        wrong:actionMatch.suggest({...args,incoming:{...incoming,view:views[2]}}).state };`;
    const result=await call('run',{code});
    const text=result.content.find(c=>c.type==='text').text;
    assert.ok(!result.isError,text);
    assert.equal(result._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(text,/\(cut:|nested too deep/);
    const parsed=JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n(')));
    assert.equal(parsed.edit,'planned');
    assert.equal(parsed.choices.state,'candidates');
    assert.equal(parsed.choices.semanticVerdict,null);
    assert.equal(parsed.choices.candidates[0].outgoing.index,1);
    assert.equal(parsed.wrong,'contradicted');
  } finally { close(); }
});
