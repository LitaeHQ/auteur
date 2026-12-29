// An editable glTF proxy, not captured or mined geometry.
import { isProxy } from 'node:util/types';
import { axesFromRotation } from './spatial.mjs';

const meta={source:'supplied-offline-proxy',mediaVerified:null,visualConfirmed:null,gameVerified:null,executed:false};
const limits='Authored boxes and independently keyed camera/prop transforms only. No textures, game assets, camera cuts, live visibility, calibration, or rendered appearance.';
const tags=['glTF','GLB','Blender','editorial handoff','set export','previsualization','camera animation','proxy geometry'];
const demo='const p=proxyGlb.plan({format:"auteur.proxy-scene/1",name:"Crate preview",assets:{crate:{min:[-.5,-.4,-.3],max:[.5,.4,.3],colour:"#e58145"}},props:[{id:"hero",asset:"crate",keys:[{atS:0,pos:[0,0,1]},{atS:1,pos:[1,0,1],rotDeg:[0,0,30]}]}],cameras:[{id:"wide",fov:48,keys:[{atS:0,pos:[0,-6,2],target:[0,0,1]}]}]}); ';
export const api=[{
  name:'proxyGlb.plan',tags,sig:'proxyGlb.plan({format:"auteur.proxy-scene/1",name,assets?,props?,cameras?})',
  returns:'{state:"planned",name,objects,cameras,meshes,motionTracks,durationS,bytes,visualConfirmed:null}',
  summary:'Offline. Encode an editable glTF 2.0 proxy using supplied boxes, transform keyframes and perspective cameras, with metric Y-up conversion and normalized quaternions. A prop parent is another prop ID; its keys are parent-local. No game assets or rendered capture. Run tools/export/export-proxy-glb.mjs to write the local artifact.',
  example:demo+'return p',
},{
  name:'proxyGlb.key',tags,sig:'proxyGlb.key(originalPlan, id, index)',
  returns:'{atS,translation,rotation,axes,source,visualConfirmed:null}',
  summary:'Offline. Inspect one original key in glTF coordinates; parented prop keys are parent-local and the glTF camera looks along local minus Z. Does not sample an importer or run the game.',
  example:demo+'return proxyGlb.key(p,"wide",0)',
}];

const eps=1e-8,rad=Math.PI/180;
const range=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b;
const int=(x,a,b)=>Number.isInteger(x)&&range(x,a,b);
const vec=(x,extent)=>Array.isArray(x)&&x.length===3&&x.every(k=>range(k,-extent,extent));
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const ident=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,31}$/i.test(x)&&!(x in Object.prototype);
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const scale=(a,k)=>a.map(x=>x*k);
const clean=x=>Object.is(x,-0)?0:x;
const coords=([x,y,z])=>[x,z,-y].map(clean);
const rounded=x=>x.map(k=>clean(Math.fround(k)));
const linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4;

function copy(input,need) {
  let left=7200;
  function get(x,depth) {
    need(--left>0&&depth<=8,'exceeded plain-data budget');
    if(typeof x==='string') {need(x.length<=100,'overlong text');return x;}
    if(typeof x==='number'||typeof x==='boolean') return x;
    need(x!==null&&typeof x==='object'&&!isProxy(x),'expected only authored plain data');
    const arr=Array.isArray(x),pr=Object.getPrototypeOf(x),keys=Reflect.ownKeys(x);
    need(arr||pr===null||!isProxy(pr)&&Object.getPrototypeOf(pr)===null,'expected plain records');
    if(arr) need(keys.pop()==='length'&&keys.length===x.length&&keys.length<=32,'expected a dense bounded array');
    const o=arr?[]:Object.create(null);
    keys.forEach((k,i)=>{
      need(typeof k==='string'&&k.length<=40&&(!arr||k===String(i)),'unexpected key');
      const p=Object.getOwnPropertyDescriptor(x,k);
      need(p.enumerable&&'value' in p,'only own values, not accessors');
      o[k]=get(p.value,depth+1);
    });
    return o;
  }
  return get(input,0);
}

function quaternion(columns) {
  const [[xx,yx,zx],[xy,yy,zy],[xz,yz,zz]]=columns;
  const trace=xx+yy+zz;
  let q;
  if(trace>0) {
    const k=2*Math.sqrt(1+trace);
    q=[(zy-yz)/k,(xz-zx)/k,(yx-xy)/k,k/4];
  } else if(xx>=yy&&xx>=zz) {
    const k=2*Math.sqrt(1+xx-yy-zz);
    q=[k/4,(xy+yx)/k,(xz+zx)/k,(zy-yz)/k];
  } else if(yy>=zz) {
    const k=2*Math.sqrt(1+yy-xx-zz);
    q=[(xy+yx)/k,k/4,(yz+zy)/k,(xz-zx)/k];
  } else {
    const k=2*Math.sqrt(1+zz-xx-yy);
    q=[(xz+zx)/k,(yz+zy)/k,k/4,(yx-xy)/k];
  }
  return scale(q,1/Math.hypot(...q));
}
function basis(angles) {
  const a=axesFromRotation(angles),from=coords(scale(a.forward,-1));
  return {x:coords(a.right),y:coords(a.up),z:from};
}
function boxGeometry(min,max) {
  const position=[],normal=[],indices=[];
  for(let axis=0;axis<3;axis++) for(const sign of [-1,1]) {
    const u=(axis+1)%3,v=(axis+2)%3,start=position.length/3;
    const corners=sign>0?[[0,0],[1,0],[1,1],[0,1]]:[[0,0],[0,1],[1,1],[1,0]];
    const n=[0,0,0];n[axis]=sign;
    for(const [a,b] of corners) {
      const p=[0,0,0];
      p[axis]=(sign>0?max:min)[axis];p[u]=(a?max:min)[u];p[v]=(b?max:min)[v];
      position.push(...p);normal.push(...n);
    }
    indices.push(start,start+1,start+2,start,start+2,start+3);
  }
  return {position,normal,indices};
}

function assemble(data) {
  const {name,assets,props,cameras}=data,nodes=[],meshes=[],materials=[],views=[],accessors=[],pieces=[];
  const gltf={asset:{version:'2.0',generator:'Auteur Offline Proxy',extras:{offlineProxy:true,limits}},
    scene:0,scenes:[{name,nodes:[]}],nodes};
  const animation={name:'Authored proxy motion',samplers:[],channels:[]};
  let offset=0;
  function push(data,{kind,target,size,componentType,min,max}) {
    const bytes=componentType===5123?2:4,chunk=Buffer.alloc(data.length*bytes);
    data.forEach((v,i)=>bytes===2?chunk.writeUInt16LE(v,i*2):chunk.writeFloatLE(v,i*4));
    const at=views.length;
    views.push({buffer:0,byteOffset:offset,byteLength:chunk.length,...target&&{target}});
    pieces.push(chunk);offset+=chunk.length;
    const pad=(4-offset%4)%4;
    if(pad) {pieces.push(Buffer.alloc(pad));offset+=pad;}
    const i=accessors.length;
    accessors.push({bufferView:at,componentType,count:data.length/size,type:kind,
      ...min&&{min},...max&&{max}});
    return i;
  }
  const meshBy=new Map();
  for(const a of assets) {
    const {id,min,max,baseColor}=a,geo=boxGeometry(min,max);
    const p=push(geo.position,{kind:'VEC3',target:34962,componentType:5126,size:3,min,max});
    const n=push(geo.normal,{kind:'VEC3',target:34962,componentType:5126,size:3});
    const i=push(geo.indices,{kind:'SCALAR',target:34963,componentType:5123,size:1,min:[0],max:[23]});
    const material=materials.length;
    materials.push({name:id,pbrMetallicRoughness:{baseColorFactor:baseColor,metallicFactor:0,roughnessFactor:.8}});
    meshBy.set(id,meshes.length);
    meshes.push({name:id,primitives:[{attributes:{POSITION:p,NORMAL:n},indices:i,material}],extras:{offlineBox:true}});
  }
  const cameraData=[];
  function append(track,ref) {
    const {id,keys,interpolation}=track,index=nodes.length,k=keys[0];
    nodes.push({name:id,translation:k.translation,rotation:k.rotation,...ref});
    gltf.scenes[0].nodes.push(index);
    if(keys.length<2) return;
    const t=keys.map(k=>k.atS);
    const input=push(t,{kind:'SCALAR',size:1,componentType:5126,min:[t[0]],max:[t.at(-1)]});
    for(const [path,size] of [['translation',3],['rotation',4]]) {
      const output=push(keys.flatMap(k=>k[path]),{kind:'VEC'+size,size,componentType:5126});
      const sampler=animation.samplers.length;
      animation.samplers.push({input,output,interpolation});
      animation.channels.push({sampler,target:{node:index,path}});
    }
  }
  props.forEach(p=>append(p,{mesh:meshBy.get(p.asset)}));
  for(const cam of cameras) {
    const index=cameraData.length;
    cameraData.push({name:cam.id,type:'perspective',perspective:{
      yfov:cam.fov*rad,aspectRatio:cam.aspect,znear:cam.near,zfar:cam.far,
    }});
    append(cam,{camera:index});
  }
  if(props.some(p=>p.parent!==undefined)){
    const index=new Map(props.map((p,i)=>[p.id,i])), childNodes=new Set();
    props.forEach((p,i)=>{
      if(p.parent===undefined)return;
      const n=nodes[index.get(p.parent)];
      (n.children??=[]).push(i);childNodes.add(i);
    });
    gltf.scenes[0].nodes=gltf.scenes[0].nodes.filter(i=>!childNodes.has(i));
  }
  if(meshes.length) Object.assign(gltf,{meshes,materials});
  if(cameraData.length) gltf.cameras=cameraData;
  if(animation.channels.length) gltf.animations=[animation];
  if(offset) Object.assign(gltf,{buffers:[{byteLength:offset}],bufferViews:views,accessors});
  const json=Buffer.from(JSON.stringify(gltf)),jsonLength=(json.length+3)&~3;
  const chunk=Buffer.alloc(20+jsonLength,0x20),fullLength=chunk.length+(offset?8+offset:0);
  chunk.write('glTF',0);chunk.writeUInt32LE(2,4);chunk.writeUInt32LE(fullLength,8);
  chunk.writeUInt32LE(jsonLength,12);chunk.write('JSON',16);json.copy(chunk,20);
  if(!offset) return chunk;
  const bin=Buffer.alloc(8);
  bin.writeUInt32LE(offset,0);bin.write('BIN\0',4);
  return Buffer.concat([chunk,bin,...pieces],fullLength);
}

export function install({GtaError}) {
  const plans=new WeakMap();
  const need=(ok,why)=>{if(!ok) throw new GtaError('proxyGlb: '+why);};
  const fields=(o,ks,label)=>need(obj(o)&&Object.keys(o).every(x=>ks.includes(x)),'invalid '+label+' fields');

  function plan(input) {
    const spec=copy(input,need);
    fields(spec,['format','name','assets','props','cameras'],'proxy scene');
    const {format,name,assets={},props=[],cameras=[]}=spec;
    need(format==='auteur.proxy-scene/1'&&typeof name==='string'&&name.trim()===name&&name.length>0&&
      !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name),'invalid proxy scene name or format');
    need(obj(assets)&&Object.keys(assets).length<=16&&Array.isArray(props)&&props.length<=24&&
      Array.isArray(cameras)&&cameras.length<=8&&props.length+cameras.length>0,'use at most sixteen boxes, twenty-four props and eight cameras');
    const shapes=new Map(Object.entries(assets).map(([id,a])=>{
      need(ident(id),'invalid asset ID');fields(a,['min','max','colour'],'box asset');
      const {min,max,colour='#888888'}=a;
      need(vec(min,100)&&vec(max,100)&&min.every((x,i)=>max[i]-x>=.001)&&typeof colour==='string'&&/^#[a-f\d]{6}$/i.test(colour),
        'box needs increasing local bounds and an SDR hex colour');
      return [id,{id,min:rounded([min[0],min[2],-max[1]]),max:rounded([max[0],max[2],-min[1]]),
        baseColor:[...[1,3,5].map(i=>linear(parseInt(colour.slice(i,i+2),16)/255)),1]}];
    }));
    const ids=new Set();
    let usedKeys=0;
    function compile(t,cam) {
      fields(t,cam?['id','fov','aspect','near','far','keys','interpolation']:['id','asset','keys','interpolation','parent'],cam?'camera':'prop');
      const {id,asset,keys,interpolation='LINEAR',parent}=t;
      need(ident(id)&&!ids.has(id)&&['STEP','LINEAR'].includes(interpolation)&&Array.isArray(keys)&&keys.length>0,'invalid track identity, key range or interpolation');
      ids.add(id);
      usedKeys+=keys.length;
      need(usedKeys<=400,'entire scene may use at most 400 transform keys');
      let lastTime=-1,lastQ=null;
      const result=keys.map(k=>{
        fields(k,cam?['atS','pos','target','rotDeg','rollDeg']:['atS','pos','rotDeg'],'transform key');
        const {atS,pos,target,rollDeg}=k;
        need(range(atS,0,180)&&vec(pos,10000),'invalid key time or position');
        const time=clean(Math.fround(atS));
        need((lastTime<0?time===0&&atS===0:time>lastTime),'keys must start at zero and stay strictly ordered after float32 encoding');
        lastTime=time;
        let rotation=k.rotDeg;
        if(target!==undefined) {
          const v=vec(target,10000)?sub(target,pos):null,h=v&&Math.hypot(v[0],v[1]);
          need(rotation===undefined&&v&&h>eps&&range(rollDeg??0,-180,180),'use nonvertical aim plus optional roll, or explicit rotation');
          rotation=[Math.atan2(v[2],h)/rad,rollDeg??0,Math.atan2(-v[0],v[1])/rad];
        } else {
          need(rollDeg===undefined,'roll without target belongs in rotDeg');
          rotation??=[0,0,0];
        }
        need(vec(rotation,360),'expected Auteur pitch, roll, yaw in degrees');
        const axes=basis(rotation);
        let q=quaternion([axes.x,axes.y,axes.z]);
        if(lastQ&&dot(lastQ,q)<0) q=scale(q,-1);
        q=rounded(q);lastQ=q;
        return {atS:time,translation:rounded(coords(pos)),rotation:q,axes};
      });
      if(!cam) {
        need(shapes.has(asset),'unknown proxy box '+asset);
        need(parent===undefined||ident(parent)&&parent!==id,'parent must name another exact prop ID');
        return {id,asset,keys:result,interpolation,...parent===undefined?{}:{parent}};
      }
      const {fov,aspect=16/9,near=.05,far=500}=t;
      need(range(fov,10,130)&&range(aspect,.1,10)&&range(near,.001,100)&&range(far,near+.01,10000),
        'camera requires fixed vertical fov, aspect and valid near/far clipping planes');
      return {id,fov,aspect,near,far,keys:result,interpolation};
    }
    const p=props.map(t=>compile(t,false)),c=cameras.map(t=>compile(t,true));
    const graph=new Map(p.map(q=>[q.id,q.parent]));
    for(const id of graph.keys()){
      const seen=new Set([id]);let node=graph.get(id);
      while(node!==undefined){
        need(graph.has(node)&&!seen.has(node),'unknown prop parent or parent cycle');
        seen.add(node);node=graph.get(node);
      }
    }
    const used=new Set(p.map(x=>x.asset)),box=[...shapes.values()].filter(x=>used.has(x.id));
    const glb=assemble({name,assets:box,props:p,cameras:c});
    const tracks=[...p,...c];
    const report={...meta,state:'planned',name,objects:p.length,cameras:c.length,meshes:box.length,
      motionTracks:tracks.filter(x=>x.keys.length>1).length,durationS:Math.max(...tracks.map(x=>x.keys.at(-1).atS)),
      bytes:glb.length,coordinates:'x-right, y-up, camera forward -z; metres',limits};
    plans.set(report,{glb,tracks:new Map(tracks.map(x=>[x.id,x.keys])),parents:new Map(p.map(q=>[q.id,q.parent]))});
    return report;
  }
  function stored(o) {const a=plans.get(o);need(a,'use the original proxy scene receipt');return a;}
  function key(o,id,index) {
    const saved=stored(o),keys=saved.tracks.get(id);
    need(keys&&int(index,0,keys.length-1),'unknown proxy key');
    const parent=saved.parents.get(id);
    return {...meta,...structuredClone(keys[index]),...parent===undefined?{}:{parent,coordinateSpace:'parent-local'},limits};
  }
  function binary(o) {return Buffer.from(stored(o).glb);}
  return {globals:{proxyGlb:{plan,key}},binary};
}
