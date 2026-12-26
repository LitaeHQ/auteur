// Author per-instance glTF PBR looks on Auteur's self-contained editable proxy.
import { isProxy } from 'node:util/types';
import { createHash } from 'node:crypto';
import { install as makeProxy } from './proxy_glb.mjs';

const tags=['glTF material variants','look development','instance isolation','PBR','transmission','glass','emission','Blender variants','control object'];
const base='const scene={format:"auteur.proxy-scene/1",name:"Panel pair",assets:{panel:{min:[-.5,-.05,-.5],max:[.5,.05,.5],colour:"#999999"}},props:[{id:"hero",asset:"panel",keys:[{atS:0,pos:[0,0,1]}]},{id:"control",asset:"panel",keys:[{atS:0,pos:[1,0,1]}]}]}; ';
const example=base+'const p=lookVariants.plan({format:"auteur.look-variants/1",scene,protect:["control"],profiles:[{id:"rose",colour:"#cc347e",roughness:.18,glass:{transmission:.94,ior:1.48,volume:{thicknessM:.025,attenuationColour:"#ffd9ed",attenuationDistanceM:.3}}}],variants:[{id:"pink",name:"Pink glass",bind:{hero:"rose"}}]}); ';
export const api=[
  {name:'lookVariants.plan',tags,sig:'lookVariants.plan({format,scene,profiles,variants,protect?})',
    returns:'{state:"planned",variants,materials,protected,geometrySha256,visualVerified:null,executed:false}',
    summary:'Offline. Bind explicit sRGB/PBR, transmission, volume, clearcoat or emission looks to named proxy instances, never their shared mesh siblings. Export selectable KHR_materials_variants or a flattened chosen GLB via tools/export/export-look-variants.mjs. Keep original geometry and animation bytes. No live palette or appearance confirmation. See docs/look-variants.md.',
    example:example+'return p;'},
  {name:'lookVariants.inspect',tags,sig:'lookVariants.inspect(originalPlan,variantId)',
    returns:'{state:"modeled",variantId,affected,untouched,visualVerified:null,executed:false}',
    summary:'Offline. Inspect explicit selected materials and unbound controls for an original variant plan. The baseline restores original material assignments. This is serialized intent, not camera visibility or a live game read.',example:example+'return lookVariants.inspect(p,"pink");'},
];

const scope={source:'supplied-offline-PBR-and-proxy',executed:false,visualVerified:null,gameVerified:null,
  limits:'Editable authored GLB proxy and PBR parameters only. No texture, physical material measurement, rendered comparison, palette edit or actual game asset.'};
const named=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(x);
const text=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9 ._(),-]{0,55}$/.test(x);
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const shade=x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x);
const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
const colour=x=>[1,3,5].map(i=>linear(parseInt(x.slice(i,i+2),16)/255));
const order=(a,b)=>a<b?-1:a>b?1:0;
const sha=b=>createHash('sha256').update(b).digest('hex');
const V='KHR_materials_variants';
const extensions={trans:'KHR_materials_transmission',ior:'KHR_materials_ior',volume:'KHR_materials_volume',
  emit:'KHR_materials_emissive_strength',coat:'KHR_materials_clearcoat'};

function unpack(data,need) {
  need(data.length>28&&data.toString('ascii',0,4)==='glTF'&&data.readUInt32LE(4)===2&&data.readUInt32LE(8)===data.length,
    'unexpected proxy GLB header');
  const js=data.readUInt32LE(12),pos=20+js;
  need(data.readUInt32LE(16)===0x4e4f534a&&pos+8<data.length&&data.readUInt32LE(pos+4)===0x004e4942&&
    pos+8+data.readUInt32LE(pos)===data.length,'unexpected proxy binary layout');
  const doc=JSON.parse(data.toString('utf8',20,pos)),bin=data.subarray(pos+8);
  need(doc.asset?.extras?.offlineProxy===true&&Array.isArray(doc.meshes)&&Array.isArray(doc.materials),'requires an authored box proxy');
  return {doc,bin};
}
function pack(doc,bin){
  const j=Buffer.from(JSON.stringify(doc)),pad=(4-j.length%4)%4,header=Buffer.alloc(20),chunk=Buffer.alloc(8);
  header.write('glTF',0);header.writeUInt32LE(2,4);header.writeUInt32LE(header.length+j.length+pad+chunk.length+bin.length,8);
  header.writeUInt32LE(j.length+pad,12);header.writeUInt32LE(0x4e4f534a,16);
  chunk.writeUInt32LE(bin.length,0);chunk.writeUInt32LE(0x004e4942,4);
  return Buffer.concat([header,j,Buffer.alloc(pad,32),chunk,bin]);
}

export function install({GtaError}) {
  const saved=new WeakMap(),need=(ok,msg)=>{if(!ok)throw new GtaError('lookVariants: '+msg);};
  function value(o,k){const d=Object.getOwnPropertyDescriptor(o,k);need(d?.enumerable&&Object.hasOwn(d,'value'),'plain own data fields required');return d.value;}
  function rec(o,keys,where){
    need(o&&typeof o==='object'&&!Array.isArray(o)&&!isProxy(o),'expected '+where+' record');
    const p=Object.getPrototypeOf(o), xs=Reflect.ownKeys(o);
    need((p===null||!isProxy(p)&&Object.getPrototypeOf(p)===null)&&xs.every(k=>typeof k==='string'&&(keys===null||keys.includes(k))),
      'invalid '+where+' fields');
    return Object.fromEntries(xs.map(k=>[k,value(o,k)]));
  }
  function list(o,min,max,where){
    need(Array.isArray(o)&&!isProxy(o)&&Number.isInteger(o.length)&&o.length>=min&&o.length<=max&&Reflect.ownKeys(o).length===o.length+1,
      'expected dense bounded '+where+' array');
    return Array.from({length:o.length},(_,i)=>value(o,i));
  }
  function profile(data){
    const {id,colour:rgb,roughness,metallic=0,glass,emission,clearcoat}=rec(data,
      ['id','colour','roughness','metallic','glass','emission','clearcoat'],'profile');
    need(named(id)&&shade(rgb)&&finite(roughness,0,1)&&finite(metallic,0,1),'invalid material ID, base sRGB colour or PBR scalars');
    const extras={},pbrMetallicRoughness={baseColorFactor:[...colour(rgb),1],metallicFactor:metallic,roughnessFactor:roughness};
    const m={name:'look-'+id,alphaMode:'OPAQUE',pbrMetallicRoughness};
    let thickness=null;
    if(glass!==undefined){
      const {transmission,ior=1.5,volume}=rec(glass,['transmission','ior','volume'],'glass');
      need(finite(transmission,.001,1)&&finite(ior,1,2.8)&&metallic===0,'real transmission requires a dielectric, bounded transmission and IOR');
      extras[extensions.trans]={transmissionFactor:transmission};
      extras[extensions.ior]={ior};
      if(volume!==undefined){
        const {thicknessM,attenuationColour,attenuationDistanceM}=rec(volume,
          ['thicknessM','attenuationColour','attenuationDistanceM'],'glass volume');
        need(finite(thicknessM,.001,25)&&shade(attenuationColour)&&finite(attenuationDistanceM,.001,10000),
          'invalid thickness, absorption colour or attenuation distance');
        thickness=thicknessM;
        extras[extensions.volume]={thicknessFactor:thicknessM,attenuationColor:colour(attenuationColour),attenuationDistance:attenuationDistanceM};
      }
    }
    if(emission!==undefined){
      const {colour:rgb,strength}=rec(emission,['colour','strength'],'emission');
      need(shade(rgb)&&finite(strength,1,100),'invalid emission colour or strength');
      m.emissiveFactor=colour(rgb);extras[extensions.emit]={emissiveStrength:strength};
    }
    if(clearcoat!==undefined){
      const {factor,roughness}=rec(clearcoat,['factor','roughness'],'clearcoat');
      need(finite(factor,.001,1)&&finite(roughness,0,1),'invalid clearcoat factor or roughness');
      extras[extensions.coat]={clearcoatFactor:factor,clearcoatRoughnessFactor:roughness};
    }
    if(Object.keys(extras).length)m.extensions=extras;
    return {id,material:m,thickness};
  }
  function plan(input) {
    const {format,scene,profiles,variants,protect=[]}=rec(input,['format','scene','profiles','variants','protect'],'look set');
    need(format==='auteur.look-variants/1','need auteur.look-variants/1');
    const px=makeProxy({GtaError}),src=px.globals.proxyGlb.plan(scene),original=px.binary(src),g=unpack(original,need);
    const props=g.doc.nodes.flatMap((n,index)=>n.mesh===undefined?[]:[{index,id:n.name,mesh:n.mesh}]);
    need(props.length>0&&props.every(n=>named(n.id)&&g.doc.meshes[n.mesh]?.primitives?.length===1),
      'material binding needs original box proxy instances');
    const byName=new Map(props.map(n=>[n.id,n]));
    const protectedNames=list(protect,0,24,'protected props');
    need(new Set(protectedNames).size===protectedNames.length&&protectedNames.every(n=>byName.has(n)),'unknown or repeated protected prop');
    const mats=list(profiles,1,20,'profiles').map(profile).sort((a,b)=>order(a.id,b.id));
    need(new Set(mats.map(m=>m.id.toLowerCase())).size===mats.length,'material IDs must be case-distinct');
    const byProfile=new Map(mats.map(m=>[m.id,m])),ids=new Set(['baseline']),titles=new Set(['baseline']),used=new Set();
    const looks=list(variants,1,16,'variants').map(o=>{
      const {id,name,bind}=rec(o,['id','name','bind'],'variant');
      need(named(id)&&text(name)&&!ids.has(id.toLowerCase())&&!titles.has(name.toLowerCase()),
        'unique variant IDs and names required; baseline is reserved');
      ids.add(id.toLowerCase());titles.add(name.toLowerCase());
      const b=Object.entries(rec(bind,null,'material bindings')).sort((a,b)=>order(a[0],b[0]));
      need(b.length>=1&&b.length<=24,'give 1..24 per-instance bindings');
      for(const [prop,profile] of b){
        need(byName.has(prop)&&byProfile.has(profile)&&!protectedNames.includes(prop),'binding names an unknown or protected instance/material');
        const m=byProfile.get(profile);
        if(m.thickness!==null){
          const mesh=g.doc.meshes[byName.get(prop).mesh],a=g.doc.accessors[mesh.primitives[0].attributes.POSITION];
          need(m.thickness<=Math.min(...a.max.map((x,i)=>x-a.min[i]))+1e-10,
            'volume thickness exceeds this instance local box extent');
        }
        used.add(profile);
      }
      return {id,name,bindings:Object.fromEntries(b)};
    });
    need(used.size===mats.length,'material library contains an unused profile');
    looks.unshift({id:'baseline',name:'Baseline',bindings:{}});
    const result={...scope,state:'planned',name:src.name,variants:looks.map(o=>({id:o.id,name:o.name,affected:Object.keys(o.bindings)})),
      materials:mats.map(o=>({id:o.id,parameters:structuredClone(o.material)})),protected:[...protectedNames].sort(order),
      geometrySha256:sha(g.bin),baselineGlbSha256:sha(original),originalProps:props.map(x=>x.id)};
    saved.set(result,{...g,original,props,mats,looks});
    return result;
  }
  function get(r){const s=saved.get(r);need(s,'use the original successful look plan');return s;}
  function inspect(p,variantId) {
    const x=get(p),v=x.looks.find(a=>a.id===variantId);
    need(v,'unknown variant ID');
    const affected=Object.entries(v.bindings).map(([prop,material])=>({prop,material}));
    return {...scope,state:'modeled',variantId,affected,untouched:x.props.filter(o=>!Object.hasOwn(v.bindings,o.id)).map(o=>o.id)};
  }
  function binary(p,variantId) {
    const x=get(p),single=variantId!==undefined,selected=single?x.looks.find(v=>v.id===variantId):null;
    need(!single||selected,'unknown variant ID');
    if(variantId==='baseline')return Buffer.from(x.original);
    const doc=structuredClone(x.doc),adds=new Set(),cache=new Map(),assigns=new Map();
    const looks=single?[selected]:x.looks;
    const used=new Set(looks.flatMap(a=>Object.values(a.bindings)));
    for(const a of x.mats)if(used.has(a.id)){
      assigns.set(a.id,doc.materials.length);
      doc.materials.push(structuredClone(a.material));
      Object.keys(a.material.extensions??{}).forEach(e=>adds.add(e));
    }
    if(!single){
      adds.add(V);doc.extensions={[V]:{variants:looks.map(a=>({name:a.name}))}};
    }
    for(const prop of x.props){
      const signature=looks.map(a=>Object.hasOwn(a.bindings,prop.id)?assigns.get(a.bindings[prop.id]):null);
      if(signature.every(n=>n===null))continue;
      const key=prop.mesh+':'+JSON.stringify(signature);
      if(!cache.has(key)){
        const template=structuredClone(doc.meshes[prop.mesh]),prim=template.primitives[0];
        template.name=template.name+'_look_'+cache.size;
        if(single)prim.material=signature[0];
        else{
          const map=new Map();
          signature.forEach((v,i)=>{
            const k=v??prim.material;
            if(!map.has(k))map.set(k,[]);
            map.get(k).push(i);
          });
          // Explicit fallback mappings also let imperfect readers restore the
          // original material after a previous variant changed this primitive.
          prim.extensions={[V]:{mappings:[...map].map(([material,variants])=>({material,variants}))}};
        }
        cache.set(key,doc.meshes.length);doc.meshes.push(template);
      }
      doc.nodes[prop.index].mesh=cache.get(key);
    }
    if(adds.size)doc.extensionsUsed=[...adds].sort(order);
    doc.asset.extras.lookVariantArtifact={mode:single?'fixed':'selectable',variantId:variantId??null,uniformPBR:true,visualVerified:null};
    return pack(doc,x.bin);
  }
  return {globals:{lookVariants:{plan,inspect}},binary};
}
