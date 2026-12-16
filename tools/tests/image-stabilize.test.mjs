import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/image_stabilize.mjs';

const I=install({GtaError:Error}).globals.imageStabilize;
const marks={top:'fit',left:'fit',right:'fit',low:'check',control:'check'};
const shape={top:[480,260],left:[270,500],right:[730,530],low:[550,730],control:[380,350]};
const dims=[1000,1000],center=[500,500],rad=Math.PI/180;
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const equalPair=(x,y,e)=>x.forEach((v,i)=>near(v,y[i],e));
const warp=(s,fn)=>Object.fromEntries(Object.entries(s).map(([id,p])=>[id,fn(p)]));
const ideal=(p,M)=>{
  const [a,b,x,y]=M,u=p[0]-500,v=p[1]-500;
  return [500+a*u-b*v+x,500+b*u+a*v+y];
};
const mat=(M,p)=>[M[0]*p[0]+M[1]*p[1]+M[2],M[3]*p[0]+M[4]*p[1]+M[5]];
const roll=n=>[Math.cos(n*rad),Math.sin(n*rad),0,0];
const rect=()=>{
  const delta=[70,40],kept=[30,0];
  return {size:dims,marks,keys:[{frame:0,source:shape,target:shape},
    {frame:16,source:warp(shape,([x,y])=>[x+delta[0],y+delta[1]]),
      target:warp(shape,([x,y])=>[x+kept[0],y+kept[1]])}],
    output:{aspect:1,minRetained:.88}};
};

test('correct unwanted drift without forcing deliberate target drift back to zero',()=>{
  const p=I.plan(rect());
  assert.equal(p.state,'planned');near(p.crop.retained,.92);near(p.crop.x,40);
  const a=I.frame(p,8);
  assert.deepEqual(a.matrix,[1,0,-20,0,1,-20,0,0,1]);
  equalPair(mat(a.matrix,[515,500]),[495,480]);
  equalPair(mat(a.inverse,mat(a.matrix,[875.125,307.755])),[875.125,307.755]);
  assert.equal(a.visualConfirmed,null);assert.equal(a.executed,false);
});

test('withheld mark error refuses parallax rather than forcing it into the fit',()=>{
  const input=rect();input.keys[1].target.control[0]+=11;
  const p=I.plan(input);
  assert.equal(p.state,'blocked');assert.equal(p.reason,'withheld-residual');
  assert.equal(p.checkError.id,'control');near(p.checkError.residualPx,11);
  near(p.fitError.residualPx,0);
  assert.throws(()=>I.frame(p,4),/original successful/);
});

test('a roll chord exposes edges between endpoints AND midpoint; exact extrema force smaller crop',()=>{
  const k=[{frame:0,source:shape,target:warp(shape,p=>ideal(p,roll(-60)))},
    {frame:20,source:shape,target:warp(shape,p=>ideal(p,roll(60)))}];
  const options={size:dims,marks,keys:k,scaleRange:[.3,1.2],output:{aspect:1,minRetained:.48}};
  let p=I.plan(options);
  assert.equal(p.state,'blocked');assert.equal(p.reason,'exposed-source-edge');
  near(p.maxRetained,Math.SQRT2-1,2e-8);
  assert.ok(p.witness.atFrame>0&&p.witness.atFrame<20&&Math.abs(p.witness.atFrame-10)>.1);
  p=I.plan({...options,output:{aspect:1,minRetained:.40}});
  assert.equal(p.state,'planned');
  const corners=[[-1,-1],[-1,1],[1,-1],[1,1]].map(([x,y])=>[500+x*240,500+y*240]);
  for(const f of [0,10,20]){
    const R=I.frame(p,f);
    assert.ok(corners.every(v=>mat(R.inverse,v).every(p=>p>=-1e-8&&p<=1000+1e-8)));
  }
  assert.ok(corners.some(v=>mat(I.frame(p,7.608).inverse,v).some(p=>p<0||p>1000)));
});

test('scale collapse between 180-degree opposite keys cannot be repaired by cropping',()=>{
  const keys=[{frame:0,source:shape,target:shape},{frame:20,source:shape,target:warp(shape,p=>ideal(p,roll(180)))}];
  const p=I.plan({size:dims,marks,keys,output:{aspect:1,minRetained:.1}});
  assert.equal(p.reason,'continuous-scale-limit');near(p.witness.atFrame,10);near(p.witness.scale,0);
});

test('portable integer matrices and inward integer crop enclose independent dense samples',()=>{
  const M=[[1.0234321,-.1430021,2.067621,-20.06181],[.81211611,.2938131,-61.113125,27.773632],
    [.90777,-.5013413,50.10311,82.330139],[1.0200111,.22343234,-2.712113,1.091191]];
  const keys=M.map((v,i)=>({frame:i*15,source:shape,target:warp(shape,p=>ideal(p,v))}));
  const p=I.plan({size:dims,marks,keys,output:{aspect:1.55,center:[.48,.46],minRetained:.4}});
  assert.equal(p.state,'planned');near(p.crop.aspect,1.55);
  const [lo,top,hi,bottom]=p.safeMicroPx.map(v=>v/1e6),corners=[[lo,top],[hi,top],[hi,bottom],[lo,bottom]];
  for(let i=0;i<3;i++)for(let j=0;j<=239;j++){
    const u=j/239,standard=p.keys[i].fixed.map((v,k)=>(v+(p.keys[i+1].fixed[k]-v)*u)/p.keyDivisors[k]),
      [a,b,tx,ty]=standard,D=a*a+b*b,frame=I.frame(p,(i+u)*15);
    for(const [x,y] of corners){
      const U=x-500-tx,V=y-500-ty,X=500+(a*U+b*V)/D,Y=500+(-b*U+a*V)/D;
      assert.ok(X>=0&&X<=1000&&Y>=0&&Y<=1000);
      equalPair(mat(frame.inverse,[x,y]),[X,Y]);
    }
  }
});

test('unmodeled mirrored and near-collinear marks do not pass an exact input geometry claim',()=>{
  let s=rect();s.keys[1].target=warp(s.keys[1].target,([x,y])=>[1000-x,y]);
  assert.equal(I.plan(s).reason,'fit-residual');
  s=rect();s.keys[0].source=warp(s.keys[0].source,([x,y],i)=>[x,400]);
  assert.equal(I.plan(s).reason,'insufficient-two-axis-mark-spread');
});

test('defensive evidence gates use the original plan, safe records and distinct marks',()=>{
  const s=rect(),p=I.plan(s),a=I.frame(p,4);
  s.keys[1].target.top[0]=10;p.keys[1].fixed[0]=0;
  assert.deepEqual(I.frame(p,4),a);assert.throws(()=>I.frame({...p},4),/original/);
  const twin=rect();twin.keys[0].target={...twin.keys[0].target,control:[...twin.keys[0].target.low]};
  assert.throws(()=>I.plan(twin),/duplicates/);
  let ran=false;
  const trap=rect();trap.keys[0]={...trap.keys[0]};
  Object.defineProperty(trap.keys[0],'target',{get(){ran=true;return {};}});
  assert.throws(()=>I.plan(trap),/data fields/);assert.equal(ran,false);
});

test('disconnected MCP preserves the requested drift and returns stable portable transform integers',async()=>{
  const n='auteur-stabilize-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='imageStabilize.plan').example.replace('return p','');
    const r=await call('run',{code:src+`
      const eye=imageStabilize.frame(p,8);
      return {state:p.state,crop:p.crop,wire:p.keys.at(-1).fixed,safe:p.safeMicroPx,
        angle:eye.matrix,visual:eye.visualConfirmed};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.state,'planned');assert.equal(q.visual,null);
    near(q.crop.retained,.92);
    assert.deepEqual(q.wire,[1000000000,0,-40000000,-40000000]);
    assert.deepEqual(q.angle,[1,0,-20,0,1,-20,0,0,1]);
    assert.ok(q.safe[0]>39999999&&q.safe[2]<960000001);
  } finally {close();}
});
