// Author an explicit display-referred transform from BT.2100 PQ to sRGB.
// Offline RGB math, no game controls, file access, screen or display measurement.
import { isProxy } from 'node:util/types';

const tags=['HDR preview','BT.2100','PQ','BT.2020','SDR','tone mapping','gamut compression','picture mastering','color managed'];
const ex='const p=hdrPreview.plan({format:"auteur.hdr-preview/1",peakNits:1000,diffuseNits:203,sdrDiffuseNits:72}); ';
export const api=[
  {name:'hdrPreview.plan',tags,sig:'hdrPreview.plan({format,peakNits,diffuseNits,sdrDiffuseNits,maxAbovePeakPercent?})',
    returns:'{state:"planned",source,output,anchors,abovePeak,executed:false,displayVerified:null}',
    summary:'Offline. Design an explicit technical viewing transform from absolute BT.2100 PQ in BT.2020 to 100-nit reference sRGB, with a retained diffuse-white anchor, a bounded shoulder and hue-direction preserving gamut compression. No HLG, display setup, creative grading or capture analysis. See docs/hdr-preview.md.',
    example:ex+'return p;'},
  {name:'hdrPreview.swatches',tags,sig:'hdrPreview.swatches(originalPlan,[[r16,g16,b16],...])',
    returns:'{state:"modeled",rows:[{sourceCode16,inputNits,outputNits,outputCode16,chromaScale,abovePeak}],executed:false,displayVerified:null}',
    summary:'Offline. Model 1–32 full-range 16-bit PQ RGB swatches as tagged-reference sRGB codes, showing luminance and explicit gamut compression. To convert a local tagged PNG still, use tools/export/export-hdr-preview.mjs. No image bytes or display controls.',
    example:ex+'return hdrPreview.swatches(p,[[0,0,0],[38055,38055,38055],[49271,49271,49271]]);'},
];

const m1=2610/16384,m2=2523/32,c1=3424/4096,c2=2413/128,c3=2392/128;
const codeMax=65535;
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&finite(x,a,b);
const rounded=(x,d=6)=>+x.toFixed(d)||0;
const clamp=x=>Math.max(0,Math.min(1,x));

function pqNits(signal) {
  const x=signal**(1/m2);
  return 10000*(Math.max(0,x-c1)/(c2-c3*x))**(1/m1);
}
function pqSignal(nits) {
  const x=(nits/10000)**m1;
  return ((c1+c2*x)/(1+c3*x))**m2;
}
let table;
const pqTable=()=>table??=Float64Array.from({length:65536},(_,c)=>pqNits(c/codeMax));
const srgb=x=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
const to16=x=>Math.round(clamp(srgb(clamp(x)))*codeMax);
const scope={source:'supplied-full-range-BT.2100-PQ-BT.2020',executed:false,displayVerified:null};

function targetY(y,p) {
  if(y<=p.diffuse)return y/p.diffuse*p.white;
  if(y>=p.peak)return 1;
  const u=(y-p.diffuse)/(p.peak-p.diffuse);
  return p.white+(1-p.white)*(u/(p.a+(1-p.a)*u));
}

// BT.2020 and sRGB share D65; this linear conversion needs no whitepoint adaptation.
function model(q,r16,g16,b16) {
  const t=pqTable(),r=t[r16],g=t[g16],b=t[b16];
  const y=.2627002120112671*r+.6779980715188708*g+.05930171646986196*b;
  if(y<=0)return {r:0,g:0,b:0,y:0,outY:0,a:1,max:0};
  const outY=targetY(y,q),k=outY/y;
  const rr=(1.660491002108434*r-.58764113878855*g-.0728498633198848*b)*k;
  const gg=(-.124550474521591*r+1.13289989712596*g-.0083494226043695*b)*k;
  const bb=(-.0181507633549053*r-.1005788980080074*g+1.1187296613629126*b)*k;
  const lo=Math.min(rr,gg,bb),hi=Math.max(rr,gg,bb);
  // One factor along the ray from luma-neutral toward the RGB triplet prevents
  // signed clipping from shifting RGB hue-direction or changing the mapped luma.
  const a=clamp(Math.min(lo< -1e-12?outY/(outY-lo):1,hi>1+1e-12?(1-outY)/(hi-outY):1));
  return {r:to16(outY+a*(rr-outY)),g:to16(outY+a*(gg-outY)),b:to16(outY+a*(bb-outY)),y,outY,a,max:Math.max(r,g,b)};
}
export function install({GtaError}) {
  const receipts=new WeakMap();
  const need=(ok,msg)=>{if(!ok)throw new GtaError('hdrPreview: '+msg);};
  function data(o,k) {
    const d=Object.getOwnPropertyDescriptor(o,k);
    need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own data fields required');return d.value;
  }
  function rec(o,keys) {
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected plain transform configuration');
    const p=Object.getPrototypeOf(o), xs=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&xs.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid transform configuration fields');
    return Object.fromEntries(xs.map(k=>[k,data(o,k)]));
  }
  function list(o,min,max) {
    need(Array.isArray(o)&&!isProxy(o)&&int(o.length,min,max)&&Reflect.ownKeys(o).length===o.length+1,
      'expected dense bounded array');
    return Array.from({length:o.length},(_,i)=>data(o,i));
  }
  function plan(raw) {
    const {format,peakNits:peak,diffuseNits:diffuse,sdrDiffuseNits:sdrWhite,maxAbovePeakPercent:maxAbove=0}
      =rec(raw,['format','peakNits','diffuseNits','sdrDiffuseNits','maxAbovePeakPercent']);
    need(format==='auteur.hdr-preview/1','need auteur.hdr-preview/1 format');
    need(finite(peak,200,10000)&&finite(diffuse,48,400)&&diffuse<peak&&finite(sdrWhite,40,85)&&finite(maxAbove,0,5),
      'invalid peak (200..10000), HDR diffuse (48..400), SDR diffuse (40..85), or allowed above-peak percent (0..5)');
    const white=sdrWhite/100,a=(1-white)*diffuse/(white*(peak-diffuse));
    need(a<=1,'peak and diffuse anchors leave no concave shoulder with a continuous slope');
    // Count only luminance exceeding the declared peak after a single source code
    // of guard near the maximum; it protects nominal peak from input quantization.
    const high=pqNits(Math.min(1,(pqSignal(peak)*codeMax+1)/codeMax));
    const r={...scope,state:'planned',output:'sRGB-16bit-reference-100nit',
      anchors:{black:[0,0],diffuse:[diffuse,sdrWhite],peak:[peak,100]},abovePeak:{maxPercent:maxAbove,aboveNits:high},
      limits:'Technical global mapping from supplied absolute PQ samples. No creative grade, actual SDR brightness, captured highlight, ambient or monitor settings verified.'};
    receipts.set(r,{peak,diffuse,white,a,high,maxAbove});
    return r;
  }
  function sampler(r) {
    const q=receipts.get(r);need(q,'use the original hdrPreview.plan receipt from this run');
    return {pixel:(r,g,b)=>model(q,r,g,b),aboveNits:q.high,maxAbovePeakPercent:q.maxAbove};
  }
  function swatches(r,rows) {
    const q=sampler(r);
    return {...scope,state:'modeled',rows:list(rows,1,32).map(o=>{
      const c=list(o,3,3);need(c.every(x=>int(x,0,codeMax)),'need UINT16 RGB codes in 0..65535');
      const p=q.pixel(...c);
      return {sourceCode16:c,inputNits:rounded(p.y),outputNits:rounded(100*p.outY),
        outputCode16:[p.r,p.g,p.b],chromaScale:rounded(p.a),abovePeak:p.y>q.aboveNits};
    })};
  }
  return {globals:{hdrPreview:{plan,swatches}},sampler};
}
