import {crc32,deflateSync} from 'node:zlib';
const w=128,h=84,aw=48,ah=32,activeUV=[.13,.14,.87,.86];
const old=[31,83,104],jacket=[184,60,37],stripe=[139,38,25];
const markerColors=[[249,25,43],[45,241,62],[100,39,247],[245,200,25],[28,226,223],[236,39,224],[25,98,244]];
const markRoles=[
  ['nw',[0,0]],['ne',[1,0]],['se',[1,1]],['sw',[0,1]],
  ['top',[.50,.057]],['bottom',[.58,.945]],['right',[.94,.515]],
];
const probes=[
  ['logo',[.21,.23]],['label',[.74,.22]],['left',[.22,.75]],['righttext',[.75,.74]],
];
function encode(w,h,rgb){
  const ih=Buffer.alloc(13),rows=Buffer.alloc((3*w+1)*h);
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=2;
  for(let y=0;y<h;y++)rgb.copy(rows,y*(3*w+1)+1,y*3*w,(y+1)*3*w);
  function chunk(name,data){
    const c=Buffer.alloc(12+data.length);c.writeUInt32BE(data.length);c.write(name,4);data.copy(c,8);
    c.writeUInt32BE(crc32(c.subarray(4,-4)),c.length-4);return c;
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ih),chunk('sRGB',Buffer.from([0])),
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
function camera(i,mode){
  const a=20.15+1.6*i+(mode==='jump'&&i>=3?13:0),b=11.6+.7*i,L=88.2-1.6*i,T=59.3-.35*i,D=.105+.004*i,E=-.028,R=8-.4*i,B=2.2+.67*i;
  const xy=(u,v)=>{const d=1+D*u+E*v;return [(a+L*u+R*v)/d,(b+B*u+T*v)/d];};
  const uv=(x,y)=>{
    const A=L-D*x,Q=R-E*x,S=B-D*y,V=T-E*y,X=x-a,Y=y-b,j=A*V-S*Q;
    return [(V*X-Q*Y)/j,(A*Y-S*X)/j];
  };
  return {xy,uv};
}
function source(i,mode){
  const cam=camera(i,mode),rgb=Buffer.alloc(w*h*3),mask=Buffer.alloc(w*h),knownFore=[];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const [u,v]=cam.uv(x+.5,y+.5),n=y*w+x;
    const bg=(Math.floor(x/16)+Math.floor(y/14))%2===0?[49,56,63]:[64,72,80];
    const inFace=u>=0&&u<=1&&v>=0&&v<=1,inAperture=u>=activeUV[0]&&u<=activeUV[2]&&v>=activeUV[1]&&v<=activeUV[3];
    let color=inFace?(inAperture?old:[34,39,56]):bg;
    const actorX=40+3.1*i+.18*(y-51),actorTop=48-1.15*i,actorBottom=79;
    if(Math.abs(x+.5-actorX)<4.4&&y+.5>=actorTop&&y+.5<actorBottom){
      color=(x+y)%11<4?stripe:jacket;
      mask[n]=255;knownFore.push(n);
      if(mode==='omitted'&&i===3&&inAperture)mask[n]=0;
    }
    if(mode==='overmask'&&i===3&&inAperture&&x>62)mask[n]=255;
    rgb.set(color,n*3);
  }
  for(const [j,[,uv]] of markRoles.entries()){
    const [X,Y]=cam.xy(...uv),cx=X+(i===3&&j===4&&mode==='bezel'?5.8:0),cy=Y;
    for(let y=Math.floor(cy-4);y<cy+4;y++)for(let x=Math.floor(cx-4);x<cx+4;x++){
      if(x>=0&&x<w&&y>=0&&y<h&&Math.hypot(x+.5-cx,y+.5-cy)<2.45)rgb.set(markerColors[j],3*(y*w+x));
    }
  }
  return {cam,rgb,mask,knownFore,png:encode(w,h,rgb)};
}
function artwork(i){
  const rgb=Buffer.alloc(aw*ah*3),colors=[[230-i*21,193+i*9,39+i*13],[180-i*16,51+i*15,100+i*21],[56+i*16,183-i*18,215-i*5],[94+i*16,138+i*12,56+i*16]];
  for(let y=0;y<ah;y++)for(let x=0;x<aw;x++){
    const block=+(x>=aw/2)+2*+(y>=ah/2),c=colors[block],middle=(x>21&&x<26)||(y>13&&y<18);
    rgb.set(middle?[245,234,225]:c,3*(y*aw+x));
  }
  return {rgb,png:encode(aw,ah,rgb),probes:probes.map(([id,uv],j)=>({id,uv,rgb:colors[j],tolerance8:2}))};
}
export function cameraFixture(mode=null){
  const originals=Array.from({length:6},(_,i)=>source(i,mode)),art=Array.from({length:5},(_,i)=>artwork(i));
  const spec={format:'auteur.screen-playback-brief/1',source:{size:[w,h],rate:[24000,1001],
    frames:originals.map((o,i)=>({sourceFrame:410+i,png:o.png.toString('base64'),protect8:o.mask.toString('base64')}))},
    art:{size:[aw,ah],rate:[24000,1001],frames:art.map((v,i)=>({artFrame:50+i,png:v.png.toString('base64'),probes:v.probes}))},
    corners:markRoles.slice(0,4).map(([id],j)=>({id,rgb:markerColors[j]})),
    bezel:markRoles.slice(4).map(([id,uv],j)=>({id,uv,rgb:markerColors[j+4]})),
    activeUV,cues:[
      {id:'hold_logo',startFrame:410,exclusiveEnd:412,artStartFrame:50,mode:'hold'},
      {id:'play_reel',startFrame:412,exclusiveEnd:416,artStartFrame:51,mode:'native'},
    ],signatures:{oldScreen:[old],foreground:[jacket,stripe],tolerance8:3},limits:{minForegroundPx:20,minVisibleProbes:2,maxWitnessPx:.8}};
  if(mode==='art'){spec.art.frames[2].png=spec.art.frames[4].png;}
  return {spec,originals,art};
}
