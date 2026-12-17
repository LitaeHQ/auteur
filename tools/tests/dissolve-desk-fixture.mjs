import {crc32,deflateSync} from 'node:zlib';
const w=120,h=80,first={out:100,in:200};
const hero=[246,169,42],runway=[30,37,48],badge=[239,58,100],base=[37,45,57],gate=[43,229,182],gateBg=[31,54,49];
const badgeRect=[70,45,101,67],safetyRect=[14,44,39,67];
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
const inside=(x,y,[l,t,r,b])=>x>=l&&x<r&&y>=t&&y<b;
export const badgeShape=(x,y)=>inside(x,y,[80,50,91,62])&&(y<53||x<83||x>=88||y>=59);
const gateShape=(x,y)=>inside(x,y,[21,50,34,61])&&(y<=53||x>=26&&x<29||y>=58);
function source(side,i,mode){
  const rgb=Buffer.alloc(w*h*3),cx=28+3*i,cy=23,signals={hero:[],badge:[],gate:[]};
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let c=side==='out'?[(x>>3)%2?92:101,46+y%9,64+(y>>3)%7]:[31+(x>>4)%8,81+(y>>4)%9,105+(x+y)%11];
    if(y>=9&&y<39){
      c=runway;
      if(Math.abs(x+.5-cx)<6.2&&Math.abs(y+.5-cy)<6.7){c=hero;signals.hero.push([x,y]);}
    }
    if(inside(x,y,badgeRect)){
      c=side==='out'?(badgeShape(x,y)?badge:base):(mode==='lost'&&i===8&&!badgeShape(x,y)?badge:base);
      if(side==='out'&&badgeShape(x,y))signals.badge.push([x,y]);
    }
    if(inside(x,y,safetyRect)){
      c=side==='in'&&gateShape(x,y)?gate:gateBg;
      if(side==='in'&&gateShape(x,y))signals.gate.push([x,y]);
    }
    rgb.set(c,3*(y*w+x));
  }
  return {rgb,png:png(rgb),signals};
}
export function cameraFixture(mode=null){
  const originals={out:Array.from({length:15},(_,i)=>source('out',i,mode)),in:Array.from({length:15},(_,i)=>source('in',i,mode))};
  const spec={format:'auteur.witnessed-dissolve-brief/1',name:'Runway relay: protected cue',startFrame:880,size:[w,h],before:3,overlap:6,after:3,
    options:[
      {id:'early_ghost',outStart:105,inStart:201,preference:-1,curve:'linear'},
      {id:'aligned',outStart:105,inStart:205,preference:0,curve:'linear'},
      {id:'permitted_later',outStart:105,inStart:206,preference:1,curve:'smooth'},
    ],
    probes:[
      {id:'hero_out',phase:'fit',side:'out',rect:[10,10,106,38],foreground:hero,ground:runway,tolerance8:0,minPixels:10},
      {id:'hero_in',phase:'fit',side:'in',rect:[10,10,106,38],foreground:hero,ground:runway,tolerance8:0,minPixels:10},
      {id:'outgoing_badge',phase:'witness',side:'out',rect:badgeRect,foreground:badge,ground:base,tolerance8:0,minPixels:10},
      {id:'incoming_gate',phase:'witness',side:'in',rect:safetyRect,foreground:gate,ground:gateBg,tolerance8:0,minPixels:10},
    ],
    checks:[
      {id:'no_double_hero',phase:'fit',type:'exclusive',from:883,exclusiveEnd:889,probe:'hero_out',other:'hero_in',
        minRetention:.31,maxGapPx:4,minIou:.51},
      {id:'keep_badge',phase:'witness',type:'visible',from:886,exclusiveEnd:887,probe:'outgoing_badge',minRetention:.46},
      {id:'keep_gate',phase:'witness',type:'visible',from:887,exclusiveEnd:892,probe:'incoming_gate',minRetention:.50},
    ],
  };
  for(const s of ['out','in'])spec[s]={rate:[24000,1001],frames:originals[s].map((x,i)=>({sourceFrame:first[s]+i,png:x.png.toString('base64')}))};
  return {spec,originals};
}
