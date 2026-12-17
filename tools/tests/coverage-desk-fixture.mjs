import {crc32,deflateSync} from 'node:zlib';
const w=128,h=88,origin=898,src={wide:100,reaction:210,reverse:320};
const colours={lead:[244,80,40],partner:[36,220,246],seal:[218,49,219],witness:[245,207,43]};
const rect=[20,60,101,83],channels=['wide','reaction','reverse'];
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
function scene(angle,t,mode,isWitness=false){
  const pix=Buffer.alloc(w*h*3),i=t-origin,shots=channels.indexOf(angle),x=angle==='reverse'?85-2*i:angle==='reaction'?40+2*i:22+2*i,
    badges={lead:[x,29],partner:[82-i,44],seal:[24+i,47],witness:[48+shots*9,70]};
  if(isWitness&&mode==='shift'&&angle==='reaction'&&t===905)badges.witness[0]+=4;
  const shape=(k,X,Y)=>Math.abs(X-badges[k][0])<=3&&Math.abs(Y-badges[k][1])<=3;
  for(let y=0;y<h;y++)for(let u=0;u<w;u++){
    let c=angle==='wide'?[49+(u>>3)%10,75+(y>>4)%8,91]:angle==='reaction'?[105+(u>>3)%8,69+(y>>3)%8,65]:[52+(u>>4)%8,49+(y>>4)%10,99];
    if(y>=53&&y<55)c=angle==='wide'?[75,107,128]:[139,86,69];
    if(shape('lead',u,y))c=colours.lead;
    if(angle!=='wide'&&shape('partner',u,y)&&!(mode==='gap'&&angle==='reaction'&&t===905))c=colours.partner;
    if(angle==='wide'&&shape('seal',u,y))c=colours.seal;
    if(shape('witness',u,y)&&!(mode==='missing'&&!isWitness&&angle==='reaction'&&t===905))c=colours.witness;
    if(isWitness&&u>=3&&u<7&&y>=4&&y<9)c=[15,19,21]; // independent plate is distinguishable outside heldout region
    pix.set(c,(y*w+u)*3);
  }
  return {rgb:pix,png:png(pix),sourceFrame:src[angle]+i,t,badges};
}
export function cameraFixture(mode=null){
  const originals=Object.fromEntries(channels.map(a=>[a,Array.from({length:17},(_,i)=>scene(a,origin+i,mode))]));
  const witnesses={};
  const sourceSpec={format:'auteur.witnessed-coverage-brief/1',name:'Three views through the relay',size:[w,h],rate:[24000,1001],
    output:{startFrame:900,exclusiveEnd:912},
    angles:channels.map(id=>({id,rate:[24000,1001],atFrame:origin,
      signals:['lead','partner','seal'].map(role=>({role,rgb:colours[role]})),
      frames:originals[id].map(e=>({sourceFrame:e.sourceFrame,png:e.png.toString('base64')}))})),
    beats:[
      {id:'wide_entry',from:900,exclusiveEnd:904,allow:['wide','reverse'],costs:{wide:0,reverse:110},requirements:[
        {role:'lead',region:[10,16,112,43],minPixels:26,goal:[37,29.5],weight:1},
      ]},
      {id:'hold_exchange',from:904,exclusiveEnd:908,allow:['reaction','reverse'],hold:true,costs:{reaction:14,reverse:0},requirements:[
        {role:'lead',region:[10,20,110,39],minPixels:30},{role:'partner',region:[58,34,90,54],minPixels:30},
      ]},
      {id:'show_slate',from:908,exclusiveEnd:912,allow:['wide','reverse'],costs:{wide:0,reverse:0},requirements:[
        {role:'lead',region:[10,19,115,41],minPixels:30},{role:'seal',region:[20,36,55,54],minPixels:30},
      ]},
    ],cutFrames:[903,904,905,906,907,908,909],rules:{directionRoles:['lead'],minShot:3,maxCuts:4,cutCost:17,maxDirectionDeg:35,maxCenterJumpPx:55},
    witnesses:[901,905,910].map(outputFrame=>{
      const id='independent_'+outputFrame,angles=Object.fromEntries(channels.map(k=>{
        const f=scene(k,outputFrame,mode,true);
        (witnesses[id]??={})[k]=f;
        return [k,{sourceFrame:f.sourceFrame,png:f.png.toString('base64'),rect,rgb:colours.witness,
          tolerance8:0,minPixels:35,maxCenterDriftPx:.7,maxCountDelta:0}];
      }));
      return {id,outputFrame,angles};
    }),
  };
  return {spec:sourceSpec,originals,witnesses,w,h};
}
