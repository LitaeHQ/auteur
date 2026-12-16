import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {inflateSync,crc32} from 'node:zlib';
import {api,install} from '../../mcp/lang/modules/stereo_rig.mjs';
import {install as render} from '../../mcp/lang/modules/playblast.mjs';

const z=[0,0,0],rad=Math.PI/180;
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const sr=install({GtaError:Error}).globals.stereoRig;
const point=y=>({pos:[0,y,0]});
const base={view:{pos:z,rotDeg:z,fov:90,aspect:1},subjects:{near:point(2),far:point(10)},
  baselineM:[.01,.5],convergenceM:[1,20],disparity:[-.01,.02]};

test('both ends of a signed disparity envelope determine the maximum baseline',()=>{
  const p=sr.plan(base);
  assert.equal(p.state,'planned');
  near(p.choice.baselineM,.15);near(p.choice.convergenceM,30/7);
  assert.deepEqual(p.choice.limit.map(w=>w.edge),['positive-disparity','negative-disparity']);
  const f=sr.frame(p,0);
  assert.deepEqual(f.left.rotDeg,f.right.rotDeg);
  near(f.right.pos[0]-f.left.pos[0],.15);
  near(f.left.opticalCenter[0],.49125);near(f.right.opticalCenter[0],.50875);
  near(f.bounds.near.disparity[0],.02);near(f.bounds.far.disparity[0],-.01);
  assert.equal(f.executed,false);assert.equal(f.visualConfirmed,null);assert.equal(f.runtimeCamera,null);
  const larger=sr.plan({...base,baselineM:[.155,.5]});
  assert.equal(larger.state,'blocked');near(larger.maxBaselineM,.15);
  assert.equal(larger.requiredBaselineM,.155);
});

test('the convergence plane has zero disparity and zero vertical offset without toe-in',()=>{
  const p=sr.plan({...base,subjects:{mark:{pos:[1,5,1.3]}},convergenceM:[5,5],
    baselineM:[.1,.4]});
  const f=sr.frame(p,0);
  near(p.choice.baselineM,.4);near(p.choice.convergenceM,5);
  f.bounds.mark.left.forEach((v,i)=>near(v,f.bounds.mark.right[i]));
  near(f.bounds.mark.left[0],.6);near(f.bounds.mark.left[1],.37);
});

test('framing, depth and convergence bounds are independent constraints',()=>{
  const o={...base,subjects:{near:{pos:[.399,2,0],rect:[.2,.2,.6,.8]},far:point(10)}};
  let p=sr.plan(o);
  assert.equal(p.state,'planned');
  near(p.choice.baselineM,.0525);
  assert.ok(p.choice.limit.some(w=>w.role==='near'&&w.edge==='right'));
  p=sr.plan({...base,convergenceM:[10,10]});
  near(p.choice.baselineM,.1);
  assert.ok(p.choice.limit.some(w=>w.edge==='convergence-near'));
  p=sr.plan({...base,subjects:{near:{min:[-.1,-.3,-.1],max:[.1,.3,.1],frame:{pos:[0,.3,0],rot:z}}}});
  assert.equal(p.issues[0].edge,'near');
  p=sr.plan({...base,subjects:{far:point(12)},farM:11});
  assert.equal(p.issues[0].edge,'far');
  p=sr.plan({...base,subjects:{near:{pos:[1,2,3]}}});
  assert.equal(p.issues[0].edge,'top');
});

test('interior key can shrink baseline even when both endpoint views would work',()=>{
  const p=sr.plan({...base,keys:[{atS:0},{atS:1,shifts:{near:[0,-1.2,0]}},{atS:2}]});
  near(p.choice.baselineM,2*.03/(1/.8-1/10));
  assert.equal(p.choice.limit[0].atS,1);
  near(sr.frame(p,2).bounds.near.disparity[0],0.00043478260869565);
  near(sr.frame(p,1).bounds.near.disparity[0],.02);
});

test('valid planar mono case, point-only cannot render, no forged or mutable recipes',()=>{
  const only=sr.plan({...base,subjects:{near:{pos:[0,2,0],rect:[.5,.4,.7,.6]},
    far:{pos:[0,10,0],rect:[.5,.4,.7,.6]}},baselineM:[0,.4]});
  assert.equal(only.choice.baselineM,0);
  assert.throws(()=>sr.preview(only,0,{width:128,height:128}),/at least one box/);
  const s=structuredClone(base),p=sr.plan(s),a=sr.frame(p,0);
  s.subjects.near.pos[1]=-5;p.choice.opticalCenters.left[0]=1;
  assert.deepEqual(sr.frame(p,0),a);
  a.left.pos[0]=-9;a.bounds.near.left[0]=-3;
  assert.notDeepEqual(sr.frame(p,0),a);
  assert.throws(()=>sr.frame(structuredClone(p),0),/original/);
  assert.throws(()=>sr.frame(p,.5),/outside/);
  assert.throws(()=>sr.plan({...base,disparity:[.01,.02]}),/containing zero/);
  assert.throws(()=>sr.plan({...base,keys:[{atS:0},{atS:.5,shifts:{bogus:z}}]}),/unknown|unexpected/);
  assert.throws(()=>sr.plan({...base,subjects:{bad:{pos:[0,,0]}}}),/finite/);
});

function rotate(p,k,angle) {
  const a=(k+1)%3,b=(k+2)%3,c=Math.cos(angle*rad),s=Math.sin(angle*rad),q=[...p];
  q[a]=p[a]*c-p[b]*s;q[b]=p[a]*s+p[b]*c;return q;
}
const local=(v,[x,y,z])=>rotate(rotate(rotate(v,2,-z),0,-x),1,-y);
const world=(v,[x,y,z])=>rotate(rotate(rotate(v,1,y),0,x),2,z);
const plus=(p,q)=>p.map((v,i)=>v+q[i]);
const minus=(p,q)=>p.map((v,i)=>v-q[i]);
const scale=(v,s)=>v.map(x=>s*x);
test('independent projections verify compound rotation, perspective and motion between keys',()=>{
  let rng=2381;
  const rand=()=>((rng=Math.imul(rng,1664525)+1013904223>>>0)/2**32);
  const vector=()=>[rand()-.5,rand()-.5,rand()-.5];
  for(let n=0;n<16;n++){
    const rotDeg=scale(vector(),180),rot=scale(vector(),270),pos=scale(vector(),20);
    const card={min:[-.12,-.14,-.16],max:[.11,.2,.15],rect:[.3,.3,.7,.7],
      frame:{pos:plus(pos,world([0,5,0],rotDeg)),rot}};
    const eye=scale(vector(),.6),shift=scale(vector(),.75);
    const p=sr.plan({...base,view:{pos,rotDeg,fov:50,aspect:16/9},
      subjects:{card,point:{pos:plus(pos,world([.6,14,.2],rotDeg))}},
      keys:[{atS:0},{atS:2,eye,shifts:{card:shift}}]});
    assert.equal(p.state,'planned',JSON.stringify(p.issues));
    for(let i=0;i<=60;i++){
      const u=i/60,f=sr.frame(p,2*u),pivot=plus(card.frame.pos,scale(shift,u)),projected=[];
      for(let j=0;j<8;j++){
        const point=plus(pivot,world(card.min.map((m,k)=>j>>k&1?card.max[k]:m),rot));
        const obs=[];
        for(const v of [f.left,f.right]){
          const [x,y,z]=local(minus(point,v.pos),rotDeg);
          const size=2*y*Math.tan(50*rad/2);
          const a=v.opticalCenter[0]+x/(size*16/9),b=v.opticalCenter[1]-z/size;
          assert.ok(a>.3-1e-9&&a<.7+1e-9&&b>.3-1e-9&&b<.7+1e-9);
          obs.push([a,b]);
        }
        near(obs[0][1],obs[1][1]);
        const d=obs[0][0]-obs[1][0];assert.ok(d>=-.01-1e-9&&d<=.02+1e-9);
        projected.push(d);
      }
      near(Math.min(...projected),f.bounds.card.disparity[0]);
      near(Math.max(...projected),f.bounds.card.disparity[1]);
    }
  }
});

function decode(im) {
  const b=Buffer.from(im.data,'base64'),chunks={};
  assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  for(let i=8;i<b.length;) {
    const n=b.readUInt32BE(i),type=b.toString('ascii',i+4,i+8),end=i+8+n;
    assert.equal(crc32(b.subarray(i+4,end)),b.readUInt32BE(end));
    chunks[type]=b.subarray(i+8,end);i=end+4;
  }
  assert.ok(chunks.IEND);
  assert.match(chunks.tEXt.toString(),/OFFLINE PROXY ONLY/);
  const w=chunks.IHDR.readUInt32BE(0),h=chunks.IHDR.readUInt32BE(4),scan=inflateSync(chunks.IDAT),stride=3*w+1;
  assert.equal(scan.length,stride*h);
  return {pixel:(x,y)=>[...scan.subarray(y*stride+x*3+1,y*stride+x*3+4)]};
}

test('explicit centered camera is byte-equivalent to omission; opticalCenter shifts both axes',()=>{
  const s={images:[]};
  const sheet=render({GtaError:Error,globals:{},s}).globals.playblast.sheet;
  const spec={view:{pos:z,rotDeg:z,fov:60},frames:[{atS:0}],width:128,height:128,focus:['box'],
    boxes:{box:{pos:[0,5,0],min:[-.2,-.01,-.2],max:[.2,.01,.2]}}};
  const a=sheet(spec);
  sheet({...spec,view:{...spec.view,opticalCenter:[.5,.5]}});
  assert.equal(s.images[0].data,s.images[1].data);
  const b=sheet({...spec,view:{...spec.view,opticalCenter:[.75,.25]}});
  const [dx,dy]=b.frames[0].focusRects[0].map((x,i)=>x-a.frames[0].focusRects[0][i]);
  near(dx,.25,1e-4);near(dy,-.25,1e-4);
  assert.throws(()=>sheet({...spec,view:{...spec.view,opticalCenter:[1.2,.5]}}),/opticalCenter/);
});

test('disconnected MCP generates two distinct rendered eyes in one marked proxy PNG',async()=>{
  const name='auteur-stereo-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const r=await call('run',{code:api.find(q=>q.name==='stereoRig.preview').example});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);
    assert.deepEqual(q.eyeOrder,['left','right']);assert.equal(q.visualConfirmed,null);
    assert.equal(q.review.image,1);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const p=decode(images[0]),[l,rgt]=q.review.frames;
    // The amber plinth is fully hidden in the left eye, and partially
    // exposed in the right eye behind the much nearer blue card.
    assert.equal(l.stats[1][1],0);assert.ok(rgt.stats[1][1]>50);
    const orange=(v)=>v[0]>120&&v[1]>75&&v[2]<100;
    const count=f=>{
      let n=0;for(let y=0;y<144;y++)for(let x=0;x<256;x++)
        if(orange(p.pixel(f.tile[0]+x,f.tile[1]+y))) n++;
      return n;
    };
    assert.equal(count(l),0);assert.equal(count(rgt),rgt.stats[1][1]);
    assert.ok(l.focusRects[0][0]>rgt.focusRects[0][0]+.01);
    near(l.focusRects[0][1],rgt.focusRects[0][1],.007);
  } finally {close();}
});
