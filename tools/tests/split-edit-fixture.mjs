import {crc32,deflateSync} from 'node:zlib';
const w=120,h=80,rate=[30000,1001],B=f=>Math.floor(f*48000*1001/30000);
const startFrame=900,pictureCut=906,exclusiveEnd=915,X=B(startFrame),cutRel=B(pictureCut)-X;
const outStart=100,inStart=206,shifts={out:B(outStart)-X,in:B(inStart)-B(pictureCut)};
const colors={out:[228,157,48],in:[84,214,226]};
function encode(rgb){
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
const inRect=(x,y,[l,t,r,b])=>x>=l&&x<r&&y>=t&&y<b;
function pictures(side,mode){
  const first=side==='out'?98:201;
  return Array.from({length:18},(_,i)=>{
    const sourceFrame=first+i,raw=Buffer.alloc(w*h*3);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const n=(y*w+x)*3;
      let c=side==='out'?[84+(x>>4)%8,48+(y>>4)%16,43]:[36+(y>>4)%4,66+(x>>4)%8,84+Math.round(y/8)];
      if(y>26&&y<50&&Math.abs(x-(18+4*i))<12)c=side==='out'?[126,61,72]:[98,103,136];
      if(inRect(x,y,[10,6,29,18])&&!(mode==='picture'&&sourceFrame===inStart&&side==='in'))c=colors[side];
      if(inRect(x,y,[48+i,60,78+i,63]))c=side==='out'?[195,135,53]:[64,175,227];
      raw.set(c,n);
    }
    return {sourceFrame,rgb:raw,png:encode(raw)};
  });
}
function room(s,c){
  const p=s/48000;
  return Math.round((c===0?1:.73)*(260*Math.sin(2*Math.PI*281*p)+135*Math.sin(2*Math.PI*91*p+.19))+
    (c===0?20:-40)*Math.cos(2*Math.PI*183*p+.2));
}
function audio(side,mode,kind){
  const sample0=B(side==='out'?98:199),n=36000,bytes=Buffer.alloc(n*4);
  const uses=kind==='j'?{out:[7360,7470],in:[8235,8385]}:{out:[10800,10950],in:[12000,12120]};
  const [a,b]=uses[side];
  for(let i=0;i<n;i++)for(let c=0;c<2;c++){
    const s=sample0+i-X-shifts[side];let value=room(s,c);
    if(s>=a&&s<b){
      const shape=Math.min(1,(s-a+1)/12,(b-s)/12);
      value+=Math.round((c===0?1:.74)*shape*(1800*Math.sin((s-a)*.49)+900*Math.sin((s-a)*.193)));
    }
    if(mode==='room'&&side==='in'&&s>=7860&&s<7947)value=7*value+(c===0?660:-250);
    if(mode==='jump'&&side==='in'&&s===cutRel-1800)value+=5000;
    if(mode==='cue'&&side==='in'&&s>=a&&s<b)value=0;
    bytes.writeInt16LE(value,4*i+c*2);
  }
  return {sample0,sampleRate:48000,bytes,cue:[X+shifts[side]+a,X+shifts[side]+b],allowed:[a-20,b+20]};
}
export function cameraFixture(mode=null,kind='j'){
  const media={out:{pics:pictures('out',mode),audio:audio('out',mode,kind)},in:{pics:pictures('in',mode),audio:audio('in',mode,kind)}};
  const spec={format:'auteur.witnessed-split-edit-brief/1',name:kind==='j'?'Arrival with sound first':'Departure with sound held',
    kind,size:[w,h],output:{startFrame,exclusiveEnd,pictureCut},picture:{outStart,inStart},
    options:kind==='j'?[
      {id:'early_truncation',offsetSamples:-2350,preference:-1},{id:'leading_room',offsetSamples:-1800,preference:0},
      {id:'later_authorized',offsetSamples:-1650,preference:1},
    ]:[
      {id:'early_truncation',offsetSamples:900,preference:-1},{id:'outgoing_tail',offsetSamples:1700,preference:0},
      {id:'later_authorized',offsetSamples:1840,preference:1},
    ],
    cues:['out','in'].map(side=>({id:side==='out'?'outgoing_cue':'incoming_cue',side,phase:side==='out'?'fit':'witness',
      sourceSamples:media[side].audio.cue,allowedOutput:media[side].audio.allowed,minRms16:270,minPeak16:490})),
    room:[{id:'room_after',before:[-265,-45],after:[45,265],maxLevelDeltaDb:4.7,maxBalanceDeltaDb:4,maxDcStep16:250}],
    pictureGuards:[
      {id:'before_cut_slate',outputFrame:905,side:'out',rect:[10,6,29,18],rgb:colors.out,minPixels:150,tolerance8:0},
      {id:'after_cut_slate',outputFrame:906,side:'in',rect:[10,6,29,18],rgb:colors.in,minPixels:150,tolerance8:0},
    ],
  };
  for(const s of ['out','in']){
    const a=media[s].audio;
    spec[s]={rate,frames:media[s].pics.map(f=>({sourceFrame:f.sourceFrame,png:f.png.toString('base64')})),
      sound:{sampleRate:48000,sample0:a.sample0,pcm16le:a.bytes.toString('base64')}};
  }
  return {spec,media,shifts,cutRel};
}
