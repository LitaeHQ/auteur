import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {api,install} from '../../mcp/lang/modules/reframe_track.mjs';

const R=install({GtaError:Error}).globals.reframeTrack;
const AR=16/9,AR2=9/16,rad=Math.PI/180,z=[0,0,0],safe=[.18,.15,.82,.85];
const spec=()=>({sourceAspect:AR,outputAspect:AR2,retained:[1,.8],maxPanUVPerS:[.14,.14],
  shots:[{id:'walk',protect:{sign:safe},keys:[
    {atS:0,prefer:[.2,.5],boxes:{sign:[.22,.35,.34,.65]}},
    {atS:2,boxes:{sign:[.45,.32,.56,.64]}},
    {atS:4,boxes:{sign:[.6,.33,.72,.69]}}
  ]}]});
const eye={pos:[0,0,1.3],rotDeg:z,fov:48};
const near=(x,y,e=1e-8)=>assert.ok(Math.abs(x-y)<e,x+' != '+y);
const equalPair=(x,y,e)=>x.forEach((v,i)=>near(v,y[i],e));
const tan=v=>Math.tan(v*rad/2);
const uv=(v,w,x,y,i)=>[(v.opticalCenter??[.5,.5])[0]+x/(2*i*tan(v.fov)*w),
  (v.opticalCenter??[.5,.5])[1]-y/(2*i*tan(v.fov))];
const inside=(rect,r,e=1e-8)=>rect.every((v,i)=>i<2?v>=r[i]-e:v<=r[i]+e);

test('look-ahead refuses the requested first preference so a later pan cap is reachable',()=>{
  const s=spec(),p=R.plan(s),w=p.cropSize[0],x0=p.shots[0].keys[0].center[0];
  assert.equal(p.state,'planned');near(w,AR2/AR);
  const limiting=.56-(.82-.5)*w;
  near(x0,limiting-.14*2/1.5);
  assert.ok(x0>.2);
  near(R.frame(p,1).panUVPerS[0],.14);
  assert.equal(p.visualConfirmed,null);assert.equal(p.executed,false);
});

test('all interpolated protected boxes stay in safe areas and per-axis speed caps',()=>{
  const s=spec(),p=R.plan(s),h=1e-5;
  for(let i=1;i<600;i++){
    const t=i/150,r=R.frame(p,t),a=R.frame(p,t-h),b=R.frame(p,t+h);
    assert.ok(inside(r.boxes.sign,safe));assert.ok(inside(r.rect,[0,0,1,1]));
    for(let k=0;k<2;k++){
      const v=(b.center[k]-a.center[k])/(2*h);
      assert.ok(Math.abs(v)<=.14+1e-7);
      near(v,r.panUVPerS[k],3e-6);
    }
  }
  const q=R.plan({...s,maxPanUVPerS:[.07,.14]});
  assert.equal(q.state,'blocked');assert.equal(q.attempts[0].witness.why,'pan-speed');
});

test('a later candidate crop size can rescue a tight on-frame staging zone',()=>{
  const key={atS:0,boxes:{tag:[.2,.48,.22,.52]}};
  const p=R.plan({sourceAspect:16/9,outputAspect:1,retained:[1,.25],
    maxPanUVPerS:[0,0],shots:[{id:'one',protect:{tag:[.8,.1,.99,.9]},keys:[key,{...key,atS:1}]}]});
  assert.equal(p.state,'planned');assert.equal(p.retained,.25);
  assert.equal(p.attempts[0].witness.why,'incompatible-frame');
  assert.ok(inside(R.frame(p,.5).boxes.tag,[.8,.1,.99,.9]));
});

test('an authored cut resets crop pan without interpolating across two unrelated compositions',()=>{
  const s=spec(),shots=[
    {id:'left',protect:{sign:[0,0,1,1]},keys:[
      {atS:0,pin:[.22,.5],boxes:{sign:[.18,.3,.26,.7]}},
      {atS:2,pin:[.22,.5],boxes:{sign:[.18,.3,.26,.7]}},
    ]},
    {id:'right',protect:{tag:[0,0,1,1]},keys:[
      {atS:2,pin:[.78,.5],boxes:{tag:[.72,.3,.84,.7]}},
      {atS:4,pin:[.78,.5],boxes:{tag:[.72,.3,.84,.7]}},
    ]}
  ];
  const p=R.plan({...s,shots,maxPanUVPerS:[0,0]});
  assert.equal(p.state,'planned');
  const a=R.frame(p,2,'left'),b=R.frame(p,2);
  assert.equal(a.shot,'left');assert.equal(b.shot,'right');
  assert.equal(a.atCut,true);assert.equal(b.atCut,true);
  assert.equal(a.panUVPerS,null);assert.equal(b.panUVPerS,null);
  equalPair(a.center,[.22,.5]);equalPair(b.center,[.78,.5]);
  assert.equal(R.view(p,1,eye).reason,'optical-center-outside-renderer-range');
  const v=R.view(p,1,{...eye,opticalCenter:[.22,.5]});
  assert.equal(v.state,'modeled');near(v.view.opticalCenter[0],.5);
});

test('off-axis pinhole view exactly represents the source crop without re-aiming',()=>{
  const s=spec();s.retained=[.8];
  const p=R.plan(s),v=R.view(p,1.65,eye),{rect}=v;
  assert.equal(v.state,'modeled');assert.deepEqual(v.view.rotDeg,eye.rotDeg);
  for(const [x,y,d] of [[-.25,.13,4],[.44,-.15,8],[.11,.02,6]]){
    const src=uv(eye,AR,x,y,d),actual=uv(v.view,AR2,x,y,d);
    equalPair(actual,src.map((u,i)=>(u-rect[i])/(rect[i+2]-rect[i])));
  }
  const q=R.view(p,1.65,{...eye,fov:10});
  assert.equal(q.reason,'crop-fov-below-renderer-range');
});

test('linear ramp states both axes and acknowledges an undefined derivative at internal key',()=>{
  const s=spec();s.ease='linear';
  const p=R.plan(s);
  assert.equal(p.state,'planned');
  assert.ok(R.frame(p,0).panUVPerS[0]>0);assert.equal(R.frame(p,2).panUVPerS,null);
  assert.ok(R.frame(p,4).panUVPerS[0]>0);
});

test('original synthetic evidence and defensive input checks cannot be forged via edited summaries',()=>{
  const s=spec(),p=R.plan(s),q=R.frame(p,1);
  s.shots[0].keys[1].boxes.sign[0]=0;p.shots[0].keys[1].center[0]=1;
  assert.deepEqual(R.frame(p,1),q);
  assert.throws(()=>R.frame({...p},1),/original/);
  let ran=false;
  const a=spec();Object.defineProperty(a.shots[0].keys[0],'boxes',{get(){ran=true;return {};}});
  assert.throws(()=>R.plan(a),/data fields/);assert.equal(ran,false);
});

test('real disconnected public MCP converts a moving master crop to a matching portrait PNG',async()=>{
  const n='auteur-reframe-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+n:join(tmpdir(),n);
  process.env.AUTEUR_DATA=join(tmpdir(),n+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src=api.find(x=>x.name==='reframeTrack.plan').example.replace('return a','');
    const r=await call('run',{code:src+`
      const eye={pos:[0,0,1.3],rotDeg:[0,0,0],fov:48};
      const off=reframeTrack.view(a,1,eye);
      const boxes={tag:{min:[-.25,-.01,-.25],max:[.25,.01,.25],pos:[-1.25,5,1.3]}};
      const master=playblast.sheet({boxes,width:256,height:144,frames:[{atS:1,view:eye}],focus:["tag"]});
      const portrait=playblast.sheet({boxes,width:99,height:176,frames:[{atS:1,view:off.view}],focus:["tag"]});
      return {master:master.frames[0].focusRects[0],portrait:portrait.frames[0].focusRects[0],
        rect:off.rect,fov:off.view.fov,live:off.visualConfirmed};
    `});
    const msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const m=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(m,msg);
    const q=JSON.parse(m[1]);assert.equal(q.live,null);near(q.fov,48);
    const expected=q.master.map((v,i)=>(v-q.rect[i%2])/(q.rect[i%2+2]-q.rect[i%2]));
    equalPair(expected,q.portrait,.021);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,2);
    for(const im of images)assert.equal(Buffer.from(im.data,'base64').subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  } finally {close();}
});
