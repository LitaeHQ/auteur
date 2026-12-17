import {crc32,deflateSync} from 'node:zlib';
const clip=x=>Math.min(255,Math.max(0,Math.round(x))),s=(x,m)=>((x%m)+m)%m;
const C=(x,w,h,f)=>({pos:[x,0,0],rotDeg:[0,0,0],imageSize:[w,h],intrinsics:[f,f,w/2,h/2]});
export const frameColor=(x,z,depth)=>{
  // Smooth independent colors on the two static, truly different-depth faces.
  const a=Math.round(150*x+1e-8),b=Math.round(150*z+1e-8);
  if(depth===3)return [clip(72+36*Math.sin(a/19)),clip(164+28*Math.cos(b/17)),clip(169+30*Math.cos((a+b)/21))];
  const blue=(s(a+22,85)<51)!==(s(b+9,77)<49),cross=(Math.abs(a+8)<18||Math.abs(b-13)<10)&&a>-190&&a<190&&b>-150&&b<210;
  return cross?[230,170,54]:blue?[clip(80+23*Math.sin(b/11)),clip(116+29*Math.cos(a/19)),clip(187+27*Math.sin((a+b)/29))]:
    [clip(171+41*Math.sin(a/31)),clip(119+22*Math.cos(b/11)),clip(103+21*Math.sin((a-b)/13))];
};
export function encodeTestPNG(w,h,rgb){
  const ih=Buffer.alloc(13),raw=Buffer.alloc((3*w+1)*h);
  ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=2;
  for(let y=0;y<h;y++)rgb.copy(raw,y*(3*w+1)+1,y*3*w,(y+1)*3*w);
  function chunk(name,b){
    const c=Buffer.alloc(12+b.length);c.writeUInt32BE(b.length);c.write(name,4);b.copy(c,8);
    c.writeUInt32BE(crc32(c.subarray(4,-4)),c.length-4);return c;
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ih),chunk('sRGB',Buffer.from([0])),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
export function cameraFixture({negative=null,usePng=true,large=false}={}){
  const w=large?112:64,h=large?76:40,f=large?90:60,scale=large?.2:.3,target=C(0,w,h,f),
    W=w+32,H=h+20;
  const guard=large?[19,21,28,34]:[11,10,19,17],rect=large?[45,28,67,48]:[27,13,38,27];
  const ctrlBack=large?[78,31,97,46]:[43,12,56,25];
  const inputs=[
    ['build_a','build',-3,-.37*w],['build_b','build',-2,.19*w],['build_c','build',-1,.39*w],
    ['check_d','witness',1,.39*w],['check_e','witness',2,.19*w],['check_f','witness',3,-.37*w],
  ];
  function draw(view,{actor=null,bad=false,tint=false,badSurface=false}={}){
    const [w,h]=view.imageSize,N=w*h,dep=Buffer.alloc(2*N),rgb=Buffer.alloc(3*N),sid=Buffer.alloc(N),msk=Buffer.alloc(N);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x,a=(x+.5-w/2)/f,b=(h/2-y-.5)/f,pos=view.pos[0],xFront=pos+3*a,zFront=3*b;
      const isNear=xFront>=-1.6&&xFront<-.61&&Math.abs(zFront)<.9;
      const z=pos+6*a,X=pos+2*a,Z=2*b;
      let d=isNear?3:6,surface=isNear?2:1,cc=frameColor(pos+d*a,d*b,d);
      if(tint&&z>-.45&&z<.45&&Math.abs(6*b)<.42)cc=[245,28,72];
      if(badSurface&&z>-.45&&z<.45&&Math.abs(6*b)<.42)surface=7;
      if(actor!==null&&X>actor-.105&&X<actor+.105&&Math.abs(Z)<.19){
        d=2;surface=20;msk[i]=255;cc=[245,199,24];
        if(Math.abs(Z-.08)<.037)cc=[235,29,53];
      }
      if(bad&&Math.abs(X)<.15&&Math.abs(Z)<.19){d=2;surface=27;cc=[90,230,31];}
      dep.writeUInt16LE(d*1000,i*2);sid[i]=surface;rgb.set(cc,3*i);
    }
    const png=encodeTestPNG(w,h,rgb);
    return {rgb,png,dep,sid,msk};
  }
  const inputImages={},sources=inputs.map(([id,role,c,actor])=>{
    const view=C(c*scale,W,H,f),o=draw(view,{actor:(actor+(f/3)*view.pos[0])/(f/2),
      bad:id==='check_f'&&negative==='near',
      tint:id==='check_f'&&negative==='colour',
      badSurface:id==='check_f'&&negative==='surface'});
    inputImages[id]=o;
    return {id,role,view,...(usePng?{png:o.png.toString('base64')}:{rgb8:o.rgb.toString('base64')}),
      depth16le:o.dep.toString('base64'),surface8:o.sid.toString('base64'),mask8:o.msk.toString('base64')};
  });
  const clean=draw(target),occupied=draw(target,{actor:0});
  const spec={target,sources,controls:[
      {id:'front_fence',rect:guard,surface:2,minTexture8:5,maxDelta8:1},
      {id:'wall_fence',rect:ctrlBack,surface:1,minTexture8:8,maxDelta8:1},
    ],requires:[{id:'repair_area',rect,surface:1}],policy:{depthTolM:.015,buildTol8:1,witnessTol8:2}};
  const repair={target:usePng?{png:occupied.png.toString('base64')}:{rgb8:occupied.rgb.toString('base64')},rects:[rect],seamTol8:0};
  return {spec,repair,target,clean,occupied,rect,inputImages};
}
