import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/refraction_stage.mjs';

const make=()=>{
  const s={images:[]};return {s,tool:install({GtaError:Error,s}).globals.refractionStage};
};
const fixture=()=>({
  interface:{origin:[0,0,0],normal:[0,1,0],rightHint:[1,0,0],sizeM:[12,10],nearIOR:1,farIOR:1.333},
  views:{wide:{pos:[0,-3,0],rotDeg:[0,0,0],imageSize:[800,600],fov:60}},targets:{lamp:[2,5,1]}
});
const box=(pos,r=.25,colour)=>({pos,min:[-r,-.01,-r],max:[r,.01,r],...(colour?{colour}:{})});
const options=()=>({width:192,height:144,focus:['lamp','control'],
  boxes:{lamp:box([2,5,1]),control:box([-1,-1,.4],.12)}});
const near=(x,y,tol=1e-8)=>assert.ok(Math.abs(x-y)<tol,x+' != '+y);
const center=q=>[(q[0]+q[2])/2,(q[1]+q[3])/2];
const total=q=>Object.values(q).reduce((a,b)=>a+b,0);

test('one shared ideal transport makes the authored target and image projection agree',()=>{
  const {tool}=make(),m=tool.plan(fixture()),p=tool.inspect(m,'wide','lamp'),
    q=tool.preview(m,{...options(),attach:false});
  assert.equal(q.visualConfirmed,null);assert.equal(q.worldClearance,null);assert.equal(q.executed,false);
  assert.deepEqual(q.order,['matched-index control','refracted']);
  const [a,b]=q.review.frames;
  center(a.focusVisible[0]).forEach((x,i)=>near(x,p.straightPx[i]/[800,600][i],.008));
  center(b.focusVisible[0]).forEach((x,i)=>near(x,p.pixel[i]/[800,600][i],.008));
  assert.deepEqual(a.focusVisible[1],b.focusVisible[1]);
  assert.ok(b.focusVisible[0][0]-a.focusVisible[0][0]>.02);
  assert.equal(total(a.sampleClasses),192*144);
  assert.equal(total(b.opticalPaths),192*144);
});

test('equal indices are exact matched control; calibrated shifted intrinsics retain source pixels',()=>{
  const {tool}=make(),d=fixture();
  d.interface.farIOR=1;delete d.views.wide.fov;d.views.wide.intrinsics=[430,510,340,245];
  const m=tool.plan(d),p=tool.inspect(m,'wide','lamp'),
    q=tool.preview(m,{...options(),attach:false});
  assert.deepEqual(q.review.frames[0],q.review.frames[1]);
  center(q.review.frames[1].focusVisible[0]).forEach((x,i)=>near(x,p.pixel[i]/[800,600][i],.008));
  const other=tool.preview(m,{...options(),height:128,attach:false});
  assert.equal(other.review.viewport.preserveAspect,false);
  center(other.review.frames[1].focusVisible[0]).forEach((x,i)=>near(x,p.pixel[i]/[800,600][i],.008));
});

test('near-medium owner hides both far boxes; removing it reveals only the closest far surface',()=>{
  const {tool}=make(),d=fixture();
  d.targets={lamp:[0,3,0]};
  const m=tool.plan(d),boxes={wall:box([0,-1,0],.4),lamp:box([0,3,0],.30),back:box([0,6,0],.2)};
  const run=()=>tool.preview(m,{width:112,height:84,compareMatched:false,boxes,focus:['wall','lamp','back'],attach:false}).review.frames[0];
  const a=run(),[bk,lp,wn]=a.stats;
  assert.ok(wn[1]>0&&lp[0]>0&&bk[0]>0);
  assert.equal(lp[0],lp[2]);assert.equal(bk[0],bk[2]);
  assert.equal(a.focusVisible[1],null);assert.ok(a.focusProjected[1]);assert.ok(a.focusProjected[2]);
  delete boxes.wall;
  const b=tool.preview(m,{width:112,height:84,compareMatched:false,boxes,attach:false}).review.frames[0];
  assert.ok(b.stats[1][1]>0);assert.equal(b.stats[0][0],b.stats[0][3]);
  for(const [projection,visible,near,same,tied] of [...a.stats,...b.stats])assert.equal(projection,visible+near+same+tied);
});

test('equal-depth boxes are ties and an independent physical pane can stop the ray at either face',()=>{
  const {tool}=make(),d=fixture();
  d.targets={lamp:[0,3,0]};d.interface.sizeM=[4,4];
  Object.assign(d.interface,{thicknessM:.4,paneIOR:1.6,exitSizeM:[2,2],exitOffsetM:[.65,0],edgeM:.18});
  const m=tool.plan(d),q=tool.preview(m,{width:128,height:96,
    boxes:{lamp:box([0,3,0],.11),other:box([0,3,0],.11)},view:'wide',attach:false});
  const a=q.review.frames[1];
  assert.ok(a.opticalPaths.apertureEntry>0&&a.opticalPaths.apertureExit>0);
  assert.ok(a.opticalPaths.edgeEntry>0&&a.opticalPaths.edgeExit>0);
  assert.ok(a.sampleClasses.tie>0);
  for(const row of a.stats){assert.equal(row[1],0);assert.equal(row[0],row[4]);}
});

test('total internal reflection counted at the actual entry or exit, independently of near opaque ownership',()=>{
  const {tool}=make(),d=fixture();d.interface.sizeM=[30,30];
  d.interface.nearIOR=1.5;d.interface.farIOR=1;d.views.wide.fov=98;
  const boxs={hood:box([0,-2.5,0],.53),lamp:box([0,5,0],2)};
  function look(){
    const m=tool.plan(d);return tool.preview(m,{view:'wide',width:112,height:84,boxes:boxs,attach:false}).review.frames;
  }
  let [plain,bent]=look();
  assert.equal(plain.opticalPaths.tirEntry,0);assert.equal(plain.opticalPaths.tirExit,0);
  assert.ok(bent.opticalPaths.tirEntry>0);assert.equal(bent.opticalPaths.tirExit,0);
  assert.ok(bent.opticalPaths.tirEntry>bent.sampleClasses.tirEntry);
  Object.assign(d.interface,{thicknessM:.32,paneIOR:1.6});
  [plain,bent]=look();assert.equal(plain.opticalPaths.tirExit,0);
  assert.equal(bent.opticalPaths.tirEntry,0);assert.ok(bent.opticalPaths.tirExit>0);
});

test('a waterline split keeps near rays looking away from boundary and refuses crossing geometry',()=>{
  const {tool}=make(),d=fixture();
  d.interface={origin:[0,0,0],normal:[0,0,-1],rightHint:[1,0,0],sizeM:[30,30],farIOR:1.333};
  d.views={wide:{pos:[0,0,1],rotDeg:[-4,0,0],imageSize:[800,600],fov:60}};
  d.targets={lamp:[1,6,-1]};
  const m=tool.plan(d),boxs={lamp:box([1,6,-1]),sign:box([0,5,2],.2)};
  const q=tool.preview(m,{view:'wide',width:128,height:96,focus:['lamp','sign'],boxes:boxs,attach:false});
  const a=q.review.frames[1];
  assert.ok(a.opticalPaths.away>0&&a.opticalPaths.transmitted>0);
  assert.ok(a.sampleClasses.near>0&&a.sampleClasses.far>0);
  boxs.cut=box([0,6,0],.2);
  assert.throws(()=>tool.preview(m,{view:'wide',boxes:boxs,attach:false}),/intersects or occupies/);
});

test('renderer respects original calibration, data records and PNG count budget',()=>{
  const {tool,s}=make(),m=tool.plan(fixture());
  Object.defineProperty(m,'chosen',{get(){throw new Error('editable summary must not be read');}});
  assert.equal(tool.preview(m,{...options(),attach:false}).view,'wide');
  assert.throws(()=>tool.preview({...fixture()},{...options(),attach:false}),/original optical/);
  const x=options();let ran=false;
  Object.defineProperty(x.boxes.lamp,'pos',{get(){ran=true;return [2,5,1];}});
  assert.throws(()=>tool.preview(m,x),/field/);assert.equal(ran,false);
  const v=tool.preview(m,{...options(),attach:false});v.review.diagnostic.away[0]=255;
  assert.equal(tool.preview(m,{...options(),attach:false}).review.diagnostic.away[0],22);
  for(let i=0;i<12;i++)s.images.push({data:''});
  const q=tool.preview(m,options());
  assert.equal(q.review.image,null);assert.equal(q.review.issue,'attachment_count_budget');assert.equal(s.images.length,12);
});

test('public disconnected workflow attaches decoded paired proxy PNG with displaced far mark and stationary control',{timeout:300000},async()=>{
  const id='auteur-refraction-preview-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src='const p=refractionStage.plan('+JSON.stringify(fixture())+'); const q=refractionStage.preview(p,'+
      JSON.stringify({...options(),boxes:{lamp:box([2,5,1],.25,'#f57138'),control:box([-1,-1,.4],.12,'#57d95c')}})+');'+
      'return {order:q.order,frames:q.review.frames.map(x=>x.focusVisible),shift:refractionStage.inspect(p,"wide","lamp").shiftPx,image:q.review.image,visual:q.visualConfirmed};';
    const r=await call('run',{code:src}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const v=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(v,msg);
    const q=JSON.parse(v[1]);assert.equal(q.visual,null);assert.equal(q.image,1);
    assert.deepEqual(q.order,['matched-index control','refracted']);assert.ok(q.shift>28);
    assert.deepEqual(q.frames[0][1],q.frames[1][1]);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const bytes=Buffer.from(images[0].data,'base64'),W=bytes.readUInt32BE(16),H=bytes.readUInt32BE(20);
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(W,388);assert.equal(H,144);
    assert.ok(bytes.includes(Buffer.from('NOT GAME CAPTURE')));
    let i=8;const idat=[];
    while(i<bytes.length){
      const size=bytes.readUInt32BE(i),type=bytes.subarray(i+4,i+8).toString();
      if(type==='IDAT')idat.push(bytes.subarray(i+8,i+8+size));i+=12+size;
    }
    const raw=inflateSync(Buffer.concat(idat));
    const pixels=k=>{
      const xs=[];
      for(let y=0;y<H;y++)for(let x=0;x<192;x++){
        const j=y*(W*3+1)+1+3*(x+k*196);
        if(raw[j]>160&&raw[j]>raw[j+1]*1.6)xs.push(x);
      }
      return [(Math.min(...xs)+Math.max(...xs)+1)/(2*192),xs.length];
    };
    const [xa,ca]=pixels(0),[xb,cb]=pixels(1);
    assert.ok(ca>40&&cb>40);assert.ok(xb-xa>.025);
    near(xa,center(q.frames[0][0])[0],.005);near(xb,center(q.frames[1][0])[0],.005);
  } finally {close();}
});
