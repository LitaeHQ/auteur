// Fit a bounded, supplied SDR colour correspondence. No media or game control.
import { compileGradeCube, gradeCubeRows, serializeGradeCube } from './grade_cube.mjs';
const ex=`const spec={
  encoding:"linear01",domain:{min:[.05,.05,.05],max:[.65,.65,.65]},
  patches:[
    {id:"gray",use:"fit",from:[.2,.2,.2],to:[.22,.19,.21]},
    {id:"terracotta",use:"fit",from:[.4,.15,.1],to:[.44,.1425,.105]},
    {id:"jade",use:"fit",from:[.15,.42,.18],to:[.165,.399,.189]},
    {id:"denim",use:"fit",from:[.1,.28,.45],to:[.11,.266,.4725]},
    {id:"ivory",use:"holdout",from:[.52,.46,.39],to:[.572,.437,.4095]},
    {id:"mauve",use:"holdout",from:[.31,.2,.36],to:[.341,.19,.378]},
  ],
};`;
const tags=['colour continuity','color grade','white balance','match shots','calibrated patches','exposure','retake','alternate takes','SDR'];
export const api=[{
  name:'grade.fit',tags,
  sig:'grade.fit({encoding,domain,patches,mode="auto",fitTol8=3,holdoutTol8=4,edgeCode=2})',
  returns:'{state:"matched"|"unmatched"|"inconclusive"|"insufficient",source:"provided",executed:false,models,calibration?,holdout?,headroom?,visualConfirmed:null}',
  required:['state','executed','models','visualConfirmed'],
  summary:'Offline. Fit exposure, per-channel balance, or a bounded linear/affine grade from corresponding supplied SDR colour patches in linear light. Select by training only, then audit withheld patches, protected colours and guaranteed numerical headroom in a declared RGB box. No image, capture, game or HDR calibration. See docs/colour-grade.md.',
  example:ex+'\nreturn grade.fit(spec)',
},{
  name:'grade.apply',tags,
  sig:'grade.apply(originalMatchedGrade,swatches)',
  returns:'{state:"predicted"|"partial",source:"provided",executed:false,swatches,visualConfirmed:null}',
  required:['state','executed','swatches','visualConfirmed'],
  summary:'Offline. Predict supplied swatches in the same declared SDR encoding from an original matched grade. No clipping outside the proved RGB box, no edits or visual inference. Returns a hex colour for offline proxy work.',
  example:ex+'\nconst q=grade.fit(spec);return q.state==="matched"?grade.apply(q,{accent:[.2,.32,.4]}):q',
}];
const lutEx=`const colors=[[.2,.2,.2],[.4,.15,.1],[.15,.42,.18],[.52,.46,.39],[.31,.2,.36]];
const s={encoding:"linear01",domain:{min:[0,0,0],max:[1,1,1]},
  patches:colors.map((from,i)=>({id:"patch"+i,use:i<3?"fit":"holdout",from,to:from.map(x=>.8*x)}))};
const gradeMatch=grade.fit(s); const proof=grade.lut(gradeMatch,{size:17,transfer:"linear"});`;
api.push({
  name:'grade.lut',tags,
  sig:'grade.lut(originalMatchedGrade,{title?,size=33,transfer="srgb",guardFade8=24,maxInterpolationError8=2,neutralPolicy="block"}={})',
  returns:'{state:"ready"|"blocked",size,title,transfer,support,witnesses,interpolation?,neutral?,visualConfirmed:null}',
  summary:'Offline. Bake a normalized SDR 3D LUT from an original matched grade. Preserve colors outside the measured support, then recheck actual table interpolation on training, withheld and protected patches. No image, viewer, game or HDR claims. Use tools/export/export-sdr-lut.mjs to write the portable file.',
  example:lutEx+'\nreturn proof',
},{
  name:'grade.lutRows',tags,
  sig:'grade.lutRows(originalReadyLut,{from=0,count=12}={})',
  returns:'{from,next,total,rows}',
  summary:'Inspect bounded rows of an original successful LUT from this run. Red varies fastest; green and blue choose successive planes. No file or media access.',
  example:lutEx+'\nreturn proof.state==="ready"?grade.lutRows(proof,{count:3}):proof',
});
export const checks=[{name:'a held-out shot colour match selects channel balance and leaves game state alone',
  code:ex+'\nconst q=grade.fit(spec);return q.state==="matched"&&q.calibration.mode==="balance"&&grade.apply(q,{accent:[.2,.32,.4]}).state==="predicted"&&!q.executed'}];

const kinds=['exposure','balance','matrix','affine'];
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const number=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const vector=(v,cap)=>Array.isArray(v)&&v.length===3&&[...v].every(n=>number(n,0,cap));
const label=s=>typeof s==='string'&&/^[a-z][a-z0-9_-]{0,23}$/i.test(s)&&!(s in Object.prototype)&&s!=='then';
const round=n=>Math.round(n*1e7)/1e7||0;
const dot=(a,b)=>a.reduce((z,x,i)=>z+x*b[i],0);
const lin=c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
const code=x=>255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055);
const scope=()=>({source:'provided',executed:false,visualConfirmed:null,worldStateChanged:false});
const limits=()=>[
  'Corresponding supplied SDR colours only. Validity depends on independent, identically encoded patches from equivalent surfaces and conditions.',
  'Code differences are channel levels after the declared SDR encoding, not nits, HDR tone mapping, or perceptual agreement.',
  'Headroom applies mathematically to this RGB input box, not sensor/renderer clipping, surfaces, exposure or imagery.',
];
const linear=(v,encoding)=>encoding==='srgb8'?v.map(c=>lin(c/255)):[...v];
const apply=(c,g)=>g.matrix.map((row,i)=>dot(row,c)+g.bias[i]);
const determinant=m=>m[0][0]*(m[1][1]*m[2][2]-m[1][2]*m[2][1])-m[0][1]*(m[1][0]*m[2][2]-m[1][2]*m[2][0])
  +m[0][2]*(m[1][0]*m[2][1]-m[1][1]*m[2][0]);
const eye=d=>d.map((v,i)=>d.map((_,j)=>i===j?v:0));
const safe=x=>x>=-1e-10&&x<=1+1e-10;
const project=c=>c.map(x=>Math.max(0,Math.min(1,x)));
const hex=c=>'#'+c.map(x=>Math.round(code(x)).toString(16).padStart(2,'0')).join('');

// Reorthogonalized small QR for bounded regression. Refuse calibration
// which does not independently excite the colour directions being estimated.
function regress(rows,p) {
  const x=rows.map(({from,w})=>(p===4?[...from,1]:from).map(t=>t*Math.sqrt(w)));
  const y=rows.map(({to,w})=>to.map(t=>t*Math.sqrt(w)));
  const R=Array.from({length:p},()=>Array(p).fill(0)), Q=[];
  for(let col=0;col<p;col++) {
    let v=x.map(row=>row[col]);
    for(let pass=0;pass<2;pass++) for(let i=0;i<col;i++){
      const d=dot(Q[i],v);R[i][col]+=d;
      v=v.map((t,j)=>t-d*Q[i][j]);
    }
    const len=Math.hypot(...v);
    if(len<.018) return null;
    R[col][col]=len;
    Q.push(v.map(t=>t/len));
  }
  const pivots=R.map((row,i)=>row[i]), ratio=Math.min(...pivots)/Math.max(...pivots);
  if(ratio<.025) return null;
  const coeff=[0,1,2].map(channel=>{
    const v=y.map(row=>row[channel]), out=[];
    for(let i=p-1;i>=0;i--){
      const residue=dot(Q[i],v)-R[i].slice(i+1).reduce((s,c,k)=>s+c*out[i+1+k],0);
      out[i]=residue/R[i][i];
    }
    return out;
  });
  return {matrix:coeff.map(v=>v.slice(0,3)),bias:coeff.map(v=>v[3]??0),pivotRatio:ratio};
}

function candidate(mode,rows) {
  const needed={exposure:3,balance:4,matrix:5,affine:6}[mode];
  if(rows.length<needed) return {reason:'not-enough-training-patches'};
  if(mode==='matrix'||mode==='affine') return regress(rows,mode==='matrix'?3:4)??{reason:'ill-conditioned-colour-training'};
  const by=[0,1,2].map(i=>{
    let a=0,b=0;
    for(const {from,to,w} of rows){a+=w*from[i]*from[i];b+=w*from[i]*to[i];}
    return [a,b];
  });
  if(mode==='balance'&&by.some(([a])=>a<.01)) return {reason:'channel-not-calibrated'};
  const mass=by.reduce((s,v)=>s+v[0],0);
  if(mass<.015) return {reason:'insufficient-linear-signal'};
  const common=by.reduce((s,v)=>s+v[1],0)/mass;
  return {matrix:eye(mode==='exposure'?[common,common,common]:by.map(([a,b])=>b/a)),bias:[0,0,0],pivotRatio:null};
}

function error(row,g,tol8) {
  const pred=apply(row.from,g);
  const errors=pred.map((p,i)=>code(p)-code(row.to[i]));
  const size=Math.max(...errors.map(Math.abs));
  const original=Math.max(...row.from.map((c,i)=>Math.abs(code(c)-code(row.to[i]))));
  const ok=size<=tol8+1e-7;
  return {id:row.id,state:ok?'within':'outside',maxError8:round(size),errors8:errors.map(round),
    baselineMaxError8:round(original),improvement8:round(original-size),tol8};
}

function gamut({min,max},g) {
  const bounds=g.matrix.map((row,i)=>{
    const extremes=(wantMin)=>row.reduce((s,k,j)=>s+k*((k>=0)===wantMin?min[j]:max[j]),g.bias[i]);
    return [extremes(true),extremes(false)];
  });
  const state=bounds.every(pair=>pair.every(safe))?'within':'outside';
  return {state,linearBounds:bounds.map(pair=>pair.map(round)),
    availableHeadroom:round(Math.min(...bounds.flatMap(([l,h])=>[l,1-h])))};
}

export function install({GtaError}) {
  const grades=new WeakMap(),luts=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('colour grade: '+why);};
  const fields=(o,keys,where)=>need(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'unexpected '+where+' fields');

  function fit(input) {
    fields(input,['encoding','domain','patches','mode','fitTol8','holdoutTol8','edgeCode'],'spec');
    const {encoding,domain,patches,mode='auto',fitTol8=3,holdoutTol8=4,edgeCode=2}=input;
    need(encoding==='srgb8'||encoding==='linear01','declare srgb8 or linear01; no HDR/profile inference');
    need(mode==='auto'||kinds.includes(mode),'invalid transform mode');
    need(number(fitTol8,.1,30)&&number(holdoutTol8,.1,30)&&number(edgeCode,.5,20),'invalid code tolerances or endpoint guard');
    const cap=encoding==='srgb8'?255:1;
    fields(domain,['min','max'],'domain');
    need(vector(domain.min,cap)&&vector(domain.max,cap)&&domain.min.every((x,i)=>x<=domain.max[i]),'invalid declared input RGB range');
    const box={min:linear(domain.min,encoding),max:linear(domain.max,encoding)};
    const inside=v=>v.every((x,i)=>x>=box.min[i]-1e-12&&x<=box.max[i]+1e-12);
    const edge=v=>v.some(x=>code(x)<=edgeCode||code(x)>=255-edgeCode);
    const used=new Set(), witnesses=new Set();
    need(Array.isArray(patches)&&patches.length>=5&&patches.length<=28,'need 5–28 named patches');
    const rows=[...patches].map(p=>{
      fields(p,['id','use','from','to','tol8','weight'],'patch');
      const {id,use,from,to,weight,tol8}=p;
      need(label(id)&&!used.has(id)&&(use==='fit'||use==='holdout'||use==='protect'),'invalid patch label or use');
      need(vector(from,cap)&&(vector(to,cap)||to===undefined&&use==='protect'),'patch needs supported input and target RGB triples');
      need(weight===undefined||use==='fit'&&number(weight,.2,8),'only training rows can have weights (.2–8)');
      need(tol8===undefined||use!=='fit'&&number(tol8,.1,30),'only withheld/protected rows can have their own tolerance');
      used.add(id);
      // A repeated source swatch cannot stand in for independently tested colour directions.
      const k=from.join(',');
      need(!witnesses.has(k),'source colour is repeated; use distinct training and held-out swatches');
      witnesses.add(k);
      const a=linear(from,encoding), b=linear(to??from,encoding);
      need(inside(a),'patch '+id+' is outside the declared input RGB range');
      return {id,use,from:a,to:b,w:weight??1,tol:tol8??holdoutTol8,endpoint:edge(a)||edge(b)};
    });
    const goodTrain=rows.filter(r=>r.use==='fit'&&!r.endpoint), held=rows.filter(r=>r.use==='holdout'), protect=rows.filter(r=>r.use==='protect');
    need(held.length>=2&&rows.filter(r=>r.use==='fit').length>=3,'need at least three training and two held-out patches');
    const excluded=rows.filter(r=>r.use==='fit'&&r.endpoint).map(r=>r.id), models=[];
    const out=(state,extra)=>({...scope(),state,encoding,excludedTraining:excluded,models,limits:limits(),...extra});
    let chosen=null;
    for(const m of mode==='auto'?kinds:[mode]){
      const g=candidate(m,goodTrain);
      if(g.reason){models.push({mode:m,state:'unidentified',reason:g.reason});continue;}
      const valid=g.matrix.every((row,i)=>row.every((v,j)=>i===j?number(v,.25,4):number(v,-.55,.55)))
        &&g.bias.every(v=>number(v,-.12,.12))&&determinant(g.matrix)>.025;
      if(!valid){models.push({mode:m,state:'outside',reason:'transform-gains-mixing-or-invertibility'});continue;}
      const results=goodTrain.map(r=>error(r,g,fitTol8));
      const worst=results.reduce((a,b)=>a.maxError8>=b.maxError8?a:b);
      models.push({mode:m,state:results.every(r=>r.state==='within')?'within':'outside',
        worstPatch:worst.id,maxError8:worst.maxError8,pivotRatio:g.pivotRatio===null?null:round(g.pivotRatio)});
      if(results.every(r=>r.state==='within')) {chosen={mode:m,g};break;}
    }
    if(!chosen) return out(models.every(m=>m.state==='unidentified')?'insufficient':'unmatched',{reason:'no-eligible-training-model'});
    const {mode:m,g}=chosen;
    const heads=gamut(box,g), holdout=held.map(r=>r.endpoint?{id:r.id,state:'unknown',reason:'endpoint-uninformative'}:error(r,g,r.tol)),
      protectedColours=protect.map(r=>error(r,g,r.tol));
    const calibration={mode:m,matrix:g.matrix.map(row=>row.map(round)),bias:g.bias.map(round),
      determinant:round(determinant(g.matrix)),...(m==='exposure'?{exposureStops:round(Math.log2(g.matrix[0][0]))}:{})};
    const metrics={calibration,trainingCount:goodTrain.length,holdout,protectedColours,headroom:heads};
    if(heads.state==='outside'||[...holdout,...protectedColours].some(r=>r.state==='outside'))
      return out('unmatched',{reason:heads.state==='outside'?'domain-clips':'withheld-or-protected-colour-fails',...metrics});
    if(holdout.some(r=>r.state==='unknown'))
      return out('inconclusive',{reason:'withheld-patch-near-endpoint',...metrics});
    const result=out('matched',metrics);
    grades.set(result,{encoding,box,g,inside,rows:[...goodTrain,...held,...protect],fitTol8});
    return result;
  }

  function predict(original,swatches) {
    const m=grades.get(original);
    need(m,'use an original matched grade from this script');
    need(obj(swatches)&&Object.keys(swatches).length>=1&&Object.keys(swatches).length<=20&&Object.keys(swatches).every(label),
      'give 1–20 named RGB swatches');
    const rows={};
    for(const [id,p] of Object.entries(swatches)) {
      let rgb=p;
      if(m.encoding==='srgb8'&&typeof p==='string'&&/^#[a-f\d]{6}$/i.test(p))
        rgb=[1,3,5].map(i=>Number.parseInt(p.slice(i,i+2),16));
      need(vector(rgb,m.encoding==='srgb8'?255:1),'invalid swatch require declared RGB encoding for '+id);
      const src=linear(rgb,m.encoding);
      if(!m.inside(src)){rows[id]={state:'outside-domain'};continue;}
      const estimate=apply(src,m.g);
      need(estimate.every(safe),'numeric swatch escaped certified range');
      const v=project(estimate);
      rows[id]={state:'predicted',rgb:(m.encoding==='srgb8'?v.map(code):v).map(round),hex:hex(v)};
    }
    return {...scope(),state:Object.values(rows).every(r=>r.state==='predicted')?'predicted':'partial',encoding:m.encoding,swatches:rows};
  }
  function lut(original,options={}) {
    const bound=grades.get(original);
    need(bound,'use an original matched grade from this script');
    const {report,table}=compileGradeCube(bound,options,need);
    if(table) {
      const {title,size,transfer}=report;
      luts.set(report,{table,header:{title,size,transfer}});
    }
    return report;
  }
  function stored(o) {
    const value=luts.get(o);
    need(value,'use the original ready LUT from this script');
    return value;
  }
  function lutRows(original,options={}) {return gradeCubeRows(stored(original).table,options,need);}
  function cubeText(original) {const {table,header}=stored(original);return serializeGradeCube(table,header);}
  return {globals:{grade:{fit,apply:predict,lut,lutRows}},cubeText};
}
