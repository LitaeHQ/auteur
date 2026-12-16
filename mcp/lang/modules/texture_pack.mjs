// Plan a tangent-space PBR interchange material from explicit, supplied texture roles.
import { isProxy } from 'node:util/types';

const tags=['PBR','texture packing','material','glTF','metallic roughness','ambient occlusion','tangent normal','sRGB','ORM','offline'];
export const api=[
  {name:'texturePack.plan',tags,sig:'texturePack.plan({format,name,width,height,maps,witnesses})',
    returns:'{state:"planned",mapRoles,output,refusals,gameVerified:null}',
    summary:'Offline. Plan one editable glTF PBR material from local base-color, roughness or gloss, optional metal/occlusion and tangent normals. Specify transfer and green sign explicitly, bind each source hash, and gate export on independently expected sample witnesses. No game files or GPU calls. See docs/texture-pack.md.',
    example:'return texturePack.plan({format:"auteur.texture-pack/1",name:"Painted panel",width:4,height:4,maps:{baseColor:{transfer:"srgb",sha256:"a".repeat(64)},roughness:{packing:"glossiness",sha256:"b".repeat(64)}},witnesses:[{at:[0,0],baseColor:[255,0,0],orm:[255,50,0]},{at:[3,0],baseColor:[0,255,0],orm:[255,100,0]},{at:[0,3],baseColor:[0,0,255],orm:[255,200,0]}]});'},
];
export const roles=['baseColor','roughness','metallic','occlusion','normal'];
const rgb8=x=>Number.isSafeInteger(x)&&x>=0&&x<=255;
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const coord=(x,max)=>Number.isSafeInteger(x)&&x>=0&&x<max;
const inRange=(x,a,b)=>typeof x==='number'&&Number.isFinite(x)&&x>=a&&x<=b;

export function install({GtaError}) {
  const hidden=new WeakMap();
  const need=(x,msg)=>{if(!x)throw new GtaError('texturePack: '+msg);};
  function value(o,k){
    const d=Object.getOwnPropertyDescriptor(o,k);
    need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own fields only');
    return d.value;
  }
  function record(o,keys){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected a plain record');
    const p=Object.getPrototypeOf(o),ks=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&ks.every(k=>typeof k==='string'&&keys.includes(k)),
      'invalid texture plan fields');
    return Object.fromEntries(ks.map(k=>[k,value(o,k)]));
  }
  function list(o,min,max){
    need(Array.isArray(o)&&!isProxy(o)&&o.length>=min&&o.length<=max&&Reflect.ownKeys(o).length===o.length+1,
      'expected a bounded dense array');
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function plan(raw){
    const {format,name,width,height,maps,witnesses}=record(raw,['format','name','width','height','maps','witnesses']);
    need(format==='auteur.texture-pack/1','need auteur.texture-pack/1');
    need(typeof name==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,62}$/.test(name),'invalid material name');
    need(Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>=4&&height>=4&&width<=2048&&height<=2048&&
      width*height<=4194304,'need matching 4..2048 pixel texture dimensions');
    const m=record(maps,roles),mode={};
    need(m.baseColor&&m.roughness,'baseColor and roughness source descriptors required');
    for(const k of roles){
      if(!Object.hasOwn(m,k))continue;
      const option={baseColor:'transfer',roughness:'packing',normal:'green'}[k];
      const a=record(m[k],option?['sha256',option]:['sha256']);
      need(sha(a.sha256),'need lowercase SHA256 for '+k);
      if(k==='baseColor')need(['srgb','linear'].includes(a.transfer),'baseColor transfer must be srgb or linear');
      if(k==='roughness')need(['roughness','glossiness'].includes(a.packing),'roughness packing must be roughness or glossiness');
      if(k==='normal')need(['up','down'].includes(a.green),'normal green must explicitly be up or down');
      mode[k]=a;
    }
    const seen=new Set(),w=list(witnesses,3,24).map(o=>{
      const a=record(o,['at','baseColor','orm','normal']);
      const at=list(a.at,2,2);
      need(coord(at[0],width)&&coord(at[1],height)&&!seen.has(at.join()),'need distinct in-raster witness coordinates');
      seen.add(at.join());
      const baseColor=list(a.baseColor,3,3),orm=list(a.orm,3,3);
      need(baseColor.every(rgb8)&&orm.every(rgb8),'witnesses need expected output RGB8 albedo and ORM codes');
      need((mode.occlusion||orm[0]===255)&&(mode.metallic||orm[2]===0),'witness conflicts with absent-channel defaults');
      if(mode.normal){
        const normal=list(a.normal,3,3);
        need(normal.every(x=>inRange(x,-1,1))&&normal[2]>0&&Math.abs(Math.hypot(...normal)-1)<=.001,
          'need an expected unit glTF tangent normal with positive Z at every witness');
        return {at,baseColor,orm,normal};
      }
      need(!Object.hasOwn(a,'normal'),'normal witness without a normal map');
      return {at,baseColor,orm};
    });
    let cross=0;
    for(let i=1;i<w.length;i++)for(let j=i+1;j<w.length;j++){
      const [[x,y],[a,b],[c,d]]=[w[0].at,w[i].at,w[j].at];
      cross=Math.max(cross,Math.abs((a-x)*(d-y)-(c-x)*(b-y)));
    }
    need(cross>=.15*(width-1)*(height-1),'witnesses must span a non-collinear portion of the image');
    const r={state:'planned',name,size:[width,height],source:'authored-local-raster-intake',mapRoles:Object.keys(mode),
      output:{container:'GLB 2.0',baseColor:'opaque-sRGB8',ORM:['occlusion','roughness','metallic'],normal:mode.normal?'linear-RGB8 +Y':null},
      witnessCount:w.length,checks:{withinCodes:1,withinNormalDeg:1,sameSize:true,sourceHashes:true},
      gameVerified:null,renderVerified:null};
    hidden.set(r,{name,width,height,maps:mode,witnesses:w});
    return r;
  }
  function intake(r){
    const p=hidden.get(r);
    need(p,'use the original texturePack.plan receipt');
    return structuredClone(p);
  }
  return {globals:{texturePack:{plan}},intake};
}
