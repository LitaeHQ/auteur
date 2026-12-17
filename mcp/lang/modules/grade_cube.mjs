// Pure offline bake of a certified affine grade into a uniform Iridas .cube.
import { isProxy } from 'node:util/types';

const round=(x,d=7)=>+x.toFixed(d)||0;
const bounded=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const clamp=x=>Math.min(1,Math.max(0,x));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const srgb=x=>x===0||x===1?x:x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
const linear=x=>x===0||x===1?x:x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const smooth=x=>x*x*(3-2*x);
const modes=['trilinear','tetrahedral'];
const cellSamples=[[.5,.5,.5],[.2,.45,.8],[.45,.8,.2],[.8,.2,.45]];

function plain(o,fields,where,need) {
  need(o!==null&&typeof o==='object'&&!isProxy(o)&&!Array.isArray(o),'expected '+where+' record');
  const p=Object.getPrototypeOf(o);
  need(p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null,'expected plain '+where);
  const x={};
  for(const key of Reflect.ownKeys(o)) {
    const d=Object.getOwnPropertyDescriptor(o,key);
    need(fields.includes(key)&&d.enumerable&&'value' in d,'invalid '+where+' field');
    x[key]=d.value;
  }
  return x;
}

// Sample exactly the stored rounded node data, not a higher precision version.
export function readGrid(data,n,x,mode) {
  const N=n-1,u=x.map(v=>clamp(v)*N),k=u.map(v=>Math.min(N-1,Math.floor(v)));
  const f=u.map((v,i)=>v-k[i]),base=k[0]+n*(k[1]+n*k[2]);
  const stride=[1,n,n*n],out=[0,0,0];
  const add=(p,w)=>{
    if(!w) return;
    for(let i=0;i<3;i++) out[i]+=data[p*3+i]*w;
  };
  if(mode==='trilinear') {
    for(let i=0;i<8;i++) {
      const flags=[i&1,(i>>1)&1,(i>>2)&1];
      add(base+dot(flags,stride),flags.reduce((w,b,j)=>w*(b?f[j]:1-f[j]),1));
    }
  } else {
    const [a,b,c]=[0,1,2].sort((a,b)=>f[b]-f[a]);
    add(base,1-f[a]);
    add(base+stride[a],f[a]-f[b]);
    add(base+stride[a]+stride[b],f[b]-f[c]);
    add(base+stride[a]+stride[b]+stride[c],f[c]);
  }
  return out;
}

// Along the neutral axis, trilinear interpolation in each cell is a
// cubic Bezier with ordinates equal to averages of equal-Hamming-weight
// vertices. Tetrahedral interpolation on that diagonal is linear.
// Inspect the exact minimum derivative of each, not just ramp samples.
function neutral(data,n) {
  const slopes={trilinear:[Infinity,Infinity,Infinity],tetrahedral:[Infinity,Infinity,Infinity]};
  const at=(r,g,b,ch)=>data[3*(r+n*(g+n*b))+ch];
  for(let k=0;k<n-1;k++) {
    const j=k+1;
    for(let c=0;c<3;c++) {
      const a=at(k,k,k,c),d=at(j,j,j,c);
      const b=(at(j,k,k,c)+at(k,j,k,c)+at(k,k,j,c))/3;
      const e=(at(j,j,k,c)+at(j,k,j,c)+at(k,j,j,c))/3;
      const p=3*(-a+3*b-3*e+d),q=6*(a-2*b+e),r=3*(-a+b);
      const u=p>0?-q/(2*p):-1;
      const min=Math.min(r,p+q+r,...u>0&&u<1?[(p*u+q)*u+r]:[]);
      slopes.trilinear[c]=Math.min(slopes.trilinear[c],min*(n-1));
      slopes.tetrahedral[c]=Math.min(slopes.tetrahedral[c],(d-a)*(n-1));
    }
  }
  return {state:Object.values(slopes).every(xs=>xs.every(x=>x>=-1e-8))?'nondecreasing':'reverses',
    continuousDerivativeLowerBound:Object.fromEntries(modes.map(m=>[m,slopes[m].map(x=>round(x))]))};
}

export function compileGradeCube(model,options,need) {
  const d=plain(options,['title','size','transfer','guardFade8','maxInterpolationError8','neutralPolicy'],'LUT options',need);
  const {title='Auteur SDR Grade',size=33,transfer='srgb',guardFade8=24,maxInterpolationError8=2,neutralPolicy='block'}=d;
  need(typeof title==='string'&&/^[A-Za-z0-9][A-Za-z0-9 _.()-]{0,80}$/.test(title),'invalid LUT title');
  need([17,33].includes(size)&&['srgb','linear'].includes(transfer),'choose size 17 or 33 and explicit srgb or linear transfer');
  need(bounded(guardFade8,2,100)&&bounded(maxInterpolationError8,.01,12)&&['block','report'].includes(neutralPolicy),'invalid LUT guard, error or neutral policy');

  const {box,g,rows,fitTol8}=model;
  const encode=transfer==='srgb'?srgb:x=>x,decode=transfer==='srgb'?linear:x=>x;
  const N=size-1;
  const declared={min:box.min.map(encode),max:box.max.map(encode)};
  const lo=declared.min.map(x=>Math.ceil(x*N)),hi=declared.max.map(x=>Math.floor(x*N));
  // Make authored proof/guard boundaries coincide with actual LUT cell
  // faces. No cell outside this support can include a transformed node.
  const support={min:lo.map(x=>x/N),max:hi.map(x=>x/N)};
  const guarded=lo.some((x,i)=>x>0||hi[i]<N);
  const common={source:'supplied-sdr-patch-calibration',executed:false,visualConfirmed:null,mediaVerified:null,title,size,transfer,
    declared,support,guarded,guardFade8,maxInterpolationError8,neutralPolicy,limits:[
      'Normalized RGB cube using the explicitly chosen transfer in sRGB primaries. No gamut conversion, exposure metadata, tone mapping or HDR.',
      'Table range and unchanged colors outside the guarded cell support are mathematical for trilinear/tetrahedral interpolation.',
      'Interpolation error versus the smooth intended look is sampled unless full-domain linear affine.',
      'Patch match and interpolation results do not verify appearance, media, capture or display behavior.',
    ]};
  const block=(reason,extra={})=>({report:{...common,state:'blocked',reason,...extra},table:null});
  if(lo.some((x,i)=>hi[i]-x<2)) return block('declared RGB box is too narrow for a guarded LUT at this size');

  function intended(rgb) {
    if(rgb.some((x,i)=>x<support.min[i]||x>support.max[i])) return rgb;
    let weight=1;
    for(let i=0;i<3;i++) {
      if(lo[i]>0) weight*=smooth(clamp((rgb[i]-support.min[i])*255/guardFade8));
      if(hi[i]<N) weight*=smooth(clamp((support.max[i]-rgb[i])*255/guardFade8));
    }
    if(!weight) return rgb;
    const input=rgb.map(decode);
    return input.map((x,i)=>{
      const y=x+(dot(g.matrix[i],input)+g.bias[i]-x)*weight;
      need(bounded(y,-1e-9,1+1e-9),'proposed LUT output is outside the proved range');
      return encode(clamp(y));
    });
  }

  const table=new Float64Array(3*size**3),min=[1,1,1],max=[0,0,0];
  for(let b=0;b<size;b++) for(let g=0;g<size;g++) for(let r=0;r<size;r++) {
    const rgb=intended([r/N,g/N,b/N]),off=3*(r+size*(g+size*b));
    for(let j=0;j<3;j++) {
      const x=round(clamp(rgb[j]),9);
      table[off+j]=x;min[j]=Math.min(min[j],x);max[j]=Math.max(max[j],x);
    }
  }
  const gamut={state:'bounded',convexInterpolationWithinNormalizedRange:true,
    encodedMin:min,encodedMax:max,outsideSupportIdentityDeviationMax:guarded?5e-10:0};
  const ramp=neutral(table,size);
  const code=x=>255*srgb(decode(clamp(x)));
  const error=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(code(x)-code(b[i]))));
  const witnesses=rows.map(({id,use,from,to,tol})=>{
    const v=from.map(encode),target=to.map(encode),tol8=use==='fit'?fitTol8:tol;
    const a=error(readGrid(table,size,v,'trilinear'),target),b=error(readGrid(table,size,v,'tetrahedral'),target);
    return {id,use,tol8,maxError8:round(Math.max(a,b)),trilinearError8:round(a),tetrahedralError8:round(b),
      state:Math.max(a,b)<=tol8+1e-7?'within':'outside'};
  });
  const loss=witnesses.filter(x=>x.state==='outside').map(x=>x.id);
  if(loss.length) return block('baked LUT would lose a training, withheld or protected patch',{gamut,neutral:ramp,witnesses,violations:loss});
  if(ramp.state==='reverses'&&neutralPolicy==='block')
    return block('baked LUT has a continuous neutral ramp reversal',{gamut,neutral:ramp,witnesses});

  // Includes nine-digit node rounding and the grade fitter's bounded
  // allowance for numerical excursions at zero and one.
  const bound=!guarded&&transfer==='linear'?7e-10*255*12.92:null;
  const maxMeasured={trilinear:{error:0,at:null},tetrahedral:{error:0,at:null}};
  let samples=0;
  if(bound===null) for(let b=0;b<N;b++) for(let g=0;g<N;g++) for(let r=0;r<N;r++) {
    // All cells outside a bounded grade's support are identity.
    if(r<lo[0]||r>=hi[0]||g<lo[1]||g>=hi[1]||b<lo[2]||b>=hi[2]) continue;
    for(const k of cellSamples) {
      const x=[(r+k[0])/N,(g+k[1])/N,(b+k[2])/N],ideal=intended(x);
      for(const m of modes) {
        const e=error(readGrid(table,size,x,m),ideal);
        if(e>maxMeasured[m].error) maxMeasured[m]={error:e,at:x.map(x=>round(x))};
      }
      samples++;
    }
  }
  const interpolation={kind:bound===null?'sampled':'exact-affine-up-to-node-rounding',samples,continuousMaxError8Bound:bound,
    worstSamples:Object.fromEntries(modes.map(m=>[m,{error8:round(maxMeasured[m].error),at:maxMeasured[m].at}]))};
  if((bound??Math.max(...modes.map(m=>maxMeasured[m].error)))>maxInterpolationError8)
    return block('baked LUT interpolation exceeds the declared error tolerance',{gamut,neutral:ramp,witnesses,interpolation});
  return {report:{...common,state:'ready',gamut,neutral:ramp,witnesses,interpolation},table};
}

export function gradeCubeRows(table,options,need) {
  const {from=0,count=12}=plain(options,['from','count'],'LUT row options',need),total=table.length/3;
  need(Number.isInteger(from)&&bounded(from,0,total-1)&&Number.isInteger(count)&&bounded(count,1,48),'choose a bounded LUT row interval');
  const end=Math.min(from+count,total);
  return {from,next:end<total?end:null,total,rows:Array.from({length:end-from},(_,i)=>Array.from(table.slice((from+i)*3,(from+i+1)*3)))};
}

export function serializeGradeCube(table,report) {
  const rows=['# Auteur offline SDR proof; transfer='+report.transfer,
    'TITLE "'+report.title+'"','LUT_3D_SIZE '+report.size,'DOMAIN_MIN 0 0 0','DOMAIN_MAX 1 1 1'];
  for(let i=0;i<table.length;i+=3) rows.push([table[i],table[i+1],table[i+2]].map(n=>n.toFixed(9)).join(' '));
  return rows.join('\n')+'\n';
}
