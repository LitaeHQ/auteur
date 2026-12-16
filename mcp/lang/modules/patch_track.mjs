// Translation-only comparison of supplied pixels. Never identify an object,
// recover a pose, certify fresh capture or infer why a pattern disappeared.
import {createHash} from 'node:crypto';
import {decodeStill} from './capture.mjs';

export const api=[{
  name:'capture.patchTrack',
  sig:'capture.patchTrack({frames,target,control?,radius=8,controlRadius=8,maxError=14,ambiguityGap=1.5,minTexture=12,minCorrelation=0.8,maxLightShift=24})',
  returns:'{state:"sampled"|"inconclusive",source:"provided",frameSize,reference,rows,spans,executed:false,semanticVerdict:null}',
  required:['state','source','reference','rows','spans','executed','semanticVerdict'],
  tags:['pixel tracking','motion','visual evidence','opaque png','image registration','untouched control','reveal','compare footage'],
  summary:'Offline. Supply 2–12 opaque RGB(A) PNG frames ({width,height,data:base64,clockMs}), same dimensions and crop, and a textured target patch [left,top,right,bottom] in first-frame pixels. An optional disjoint stationary control supplies local image translation and one common additive brightness offset. Compare each frame to the original template; report integer screen and control-relative translations only for unique reliable matches, not repeated content or edges of the bounded search. Missing matches do not establish occlusion or identity. No files, game, image editing, or visual verdict. See docs/patch-track.md.',
  example:'return capture.patchTrack({frames: suppliedPngFrames, target:[36,44,58,66], control:[95,20,114,37], radius:12})',
}];

const common={source:'provided',executed:false,semanticVerdict:null,visibility:null};
const limits='Supplied encoded RGB only. Integer translations, one control if supplied, no independent capture, camera, scale, pose, identity, occlusion or world motion verification.';
const finite=(x,l,h)=>Number.isFinite(x)&&x>=l&&x<=h;
const integer=(x,l,h)=>Number.isSafeInteger(x)&&finite(x,l,h);
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const options=(x,keys)=>record(x)&&Object.keys(x).every(k=>keys.includes(k));
const round=x=>+x.toFixed(5);
const overlap=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];
const shift=(a,x,y)=>[a[0]+x,a[1]+y,a[2]+x,a[3]+y];
const packed=/^[A-Za-z0-9+/]+={0,2}$/;
const boxPixels=b=>(b[2]-b[0])*(b[3]-b[1]);

function bytesOf(s) {
  return s.length*3/4-(s.endsWith('==')?2:s.endsWith('=')?1:0);
}
function decode(f) {
  const {px,channels}=decodeStill({width:f.width,height:f.height,data:f.data,mimeType:'image/png',bytes:bytesOf(f.data)},480);
  // Canonicalize opaque RGB(A): PNG compression, row filters and spare alpha
  // are not new pixels. Count a repeat even if the supplied clock changed.
  if(channels===3)return px;
  const rgb=Buffer.alloc(f.width*f.height*3);
  for(let i=0,j=0;i<px.length;i+=4,j+=3) {
    rgb[j]=px[i];rgb[j+1]=px[i+1];rgb[j+2]=px[i+2];
  }
  return rgb;
}
function template(image,w,b) {
  const [l,t,r,d]=b, rows=d-t, cols=r-l;
  const pixels=Buffer.alloc(cols*rows*3), sum=[0,0,0], sq=[0,0,0];
  for(let y=0;y<rows;y++) {
    const start=((t+y)*w+l)*3;
    image.copy(pixels,y*cols*3,start,start+cols*3);
  }
  for(let i=0;i<pixels.length;i++) {
    const j=i%3, x=pixels[i];sum[j]+=x;sq[j]+=x*x;
  }
  // Compute spatial texture separately per channel. A solid red patch is
  // not a distinctive texture just because red differs from green.
  const n=cols*rows;
  const texture=Math.sqrt(sum.reduce((f,s,i)=>f+(sq[i]/n-(s/n)**2),0)/3);
  return {pixels,cols,rows,texture,sum,b};
}
function search(image,w,ref,cx,cy,radius,light) {
  const {cols,rows,pixels,b}=ref,n=pixels.length;
  let best=null, second=null;
  for(let dy=cy-radius;dy<=cy+radius;dy++)for(let dx=cx-radius;dx<=cx+radius;dx++) {
    let differential=0,squares=0;
    for(let y=0,j=0;y<rows;y++) {
      let at=((b[1]+y+dy)*w+b[0]+dx)*3;
      for(let x=0;x<cols*3;x++,at++,j++) {
        const d=image[at]-pixels[j];differential+=d;squares+=d*d;
      }
    }
    const offset=light===null ? differential/n : light;
    const err=Math.sqrt(Math.max(0,squares/n-2*offset*differential/n+offset*offset));
    const hit={dx,dy,err,offset};
    if(best===null||err<best.err){second=best;best=hit;}
    else if(second===null||err<second.err)second=hit;
  }
  return {best,second,boundary:Math.abs(best.dx-cx)===radius||Math.abs(best.dy-cy)===radius};
}
function coherence(image,w,ref,{dx,dy}) {
  const {pixels,cols,rows,b}=ref,n=cols*rows,sum=[0,0,0],sq=[0,0,0];
  let dot=0;
  for(let y=0,j=0;y<rows;y++) {
    let at=((b[1]+y+dy)*w+b[0]+dx)*3;
    for(let x=0;x<cols*3;x++,at++,j++) {
      const k=x%3, v=image[at];sum[k]+=v;sq[k]+=v*v;dot+=v*pixels[j];
    }
  }
  const q=sum.reduce((a,s,i)=>a+sq[i]-s*s/n,0), cov=dot-sum.reduce((a,s,i)=>a+s*ref.sum[i]/n,0);
  return q>0?Math.max(-1,Math.min(1,cov/Math.sqrt(q*ref.texture**2*n*3))):0;
}
function decide(found,image,w,ref,{maxError,ambiguityGap,minCorrelation,maxLightShift},control) {
  const {best,second,boundary}=found;
  const gap=second.err-best.err;
  const correlation=coherence(image,w,ref,best);
  const diagnostics={error:round(best.err),runnerUpGap:round(gap),correlation:round(correlation)};
  const why=best.err>maxError?'template-not-matched':correlation<minCorrelation?'low-template-correlation':
    gap<ambiguityGap?'ambiguous-translation':
    boundary?'match-at-search-edge':control&&Math.abs(best.offset)>maxLightShift?'control-light-shift-too-large':null;
  return why ?{state:'inconclusive',reason:why,...diagnostics} :
    {state:'matched',shift:[best.dx,best.dy],lightShift:control?round(best.offset):null,...diagnostics};
}
function fitMargin(b,w,h,x,y,r) {
  return b[0]+x-r>=0&&b[1]+y-r>=0&&b[2]+x+r<=w&&b[3]+y+r<=h;
}

export function install({GtaError}) {
  const fail=why=>{throw new GtaError('capture.patchTrack: '+why);};
  const need=(x,why)=>{if(!x)fail(why);};
  function patchTrack(input) {
    need(options(input,['frames','target','control','radius','controlRadius','maxError','ambiguityGap','minTexture','minCorrelation','maxLightShift']),
      'expected frames, target and bounded tracking options');
    const {frames,target,control,radius=8,controlRadius=8,maxError=14,ambiguityGap=1.5,minTexture=12,minCorrelation=.8,maxLightShift=24}=input;
    need(Array.isArray(frames)&&integer(frames.length,2,12),'supply 2–12 PNG frames');
    need(integer(radius,1,16)&&integer(controlRadius,1,16)&&finite(maxError,.1,64)&&
      finite(ambiguityGap,.1,64)&&finite(minTexture,1,100)&&finite(minCorrelation,.5,1)&&finite(maxLightShift,0,64),'invalid search, texture or tolerance limit');
    const w=frames[0]?.width,h=frames[0]?.height;
    need(integer(w,16,480)&&integer(h,16,360),'expected width 16–480 and height 16–360');
    let time=-1,size=0;
    for(const f of frames) {
      need(options(f,['width','height','data','clockMs'])&&f.width===w&&f.height===h,
        'all frames must have the same supplied dimensions and known fields');
      need(finite(f.clockMs,0,Number.MAX_SAFE_INTEGER)&&f.clockMs>time,'give distinct increasing supplied clockMs');
      time=f.clockMs;
      need(typeof f.data==='string'&&f.data.length>=64&&f.data.length<=1024*1024&&f.data.length%4===0&&packed.test(f.data),
        'supply a bounded base64 opaque PNG for each frame');
      size+=f.data.length;
      need(size<=4*1024*1024,'encoded sequence exceeds 4 MiB');
    }
    const box=b=>Array.isArray(b)&&b.length===4&&Array.from(b).every((n,i)=>integer(n,0,i%2?h:w))&&
      integer(b[2]-b[0],6,32)&&integer(b[3]-b[1],6,32);
    need(box(target)&&(control===undefined||box(control)&&!overlap(target,control)),'use disjoint 6–32px half-open target/control rectangles');
    need(control===undefined?fitMargin(target,w,h,0,0,radius):fitMargin(control,w,h,0,0,controlRadius),
      'reference search window must fit entirely inside the supplied crop');
    const cost=(frames.length-1)*(boxPixels(target)*(2*radius+1)**2+
      (control===undefined?0:boxPixels(control)*(2*controlRadius+1)**2));
    need(cost<=6000000,'tracking budget exceeds 6 million patch pixels; narrow patches, search, or sequence');
    const output={...common,state:'inconclusive',frameSize:[w,h],reference:null,
      relativeTo:control===undefined?'image-only':'declared-stationary-control',rows:[],spans:[],limits};
    let ref;
    try{ref=decode(frames[0]);}catch{return {...output,reason:'unreadable-reference-png'};}
    const refTarget=template(ref,w,target), refControl=control===undefined?null:template(ref,w,control);
    output.reference={target:[...target],control:control===undefined?null:[...control],targetTexture:round(refTarget.texture),
      controlTexture:refControl?round(refControl.texture):null};
    if(refTarget.texture<minTexture||refControl&&refControl.texture<minTexture)
      return {...output,reason:refTarget.texture<minTexture?'low-target-texture':'low-control-texture'};

    const policy={maxError,ambiguityGap,minCorrelation,maxLightShift};
    const hash=px=>createHash('sha256').update(px).digest('hex');
    const seen=new Set([hash(ref)]);
    const [clock0]=frames;
    const row=(i,state,more={})=>({index:i,atMs:round(frames[i].clockMs-clock0.clockMs),state,...more});
    output.rows.push(row(0,'reference',{screenShift:[0,0],relativeShift:refControl?[0,0]:null}));
    for(let i=1;i<frames.length;i++) {
      let image;
      try{image=decode(frames[i]);}catch{output.rows.push(row(i,'inconclusive',{reason:'unreadable-frame-png'}));continue;}
      const signature=hash(image);
      if(seen.has(signature)){output.rows.push(row(i,'inconclusive',{reason:'reused-decoded-pixels'}));continue;}
      seen.add(signature);
      let c=null,cx=0,cy=0,light=0;
      if(refControl) {
        const candidate=search(image,w,refControl,0,0,controlRadius,null);
        c=decide(candidate,image,w,refControl,policy,true);
        // Use the unrounded estimate in the independent target comparison.
        if(c.state!=='matched'){output.rows.push(row(i,'inconclusive',{reason:'control-unconfirmed',control:c}));continue;}
        [cx,cy]=c.shift; light=candidate.best.offset;
      }
      if(!fitMargin(target,w,h,cx,cy,radius)) {
        output.rows.push(row(i,'inconclusive',{reason:'target-search-crosses-crop',control:c}));continue;
      }
      const found=search(image,w,refTarget,cx,cy,radius,light), targetRead=decide(found,image,w,refTarget,policy,false);
      if(targetRead.state!=='matched') {
        output.rows.push(row(i,'inconclusive',{reason:targetRead.reason,target:targetRead,control:c}));continue;
      }
      const [x,y]=targetRead.shift;
      if(c&&overlap(shift(target,x,y),shift(control,cx,cy))) {
        output.rows.push(row(i,'inconclusive',{reason:'target-overlaps-control',control:c}));continue;
      }
      output.rows.push(row(i,'matched',{screenShift:[x,y],relativeShift:c?[x-cx,y-cy]:null,control:c,
        error:targetRead.error,runnerUpGap:targetRead.runnerUpGap,correlation:targetRead.correlation}));
    }
    let span=null;
    for(const r of output.rows) {
      if(r.state==='inconclusive'){span=null;continue;}
      if(!span){span={first:r.index,last:r.index};output.spans.push(span);}
      else span.last=r.index;
    }
    output.state=output.rows.every(r=>r.state!=='inconclusive')?'sampled':'inconclusive';
    return output;
  }
  return {into:{capture:{patchTrack}}};
}

// Tiny encoded fixture, derived from an isolated RGB pattern shifted one pixel.
const sample=[
  'iVBORw0KGgoAAAANSUhEUgAAABgAAAAUCAIAAAAY12rUAAAAlElEQVR4nGNgGAXDAig5JrgkN6W1LulYfmzVyRdnXnORaZBxUGFa65KZO66fec31X87WKLCATINckps6lh8785pLQN8vpHjSjO3XyDQotGTyqpMv/svZhhRPWnni+T9ZGzINSmtdcuY1l1FgwYzt1/7J2qQ0LyLToPJpW9/x6qS2LL7zWyq4aOKplxxkGjQKRgHJAABm+DgK069x/AAAAABJRU5ErkJggg==',
  'iVBORw0KGgoAAAANSUhEUgAAABgAAAAUCAIAAAAY12rUAAAAlElEQVR4nGNgGAXDBSg5JrgkN6W1LulYfmzVyRdnXnORaZBxUGFa65KZO66fec31X87WKLCATINckps6lh8785pLQN8vpHjSjO3XyDQotGTyqpMv/svZhhRPWnni+T9ZGzINSmtdcuY1l1FgwYzt1/7J2qQ0LyLToPJpW9/x6qS2LL7zWyq4aOKplxxkGjQKRgFpAAC+zjgKxry/SQAAAABJRU5ErkJggg==',
].map((data,i)=>({width:24,height:20,clockMs:10+i*20,data}));
export const checks=[{name:'read one pixel of supplied motion, without claiming camera or world motion',
  code:'const r=capture.patchTrack({frames:'+JSON.stringify(sample)+',target:[6,6,12,12],radius:2});' +
    'return r.source==="provided" && r.rows[1].screenShift?.[0]===1 && r.rows[1].relativeShift===null && !r.executed;'}];
