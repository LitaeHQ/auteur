// Distinct fixed-view authored marker plates for portable integration tests.
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';

const size=[160,100], plane=[4,2];
const palette={
  nw:[225,39,41],ne:[50,224,66],se:[47,112,239],sw:[236,213,50],
  violet:[179,69,235],cyan:[48,215,217],runner:[237,122,50],handle:[245,85,155]
};
const H0=[[132,6,14],[6,64,14],[.07,-.03,1]],H1=[[115,-5,24],[2,74,8],[-.03,.095,1]];
const corners=['nw','ne','se','sw'].map(id=>({id,rgb:palette[id]}));
const checks=[{id:'violet',uv:[.32,.28],rgb:palette.violet},{id:'cyan',uv:[.71,.79],rgb:palette.cyan}];
const fixed={nw:[0,0],ne:[1,0],se:[1,1],sw:[0,1],...Object.fromEntries(checks.map(k=>[k.id,k.uv]))};
const A=[24000,1001],B=[30000,1001];
const project=(uv,H)=>{const [U,V]=uv,r=H.map(([a,b,c])=>a*U+b*V+c);return [r[0]/r[2],r[1]/r[2]];};
const motion=t=>{
  const phase=[.44+.31*t+.02*t*t,.51+.039*t+.033*t*t],
    heading=.22+1.4*t,span=[Math.cos(heading)*.43/plane[0],Math.sin(heading)*.43/plane[1]];
  return {runner:phase,handle:phase.map((v,i)=>v+span[i])};
};
const locations=(n,side,kind)=>{
  const t=(n-(side===0?18:23))/((side===0?A[0]:B[0])/1001),H=side===0?H0:H1;
  const x={...fixed,...motion(t)},V=Object.fromEntries(Object.entries(x).map(([k,uv])=>[k,project(uv,H)]));
  if(kind==='reverse'&&side===1)for(const p of Object.values(V)){p[0]=size[0]-p[0];p[1]=size[1]-p[1];}
  if(kind==='bad-check'&&side===1)V.cyan[0]+=9;
  if(kind==='drift'&&side===0&&n===2)V.nw[1]+=7;
  if(kind==='missing'&&side===1&&n===23)delete V.runner;
  if(kind==='double'&&side===1&&n===23)V.extra=[69,70];
  return V;
};

export function filmSpec(kind='good'){
  return {format:'auteur.action-plate-match/1',name:'Independent gallery movement',planeM:plane,
    markers:{corners,checks,pivot:{id:'runner',rgb:palette.runner},tip:{id:'handle',rgb:palette.handle},extentM:[.36,.5]},
    detector:{tolerance8:4,minPixels:7,maxPixels:40,maxDiameter:9,minFill:.46},outputRate:A,
    outgoing:{file:'wide.mov',rate:A,trim:0,window:[16,20],anchorFrame:0},
    incoming:{file:kind==='good'?'detail.mov':kind+'.mov',rate:B,trim:43,window:[18,28],anchorFrame:0},
    gates:{positionM:.06,tipM:.085,headingDeg:15,holdoutPx:1.4,driftPx:.8,speedFactor:1.65,ambiguityGap:.035}};
}

export function sourcePoints(kind='good'){
  const spec=filmSpec(kind);
  const clip=(side,input)=>({size,rate:input.rate,trim:input.trim,window:input.window,anchorFrame:0,
    frames:Array.from({length:side?48:38},(_,frame)=>({frame,points:locations(frame,side,kind)}))});
  return {name:spec.name,planeM:spec.planeM,corners:corners.map(k=>k.id),checks:Object.fromEntries(checks.map(k=>[k.id,k.uv])),
    moving:{pivot:'runner',tip:'handle',extentM:spec.markers.extentM},outputRate:spec.outputRate,
    outgoing:clip(0,spec.outgoing),incoming:clip(1,spec.incoming),gates:spec.gates};
}

function video(root,file,kind,side){
  const [w,h]=size,frames=side?48:38,rate=side?B:A,raw=Buffer.alloc(w*h*3*frames);
  function paint(buf,u,v,r,rgb){
    for(let y=Math.max(0,Math.floor(v-r));y<Math.min(h,Math.ceil(v+r));y++)
      for(let x=Math.max(0,Math.floor(u-r));x<Math.min(w,Math.ceil(u+r));x++)
        if((x+.5-u)**2+(y+.5-v)**2<=r*r){
          const q=3*(y*w+x);buf.set(rgb,q);
        }
  }
  for(let f=0;f<frames;f++){
    const buf=raw.subarray(f*w*h*3,(f+1)*w*h*3);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const n=(x+y+f)%7,d=3*(y*w+x);
      buf[d]=side?27+n:37+n;buf[d+1]=side?43+n:31+n;buf[d+2]=side?37+n:44+n;
    }
    const p=locations(f,side,kind);
    if(p.runner&&p.handle){
      for(let i=0;i<15;i++){
        const s=i/15,at=p.runner.map((x,j)=>x+(p.handle[j]-x)*s);
        paint(buf,...at,3.8,side?[77,87,96]:[90,75,99]);
      }
    }
    for(const [role,p0] of Object.entries(p))paint(buf,...p0,role==='extra'?1.5:2.7,palette[role==='extra'?'runner':role]);
  }
  const r=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','rawvideo','-pixel_format','rgb24',
    '-video_size',w+'x'+h,'-framerate',rate.join('/'),'-i','pipe:0','-an','-c:v','png','-pix_fmt','rgb24',
    '-threads','1','-video_track_timescale',String(rate[0]),'-f','mov',join(root,file)],{input:raw,encoding:'utf8',timeout:300000});
  if(r.error||r.status!==0)throw new Error(String(r.error??r.stderr));
}

export function makePlates(root,kind='good'){
  const spec=filmSpec(kind);
  video(root,spec.outgoing.file,kind,0);video(root,spec.incoming.file,kind,1);
  writeFileSync(join(root,'plates.json'),JSON.stringify(spec,null,2)+'\n');
  return spec;
}
