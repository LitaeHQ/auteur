import {crc32,deflateSync} from 'node:zlib';
const w=100,h=70;
const mk=(id,localCenter,rgb)=>({id,localCenter,rgb});
const plate={id:'poster',size:[28,42],markers:[mk('post_a',[4.5,4.5],[232,28,239]),mk('post_b',[21.5,36.5],[65,220,241])]};
const front={id:'slat',size:[14,21],markers:[mk('slat_a',[3.5,3.5],[244,63,38]),mk('slat_b',[10.5,16.5],[248,216,30])]};
const other={id:'stand',size:[14,21],markers:[mk('stand_a',[3.5,3.5],[47,245,65]),mk('stand_b',[10.5,16.5],[24,96,248])]};
const decode=x=>x<=10.31475?x/3294.6:((x+14.025)/269.025)**2.4;
const decoded=Float64Array.from({length:256},(_,x)=>decode(x)); // each 8-bit value once: render() reads tens of millions
const encode=x=>Math.round(x<=.0031308?3294.6*x:269.025*x**(1/2.4)-14.025);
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
function buildLayer(l,mode){
  const [ww,hh]=l.size,template=Buffer.alloc(ww*hh),tex=Buffer.alloc(ww*hh*3);
  for(let v=0;v<hh;v++)for(let u=0;u<ww;u++){
    const i=v*ww+u;
    const inside=l.id==='poster'?(mode!=='double'||v<10||v>=31||u<7):true;
    if(!inside)continue;
    template[i]=255;
    let c=l.id==='poster'?(Math.floor(u/5)+Math.floor(v/6))%2?[191,123,62]:[55,95,142]:
      l.id==='slat'?(v%7<3?[197,75,50]:[116,52,34]):v%8<3?[67,147,120]:[41,102,102];
    for(const a of l.markers){
      if(Math.hypot(u+.5-a.localCenter[0],v+.5-a.localCenter[1])<2.1)c=a.rgb;
    }
    tex.set(c,3*i);
  }
  return {...l,template,tex};
}
function stage(){
  const rgb=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const z=42+((Math.floor(x/3)+Math.floor(y/3))%2)*37+Math.round(y/14),
      c=y<12?[z-4,z+3,z+6]:[z-13,z+4,z+7];
    rgb.set(c,3*(y*w+x));
  }
  return {rgb,png:png(rgb)};
}
function authoredOrigins(frame,mode){
  const j=frame-100;
  if(mode==='double')return [[44-3*j,24],[20+3*j,24],[45,14]];
  const holder=j<=4?47-(22/4)*j:25-(14/4)*(j-4),poster=30+2*j;
  return [[holder-(mode==='trajectory'&&frame===105?2:0),24],[poster,12]];
}
function render(layers,bg,frame,mode,precision=8){
  const origins=authoredOrigins(frame,mode),rgb=Buffer.alloc(w*h*3),
    masks=Object.fromEntries(layers.map(l=>[l.id,Buffer.alloc(w*h)]));
  const nearest=(X,Y)=>{
    for(let i=0;i<layers.length;i++){
      const l=layers[i],[ox,oy]=origins[i],[ww,hh]=l.size,u=Math.floor(X-ox),v=Math.floor(Y-oy);
      if(u<0||u>=ww||v<0||v>=hh||l.template[v*ww+u]!==255)continue;
      const at=(v*ww+u)*3;
      if(mode==='texture'&&frame===104&&l.id==='poster'&&u>=10&&u<15&&v>=4&&v<9)
        return {id:l.id,color:[208,43,142]};
      return {id:l.id,color:l.tex.subarray(at,at+3)};
    }
    return null;
  };
  // Where no layer is near, all samples of a pixel are the background's: their mean is made once for each value.
  const n=precision*precision,alone=new Map(),mean=v=>{
    if(!alone.has(v)){let s=0;for(let i=0;i<n;i++)s+=decoded[v];alone.set(v,encode(s/n));}
    return alone.get(v);
  };
  const near=(x,y)=>layers.some((l,i)=>x+1>=origins[i][0]&&x<=origins[i][0]+l.size[0]&&y+1>=origins[i][1]&&y<=origins[i][1]+l.size[1]);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,b=3*i;
    if(!near(x,y)){for(let k=0;k<3;k++)rgb[b+k]=mean(bg.rgb[b+k]);continue;}
    const center=nearest(x+.5,y+.5);
    if(center)masks[center.id][i]=255;
    const sum=[0,0,0];
    for(let fy=0;fy<precision;fy++)for(let fx=0;fx<precision;fx++){
      const z=nearest(x+(fx+.5)/precision,y+(fy+.5)/precision)?.color??bg.rgb.subarray(b,b+3);
      for(let k=0;k<3;k++)sum[k]+=decoded[z[k]];
    }
    rgb.set(sum.map(z=>encode(z/n)),b);
  }
  if(mode==='mask'&&frame===104)masks.poster[16*w+48]=0;
  if(mode==='control'&&frame===105)rgb[(4*w+4)*3]=255;
  return {frame,rgb,png:png(rgb),origins,masks,roleAt:nearest};
}
export function cameraFixture(mode=null){
  const layers=(mode==='double'?[front,other,plate]:[front,plate]).map(l=>buildLayer(l,mode)),bg=stage();
  const native=Array.from({length:9},(_,i)=>render(layers,bg,100+i,mode));
  const a=mode==='double'?[100,108]:[100,104,108],mid=mode==='double'?[101]:[101,105];
  const spec={format:'auteur.witnessed-motion-fill-brief/1',size:[w,h],rate:[24000,1001],
    background:{png:bg.png.toString('base64')},
    layers:layers.map(({id,size,template,markers})=>({id,size,template8:template.toString('base64'),markers})),
    anchors:a.map(frame=>({sourceFrame:frame,png:native[frame-100].png.toString('base64'),
      masks:Object.fromEntries(Object.entries(native[frame-100].masks).map(([k,b])=>[k,b.toString('base64')]))})),
    witnesses:mid.map(frame=>({sourceFrame:frame,png:native[frame-100].png.toString('base64')})),
    controls:[{id:'reference_wall',rect:[2,2,12,10],minTexture8:14}],
    policy:{markerTolerance8:6,witnessMarkerErrorPx:.72,textureTolerance8:0,backgroundTolerance8:0,witnessPixelTolerance8:1,
      maxWitnessChangedPct:.06,maxWitnessMean8:.1},
  };
  return {spec,native,bg,layers,w,h};
}
