// Independent corner projection, interior-only crop failure and actual disconnected MCP integration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/handheld_design.mjs';
const h=install({GtaError:Error}).globals.handheld;
const z=[0,0,0],camera={pos:[0,0,0],target:[0,1,0],vfovDeg:45,aspect:1};
const base={
  durationS:2,camera,
  track:[[0,z,z],[2,[.10,.18,0],z]],
  shake:[[0,z,z],[1,[.1,0,0],[10,1,5]],[2,z,z]],
  styles:[{id:'raw',translate:1,rotate:1},{id:'held',translate:.25,rotate:[.25,.25,0]}],
  subjects:{sign:{pos:[-.25,5,0]}},
  windows:[{id:'read',fromS:0,toS:2,targets:{sign:{rect:[.35,.35,.55,.65]}}}],
};
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const cp=structuredClone;
const rad=Math.PI/180;
function independentAngles([x,y,z],[yaw,pitch,roll]) {
  const b=roll*rad,c=pitch*rad,d=yaw*rad;
  const x1=Math.cos(b)*x+Math.sin(b)*z,z1=-Math.sin(b)*x+Math.cos(b)*z;
  const y2=Math.cos(c)*y-Math.sin(c)*z1,z2=Math.sin(c)*y+Math.cos(c)*z1;
  return [Math.cos(d)*x1-Math.sin(d)*y2,Math.sin(d)*x1+Math.cos(d)*y2,z2];
}
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
const points=(x,y,z)=>x.flatMap(a=>y.flatMap(b=>z.map(c=>[a,b,c])));

test('uses the first protective motion gain without damping the nominal camera path',()=>{
  const p=h.plan(base);
  assert.equal(p.state,'planned');
  assert.equal(p.style,'held');
  assert.equal(p.attempts[0].state,'blocked');
  assert.equal(p.attempts[0].failure.edge,'right');
  assert.equal(p.runtimeCamera,null);
  assert.equal(p.visualConfirmed,null);
  const a=h.sample(p,[0,1,2]);
  assert.deepEqual(a.frames[2].pos,[.10,.18,0]);
  near(a.frames[1].pos[0],.075);
  near(a.frames[1].yawPitchRollDeg[0],2.5);
  assert.equal(a.frames[1].yawPitchRollDeg[2],0);
  assert.ok(a.frames.every(f=>f.regions[0].left>=.35&&f.regions[0].right<=.55));
  assert.throws(()=>h.sample(JSON.parse(JSON.stringify(p)),[0]),/original/);
});

test('both end rolls can frame a long sign while the unrolled interior clips both edges',()=>{
  const s={...base,track:undefined,
    shake:[[0,z,[0,0,-45]],[2,z,[0,0,45]]],styles:[{id:'one',translate:1,rotate:1}],
    subjects:{sign:{min:[-2,0,-.1],max:[2,0,.1],frame:{pos:[0,8,0],rot:z}}},
    windows:[{id:'read',fromS:0,toS:2,targets:{sign:{rect:[.23,.05,.77,.95]}}}],
  };
  for(const roll of [-45,45]) {
    const p=h.plan({...s,shake:[[0,z,[0,0,roll]],[2,z,[0,0,roll]]]});
    assert.equal(p.state,'planned');
    assert.ok(h.sample(p,[0]).frames[0].regions[0].left>.23);
  }
  const missed=h.plan(s);
  assert.equal(missed.state,'blocked');
  assert.equal(missed.attempts[0].failure.why,'projected-envelope-miss');
  near(missed.attempts[0].failure.atS,1);
});

test('holds guard depth and never demote a nominal path movement as if it were optional shake',()=>{
  const x={...base,track:[[0,z,z],[1,[0,5.08,0],z],[2,z,z]],
    shake:[[0,z,z],[2,z,z]],styles:[{id:'locked',translate:0,rotate:0}],subjects:{sign:{pos:[0,5,0]}}};
  const p=h.plan(x);
  assert.equal(p.state,'blocked');
  assert.equal(p.attempts[0].failure.edge,'near');
  const q=h.plan({...x,windows:[{...x.windows[0],fromS:0,toS:.25}]});
  assert.equal(q.state,'planned');
  assert.equal(h.sample(q,[1]).frames[0].regions.length,0);
  assert.deepEqual(h.sample(q,[1]).frames[0].pos,[0,5.08,0]);
});

test('a known lateral dolly can ride the depth plane without claiming unmodeled forward motion',()=>{
  const x={...base,shake:[[0,z,z],[2,z,z]],track:[[0,z,z],[2,[.12,0,0],z]],
    styles:[{id:'steady',translate:0,rotate:0}],subjects:{sign:{pos:[0,5,0]}},
    windows:[{id:'plane',fromS:0,toS:2,targets:{sign:{rect:[.35,.35,.65,.65],nearM:5}}}]};
  const p=h.plan(x);
  assert.equal(p.state,'planned');
  near(p.certified.marginM,0);
  assert.ok(p.tested<=2);
});

test('near horizon axes are validated; camera box inputs and sampled output cannot alter the saved result',()=>{
  const bad={...base,camera:{...camera,target:[0,0,1]}};
  assert.throws(()=>h.plan(bad),/nonparallel/);
  const s=cp(base);s.camera.target=[0,0,1];s.camera.up=[0,1,0];s.subjects.sign={pos:[0,0,5]};
  s.styles=[{id:'locked',translate:0,rotate:0}];s.track=undefined;
  const p=h.plan(s);
  assert.equal(p.state,'planned');
  s.subjects.sign.pos[2]=-10;
  const a=h.sample(p,[0]);
  assert.deepEqual(a.frames[0].forward,[0,0,1]);
  a.frames[0].pos[2]=500;
  assert.equal(h.sample(p,[0]).frames[0].pos[2],0);
  assert.ok(h.sample(p,[0]).frames[0].regions[0].minDepthM>4.9);
});

test('dense independent projections agree with certified sweeps across compound translation and rotation',()=>{
  let seed=119382,yes=0,no=0;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let n=0;n<65;n++) {
    const start=Array.from({length:3},()=>rand()*12-6),end=Array.from({length:3},()=>rand()*26-13);
    const shift=Array.from({length:3},()=>rand()*.45-.225),half=n%3===0?.34:rand()*.13+.055;
    const rect=[.5-half,n%3===0?.21:.32,.5+half,n%3===0?.79:.68], w={id:'inside',fromS:0,toS:2,targets:{sign:{rect}}};
    const s={durationS:2,camera:{...camera,aspect:1.55},shake:[[0,z,start],[2,shift,end]],
      styles:[{id:'raw',translate:1,rotate:1}],
      subjects:{sign:{min:[-.25,-.1,-.28],max:[.25,.1,.28],frame:{pos:[.3,4,0],rot:z}}},windows:[w]};
    const p=h.plan(s), scene=points([.05,.55],[3.9,4.1],[-.28,.28]);
    const yesAt=(t)=>{
      const angle=start.map((x,j)=>x+(end[j]-x)*t),q=shift.map(v=>v*t);
      const [R,F,U]=[[1,0,0],[0,1,0],[0,0,1]].map(v=>independentAngles(v,angle)),tan=Math.tan(45*rad/2);
      return scene.every(x=>{
        const rel=x.map((v,i)=>v-q[i]),d=dot(rel,F),u=.5+dot(rel,R)/(2*d*1.55*tan),v=.5-dot(rel,U)/(2*d*tan);
        return d>=.05&&u>=rect[0]-1e-8&&u<=rect[2]+1e-8&&v>=rect[1]-1e-8&&v<=rect[3]+1e-8;
      });
    };
    if(p.state==='planned') {
      yes++;
      for(let j=0;j<=640;j++) assert.ok(yesAt(j/640),'false safety '+n+' at '+j);
    } else if(p.state==='blocked') {
      no++;
      assert.ok(!yesAt(p.attempts[0].failure.atS/2),'nonviolating counterexample '+n);
    }
  }
  assert.ok(yes>12&&no>12,yes+' vs '+no);
});

test('actual disconnected MCP preserves a narrow title mark while retaining restrained shake around a nominal push',async()=>{
  const name='auteur-handheld-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const r=await call('run',{code:`
      const set=setLayout.plan({anchors:{stage:{pos:[0,0,0]}},
        assets:{card:{label:"mock sign",source:"placeholder",box:{min:[-.25,-.07,0],max:[.25,.07,.45]}},
          bust:{label:"mock exhibit",source:"placeholder",box:{min:[-.22,-.18,0],max:[.22,.18,.9]}}},
        props:{title:{asset:"card",anchor:"stage",offset:[-.55,6,1.18],yawDeg:12},
          exhibit:{asset:"bust",anchor:"stage",offset:[1.5,9,.9],yawDeg:28}}});
      const z=[0,0,0], m=handheld.plan({durationS:2,
        camera:{pos:[0,0,1.4],target:[0,1,1.4],vfovDeg:45,aspect:1.78},
        track:[[0,z,z],[2,[.15,.3,0],z]],shake:[[0,z,z],[1,[.15,.05,0],[10,0,5]],[2,z,z]],
        styles:[{id:"rough",translate:1,rotate:1},{id:"restrained",translate:.3,rotate:[.25,.25,0]}],
        subjects:{title:set.marks.title.box,exhibit:set.marks.exhibit.box},
        windows:[{id:"read",fromS:0,toS:2,targets:{title:{rect:[.35,.32,.52,.65]},exhibit:{rect:[.4,.28,.84,.72]}}}]});
      return {p:m,frames:handheld.sample(m,[0,1,2]).frames};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);
    assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);
    assert.equal(q.p.style,'restrained');
    assert.equal(q.p.attempts[0].state,'blocked');
    assert.equal(q.p.visualConfirmed,null);
    assert.deepEqual(q.frames[2].pos,[.15,.3,1.4]);
    assert.equal(q.frames[1].yawPitchRollDeg[2],0);
    assert.ok(q.frames.every(f=>f.regions.find(x=>x.role==='title').right<=.52));
  } finally {close();}
});
