import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {install} from '../../mcp/lang/modules/diffraction_lens.mjs';

const make=()=>{const s={images:[]};return {s,tool:install({GtaError:Error,s}).globals.diffractionLens};};
const rad=Math.PI/180,near=(x,y,t=1e-8)=>assert.ok(Math.abs(x-y)<t,x+' != '+y);
const model=()=>({pixelPitchUm:4,bands:[{nm:550,weight:1}],candidates:[
  {id:'open',fNumber:4,pupil:{blades:0}},
  {id:'star',fNumber:8,pupil:{blades:6,rotationDeg:15}},
  {id:'closed',fNumber:16,pupil:{blades:0}}
],limits:{minNyquistMtf:.2,maxEnergy80Pixels:4}});
function decode(data){
  const a=Buffer.from(data,'base64'),w=a.readUInt32BE(16),h=a.readUInt32BE(20);
  assert.equal(a.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(a[25],2);
  let i=8;const idat=[];
  while(i<a.length){
    const len=a.readUInt32BE(i),k=a.subarray(i+4,i+8).toString();
    if(k==='IDAT')idat.push(a.subarray(i+8,i+8+len));i+=12+len;
  }
  const raw=inflateSync(Buffer.concat(idat)),pix=(x,y)=>raw[y*(w*3+1)+1+x*3];
  return {w,h,bytes:a,pix};
}

test('circle-pupil autocorrelation matches independent analytical MTF and terminates at the physical cutoff',()=>{
  const {tool}=make(),m=tool.plan(model()),c=.55*4;
  assert.equal(m.state,'planned');assert.equal(m.chosen,'open');
  const q=tool.mtf(m,'open',{cyclesPerMm:[0,80,125,240,500]});
  for(const a of q.rows){
    const n=c*a.cyclesPerMm/1000,k=Math.PI*a.cyclesPerMm*4/1000,
      exact=n>=1?0:2/Math.PI*(Math.acos(n)-n*Math.sqrt(1-n*n));
    near(a.optical,exact,.012);
    near(a.withPixel,exact*(k?Math.abs(Math.sin(k)/k):1),.012);
  }
  near(q.rows[0].optical,1);near(q.rows.at(-1).optical,0);
  assert.equal(m.candidates[2].nyquistMtf[0].optical,0);
});

test('sample mass obeys Parseval and physical f-number/wavelength scaling is separate from sensor pitch',()=>{
  const {tool}=make(),m=tool.plan(model()),a=m.candidates[0],b=m.candidates[2];
  near(b.pointSpread.diameter80Um/a.pointSpread.diameter80Um,4);
  near(a.circleAiryDiameterUm[0].diameterUm,2.43934*.55*4);
  near(b.circleAiryDiameterUm[0].diameterUm/a.circleAiryDiameterUm[0].diameterUm,4);
  assert.ok(a.pointSpread.diameter80Um<a.circleAiryDiameterUm[0].diameterUm);
  assert.ok(m.candidates.every(x=>x.parsevalMaxRelativeError<1e-10));
  const other=tool.plan({...model(),pixelPitchUm:2,bands:[{nm:660,weight:1}]});
  near(other.candidates[0].pointSpread.diameter80Um/a.pointSpread.diameter80Um,1.2);
  near(other.nyquistCyclesPerMm,250);
  assert.ok(other.candidates[0].minSampledNyquistWithPixel<a.minSampledNyquistWithPixel);
});

test('blade geometry generates independent odd/even spike directions rather than a universal sunstar',()=>{
  const {tool}=make(),r=model();r.candidates.push({id:'odd',fNumber:8,pupil:{blades:5,rotationDeg:15}});
  const m=tool.plan(r),star=m.candidates[1],odd=m.candidates[3];
  assert.deepEqual(star.spikeAxisDeg,[45,105,165,225,285,345]);
  assert.equal(odd.spikeAxisDeg.length,10);
  assert.ok(star.nyquistMtf.some(x=>Math.abs(x.optical-star.nyquistMtf[0].optical)>.01));
  assert.equal(star.circleAiryDiameterUm,null);assert.equal(odd.circleAiryDiameterUm,null);
});

test('defocus phase redistributes energy and no magnitude average is substituted for spectral transfer',()=>{
  const {tool}=make(),r=model();r.candidates.push({id:'phase',fNumber:4,pupil:{defocusUm:.42}});
  const m=tool.plan(r),q=tool.preview(m,{ids:['open','phase'],halfWidthUm:25,attach:false});
  assert.ok(q.review.panels[1].centerDensity<q.review.panels[0].centerDensity*.3);
  assert.ok(m.candidates[3].pointSpread.diameter80Um>m.candidates[0].pointSpread.diameter80Um*1.6);
  assert.equal(m.candidates[3].circleAiryDiameterUm,null);
  const a=tool.plan({...r,bands:[{nm:470,weight:1}]}),b=tool.plan({...r,bands:[{nm:650,weight:1}]}),
    mix=tool.plan({...r,bands:[{nm:470,weight:1},{nm:650,weight:1}]});
  const mt=(m,id)=>tool.mtf(m,id,{cyclesPerMm:[160]}).rows[0].optical;
  near(mt(mix,'open'),(mt(a,'open')+mt(b,'open'))/2);
  assert.ok(mt(mix,'phase')<(mt(a,'phase')+mt(b,'phase'))/2+.000001);
});

test('fails closed outside converged numerical criteria and never draws beyond the shared FFT field',()=>{
  const {tool}=make(),x=model();x.candidates=[x.candidates[1]];x.limits={...x.limits,maxMtfDelta:.005,minNyquistMtf:0};
  const p=tool.plan(x);
  assert.equal(p.state,'blocked');assert.deepEqual(p.candidates[0].issues,['not-numerically-converged']);
  assert.equal(tool.preview(tool.plan(model()),{ids:['open','closed'],halfWidthUm:200}).reason,'preview-outside-numerical-grid');
});

test('immutable original, no data getters, and image attachment capacity are enforced',()=>{
  const {tool,s}=make(),x=model(),p=tool.plan(x),r=tool.mtf(p,'open',{cyclesPerMm:[100]});
  x.candidates[0].fNumber=63;p.candidates[0].fNumber=22;
  assert.deepEqual(tool.mtf(p,'open',{cyclesPerMm:[100]}),r);
  assert.throws(()=>tool.preview({...p}),/original diffraction/);
  const q=model();let ran=false;
  Object.defineProperty(q.candidates[0].pupil,'blades',{get(){ran=true;return 0;}});
  assert.throws(()=>tool.plan(q),/own data/);assert.equal(ran,false);
  for(let i=0;i<12;i++)s.images.push({data:''});
  const y=tool.preview(p);
  assert.equal(y.review.image,null);assert.equal(y.review.issue,'attachment_count_budget');
});

test('decoded scalar wave-optical PNG shows a dark Airy ring and stronger blade-normal rays',()=>{
  const {tool,s}=make(),p=tool.plan(model()),q=tool.preview(p,{ids:['open','star'],halfWidthUm:44,size:177,displayStops:12});
  const a=decode(s.images[0].data),M=88,c=177+4+M;
  assert.equal(a.w,358);assert.equal(a.h,177);
  const at=(x,y)=>a.pix(Math.round(c+x/q.review.pixelStepUm),Math.round(M+y/q.review.pixelStepUm));
  const sumAngle=(phi)=>{
    let sum=0;
    for(let r=22;r<=42;r+=.5)sum+=at(r*Math.cos(phi*rad),r*Math.sin(phi*rad));
    return sum;
  };
  assert.ok(sumAngle(45)>sumAngle(15)*1.3,[sumAngle(45),sumAngle(15)]);
  const ring=Math.round(1.21967*.55*4/q.review.pixelStepUm);
  assert.ok(Math.min(...[-1,0,1].map(i=>a.pix(M+ring+i,M)))<a.pix(M+ring+2,M));
  assert.ok(a.pix(M,M)>a.pix(c,M));
});

test('public disconnected workflow chooses an aperture and attaches a real physically scaled PSF comparison',{timeout:300000},async()=>{
  const id='auteur-diffraction-lens-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-absent');process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs');
  try {
    const src='const p=diffractionLens.plan('+JSON.stringify(model())+'); const q=diffractionLens.preview(p,{ids:["open","star","closed"],halfWidthUm:26});'+
      ' return {chosen:p.chosen,mtf:p.candidates.map(c=>c.minSampledNyquistWithPixel),energy:p.candidates.map(c=>c.pointSpread.diameter80Um),order:q.order,image:q.review.image,visual:q.visualConfirmed};';
    const r=await call('run',{code:src}),msg=r.content.find(c=>c.type==='text').text;
    assert.ok(!r.isError,msg);assert.equal(r._meta.requests,0);
    const v=/^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(msg);
    assert.ok(v,msg);
    const q=JSON.parse(v[1]);assert.equal(q.chosen,'open');assert.equal(q.image,1);assert.equal(q.visual,null);
    assert.deepEqual(q.order,['open','star','closed']);assert.ok(q.mtf[0]>.4&&q.mtf[1]<.2);near(q.mtf[2],0);
    near(q.energy[2]/q.energy[0],4,.002);
    const images=r.content.filter(c=>c.type==='image');assert.equal(images.length,1);
    const a=decode(images[0].data);assert.equal(a.w,395);assert.equal(a.h,129);
    assert.ok(a.bytes.includes(Buffer.from('NOT GAME CAPTURE')));
    assert.ok(a.pix(64,64)>a.pix(197,64)&&a.pix(197,64)>a.pix(330,64));
  } finally {close();}
});
