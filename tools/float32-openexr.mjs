// Deliberately small shared OpenEXR v2 scanline writer (float32, no compression).
// No image decoding; callers own the channel semantics and all bounded sample production.
const fail=(ok,msg)=>{if(!ok)throw new Error('float32 EXR: '+msg);};
const ASCII=s=>Buffer.from(s+'\0','ascii');
function pack(method,...v){
  const b=Buffer.alloc(v.length*4);
  v.forEach((x,i)=>b[method](x,i*4));return b;
}
const i32=(...a)=>pack('writeInt32LE',...a),f32=(...a)=>pack('writeFloatLE',...a);
const attr=(n,type,data)=>Buffer.concat([ASCII(n),ASCII(type),i32(data.length),data]);
const zero=Buffer.of(0);
export function createFloat32Scanlines(width,height,channels,strings={},typed={}) {
  fail(Number.isInteger(width)&&Number.isInteger(height)&&width>0&&height>0&&width<=4096&&height<=4096&&
    Array.isArray(channels)&&channels.length>=1&&channels.length<=32&&width*height*channels.length*4<=128*1024*1024,
    'scanline allocation exceeds bounded limits');
  const names=[...channels].sort();
  fail(names.every((k,j)=>typeof k==='string'&&/^[A-Za-z][A-Za-z0-9._/-]{0,30}$/.test(k)&&(!j||k!==names[j-1])),
    'channels must be distinct portable names');
  const kv=Object.entries(strings);
  fail(kv.length<=24&&kv.every(([k,v])=>/^[A-Za-z][A-Za-z0-9._/-]{0,30}$/.test(k)&&
    !['channels','compression','dataWindow','displayWindow','lineOrder','pixelAspectRatio','screenWindowCenter','screenWindowWidth','chromaticities','envmap'].includes(k)&&
    typeof v==='string'&&Buffer.byteLength(v)<=65535),'invalid or reserved string attributes');
  fail(Object.keys(typed).every(k=>k==='chromaticities'||k==='envmap'),'unknown typed attribute');
  const extra=[];
  if(typed.chromaticities!==undefined){
    const c=typed.chromaticities;
    fail(Array.isArray(c)&&c.length===8&&c.every(v=>Number.isFinite(v)&&v>=0&&v<=1),'invalid chromaticities attribute');
    extra.push(attr('chromaticities','chromaticities',f32(...c)));
  }
  if(typed.envmap!==undefined){
    fail(typed.envmap==='latlong'&&width===2*height,'need a 2:1 latitude-longitude environment');
    extra.push(attr('envmap','envmap',zero));
  }
  const ch=Buffer.concat(names.flatMap(k=>[ASCII(k),i32(2),Buffer.of(1,0,0,0),i32(1,1)]).concat(zero));
  const box=i32(0,0,width-1,height-1),header=Buffer.concat([i32(20000630,2),
    attr('channels','chlist',ch),attr('compression','compression',zero),
    attr('dataWindow','box2i',box),attr('displayWindow','box2i',box),
    attr('lineOrder','lineOrder',zero),attr('pixelAspectRatio','float',f32(1)),
    attr('screenWindowCenter','v2f',f32(0,0)),attr('screenWindowWidth','float',f32(1)),
    ...kv.map(([k,v])=>attr(k,'string',Buffer.from(v,'utf8'))),...extra,zero]);
  const stride=4*width*names.length+8,table=header.length,start=table+height*8;
  const data=Buffer.alloc(start+height*stride);
  header.copy(data);
  for(let y=0;y<height;y++) {
    const off=start+stride*y;
    data.writeBigUInt64LE(BigInt(off),table+8*y);data.writeInt32LE(y,off);data.writeInt32LE(stride-8,off+4);
  }
  const offsets=Object.fromEntries(names.map((k,j)=>[k,j*width*4]));
  return {data,offsets,scanlineStart:y=>start+stride*y+8};
}
