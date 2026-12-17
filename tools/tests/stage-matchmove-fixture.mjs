import {crc32,deflateSync} from 'node:zlib';

const w=288,h=232,verticalFovDeg=65,rad=Math.PI/180;
const palette=[[246,24,31],[38,229,54],[28,49,247],[237,197,17],[234,32,220],[20,215,221],[246,112,22],
  [117,31,238],[36,241,141],[162,246,24],[241,32,110],[227,123,246]];
const anchor=[
  [-2.7,6.1,-1.3],[2.65,7.75,-1.75],[-2.8,9.3,1.8],[3.3,10.1,2.1],[-1.85,5.25,1.55],[1.55,5.85,.9],
  [1.2,9.4,-2.16],[-1.28,8.35,-1.86],[-.79,4.96,-.73],[1.25,11.8,2.27],[-.25,6.25,2.46],[2.1,7.12,-.63],
];
const markers=anchor.map((world,i)=>({id:'m'+i,world,role:i<8?'fit':i<10?'guard':'witness',rgb:palette[i]}));
const pins=[{id:'letter',world:[.18,7.2,.25]},{id:'table',world:[-1.08,6.9,-.35]}];
const focal=h/(2*Math.tan(verticalFovDeg*rad/2));
function exactProject(world,cam){
  // Independent synthetic source, only yaw and pitch, using plain angle geometry.
  const [x,y,z]=world.map((v,i)=>v-cam.origin[i]),a=cam.yaw*rad,b=cam.pitch*rad;
  const r=x*Math.cos(a)+y*Math.sin(a),q=-x*Math.sin(a)+y*Math.cos(a),fo=q*Math.cos(b)+z*Math.sin(b),u=z*Math.cos(b)-q*Math.sin(b);
  return [w/2+focal*r/fo,h/2-focal*u/fo];
}
function png(rgb){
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
function fixtureFrame(i,mode){
  const cam={origin:[-.2+.045*i+.012*i*i+(mode==='jump'&&i>=2?.58:0),-.35+.022*i,.26+.014*i],
    yaw:-1.6+.26*i,pitch:.6+.08*i};
  const b=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const a=3*(y*w+x),band=(x<52+y*.5)?21:(y>190-x*.19?32:6),
      l=Math.round(32+band+11*Math.sin((x+i*.75)/23)+9*Math.cos(y/16));
    b.set([l-7,l+4,l+8],a);
  }
  const centers={};
  function blob(cx,cy,color){
    for(let y=Math.floor(cy-5);y<=cy+5;y++)for(let x=Math.floor(cx-5);x<=cx+5;x++){
      if(x>=0&&x<w&&y>=0&&y<h&&Math.hypot(x+.5-cx,y+.5-cy)<3.3)b.set(color,3*(y*w+x));
    }
  }
  for(const m of markers){
    const a=exactProject(m.world,cam);centers[m.id]=a;
    if(m.id==='m11'&&i===2){
      if(mode==='missing')continue;
      if(mode==='displaced')a[0]+=6.2;
      if(mode==='duplicate')blob(a[0]+13,a[1]+13,m.rgb);
    }
    blob(...a,m.rgb);
  }
  return {rgb:b,png:png(b),centers,cam,pins:Object.fromEntries(pins.map(m=>[m.id,exactProject(m.world,cam)]))};
}
export function cameraFixture(mode=null){
  const native=Array.from({length:5},(_,i)=>fixtureFrame(i,mode));
  return {native,spec:{format:'auteur.stage-matchmove-brief/1',imageSize:[w,h],rate:[24000,1001],
    frames:native.map((x,i)=>({sourceFrame:235+i,png:x.png.toString('base64')})),markers:structuredClone(markers),
    prior:{pos:[-.25,-.4,.25],rotDeg:[1,0,-1.8],fov:verticalFovDeg},pins:structuredClone(pins),
    bounds:{positionM:1.75,angleDeg:10},
    limits:{fitPx:.6,guardPx:.9,witnessPx:1.05,maxSpeedMps:7.3,maxTurnDegS:85}}};
}
