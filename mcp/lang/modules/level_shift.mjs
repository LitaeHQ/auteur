// Architectural framing with a level, shifted rectilinear camera. Authored geometry only.
import {isProxy} from 'node:util/types';
import {axesFromRotation,obbCorners,toLocal} from './spatial.mjs';

const tags=['architectural camera','lens shift','parallel verticals','horizon placement','image circle','off-axis','rectilinear','facade'];
const example=`const p=levelShift.solve({
  lens:{sensorMm:[36,20.25],focalMm:[14,40],shiftMm:[[-12,12],[-12,12]],imageCircleMm:52},
  stations:{street:{pos:[0,-12,1.7],yawDeg:0},plaza:{pos:[0,-19,1.7],yawDeg:0}},
  subjects:{
    facade:{pos:[0,0,4],min:[-2,-.12,-4],max:[2,.12,4],safe:[.08,.08,.92,.94]},
    doorpost:{base:[1,0,0],heightM:3,safe:[.1,.1,.9,.95]}
  },hero:"facade",horizonV:[.6,.83]
});`;
export const api=[
  {name:'levelShift.solve',sig:'levelShift.solve({lens,stations,subjects,hero,horizonV?,depthM?})',
    returns:'{state:"planned"|"blocked",source,chosen?,stations,executed:false,visualConfirmed:null}',
    required:['state','source','stations','visualConfirmed'], tags,example:example+'return p',
    summary:'Offline. Keep the camera level so world verticals stay parallel, and choose a station, focal length and optical center that fit authored subjects and horizon inside a bounded shift lens and image circle. See docs/level-shift.md.'},
  {name:'levelShift.view',sig:'levelShift.view(originalSolve,{station?}={})',
    returns:'{state:"modeled",view,boxes,subjects,shiftMm,horizonV,focalMm,imageCircle,executed:false,visualConfirmed:null}',
    required:['state','view','subjects','visualConfirmed'], tags,example:example+'return levelShift.view(p)',
    summary:'Offline. Read the chosen or another feasible station as a playblast-ready shifted view. Reports exact authored bounds and the sensor-corner reserve, not actual optical performance or runtime camera.'},
  {name:'levelShift.preview',sig:'levelShift.preview(originalSolve,{station?,width=256,height=144,focus?,compareCentered=false,attach=true}={})',
    returns:'{state:"proxy_rendered",review,order,visualConfirmed:null}',
    required:['state','review','order','visualConfirmed'], tags,example:example+'return levelShift.preview(p,{compareCentered:true})',
    summary:'Offline. Paint supplied opaque solid boxes with the solved off-axis camera, optionally alongside the clipped unshifted reference at the same physical station and focal length. Never controls the game or certifies visibility.'}
];

const flags={source:'authored-level-lens-shift',executed:false,visualConfirmed:null,runtimeCamera:null,
  limits:'Ideal level rectilinear camera at declared stationary viewpoints only. No placement clearance, photographs, lens-specific performance/distortion, complex geometry, game or real visibility evidence.'};
const own=(x,k)=>Object.getOwnPropertyDescriptor(x,k),data=d=>d&&Object.hasOwn(d,'value');
const arr=(x,a,b)=>!isProxy(x)&&Array.isArray(x)&&x.length>=a&&x.length<=b&&
  Array.from({length:x.length},(_,i)=>own(x,i)).every(data);
const copy=x=>Array.from({length:x.length},(_,i)=>own(x,i).value);
const num=(x,lo,hi)=>Number.isFinite(x)&&lo<=x&&x<=hi;
const tuple=(x,n,lo,hi)=>arr(x,n,n)&&copy(x).every(a=>num(a,lo,hi));
const nm=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype)&&x!=='then';
const rad=Math.PI/180, epsilon=1e-10, unitBox=[0,0,1,1];
const line=(m,b,why)=>({m,b,why});
const at=(r,f)=>r.m*f+r.b;
const pos=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));

function envelope(lines,f,upper) {
  return lines.reduce((a,b)=>(upper?at(a,f)>at(b,f):at(a,f)<at(b,f))?a:b);
}
function tighten(interval,lowers,uppers) {
  for(const a of lowers) for(const b of uppers) {
    // All pairwise lower <= upper inequalities are necessary and sufficient.
    const delta=a.m-b.m, gap=b.b-a.b;
    if(delta===0) {
      if(gap<-epsilon)return {from:a.why,to:b.why};
    }else{
      const bound=gap/delta,k=delta>0?1:0;
      if(k===1? bound<interval[k]:bound>interval[k])interval[k]=bound;
      if(interval[0]>interval[1]+epsilon)return {from:a.why,to:b.why};
    }
  }
  return null;
}
function magnitudeLines(lows,highs,half) {
  // Feasible shift closest to 0: absolute value = max(0, all lows, all -highs).
  // Image circle needs the farthest sensor corner, half-gate + abs(shift).
  return [line(0,half),...lows.map(q=>line(q.m,half+q.b)),...highs.map(q=>line(-q.m,half-q.b))];
}
function radiusRanges(linX,linY,range,radius) {
  const [lo,hi]=range, cuts=[lo,hi],r2=radius*radius;
  for(const rows of [linX,linY])for(let i=0;i<rows.length;i++)for(let j=0;j<i;j++){
    const a=rows[i],b=rows[j],t=(a.b-b.b)/(b.m-a.m);
    if(t>lo&&t<hi)cuts.push(t);
  }
  cuts.sort((a,b)=>a-b);
  let min=Infinity,first=Infinity,last=-Infinity;
  for(let i=1;i<cuts.length;i++){
    const a=cuts[i-1],b=cuts[i],mid=(a+b)/2,x=envelope(linX,mid,true),y=envelope(linY,mid,true);
    const q=f=>at(x,f)**2+at(y,f)**2, v=x.m*x.m+y.m*y.m;
    const minAt=v>0?pos(-(x.m*x.b+y.m*y.b)/v,a,b):a;
    min=Math.min(min,q(minAt));
    // With both active lines fixed, this quadratic is convex. Bisect outward
    // from the exact clamped vertex, maintaining the inside endpoint.
    if(q(minAt)>r2+epsilon)continue;
    const root=(edge,inside)=>{
      if(q(edge)<=r2)return edge;
      for(let j=0;j<56;j++){
        const s=(edge+inside)/2;
        if(q(s)>r2)edge=s;else inside=s;
      }
      return inside;
    };
    first=Math.min(first,root(a,minAt));
    last=Math.max(last,root(b,minAt));
  }
  return {range:first<=last?[first,last]:null,minRadiusMm:Math.sqrt(min)};
}
function shapeAt(q,g,f,shift) {
  return q.bounds.map((v,i)=>.5+(v*f+shift[i%2])/g[i%2]);
}
function station(s,subjects,hero,g,focal,shift,horizon,clip,radius) {
  const rotDeg=[0,0,s.yawDeg],frame={pos:s.pos,...axesFromRotation(rotDeg)};
  const [w,h]=g, [minD,maxD]=clip, interval=[...focal],proj={};
  const lows=shift.map(([a],i)=>[line(0,a,'shift-min-'+i)]);
  const highs=shift.map(([,b],i)=>[line(0,b,'shift-max-'+i)]);
  lows[1].push(line(0,(horizon[0]-.5)*h,'horizon-min'));
  highs[1].push(line(0,(horizon[1]-.5)*h,'horizon-max'));
  for(const [id,q] of Object.entries(subjects)) {
    const local=q.corners.map(c=>toLocal(frame,c)),depth=local.map(p=>p[1]);
    const depthM=[Math.min(...depth),Math.max(...depth)];
    if(depthM[0]<minD||depthM[1]>maxD)return {state:'blocked',reason:'depth-bounds',subject:id,depthM};
    const uv=local.map(([x,d,z])=>[x/d,-z/d]);
    const bounds=[Math.min(...uv.map(p=>p[0])),Math.min(...uv.map(p=>p[1])),
      Math.max(...uv.map(p=>p[0])),Math.max(...uv.map(p=>p[1]))];
    proj[id]={bounds,depthM,...(q.vertical?{upright:uv}:{}),safe:q.safe};
    for(let i=0;i<2;i++){
      lows[i].push(line(-bounds[i],(q.safe[i]-.5)*g[i],id+(i?' top':' left')));
      highs[i].push(line(-bounds[i+2],(q.safe[i+2]-.5)*g[i],id+(i?' bottom':' right')));
    }
  }
  for(let i=0;i<2;i++){
    const witness=tighten(interval,lows[i],highs[i]);
    if(witness)return {state:'blocked',reason:'safe-frame-or-shift',axis:i?'vertical':'horizontal',witness};
  }
  if(interval[1]<interval[0])interval[1]=interval[0];
  const optic=radiusRanges(magnitudeLines(lows[0],highs[0],w/2),magnitudeLines(lows[1],highs[1],h/2),interval,radius);
  if(!optic.range)return {state:'blocked',reason:'image-circle',focalBeforeCircleMm:interval,minCornerRadiusMm:optic.minRadiusMm};
  const f=optic.range[1], center=lows.map((a,i)=>pos(0,at(envelope(a,f,true),f),at(envelope(highs[i],f,false),f)));
  const opticalCenter=center.map((a,i)=>pos(.5+a/g[i],0,1));
  const rects=Object.fromEntries(Object.entries(proj).map(([id,q])=>[id,{
    rect:shapeAt(q,g,f,center),depthM:q.depthM,safe:q.safe,
    ...(q.upright?{upright:q.upright.map(p=>p.map((x,i)=>.5+(x*f+center[i])/g[i]))}:{})
  }]));
  const score=rects[hero].rect[3]-rects[hero].rect[1],r=Math.hypot(w/2+Math.abs(center[0]),h/2+Math.abs(center[1]));
  return {state:'feasible',view:{pos:s.pos,rotDeg,fov:pos(2*Math.atan(h/(2*f))/rad,10,130),opticalCenter},
    shiftMm:center,horizonV:opticalCenter[1],focalMm:f,focalFeasibleMm:optic.range,heroHeight:score,
    imageCircle:{farCornerRadiusMm:r,radiusMarginMm:Math.max(0,radius-r),minPossibleCornerRadiusMm:optic.minRadiusMm},subjects:rects};
}

export function install({GtaError,globals}) {
  const stable=new WeakMap(),need=(ok,why)=>{if(!ok)throw new GtaError('levelShift: '+why);};
  function fields(x,allowed,label) {
    need(x!==null&&typeof x==='object'&&!isProxy(x)&&!Array.isArray(x),label+' needs a plain record');
    const p=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&keys.every(k=>
      typeof k==='string'&&(!allowed||allowed.includes(k))&&data(own(x,k))),label+' needs own data fields and no unexpected keys');
    return Object.fromEntries(keys.map(k=>[k,own(x,k).value]));
  }
  function names(x,a,b,label){
    const o=fields(x,null,label),ids=Object.keys(o).sort();
    need(num(ids.length,a,b)&&ids.every(nm)&&new Set(ids.map(k=>k.toLowerCase())).size===ids.length,
      label+' needs '+a+'..'+b+' distinct simple names');
    return Object.fromEntries(ids.map(k=>[k,o[k]]));
  }
  function vector(x,n,lo,hi,label){
    need(tuple(x,n,lo,hi),label+' needs '+n+' bounded numbers');return copy(x);
  }
  function interval(x,lo,hi,label) {
    const t=vector(x,2,lo,hi,label);need(t[0]<=t[1],label+' is not ordered');return t;
  }
  function solve(input) {
    const o=fields(input,['lens','stations','subjects','hero','horizonV','depthM'],'solve');
    const lens=fields(o.lens,['sensorMm','focalMm','shiftMm','imageCircleMm','reserveMm'],'lens');
    const g=vector(lens.sensorMm,2,6,70,'sensorMm');
    need(num(g[0]/g[1],.4,4),'sensor aspect must be .4..4');
    const focal=interval(lens.focalMm,6,250,'focalMm');
    need(2*Math.atan(g[1]/(2*focal[1]))/rad>=10-epsilon&&2*Math.atan(g[1]/(2*focal[0]))/rad<=130+epsilon,
      'focal range must produce a vertical field of view of 10..130 degrees');
    need(arr(lens.shiftMm,2,2),'shiftMm must be [horizontal range, vertical range]');
    const shift=copy(lens.shiftMm).map((w,i)=>{
      const [a,b]=interval(w,-70,70,'shiftMm axis '+i), half=g[i]/2, q=[Math.max(a,-half),Math.min(b,half)];
      need(q[0]<=q[1],'mechanical shift must overlap the sensor gate on axis '+i);return q;
    });
    const reserve=lens.reserveMm??0;
    need(num(lens.imageCircleMm,10,250)&&num(reserve,0,lens.imageCircleMm/2-1),'invalid imageCircleMm diameter or reserveMm');
    const usableRadius=lens.imageCircleMm/2-reserve;
    const horizon=interval(o.horizonV??[0,1],0,1,'horizonV');
    const clip=interval(o.depthM??[.05,500],.05,500,'depthM');
    need(clip[0]<clip[1],'depthM must have positive span');
    const stations=Object.fromEntries(Object.entries(names(o.stations,1,12,'stations')).map(([id,v])=>{
      const s=fields(v,['pos','yawDeg'],id);
      need(num(s.yawDeg,-360,360),id+' needs a finite yawDeg, no pitch/roll');
      return [id,{pos:vector(s.pos,3,-10000,10000,id+' pos'),yawDeg:s.yawDeg}];
    }));
    const subjects=Object.fromEntries(Object.entries(names(o.subjects,1,12,'subjects')).map(([id,v])=>{
      const s=fields(v,['pos','min','max','rotDeg','colour','base','heightM','safe'],id);
      const safe=vector(s.safe??unitBox,4,0,1,id+' safe');
      need(safe[0]<safe[2]&&safe[1]<safe[3],id+' safe rectangle needs positive area');
      if(Object.hasOwn(s,'base')||Object.hasOwn(s,'heightM')){
        need(Object.keys(s).every(k=>['base','heightM','safe'].includes(k))&&num(s.heightM,.001,100),id+' upright needs base and heightM only');
        const base=vector(s.base,3,-10000,10000,id+' base');
        return [id,{vertical:true,safe,corners:[base,[base[0],base[1],base[2]+s.heightM]]}];
      }
      const box={pos:vector(s.pos,3,-10000,10000,id+' pos'),rotDeg:vector(s.rotDeg??[0,0,0],3,-360,360,id+' rotDeg'),
        min:vector(s.min,3,-100,100,id+' min'),max:vector(s.max,3,-100,100,id+' max')};
      need(box.min.every((x,i)=>box.max[i]-x>=.001),id+' box dimensions must be at least .001 m');
      if(Object.hasOwn(s,'colour')){
        need(typeof s.colour==='string'&&/^#[a-f0-9]{6}$/i.test(s.colour),id+' colour needs #rrggbb');
        box.colour=s.colour;
      }
      return [id,{box,safe,corners:obbCorners({pos:box.pos,...axesFromRotation(box.rotDeg)},box.min,box.max)}];
    }));
    need(nm(o.hero)&&Object.hasOwn(subjects,o.hero),'hero must name an authored subject');
    const results=Object.fromEntries(Object.entries(stations).map(([id,s])=>[id,station(s,subjects,o.hero,g,focal,shift,horizon,clip,usableRadius)]));
    const order=Object.keys(results).filter(k=>results[k].state==='feasible').sort((a,b)=>{
      const x=results[a],y=results[b],score=t=>Math.round(t.heroHeight/epsilon);
      return score(y)-score(x)||y.imageCircle.radiusMarginMm-x.imageCircle.radiusMarginMm||(a<b?-1:1);
    });
    const details=Object.fromEntries(Object.entries(results).map(([id,v])=>[id,v.state==='feasible'?{
      state:v.state,focalMm:v.focalMm,focalFeasibleMm:v.focalFeasibleMm,heroHeight:v.heroHeight,horizonV:v.horizonV,
      radiusMarginMm:v.imageCircle.radiusMarginMm
    }:v]));
    const out=structuredClone({...flags,state:order.length?'planned':'blocked',hero:o.hero,chosen:order[0]??null,
      ranking:order,stations:details,sensorMm:g});
    if(order.length)stable.set(out,{chosen:order[0],results,g,subjects,hero:o.hero});
    return out;
  }
  function original(p,id){
    const saved=stable.get(p);
    need(saved,'expected original feasible solve result');
    const k=id??saved.chosen;
    need(nm(k)&&saved.results[k]?.state==='feasible','station was not feasible in original solve');
    return [saved,k,saved.results[k]];
  }
  function view(p,options={}){
    const opt=fields(options,['station'],'view options'),[saved,id,r]=original(p,opt.station);
    const boxes=Object.fromEntries(Object.entries(saved.subjects).filter(([,q])=>q.box).map(([k,q])=>[k,q.box]));
    return structuredClone({...r,...flags,state:'modeled',station:id,boxes,aspect:saved.g[0]/saved.g[1]});
  }
  function preview(p,options={}){
    const opt=fields(options,['station','width','height','focus','compareCentered','attach'],'preview options');
    const f=view(p,{station:opt.station}),{width=256,height=144,compareCentered=false,attach=true}=opt;
    need(Number.isInteger(width)&&num(width,96,320)&&Number.isInteger(height)&&num(height,64,180),'invalid proxy viewport');
    need(Math.abs(width/height-f.aspect)<epsilon,'pixel dimensions must match sensor aspect; choose a different viewport or render separately');
    need(typeof compareCentered==='boolean'&&typeof attach==='boolean','preview switches must be boolean');
    const keys=Object.keys(f.boxes);
    need(keys.length>0&&keys.length<=12,'preview needs 1..12 authored opaque boxes');
    const focus=opt.focus??keys.slice(0,4);
    need(arr(focus,0,4)&&copy(focus).every(k=>nm(k)&&Object.hasOwn(f.boxes,k))&&new Set(copy(focus)).size===focus.length,'invalid proxy focus boxes');
    const order=compareCentered?['centered reference','shifted solution']:['shifted solution'];
    const frames=compareCentered?[{atS:0,view:{...f.view,opticalCenter:[.5,.5]}},{atS:1,view:f.view}]:[{atS:0,view:f.view}];
    const review=globals.playblast.sheet({boxes:f.boxes,frames,width,height,columns:frames.length,focus:copy(focus),attach});
    return {...flags,state:'proxy_rendered',station:f.station,review,order};
  }
  return {globals:{levelShift:{solve,view,preview}}};
}
