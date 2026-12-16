import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {install} from '../../mcp/lang/modules/frame_fit.mjs';

const ff=install({GtaError:Error}).globals.frameFit;
const z=[0,0,0],all=[0,0,1,1],rad=Math.PI/180;
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const seed={
  aspect:16/9,
  subjects:{card:{min:[-.45,-.05,-.3],max:[.45,.05,.3],frame:{pos:[1,6,1],rot:[0,0,15]}}},
  stations:[{id:'floor',pos:[0,0,1],rotDeg:z,halfM:[2,1,1],lenses:[25,45]}],
  formats:{wide:{aspect:16/9,targets:{card:[.3,.25,.7,.75]}},
    reel:{aspect:9/16,targets:{card:[.12,.15,.88,.85]}}},
  keys:[{atS:0},{atS:2,eye:[.3,0,0],shifts:{card:[.7,0,0]}}],reserveM:.2,
};
const simple={
  aspect:1,subjects:{dot:{pos:[0,5,0]}},
  formats:{square:{aspect:1,targets:{dot:all}}},
  stations:[{id:'bay',pos:z,rotDeg:z,halfM:[12,12,12],lenses:[90]}],
};

test('inverts simultaneous delivery crops, not two camera positions',()=>{
  const p=ff.plan(seed);
  assert.equal(p.state,'planned');
  assert.equal(p.choice.fov,45);
  assert.equal(p.attempts[0].state,'blocked');
  assert.deepEqual(p.attempts[0].conflict.filter(x=>x.format==='reel').map(x=>x.atS),[2,0]);
  assert.ok(p.choice.reserveM>.49&&p.choice.reserveM<.5);
  const a=ff.frame(p,0),b=ff.frame(p,2);
  assert.deepEqual(b.formats.reel.view,b.view);
  near(b.view.pos[0]-a.view.pos[0],.3);
  near(b.boxes.card.pos[0]-a.boxes.card.pos[0],.7);
  near(b.formats.reel.crop[0],(1-(9/16)**2)/2);
  assert.equal(p.visualConfirmed,null);assert.equal(a.visualConfirmed,null);
  assert.equal(p.runtimeCamera,null);assert.equal(p.executed,false);
});

test('the optimal perturbation is a Euclidean ball, including depth, not a lateral allowance',()=>{
  const p=ff.plan(simple),expected=17/(1+Math.SQRT2);
  near(p.choice.reserveM,expected);
  near(p.choice.base[1],-12+expected);
  const d=p.choice.reserveM/Math.SQRT2;
  near(ff.frame(p,0,[d,d,0]).formats.square.bounds.dot[0],0);
  assert.equal(ff.plan({...simple,reserveM:expected+1e-5}).state,'blocked');
  assert.equal(ff.plan({...simple,reserveM:expected-1e-5}).state,'planned');
});

test('a joint travel conflict at an interior key is not rescued by equal subject travel',()=>{
  const k={atS:1,eye:[25,0,0],shifts:{dot:[25,0,0]}};
  const p=ff.plan({...simple,keys:[{atS:0},k,{atS:2}]});
  assert.equal(p.state,'blocked');
  assert.ok(p.attempts[0].conflict.some(c=>c.atS===1&&c.edge==='right-max'));
  assert.throws(()=>ff.frame(p,1),/original/);
});

test('an off-center crop must not be previewed as a re-aimed centered lens',()=>{
  const station={...simple.stations[0],halfM:z};
  const p=ff.plan({...simple,stations:[station],subjects:{dot:{pos:[2.5,5,0]}},
    formats:{side:{aspect:.5,anchor:[1,.5],targets:{dot:[.4,.4,.6,.6]}},
      flat:{aspect:2,targets:{dot:all}}}});
  const a=ff.frame(p,0).formats;
  assert.deepEqual(a.side.crop,[.5,0,1,1]);near(a.side.bounds.dot[0],.5);
  assert.equal(a.side.view,null);
  near(a.flat.view.fov,2*Math.atan(.5)/rad);
  near(a.flat.bounds.dot[0],.75);
});

test('a shifted crop can preserve secondary dressing outside the square crop if targeted only in wide',()=>{
  const locked={...simple.stations[0],halfM:z};
  const spec={aspect:2,subjects:{dot:{pos:[4,5,0]},sign:{pos:[-7,5,0]}},
    stations:[locked],formats:{wide:{aspect:2,targets:{dot:all,sign:all}},
      square:{aspect:1,anchor:[1,.5],targets:{dot:[.3,.3,.5,.7]}}}};
  const p=ff.plan(spec);
  assert.equal(p.state,'planned');
  const a=ff.frame(p,0);
  near(a.formats.wide.bounds.sign[0],.15);
  near(a.formats.square.bounds.dot[0],.4);
  assert.ok(!('sign' in a.formats.square.bounds));
  spec.formats.square.targets.sign=all;
  assert.equal(ff.plan(spec).state,'blocked');
});

test('incompatible marks identify both required formats rather than dropping a delivery',()=>{
  const p=ff.plan({...simple,formats:{l:{aspect:1,targets:{dot:[.1,.2,.3,.8]}},
    r:{aspect:1,targets:{dot:[.7,.2,.9,.8]}}}});
  assert.equal(p.state,'blocked');
  assert.deepEqual(new Set(p.attempts[0].conflict.map(c=>c.format).filter(Boolean)),new Set(['l','r']));
});

test('near and far planes apply to all corners; partial geometry cannot pass',()=>{
  for(const [y,edge] of [[.35,'near'],[9.7,'far']]){
    const p=ff.plan({...simple,subjects:{dot:{min:[-.01,-.4,-.01],max:[.01,.4,.01],frame:{pos:[0,y,0],rot:z}}},
      depthM:[.05,10],stations:[{...simple.stations[0],halfM:z}]});
    assert.equal(p.state,'blocked');
    assert.ok(p.attempts[0].conflict.some(c=>c.edge===edge));
  }
});

test('immutable solved geometry; no forged plans, unmodeled shifts or extrapolated camera',()=>{
  const spec=structuredClone(seed),p=ff.plan(spec),a=ff.frame(p,.5);
  spec.subjects.card.min[0]=-99;
  spec.keys[1].shifts.card[0]=55;
  p.choice.base[0]=999;p.choice.reserveM=100;
  const b=ff.frame(p,.5);
  assert.deepEqual(b,a);
  b.boxes.card.rotDeg[2]=80;b.view.pos[0]=999;b.formats.reel.crop[0]=-10;
  assert.deepEqual(ff.frame(p,.5),a);
  assert.throws(()=>ff.frame({...p},1),/original/);
  assert.throws(()=>ff.frame(p,1,[3,1,1]),/reserve/);
  assert.throws(()=>ff.frame(p,3),/outside/);
  assert.throws(()=>ff.plan({...seed,keys:[{atS:0,shifts:{ghost:z}}]}),/shifts/);
  assert.throws(()=>ff.plan({...seed,keys:[{atS:0},{atS:0}]}),/key times/);
  assert.throws(()=>ff.plan({...seed,formats:{bad:{aspect:1,targets:{card:[0,1,0,1]}}}}),/left/);
  assert.throws(()=>ff.plan({...seed,subjects:{...seed.subjects,skip:{pos:z}}}),/target every/);
  assert.throws(()=>ff.plan({...seed,stations:[{...seed.stations[0],halfM:[1,NaN,1]}]}),/half-extents/);
  assert.throws(()=>ff.plan({...seed,subjects:{card:{pos:[0,,0]}}}),/bounded/);
});

// Independent scalar inverse and forward rotations, without the spatial helpers.
function rotate(p,k,angle) {
  const a=(k+1)%3,b=(k+2)%3,c=Math.cos(angle*rad),s=Math.sin(angle*rad),q=[...p];
  q[a]=p[a]*c-p[b]*s;q[b]=p[a]*s+p[b]*c;return q;
}
const local=(v,[x,y,z])=>rotate(rotate(rotate(v,2,-z),0,-x),1,-y);
const world=(v,[x,y,z])=>rotate(rotate(rotate(v,1,y),0,x),2,z);
const plus=(p,q)=>p.map((v,i)=>v+q[i]);
const minus=(p,q)=>p.map((v,i)=>v-q[i]);
const scale=(v,s)=>v.map(x=>s*x);
function testBound(bounds,rect) {
  for(let i=0;i<4;i++) assert.ok((bounds[i]-rect[i])*(i<2?1:-1)>=-1e-8);
}

test('rotated, off-pivot moving boxes remain protected between keys with arbitrary 3D drift',()=>{
  let rng=5432;
  const rand=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32);
  const v=()=>[rand()-.5,rand()-.5,rand()-.5];
  for(let n=0;n<12;n++){
    const rotDeg=scale(v(),180),rot=scale(v(),270),pos=scale(v(),20);
    const card={min:[-.2,-.4,-.25],max:[.41,.2,.35],
      frame:{pos:plus(pos,world([0,8,0],rotDeg)),rot}};
    const eye=scale(v(),1.1),shift=scale(v(),1.5);
    const spec={...seed,subjects:{card},keys:[{atS:0},{atS:2,eye,shifts:{card:shift}}],
      stations:[{id:'test',pos,rotDeg,halfM:[2,2,2],lenses:[55]}]};
    const p=ff.plan(spec);
    assert.equal(p.state,'planned');
    for(let i=0;i<=60;i++){
      const drift=v(),u=i/60,q=ff.frame(p,2*u,scale(drift,p.choice.reserveM/Math.hypot(...drift)));
      for(const d of local(minus(q.view.pos,pos),rotDeg)) assert.ok(Math.abs(d)<2+1e-8);
      const pivot=plus(card.frame.pos,scale(shift,u)),projected=[];
      for(let j=0;j<8;j++){
        const point=plus(pivot,world(card.min.map((m,k)=>j>>k&1?card.max[k]:m),rot));
        const [x,y,z]=local(minus(point,q.view.pos),rotDeg);
        assert.ok(y>.05&&y<500);
        const size=2*y*Math.tan(55*rad/2);
        projected.push([.5+x/(size*9/16),.5-z/size]);
      }
      const xs=projected.map(x=>x[0]),ys=projected.map(x=>x[1]);
      const rect=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
      testBound(rect,seed.formats.reel.targets.card);
      rect.forEach((v,j)=>near(v,q.formats.reel.bounds.card[j]));
      testBound(q.formats.wide.bounds.card,seed.formats.wide.targets.card);
    }
  }
});

test('disconnected MCP: shared moving card from setLayout to master and portrait proxy images',async()=>{
  const name='auteur-frameFit-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const r=await call('run',{code:`
      const set=setLayout.plan({anchors:{stand:{pos:[0,0,0]}},
        assets:{display:{label:"mock card",source:"placeholder",box:{min:[-.45,-.05,-.3],max:[.45,.05,.3]}}},
        props:{card:{asset:"display",anchor:"stand",offset:[1,6,1],yawDeg:15}}});
      const p=frameFit.plan({...${JSON.stringify(seed)},subjects:{card:set.marks.card.box}});
      const s=frameFit.frame(p,1);
      const samples=[["wide",256,144],["reel",99,176]].map(([id,width,height])=>{
        const f=s.formats[id];
        const proxy=playblast.sheet({boxes:s.boxes,view:f.view,frames:[{atS:1}],focus:["card"],width,height});
        return {id,bounds:f.bounds.card,pixels:proxy.frames[0].focusRects[0],image:proxy.image};
      });
      return {choice:p.choice,live:p.visualConfirmed,samples};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);
    assert.equal(q.choice.fov,45);assert.equal(q.live,null);
    const images=r.content.filter(c=>c.type==='image');
    assert.equal(images.length,2);
    for(const image of images) assert.equal(Buffer.from(image.data,'base64').readUInt32BE(),0x89504e47);
    for(const {id,pixels,bounds} of q.samples){
      testBound(pixels,seed.formats[id].targets.card);
      bounds.forEach((v,i)=>near(v,pixels[i],.02));
    }
  } finally {close();}
});
