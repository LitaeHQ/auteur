// Orthographic draft sheets from supplied upright boxes, not game screenshots.
// Resolve visible regions by depth at each sweep cell, not a global paint sort.
import { install as layoutInstall } from './set_layout.mjs';

const tags=['blueprint','floor plan','section','elevation','orthographic','depth','SVG','offline','set layout'];
const demo='const s={anchors:{deck:{pos:[10,20,3],yawDeg:30}},assets:{rack:{model:"rack",source:"model",box:{min:[-1,-.2,0],max:[1,.2,1.8]}}},props:{foreground:{asset:"rack",anchor:"deck",offset:[0,-1,0],yawDeg:25},background:{asset:"rack",anchor:"deck",offset:[.7,1,0],yawDeg:-25}}}; ';
export const api=[
  {name:'stagePrint.render',sig:'stagePrint.render(layout,{anchor,view="plan",cutM?,hidden=false,showKeepOut=true,maxCells=3600,maxSvgBytes=12000})',tags,
    returns:'{state:"drawn"|"budget",plane,bounds,surfaces,svg,layoutState,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: create a compact SVG floor plan, horizontal section, or true-depth front/right orthographic elevation. Exact upright supplied box projections, locally resolved hidden surfaces and explicit equal-depth ambiguity. No game screenshot or verification.',
    example:demo+'const p=stagePrint.render(s,{anchor:"deck",view:"front"}); return {state:p.state,surfaces:p.surfaces,svg:p.svg}'},
  {name:'stagePrint.at',sig:'stagePrint.at(layout,{anchor,view="plan",cutM?},[u,v])',tags,
    returns:'{state:"empty"|"layered"|"tied",front,layers,keepOut,visualConfirmed:null,worldClearance:null}',
    summary:'Offline: inspect supplied projected layers at a sheet coordinate in metres. Resolve nearest depth for an upright box, report ties and keep-out overlays separately. This does not read or interpret an image.',
    example:demo+'return stagePrint.at(s,{anchor:"deck",view:"front"},[0,1])'},
];

const rad=Math.PI/180,EPS=1e-8;
const evidence={source:'supplied',executed:false,visualConfirmed:null,worldClearance:null};
const palette=['#2563eb','#059669','#7c3aed','#c2410c','#0e7490','#be185d','#4d7c0f','#4f46e5','#a16207','#0369a1','#b91c1c','#6d28d9'];
const finite=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
const dict=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const turn=([x,y],a)=>[x*Math.cos(a*rad)-y*Math.sin(a*rad),x*Math.sin(a*rad)+y*Math.cos(a*rad)];
const area=p=>Math.abs(p.reduce((a,[x,y],i)=>{
  const [u,v]=sub(p[(i+1)%p.length],p[0]),[w,t]=sub([x,y],p[0]);return a+w*v-t*u;
},0))/2;
const rect=(a,b,c,d)=>[[a,b],[c,b],[c,d],[a,d]];
const val=(l,x)=>l.y+(x-l.x)*l.m;
const close=(a,b)=>Math.abs(a-b)<=EPS;
const horizontal=y=>({x:0,y,m:0});

function intervals(poly){
  const edges=[];
  for(const [i,p] of poly.entries()){
    const s=poly[(i+1)%poly.length],a=Math.min(p[0],s[0]),b=Math.max(p[0],s[0]);
    if(b-a<=EPS)continue;
    edges.push({x:p[0],y:p[1],m:(s[1]-p[1])/(s[0]-p[0]),a,b});
  }
  return edges;
}
function crossX(a,b){
  const x=Math.max(a.a,b.a),y=Math.min(a.b,b.b);
  if(y-x<=EPS||a.m===b.m)return null;
  const u=x+(val(b,x)-val(a,x))/(a.m-b.m);
  return u>x+EPS&&u<y-EPS?u:null;
}
function boundsAt(p,x){
  const range=p.lines.filter(l=>x>=l.a-EPS&&x<=l.b+EPS).sort((a,b)=>val(a,x)-val(b,x));
  if(!range.length)return null;
  return [range[0],range.at(-1)];
}
function ranks(rows){
  if(!rows.length)return [];
  rows.sort((a,b)=>a.depth-b.depth||a.shape.index-b.shape.index);
  return rows;
}
function nearest(rows){
  return rows.filter(x=>close(x.depth,rows[0].depth));
}

export function install({GtaError}) {
  const setLayout=layoutInstall({GtaError}).globals.setLayout;
  const need=(valid,message)=>{if(!valid)throw new GtaError('stagePrint: '+message);};
  function num(v,min,max,what){
    need(finite(v,min,max),what+' must be '+min+'..'+max);
    return v;
  }
  function stage(layout,options){
    need(dict(options)&&Object.keys(options).every(k=>[
      'anchor','view','cutM','hidden','showKeepOut','maxCells','maxSvgBytes'].includes(k)),'invalid options');
    const {anchor,view='plan',cutM,hidden=false,showKeepOut=true,maxCells=3600,maxSvgBytes=12000}=options;
    need(['plan','front','right'].includes(view),'view must be plan, front or right');
    need(typeof hidden==='boolean'&&typeof showKeepOut==='boolean','hidden/showKeepOut must be boolean');
    need(Number.isInteger(maxCells)&&maxCells>=1&&maxCells<=8000,'maxCells must be an integer 1–8000');
    need(Number.isInteger(maxSvgBytes)&&maxSvgBytes>=1000&&maxSvgBytes<=200000,'maxSvgBytes must be an integer 1000–200000');
    if(cutM!==undefined){need(view==='plan','cutM is a horizontal section only');num(cutM,-500,500,'cutM');}
    const r=setLayout.plan(layout);
    need(typeof anchor==='string'&&Object.hasOwn(r.anchors,anchor),'unknown layout anchor');
    const frame=r.anchors[anchor],plan=view==='plan';
    function project(id,pos,heading,box,source,index){
      const xy=turn(sub(pos,frame.pos),-frame.yawDeg),angle=heading-frame.yawDeg;
      const z=pos[2]-frame.pos[2],lo=z+box.min[2],hi=z+box.max[2];
      if(cutM!==undefined&&(cutM<lo-EPS||cutM>hi+EPS))return null;
      const p=rect(box.min[0],box.min[1],box.max[0],box.max[1]).map(v=>add(xy,turn(v,angle)));
      const depth=view==='right'?p.map(([x,y])=>[y,-x]):p;
      const u=depth.map(v=>v[0]),a=Math.min(...u),b=Math.max(...u);
      const poly=plan?p:rect(a,lo,b,hi);
      return {id,index,source,lines:intervals(depth),a,b,lo,hi,depth:cutM===undefined?-hi:-cutM,
        poly,totalAreaM2:plan?area(poly):(b-a)*(hi-lo)};
    }
    const marks=Object.entries(r.marks).map(([id,m],i)=>project(id,m.pos,m.headingDeg,m.box,m.source,i)).filter(Boolean);
    const overlay=[];
    for(const [id,p] of Object.entries(layout.keepOut??{})){
      const a=p.anchor===undefined?null:r.anchors[p.anchor];
      const pos=a?[...add(a.pos,turn(p.offset,a.yawDeg)),a.pos[2]+p.offset[2]]:p.pos;
      const plotted=project(id,pos,(a?.yawDeg??0)+(p.yawDeg??0),p.box,'keepOut',overlay.length);
      if(plotted)overlay.push(plotted);
    }
    const plane={anchor,view,uAxis:view==='right'?'forward':'right',vAxis:plan?'forward':'up',
      depthNote:view==='right'?'nearer means larger local right':plan?'nearer means higher local up':'nearer means smaller local forward',
      ...(cutM!==undefined?{cutM}:{})};
    return {r,plane,plan,marks,overlay,hidden,showKeepOut,maxCells,maxSvgBytes};
  }

  function stack(q,u,v){
    function layer(s){
      if(u<s.a-EPS||u>s.b+EPS)return null;
      const lr=boundsAt(s,u);
      if(!lr)return null;
      const lo=q.plan?val(lr[0],u):s.lo,hi=q.plan?val(lr[1],u):s.hi;
      if(v<lo-EPS||v>hi+EPS)return null;
      return {shape:s,depth:q.plan?s.depth:val(lr[0],u),atBoundary:close(v,lo)||close(v,hi)||close(u,s.a)||close(u,s.b)};
    }
    return {rows:ranks(q.marks.map(layer).filter(Boolean)),overlays:q.overlay.map(layer).filter(Boolean).map(x=>x.shape.id)};
  }
  function at(layout,options,p){
    const q=stage(layout,options);
    need(Array.isArray(p)&&p.length===2,'sheet point needs [u,v]');
    const [u,v]=[...p].map(x=>num(x,-300000,300000,'sheet coordinate'));
    const {rows,overlays}=stack(q,u,v),front=nearest(rows);
    return {...evidence,state:rows.length?(front.length>1?'tied':'layered'):'empty',plane:q.plane,
      front:front.map(r=>r.shape.id),layers:rows.map(r=>({name:r.shape.id,cameraDepthM:r.depth,atBoundary:r.atBoundary})),
      keepOut:overlays,layoutState:q.r.state};
  }

  function render(layout,options){
    const q=stage(layout,options),shown=q.showKeepOut?q.overlay:[];
    const colors=new Map(q.marks.map((p,i)=>[p.id,palette[i%palette.length]]));
    const stats={slices:0,cells:0};
    const all=[...q.marks,...shown].flatMap(p=>p.poly);
    const min=[0,1].map(i=>all.length?Math.min(...all.map(p=>p[i])):0);
    const max=[0,1].map(i=>all.length?Math.max(...all.map(p=>p[i])):1);
    const common={...evidence,plane:q.plane,bounds:{min,max},layoutState:q.r.state,
      layoutConflicts:q.r.conflictCount,keepOutCount:q.overlay.length,stats};
    const fail=(reason)=>({...common,state:'budget',reason,surfaces:null,svg:null});
    const scans=q.marks.flatMap(p=>p.lines);
    const xs=scans.flatMap(l=>[l.a,l.b]);
    for(const [i,a] of scans.entries())for(let j=i+1;j<scans.length;j++){
      const c=crossX(a,scans[j]);
      if(c!==null)xs.push(c);
    }
    xs.sort((a,b)=>a-b);
    const unique=[];
    for(const x of xs)if(!unique.length||!close(x,unique.at(-1)))unique.push(x);
    if(unique.length>4096)return fail('sliceLimit');
    const bins=new Map(),best=new Map();
    const cover=Object.fromEntries(q.marks.map(m=>[m.id,{name:m.id,source:m.source,
      totalAreaM2:m.totalAreaM2,shownAreaM2:0,ambiguousAreaM2:0}]));
    const cells=[];
    for(let i=1;i<unique.length;i++){
      const u0=unique[i-1],u1=unique[i],u=(u0+u1)/2;
      if(u1-u0<=EPS)continue;
      stats.slices++;
      const active=[];
      for(const s of q.marks){
        if(u<=s.a||u>=s.b)continue;
        const f=boundsAt(s,u);
        if(!f)continue;
        const [l,h]=q.plan?f:[horizontal(s.lo),horizontal(s.hi)];
        active.push({shape:s,l,h,depth:q.plan?s.depth:val(f[0],u)});
      }
      const edges=active.flatMap(r=>[r.l,r.h]).sort((a,b)=>val(a,u)-val(b,u));
      let last=null;
      for(let j=1;j<edges.length;j++){
        const l=edges[j-1],h=edges[j],vlo=val(l,u),vhi=val(h,u),v=(vlo+vhi)/2;
        if(vhi-vlo<=EPS)continue;
        const stack=ranks(active.filter(r=>v>val(r.l,u)&&v<val(r.h,u)));
        const layers=nearest(stack);
        if(!layers.length){last=null;continue;}
        stats.cells++;
        if(stats.cells>q.maxCells)return fail('cellLimit');
        const size=(u1-u0)*(vhi-vlo),id=layers.length===1?layers[0].shape.id:null;
        if(id===null)for(const layer of layers)cover[layer.shape.id].ambiguousAreaM2+=size;
        else{
          cover[id].shownAreaM2+=size;
          if(!best.has(id)||best.get(id).area<size)best.set(id,{point:[u,v],area:size});
        }
        const key=id??'*';
        if(last&&last.key===key&&close(val(last.h,u),vlo)){last.h=h;continue;}
        last={key,u0,u1,l,h};
        cells.push(last);
      }
    }
    // Merge neighboring pieces of the same exposed faces across sweep slabs.
    const edgeKey=(l,x)=>[l.m,val(l,x)].map(v=>v.toFixed(7)).join(',');
    const ends=new Map();
    for(const c of cells){
      const left=[c.key,c.u0.toFixed(7),edgeKey(c.l,c.u0),edgeKey(c.h,c.u0)].join(':');
      const old=ends.get(left);
      if(old&&old.u1===c.u0){old.u1=c.u1;c.merge=true;}
      const right=[c.key,c.u1.toFixed(7),edgeKey(c.l,c.u1),edgeKey(c.h,c.u1)].join(':');
      ends.set(right,c.merge?old:c);
    }
    for(const c of cells){
      if(c.merge)continue;
      const poly=[[c.u0,val(c.l,c.u0)],[c.u1,val(c.l,c.u1)],[c.u1,val(c.h,c.u1)],[c.u0,val(c.h,c.u0)]];
      if(!bins.has(c.key))bins.set(c.key,[]);
      bins.get(c.key).push(poly);
    }

    const width=800,height=540,pad=32;
    const gain=Math.min((width-2*pad)/Math.max(max[0]-min[0],.1),
      (height-2*pad-22)/Math.max(max[1]-min[1],.1));
    const ink=([u,v])=>[pad+(u-min[0])*gain,height-pad-(v-min[1])*gain].map(a=>Math.round(a*10)/10);
    const made=poly=>'M'+poly.map(ink).map(v=>v.join(',')).join('L')+'Z';
    const paths=[...bins].map(([id,polys])=>'<path fill="'+(id==='*'?'#9ca3af':colors.get(id))+
      '" fill-opacity=".72" d="'+polys.map(made).join('')+'"/>');
    const outlines=q.hidden?q.marks.map(s=>'<path d="'+made(s.poly)+'" fill="none" stroke="'+colors.get(s.id)+
      '" stroke-width="1" stroke-dasharray="4 3"/>'):[];
    const masks=shown.map(s=>'<path d="'+made(s.poly)+'" fill="none" stroke="#dc2626" stroke-dasharray="5 3" stroke-width="1.5"/>');
    const labels=[...best].filter(([,p])=>p.area*gain*gain>=350).map(([id,p])=>{
      const [x,y]=ink(p.point);
      return '<text x="'+x+'" y="'+y+'" text-anchor="middle" fill="#111827" font-size="12">'+id+'</text>';
    });
    const label=q.plane.view+(q.plane.cutM!==undefined?' cut at '+q.plane.cutM+' m':'')+
      ' | '+q.plane.uAxis+' / '+q.plane.vAxis+' (m) | supplied geometry';
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+
      '"><rect width="100%" height="100%" fill="#f8fafc"/><g font-family="sans-serif"><text x="20" y="24" font-size="15" fill="#0f172a">'+
      label+'</text>'+paths.join('')+outlines.join('')+masks.join('')+labels.join('')+'</g></svg>';
    const surfaces=Object.values(cover).map(m=>({...m,coveredAreaM2:Math.max(0,m.totalAreaM2-m.shownAreaM2-m.ambiguousAreaM2)}));
    return {...common,state:'drawn',surfaces,svg:svg.length<=q.maxSvgBytes?svg:null,svgBytes:svg.length,
      svgReason:svg.length>q.maxSvgBytes?'svgSizeLimit':null};
  }

  return {globals:{stagePrint:{render,at}}};
}
