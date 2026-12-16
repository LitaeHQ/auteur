// Sampled scalar diffraction, distinct from geometric defocus rendering.
import {isProxy} from 'node:util/types';
import {crc32,deflateSync} from 'node:zlib';

const tags=['aperture diffraction','Airy disk','point spread','pupil FFT','sunstar','MTF','sensor Nyquist','wave optics'];
const demo=`const d=diffractionLens.plan({
  pixelPitchUm:4, bands:[{nm:550,weight:1}],
  candidates:[
    {id:"open",fNumber:4,pupil:{blades:0}},
    {id:"star",fNumber:8,pupil:{blades:6,rotationDeg:15}},
    {id:"closed",fNumber:16,pupil:{blades:0}}
  ],limits:{minNyquistMtf:.2,maxEnergy80Pixels:4}
});`;
export const api=[
  {name:'diffractionLens.plan',sig:'diffractionLens.plan({pixelPitchUm,bands,candidates,pupilSamples?,limits?})',
    returns:'{state:"planned"|"blocked",chosen,candidates,visualConfirmed:null}',
    required:['state','candidates','visualConfirmed'],tags,example:demo+'return d',
    summary:'Offline. Compare aperture blade diffraction, in-focus point-spread energy and sampled optical+pixel contrast at sensor Nyquist, with independent coarse/fine convergence bounds. See docs/diffraction-lens.md.'},
  {name:'diffractionLens.mtf',sig:'diffractionLens.mtf(original,id,{cyclesPerMm,axisDeg?})',
    returns:'{state:"modeled",rows:[{cyclesPerMm,optical,withPixel,coarseOptical,fineOptical}],visualConfirmed:null}',
    required:['state','rows','visualConfirmed'],tags,
    example:demo+'return diffractionLens.mtf(d,"star",{cyclesPerMm:[30,80,125],axisDeg:30})',
    summary:'Offline. Inspect directional complex-pupil autocorrelation at declared spatial frequencies, plus ideal square-pixel aperture attenuation.'},
  {name:'diffractionLens.preview',sig:'diffractionLens.preview(original,{ids?,halfWidthUm?,size?,displayStops?,attach?}={})',
    returns:'{state:"proxy_rendered"|"blocked",order?,review?,visualConfirmed:null}',
    required:['state','visualConfirmed'],tags,
    example:demo+'return diffractionLens.preview(d,{ids:["open","star","closed"],halfWidthUm:26})',
    summary:'Offline. Attach equal-physical-scale log-display point spread panels from the actual Fourier model. Normalizes each modeled pupil to the same total point energy; not a lens flare or gameplay screenshot.'}
];
const flags={source:'authored-scalar-pupil-diffraction',executed:false,visualConfirmed:null,runtimeLens:null,
  limits:'Ideal on-axis scalar Fraunhofer optics, supported aperture and OPD only. No aberration fitting, optical reflections, clipping, sensor/pipeline characterization, live camera or game pixels.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const arr=(x,a,b)=>!isProxy(x)&&Array.isArray(x)&&x.length>=a&&x.length<=b&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180,tau=2*Math.PI,eps=1e-10,clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const sinc=x=>Math.abs(x)<1e-13?1:Math.sin(x)/x;
function pupil(spec){
  const n=spec.blades,v=spec.rotationDeg*rad,R=spec.obscuration*.5;
  const normals=Array.from({length:n},(_,i)=>{
    const a=v+(i+.5)*tau/n;return [Math.cos(a),Math.sin(a),a];
  });
  const inRadius=.5*Math.cos(Math.PI/(n||2)),r2=R*R;
  return {...spec,normals,inRadius,r2};
}
function active(p,x,y,q=x*x+y*y){
  if(q>.25||q<p.r2)return false;
  return !p.blades||p.normals.every(([a,b])=>a*x+b*y<=p.inRadius+eps);
}
function fft(R,I,start,stride,n){
  for(let i=1,j=0;i<n;i++){
    let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;
    j^=bit;
    if(i<j){
      const a=start+i*stride,b=start+j*stride;
      [R[a],R[b]]=[R[b],R[a]];[I[a],I[b]]=[I[b],I[a]];
    }
  }
  for(let len=2;len<=n;len*=2){
    const C=Math.cos(-tau/len),S=Math.sin(-tau/len);
    for(let i=0;i<n;i+=len){
      let cr=1,ci=0;
      for(let j=0;j<len/2;j++){
        const a=start+(i+j)*stride,b=a+len/2*stride,
          ar=R[a],ai=I[a],br=cr*R[b]-ci*I[b],bi=cr*I[b]+ci*R[b];
        R[a]=ar+br;I[a]=ai+bi;R[b]=ar-br;I[b]=ai-bi;
        const u=cr*C-ci*S;ci=cr*S+ci*C;cr=u;
      }
    }
  }
}
function kernel(p,wavelength,n){
  const N=n*4,D=N*N,R=new Float64Array(D),I=new Float64Array(D);
  let open=0;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=(x+.5)/n-.5,v=(y+.5)/n-.5,q=u*u+v*v;
    if(!active(p,u,v,q))continue;
    const i=y*N+x,a=tau*p.defocusUm/wavelength*4*q;
    R[i]=Math.cos(a);I[i]=Math.sin(a);open++;
  }
  for(let y=0;y<N;y++)fft(R,I,y*N,1,N);
  for(let x=0;x<N;x++)fft(R,I,x,N,N);
  const K=new Float64Array(D),radial=new Float64Array(N*N/2+1);
  let sum=0;
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const j=((y+N/2)%N)*N+(x+N/2)%N,v=R[j]*R[j]+I[j]*I[j];
    K[y*N+x]=v;sum+=v;
    radial[(x-N/2)**2+(y-N/2)**2]+=v;
  }
  K.forEach((v,i)=>{K[i]=v/sum;});
  const rows=[];
  radial.forEach((v,i)=>{if(v>0)rows.push([Math.sqrt(i)*wavelength/4,v/sum]);});
  return {K,N,radial:rows,stepAtF1:wavelength/4,open,fraction:open/(n*n),
    parsevalError:Math.abs(sum/(D*open)-1)};
}
function core(bands,p,coarse,fine){
  const cache=n=>bands.map(b=>({...b,k:kernel(p,b.um,n)}));
  return {p,bands,coarse,fine,high:cache(fine),low:cache(coarse)};
}
function energy(profiles,f){
  const a=profiles.flatMap(({weight,k})=>k.radial.map(([r,e])=>[r*f,weight*e])).sort((a,b)=>a[0]-b[0]);
  let sum=0,F50=null,F80=null;
  for(const [r,m] of a){
    sum+=m;
    if(sum>=.5&&F50===null)F50=r;
    if(sum>=.8){F80=r;break;}
  }
  return {diameter50Um:2*F50,diameter80Um:2*F80};
}
// The complex optical transfer function is normalized pupil autocorrelation.
// Average signed transfer across wavelength bands before taking its magnitude.
function correlation(p,um,n,dx,dy,open){
  if(Math.hypot(dx,dy)>=1)return [0,0];
  const phaseScale=tau*p.defocusUm/um*4;
  let real=0,imag=0;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const a=(x+.5)/n-.5,b=(y+.5)/n-.5,
      ax=a-dx*.5,ay=b-dy*.5,bx=a+dx*.5,by=b+dy*.5,
      qa=ax*ax+ay*ay,qb=bx*bx+by*by;
    if(!active(p,ax,ay,qa)||!active(p,bx,by,qb))continue;
    const phi=phaseScale*(qa-qb);real+=Math.cos(phi);imag+=Math.sin(phi);
  }
  return [real/open,imag/open];
}
function transfer(model,fNumber,cmm,az,pixel,high){
  const c=cmm/1000,X=Math.cos(az)*c,Y=Math.sin(az)*c,n=high?model.fine:model.coarse;
  let real=0,imag=0;
  for(const b of (high?model.high:model.low)){
    const factor=b.um*fNumber,q=correlation(model.p,b.um,n,X*factor,Y*factor,b.k.open);
    real+=q[0]*b.weight;imag+=q[1]*b.weight;
  }
  const optical=Math.min(1,Math.hypot(real,imag));
  return {optical,withPixel:optical*Math.abs(sinc(Math.PI*X*pixel)*sinc(Math.PI*Y*pixel))};
}
function compare(model,fNumber,cmm,az,pitch){
  const coarse=transfer(model,fNumber,cmm,az,pitch,false),fine=transfer(model,fNumber,cmm,az,pitch,true);
  return {cyclesPerMm:cmm,axisDeg:az/rad,optical:fine.optical,withPixel:fine.withPixel,
    coarseOptical:coarse.optical,coarseWithPixel:coarse.withPixel,
    numericalDelta:Math.abs(coarse.withPixel-fine.withPixel)};
}
function spikes(p){
  const a=p.normals.flatMap(v=>[v[2],v[2]+Math.PI]).map(v=>((v/rad%360)+360)%360);
  return [...new Set(a.map(x=>Math.round(x*1e6)/1e6%360))].sort((a,b)=>a-b);
}
function density(row,x,y,f){
  const {K,N,stepAtF1}=row.k,d=stepAtF1*f,g=N/2,
    px=x/d+g,py=y/d+g;
  if(px<0||py<0||px>N-1||py>N-1)return null;
  const a=Math.floor(px),b=Math.floor(py),c=Math.min(a+1,N-1),e=Math.min(b+1,N-1),u=px-a,v=py-b;
  return ((K[b*N+a]*(1-u)+K[b*N+c]*u)*(1-v)+(K[e*N+a]*(1-u)+K[e*N+c]*u)*v)/(d*d);
}
function signal(m,x,y){
  let s=0;
  for(const b of m.optics.high){
    const v=density(b,x,y,m.fNumber);if(v===null)return null;
    s+=v*b.weight;
  }
  return s;
}
function encode(w,h,rgb){
  function chunk(type,bytes){
    const b=Buffer.alloc(bytes.length+12);
    b.writeUInt32BE(bytes.length);b.write(type,4);bytes.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b;
  }
  const header=Buffer.alloc(13),row=w*3,scan=Buffer.alloc((row+1)*h);
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
  for(let y=0;y<h;y++)rgb.copy(scan,y*(row+1)+1,y*row,(y+1)*row);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('tEXt',
    Buffer.from('Comment\x00AUTEUR OFFLINE DIFFRACTION PSF ONLY; NOT GAME CAPTURE. Identical sample pitch and display scale in each panel.')),
    chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}

export function install({GtaError,s}) {
  const saved=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('diffractionLens: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.fromEntries(keys.map(k=>[k,own(x,k).value]));
  }
  function list(x,lo,hi,label){
    need(arr(x,lo,hi),label+' needs '+lo+'..'+hi+' data entries');return copy(x);
  }
  function plan(input){
    const x=fields(input,['pixelPitchUm','bands','candidates','pupilSamples','limits'],'plan'),
      {pixelPitchUm:pitch,pupilSamples:fine=64}=x,L=fields(x.limits??{},
        ['minNyquistMtf','maxEnergy80Pixels','maxMtfDelta','maxEnergyDeltaPixels'],'limits');
    const {minNyquistMtf=0,maxEnergy80Pixels=30,maxMtfDelta=.05,maxEnergyDeltaPixels=.35}=L;
    need(num(pitch,.8,30)&&[32,64].includes(fine)&&num(minNyquistMtf,0,1)&&num(maxEnergy80Pixels,.25,300)&&
      num(maxMtfDelta,.005,.3)&&num(maxEnergyDeltaPixels,.025,5),'invalid pixel pitch, pupil samples or limits');
    const raw=list(x.bands,1,4,'bands').map(row=>{
      const b=fields(row,['nm','weight'],'band');
      need(num(b.nm,380,780)&&num(b.weight,.0001,1000),'invalid spectral band');
      return {um:b.nm/1000,weight:b.weight};
    });
    const sum=raw.reduce((s,b)=>s+b.weight,0),bands=raw.map(b=>({...b,weight:b.weight/sum}));
    const ids=new Set(),configs=list(x.candidates,1,6,'candidates').map(row=>{
      const q=fields(row,['id','fNumber','pupil'],'candidate');
      need(nm(q.id)&&!ids.has(q.id.toLowerCase())&&num(q.fNumber,.75,64),'invalid candidate ID or fNumber');ids.add(q.id.toLowerCase());
      const a=fields(q.pupil??{},['blades','rotationDeg','obscuration','defocusUm'],'pupil'),
        {blades=0,rotationDeg=0,obscuration=0,defocusUm=0}=a;
      need((blades===0||Number.isInteger(blades)&&num(blades,3,12))&&num(rotationDeg,-360,360)&&
        num(obscuration,0,.7)&&num(defocusUm,-2,2),'invalid blade geometry, obstruction or wavefront defocus OPD');
      return {id:q.id,fNumber:q.fNumber,p:{blades,rotationDeg,obscuration,defocusUm}};
    });
    const cache=new Map(),modeled=configs.map(q=>{
      const id=JSON.stringify(q.p);
      if(!cache.has(id))cache.set(id,core(bands,pupil(q.p),fine/2,fine));
      return {...q,optics:cache.get(id)};
    });
    const nyquist=1000/(2*pitch);
    const candidates=modeled.map(q=>{
      const o=q.optics,E=energy(o.high,q.fNumber),C=energy(o.low,q.fNumber),
        rows=[0,45,90,135].map(a=>compare(o,q.fNumber,nyquist,a*rad,pitch)),
        M=Math.min(...rows.flatMap(a=>[a.withPixel,a.coarseWithPixel])),
        delta=Math.max(...rows.map(a=>a.numericalDelta)),
        energyDeltaPixels=Math.abs(E.diameter80Um-C.diameter80Um)/pitch,
        diameter80WorstPixels=Math.max(E.diameter80Um,C.diameter80Um)/pitch;
      const issues=[];
      if(delta>maxMtfDelta||energyDeltaPixels>maxEnergyDeltaPixels)issues.push('not-numerically-converged');
      if(M<minNyquistMtf-eps)issues.push('nyquist-contrast');
      if(diameter80WorstPixels>maxEnergy80Pixels+eps)issues.push('energy-spread');
      const aperture=q.p;
      return {id:q.id,fNumber:q.fNumber,pupil:aperture,state:issues.length?'blocked':'accepted',issues,
        pointSpread:{...E,coarseDiameter80Um:C.diameter80Um,diameter80WorstPixels,energyDeltaPixels},
        circleAiryDiameterUm:!aperture.blades&&!aperture.obscuration&&!aperture.defocusUm?
          bands.map(b=>({nm:b.um*1000,diameterUm:2.43934*b.um*q.fNumber})):null,
        nyquistMtf:rows,minSampledNyquistWithPixel:M,spikeAxisDeg:spikes(o.p),
        sampledPupilAreaFrac:o.high[0].k.fraction,
        parsevalMaxRelativeError:Math.max(...o.high.map(b=>b.k.parsevalError))};
    });
    const chosen=candidates.find(x=>x.state==='accepted')?.id??null,
      out=structuredClone({...flags,state:chosen?'planned':'blocked',chosen,candidates,pixelPitchUm:pitch,nyquistCyclesPerMm:nyquist});
    saved.set(out,{modeled,chosen,pitch});return out;
  }
  function original(p){
    const a=saved.get(p);need(a,'expected original diffraction plan');return a;
  }
  function mtf(p,id,options){
    const a=original(p),o=fields(options,['cyclesPerMm','axisDeg'],'MTF'),
      q=a.modeled.find(x=>x.id===id),deg=o.axisDeg??0,freq=list(o.cyclesPerMm,1,32,'spatial frequencies');
    need(q&&num(deg,-360,360)&&freq.every(x=>num(x,0,7000)),'invalid candidate, angle or frequency');
    return {...flags,state:'modeled',id,rows:freq.map(x=>compare(q.optics,q.fNumber,x,deg*rad,a.pitch))};
  }
  function preview(p,options={}){
    const a=original(p),o=fields(options,['ids','halfWidthUm','size','displayStops','attach'],'preview'),
      {size=129,displayStops=8,attach=true}=o,ids=list(o.ids??[a.chosen??a.modeled[0].id],1,3,'preview IDs');
    const combos=ids.map(id=>a.modeled.find(x=>x.id===id));
    need(combos.every(Boolean)&&new Set(ids).size===ids.length&&num(size,65,193)&&Number.isInteger(size)&&size%2===1&&
      num(displayStops,2,20)&&typeof attach==='boolean','invalid candidate IDs or preview raster/display');
    const halfAvailable=Math.min(...combos.flatMap(m=>m.optics.high.map(b=>(b.k.N/2-1)*b.k.stepAtF1*m.fNumber))),
      half=o.halfWidthUm??Math.min(34,.8*halfAvailable);
    need(num(half,.5,500),'invalid halfWidthUm');
    if(half>halfAvailable+eps)return {...flags,state:'blocked',reason:'preview-outside-numerical-grid',maxHalfWidthUm:halfAvailable};
    const W=size*ids.length+4*(ids.length-1),bytes=attach?Buffer.alloc(W*size*3,13):null,
      step=2*half/(size-1),gain=2**displayStops,report=[],sheets=[];
    let peak=0;
    combos.forEach((m,k)=>{
      let sum=0,max=0;
      const tile=bytes?new Float64Array(size*size):null;
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        const v=signal(m,x*step-half,y*step-half)??0;
        sum+=v*step*step;max=Math.max(max,v);
        if(tile)tile[y*size+x]=v;
      }
      peak=Math.max(peak,max);sheets[k]=tile;
      report.push({id:m.id,peakDensity:max,centerDensity:signal(m,0,0),sampledIntegralEstimate:sum});
    });
    if(bytes)sheets.forEach((v,k)=>{
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        const i=(y*W+x+k*(size+4))*3;
        const val=Math.round(255*clamp(Math.log1p(gain*v[y*size+x]/Math.max(1e-15,peak))/Math.log1p(gain),0,1));
        [bytes[i],bytes[i+1],bytes[i+2]]=[val,val,val];
      }
    });
    let image=null,issue=null;
    if(bytes){
      need(Array.isArray(s?.images),'image attachment unavailable');
      const data=encode(W,size,bytes).toString('base64');
      if(s.images.length>=12)issue='attachment_count_budget';
      else if(s.images.reduce((n,x)=>n+(x.data?.length??0),0)+data.length>8*1024*1024)issue='attachment_bytes_budget';
      else{
        s.images.push({data,mimeType:'image/png',via:'supplied-proxy',note:'OFFLINE DIFFRACTION PSF, not game capture.'});
        image=s.images.length;
      }
    }
    return {...flags,state:'proxy_rendered',order:ids,review:{image,issue,halfWidthUm:half,pixelStepUm:step,displayStops,
      sheet:{width:W,height:size},sharedPeakDensity:peak,panels:report,scale:'Same source energy, physical scale and logarithmic display exposure in each panel.'}};
  }
  return {globals:{diffractionLens:{plan,mtf,preview}}};
}
