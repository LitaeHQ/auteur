import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {api,install} from '../../mcp/lang/modules/view_window.mjs';
const {viewWindow:v}=install({GtaError:Error}).globals;
const approx=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' ≠ '+b);
const standard=()=>({
  durationS:2,
  views:{straight:{pos:[0,0,1.3],rotDeg:[0,0,0],fov:60},side:{pos:[3,0,1.3],rotDeg:[0,0,0],fov:60}},
  targets:{actor:{pos:[0,6,1.3],marks:{face:[0,0,0]}}},
  blockers:{wing:{keys:[[0,[-1,3,1.3]],[2,[1,3,1.3]]],min:[-.09,-.1,-.5],max:[.09,.1,.5]}},
  beats:{line:{fromS:0,toS:2,must:['actor:face']}},
});
const classAt=(windows,t)=>windows.find(w=>(t>w.fromS||t===w.fromS&&w.includesFrom)&&
  (t<w.toS||t===w.toS&&w.includesTo))?.state;

test('a moving wing only blocks between keys, and the next authored camera covers the whole beat',()=>{
  const b=standard(), p=v.plan(b);
  assert.equal(p.state,'planned',JSON.stringify(p));
  assert.equal(p.view,'side');
  assert.equal(p.attempts[0].view,'straight');
  assert.equal(p.attempts[0].beats[0].firstFailure.blocked[0].blocker,'wing');
  const q=v.audit(b,{view:'straight',beat:'line'});
  assert.equal(q.state,'blocked');
  assert.deepEqual(q.windows.map(w=>w.state),['visible','blocked','visible']);
  approx(q.windows[1].fromS,.908);
  approx(q.windows[1].toS,1.092);
  assert.equal(q.windows[1].includesFrom,true);
  assert.equal(q.windows[1].includesTo,true);
  approx(q.beats[0].totalVisibleS,1.816);
  const page=v.audit(b,{view:'straight',beat:'line',from:1,limit:1});
  assert.equal(page.next,2);
  assert.deepEqual(page.windows,[q.windows[1]]);
  assert.equal(p.visualConfirmed,null);
});

test('visible endpoints of a camera truck do not excuse the passage through a fixed prop ray',()=>{
  const b=standard();
  b.views={truck:{keys:[[0,[-1.5,0,1.3]],[2,[1.5,0,1.3]]],fov:60}};
  b.blockers.wing={...b.blockers.wing,pos:[0,3,1.3]};
  delete b.blockers.wing.keys;
  b.padM=0;
  const p=v.audit(b,{view:'truck',beat:'line'});
  assert.equal(p.state,'blocked');
  assert.equal(classAt(p.windows,0),'visible');
  assert.equal(classAt(p.windows,1),'blocked');
  assert.equal(classAt(p.windows,2),'visible');
  const edited=structuredClone(b);
  edited.blockers.wing.pos[1]=7;
  assert.equal(v.audit(edited,{view:'truck',beat:'line'}).state,'checked','the silhouette is beyond the marker');
});

test('a quadratic ray/slab coincidence gives exact entry and exit with concurrent subject and blocker motion',()=>{
  const b={
    durationS:1,padM:0,views:{front:{pos:[0,0,0],fov:100}},
    targets:{actor:{keys:[[0,[0,5,0]],[1,[2,3,0]]],marks:{seal:[0,0,0]}}},
    blockers:{leaf:{keys:[[0,[.35,3,0]],[1,[.75,2.4,0]]],min:[-.09,-.09,-.2],max:[.09,.09,.2]}},
    beats:{all:{fromS:0,toS:1,must:['actor:seal']}}
  };
  const out=v.audit(b,{view:'front',beat:'all'});
  assert.equal(out.state,'blocked',JSON.stringify(out));
  assert.deepEqual(out.windows.map(x=>x.state),['visible','blocked','visible']);
  const root=c=>(4.7-Math.sqrt(4.7**2-4*.4*c))/(2*.4);
  approx(out.windows[1].fromS,root(1.3));
  approx(out.windows[1].toS,root(2.2));
  for(let i=0;i<101;i++){
    const u=i/100, x=2*u, y=5-2*u, far=3.09-.6*u, near=2.91-.6*u;
    const min=.26+.4*u, max=.44+.4*u;
    const shadow=x*far/y>=min&&x*near/y<=max;
    assert.equal(classAt(out.windows,u),shadow?'blocked':'visible');
  }
});

test('a tenth-millisecond crossing after a non-aligned motion key cannot disappear between frames',()=>{
  const b=standard();
  b.durationS=1;b.padM=0;
  b.blockers.wing={keys:[[0,[-49,3,1.3]],[.17,[-24.3777,3,1.3]],[1,[58.6223,3,1.3]]],
    min:[-.005,-.1,-.25],max:[.005,.1,.25]};
  b.beats.line.toS=1;
  const r=v.audit(b,{view:'straight',beat:'line'});
  assert.equal(r.state,'blocked',JSON.stringify(r));
  assert.equal(r.windows.length,3);
  approx(r.windows[1].fromS,.413727);
  approx(r.windows[1].toS,.413827);
  approx(r.windows[1].toS-r.windows[1].fromS,.0001);
  assert.equal(r.windows[1].toNs-r.windows[1].fromNs,100_000);
});

test('an isolated corner tangency cannot be rounded away as a fully clear closed beat',()=>{
  const q=.2*6/3.1;
  const b={
    durationS:1,padM:0,views:{front:{pos:[0,0,0],fov:60}},
    targets:{plate:{keys:[[0,[q-.25,6,q+.25]],[1,[q+.25,6,q-.25]]],marks:{seal:[0,0,0]}}},
    blockers:{corner:{pos:[0,0,0],min:[.2,3,.2],max:[.6,3.1,.6]}},
    beats:{touch:{fromS:0,toS:1,must:['plate:seal']}}
  };
  const p=v.audit(b,{view:'front',beat:'touch'});
  assert.equal(p.state,'blocked',JSON.stringify(p));
  assert.equal(p.windows.length,3,JSON.stringify(p));
  assert.equal(p.windows[1].state,'blocked');
  approx(p.windows[1].fromS,.5);
  approx(p.windows[1].toS,.5);
  assert.equal(p.windows[1].includesFrom,true);
  assert.equal(p.windows[0].includesTo,false);
  assert.equal(p.windows[2].includesFrom,false);
  approx(p.beats[0].totalVisibleS,1);
});

test('cropped marks and exact-time beats enforce named rules rather than percentage guesses',()=>{
  const b=standard();
  delete b.blockers;
  b.views={front:{pos:[0,0,1.3],fov:60,safe:[.2,.15,.8,.85]}};
  b.targets={actor:{keys:[[0,[0,3,1.3]],[2,[3,3,1.3]]],marks:{face:[0,0,0],inner:[-.45,0,0],upper:[0,0,.4]}}};
  b.beats={
    early:{fromS:.35,toS:.35,must:['actor:face']},
    late:{fromS:1.04,toS:1.23,must:['actor:inner'],pool:['actor:face','actor:upper'],minPool:1},
    closing:{fromS:1.8,toS:2,must:['actor:face']},
  };
  const out=v.audit(b,{view:'front'});
  assert.deepEqual(out.beats.map(k=>k.visibleContinuously),[true,true,false],JSON.stringify(out));
  assert.equal(out.beats[2].firstFailure.blocked[0].part,'framing');
  assert.equal(out.beats[2].firstFailure.blocked[0].edge,'right');
  assert.equal(v.audit(b,{view:'front',beat:'early'}).windows[0].fromS,.35);
  const next=structuredClone(b);
  next.beats.late.fromS=1.27;next.beats.late.toS=1.4;
  const late=v.audit(next,{view:'front',beat:'late'});
  assert.equal(late.state,'blocked');
  assert.deepEqual(late.beats[0].firstFailure.mustMiss,[]);
  assert.equal(late.beats[0].firstFailure.poolVisible,0);
});

test('rolling the authored camera and rotating a translating blade both change which marker is covered',()=>{
  const b=standard();
  b.views={front:{pos:[0,0,1.3],rotDeg:[0,90,0],fov:50,safe:[.28,.25,.72,.75]}};
  b.targets.actor.marks={upper:[0,0,.8],side:[.5,0,0],low:[0,0,-.55]};
  b.blockers.wing={keys:[[0,[-1,3,1.3]],[2,[1,3,1.3]]],rotDeg:[0,50,24],min:[-.09,-.29,-.45],max:[.09,.29,.45]};
  b.beats={move:{fromS:.7,toS:1,must:['actor:upper'],pool:['actor:side','actor:low'],minPool:1}};
  const t=v.audit(b,{view:'front',beat:'move'});
  assert.equal(t.state,'checked',JSON.stringify(t));
  b.blockers.wing.rotDeg=[0,0,0];b.blockers.wing.max[2]=.75;
  assert.equal(v.audit(b,{view:'front',beat:'move'}).state,'blocked');
  const c=structuredClone(b);c.blockers.wing={pos:[0,0,1.3],min:[-.2,-.25,-.2],max:[.2,.25,.2]};
  assert.equal(v.audit(c,{view:'front',beat:'move'}).beats[0].firstFailure.blocked[0].part,'cameraInside');
});

test('trim the motion to the target beat, cap work conservatively, and reject malformed paths',()=>{
  const b=standard();
  b.beats.line.fromS=1.2;
  const p=v.plan(b);
  assert.equal(p.state,'planned');assert.equal(p.view,'straight');
  assert.equal(p.untried,1);
  assert.equal(v.plan({...b,maxWork:1}).state,'inconclusive');
  assert.equal(v.audit({...b,maxWork:1},{view:'straight'}).windows,null);
  const bad=structuredClone(b);
  bad.blockers.wing.keys[0][0]=.1;
  assert.throws(()=>v.plan(bad),/spanning 0/);
  const alias=structuredClone(b);
  alias.beats.line.pool=['actor:face'];
  assert.throws(()=>v.plan(alias),/distinct qualified/);
  let opened=false;const getter={...b};Object.defineProperty(getter,'views',{get(){opened=true;return b.views;},enumerable:true});
  assert.throws(()=>v.plan(getter),/not getters/);
  assert.equal(opened,false);
});

test('real disconnected MCP gates a fresh moving shot and audits the losing camera with no addon calls',{timeout:45_000},async()=>{
  const id='auteur-view-window-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try{
    for(const {name,sig} of api){
      const h=(await call('help',{goal:name})).content[0].text;
      assert.ok(h.includes(sig),h.slice(0,600));
    }
    const r=await call('run',{code:'const q='+JSON.stringify(standard())+';const p=viewWindow.plan(q);'+
      'const a=viewWindow.audit(q,{view:"straight",beat:"line"});return {mode:p.state,view:p.view,audit:a.state,'+
      'windows:a.windows.map(w=>[w.state,w.fromS,w.toS]),obstacle:a.beats[0].firstFailure.blocked[0].blocker,visual:p.visualConfirmed};'});
    const msg=r.content[0].text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const out=JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
    assert.deepEqual(out,{mode:'planned',view:'side',audit:'blocked',windows:[
      ['visible',0,.908],['blocked',.908,1.092],['visible',1.092,2]],obstacle:'wing',visual:null});
  }finally{close();}
});
