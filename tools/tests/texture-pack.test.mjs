import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { install } from '../../mcp/lang/modules/texture_pack.mjs';
import { exportTexturePack as pack } from '../export/export-texture-pack.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../export/export-texture-pack.mjs',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const be=(...xs)=>{const a=Buffer.alloc(4*xs.length);xs.forEach((v,i)=>a.writeUInt32BE(v,i*4));return a;};
const magic=Buffer.from('89504e470d0a1a0a','hex');
function chunk(k,bytes){
  const b=Buffer.concat([Buffer.from(k,'ascii'),bytes]);
  let v=-1;
  for(const x of b){v^=x;for(let i=0;i<8;i++)v=(v>>>1)^(-(v&1)&0xedb88320);}
  return Buffer.concat([be(bytes.length),b,be((~v)>>>0)]);
}
const W=4,H=5;
function png(rows,ch,bit=16,{extras=[],w=W,h=H,tail=Buffer.alloc(0)}={}){
  const bpp=ch*bit/8,span=1+w*bpp,data=Buffer.alloc(h*span),out=Buffer.alloc(data.length);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    for(let c=0;c<ch;c++){
      const n=rows[y*w+x][c],at=y*span+1+x*bpp+c*bit/8;
      if(bit===16)data.writeUInt16BE(n,at);else data[at]=n;
    }
  }
  for(let y=0;y<h;y++){
    out[y*span]=y%5;
    for(let i=1;i<span;i++){
      const at=y*span+i,a=i>bpp?data[at-bpp]:0,b=y?data[at-span]:0,c=y&&i>bpp?data[at-span-bpp]:0;
      const v=a+b-c,choice=[a,b,c].map(x=>[x,Math.abs(v-x)]).sort((a,b)=>a[1]-b[1])[0][0];
      out[at]=data[at]-[0,a,b,Math.floor((a+b)/2),choice][y%5];
    }
  }
  const b=Buffer.concat([deflateSync(out),tail]),mid=Math.floor(b.length/2);
  return Buffer.concat([magic,chunk('IHDR',Buffer.concat([be(w,h),Buffer.of(bit,ch===3?2:0,0,0,0)])),
    ...extras,chunk('IDAT',b.subarray(0,mid)),chunk('IDAT',b.subarray(mid)),chunk('IEND',Buffer.alloc(0))]);
}
const v1=[.3,.4,Math.sqrt(.75)],v2=[0,-.8,.6],v3=[0,0,1];
const inverted16=v=>v.map((x,i)=>Math.round(32767.5*(1+(i===1?-x:x))));
const r=[65535,16384,32768],a=[137,255,0];
const gammaL=chunk('gAMA',be(100000));
function fixture(){
  const rows=(...v)=>Array.from({length:W*H},(_,i)=>v[i===3?1:i===16?2:0]);
  const by={
    baseColor:png(rows(r,[16384,65535,0],[0,65535,65535]),3,16,{extras:[gammaL]}),
    roughness:png(rows([65535-32*257],[65535-52*257],[65535-241*257]),1),
    metallic:png(rows([150],[42],[0]),1,8),
    occlusion:png(rows([93],[230],[255]),1,8),
    normal:png(rows(inverted16(v1),inverted16(v2),inverted16(v3)),3)
  };
  const maps={baseColor:{transfer:'linear'},roughness:{packing:'glossiness'},metallic:{},occlusion:{},normal:{green:'down'}};
  for(const [k,v] of Object.entries(by))maps[k].sha256=sha(v);
  return {by,spec:{format:'auteur.texture-pack/1',name:'Wet ceramic panel',width:W,height:H,maps,witnesses:[
    {at:[0,0],baseColor:[255,137,188],orm:[93,32,150],normal:v1},
    {at:[3,0],baseColor:a,orm:[230,52,42],normal:v2},
    {at:[0,4],baseColor:[0,255,255],orm:[255,241,0],normal:v3}
  ]}};
}
const api=install({GtaError:Error});
function gltf(bytes){
  assert.equal(bytes.toString('ascii',0,4),'glTF');assert.equal(bytes.readUInt32LE(4),2);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  const at=20+bytes.readUInt32LE(12),doc=JSON.parse(bytes.toString('utf8',20,at));
  assert.equal(bytes.toString('ascii',at+4,at+8),'BIN\0');
  assert.equal(bytes.readUInt32LE(at),bytes.length-at-8);
  assert.equal(doc.buffers[0].byteLength,bytes.length-at-8);
  assert.equal(doc.buffers[0].uri,undefined);
  return {doc,view(i){const v=doc.bufferViews[i],pos=at+8+v.byteOffset;
    assert.equal(v.byteOffset%4,0);return bytes.subarray(pos,pos+v.byteLength);}};
}
function raster(b){
  const r=spawnSync('ffmpeg',['-hide_banner','-v','error','-nostdin','-f','png_pipe','-i','pipe:0','-frames:v','1',
    '-pix_fmt','rgb24','-threads','1','-f','rawvideo','pipe:1'],{input:b,timeout:300000});
  if(r.error?.code==='ENOENT')return null;
  assert.equal(r.status,0,String(r.stderr));assert.equal(r.stdout.length,3*W*H);
  return r.stdout;
}

test('repack from linear/albedo, gloss, occlusion/metal and Y-down normals; actual embedded PNGs decode independently',t=>{
  const {by,spec}=fixture(),{data,report}=pack(spec,by);
  assert.equal(report.state,'encoded');assert.equal(report.checked,3);assert.equal(report.gameVerified,null);
  assert.equal(report.inputs.baseColor.bitDepth,16);assert.equal(report.inputs.metallic.bitDepth,8);
  assert.equal(report.normalAudit.greenInverted,true);assert.ok(report.normalAudit.maxQuantizationDeg<.34);
  assert.equal(report.sha256,sha(data));sameData(pack(spec,by).data,data);
  const g=gltf(data),{doc:d}=g;
  assert.equal(d.meshes.length,1);assert.equal(d.materials[0].alphaMode,'OPAQUE');
  assert.equal(d.materials[0].occlusionTexture.index,d.materials[0].pbrMetallicRoughness.metallicRoughnessTexture.index);
  assert.equal(d.materials[0].normalTexture.index,2);
  const inputNames=['baseColor','ORM','normal'],raw=inputNames.map((k,i)=>{
    const data=g.view(d.images[i].bufferView);
    assert.equal(sha(data),report.imageHashes[k]);assert.equal(d.images[i].mimeType,'image/png');
    assert.equal(data.includes(Buffer.from('sRGB')),i===0);
    return raster(data);
  });
  const a=d.meshes[0].primitives[0].attributes,uv=g.view(d.accessors[a.TEXCOORD_0].bufferView),tang=g.view(d.accessors[a.TANGENT].bufferView);
  assert.deepEqual(Array.from({length:8},(_,i)=>uv.readFloatLE(i*4)),[0,0,0,1,1,1,1,0]);
  assert.deepEqual([0,4,8,12].map(i=>tang.readFloatLE(i)),[1,0,0,-1]);
  if(!raw[0])return t.diagnostic('FFmpeg unavailable; embedded hashes and texture bindings validated');
  assert.deepEqual([...raw[0].subarray(0,3)],[255,137,188]);
  assert.deepEqual([...raw[0].subarray(9,12)],[137,255,0]);
  assert.deepEqual([...raw[0].subarray(48,51)],[0,255,255]);
  assert.deepEqual([...raw[1].subarray(0,3)],[93,32,150]);
  assert.deepEqual([...raw[1].subarray(9,12)],[230,52,42]);
  assert.deepEqual([...raw[1].subarray(48,51)],[255,241,0]);
  assert.deepEqual([...raw[2].subarray(0,3)],[166,178,238]);
  assert.deepEqual([...raw[2].subarray(9,12)],[128,25,204]);
  assert.deepEqual([...raw[2].subarray(48,51)],[128,127,255]);
});

test('wrong alpha/ICC/gamma/hash/dimensions/Z are hard refusals; wrong witnesses or green sign block the artifact',()=>{
  const replace=(k,b,change)=>{
    const f=fixture();f.by[k]=b;f.spec.maps[k].sha256=sha(b);if(change)change(f.spec);
    return ()=>pack(f.spec,f.by);
  };
  const rgb=Array.from({length:20},()=>[200,140,1]),g=Array.from({length:20},()=>[0]);
  assert.throws(replace('baseColor',png(rgb,3,8,{extras:[chunk('cICP',Buffer.of(1,16,0,1))]})),/conflicting metadata/);
  assert.throws(replace('baseColor',png(rgb,3,8,{extras:[chunk('tRNS',Buffer.alloc(6))]})),/conflicting metadata/);
  assert.throws(replace('baseColor',png(rgb,3,8,{extras:[chunk('iCCP',Buffer.alloc(6))]})),/conflicting metadata/);
  assert.throws(replace('roughness',png(g,1,8,{extras:[chunk('sRGB',Buffer.of(0))]})),/conflicts with declared linear/);
  assert.throws(replace('roughness',png(g,1,8,{tail:Buffer.alloc(5)})),/expanded raster length/);
  assert.throws(replace('roughness',png(g,1,8,{w:3,h:5})),/dimensions/);
  const badCrc=fixture().by.roughness.slice();badCrc[badCrc.length-1]^=1;
  assert.throws(replace('roughness',badCrc),/CRC/);
  assert.throws(replace('normal',png(rgb,3,8)),/positive-Z/);
  assert.throws(replace('normal',png(rgb.map(()=>[255,50,255]),3,8)),/near-unit/);
  const {by,spec}=fixture();
  spec.maps.metallic.sha256='b'.repeat(64);assert.throws(()=>pack(spec,by),/hash mismatch for metallic/);
  spec.maps.metallic.sha256=sha(by.metallic);
  spec.maps.roughness.packing='roughness';
  const rough=pack(spec,by);assert.equal(rough.data,null);assert.equal(rough.report.passed,0);
  assert.equal(rough.report.failed[0].ORM[1],223);
  spec.maps.roughness.packing='glossiness';spec.maps.normal.green='up';
  const mirror=pack(spec,by);assert.equal(mirror.data,null);assert.equal(mirror.report.passed,1);
  assert.ok(mirror.report.failed.every(v=>v.normalErrorDeg>40));
  spec.maps.normal.green='down';spec.witnesses[1].at=[0,1];
  assert.throws(()=>api.globals.texturePack.plan(spec),/non-collinear/);
});

test('optional channels use declared defaults; exact sRGB RGB8 bytes are not encoded twice',()=>{
  const {by,spec}=fixture();
  for(const k of ['normal','occlusion','metallic']){delete by[k];delete spec.maps[k];}
  for(const o of spec.witnesses){delete o.normal;o.orm[0]=255;o.orm[2]=0;o.baseColor=[23,93,191];}
  const colors=Array.from({length:W*H},()=>[23,93,191]);
  spec.maps.baseColor.transfer='srgb';by.baseColor=png(colors,3,8,{extras:[chunk('gAMA',be(45455))]});
  spec.maps.baseColor.sha256=sha(by.baseColor);
  assert.throws(()=>pack(spec,by),/gamma-only/);
  by.baseColor=png(colors,3,8,{extras:[chunk('sRGB',Buffer.of(0)),chunk('gAMA',be(45455))]});
  spec.maps.baseColor.sha256=sha(by.baseColor);
  const asset=pack(spec,by),g=gltf(asset.data);
  assert.equal(asset.report.normalAudit,null);
  assert.equal(g.doc.images.length,2);
  assert.equal(g.doc.materials[0].normalTexture,undefined);
  assert.equal(g.doc.materials[0].occlusionTexture,undefined);
  assert.equal(asset.report.state,'encoded');
  const raw=raster(g.view(g.doc.images[0].bufferView));
  if(raw)assert.deepEqual([...raw.subarray(0,3)],[23,93,191]);
});

const blender=String.raw`
import bpy, sys, json
from pathlib import Path
src = Path(sys.argv[-1])
bpy.ops.import_scene.gltf(filepath=str(src))
obj = bpy.data.objects['Wet ceramic panel']
m = obj.active_material
nodes = m.node_tree.nodes
bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
base = bsdf.inputs['Base Color'].links[0].from_node
rough = bsdf.inputs['Roughness'].links[0]
metal = bsdf.inputs['Metallic'].links[0]
normal = bsdf.inputs['Normal'].links[0].from_node
normal_img = normal.inputs['Color'].links[0].from_node
orm = next(p.from_node for i in rough.from_node.inputs for p in i.links if p.from_node.type == 'TEX_IMAGE')
ao = next(p for n in nodes if n.type == 'GROUP' for i in n.inputs for p in i.links if i.name == 'Occlusion')
print('AUTEUR_RESULT ' + json.dumps(dict(
    named=m.name,
    baseSpace=base.image.colorspace_settings.name,
    ormSpace=orm.image.colorspace_settings.name,
    normalSpace=normal_img.image.colorspace_settings.name,
    metalChan=metal.from_socket.name, roughChan=rough.from_socket.name, aoChan=ao.from_socket.name,
    sharedORM=(rough.from_node == metal.from_node and any(
        link.from_node.type == 'TEX_IMAGE' and link.from_node.image == orm.image
        for socket in ao.from_node.inputs for link in socket.links)),
    normalNode=normal.type, normalSpaceMode=normal.space,
    imageSize=list(base.image.size), packed=all(n.image.packed_file is not None for n in [base,orm,normal_img]),
    meshUv=len(obj.data.uv_layers), normalPixel=list(normal_img.image.pixels[0:4]))))
`;

test('actual CLI produces the material; Blender imports sRGB, linear ORM and tangent normal wires',{timeout:300000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'auteur-texture-pack-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const {by,spec}=fixture(),manifest=join(dir,'material.json'),out=join(dir,'result.glb'),py=join(dir,'check_import.py');
  const files=Object.fromEntries(Object.keys(by).map(k=>[k,k+'.png']));
  for(const k in files)writeFileSync(join(dir,files[k]),by[k]);
  const run=(target=out)=>spawnSync(process.execPath,[cli,'--spec',manifest,'--out',target],{encoding:'utf8',timeout:300000});
  const save=()=>writeFileSync(manifest,JSON.stringify({plan:spec,files}));
  save();
  const r=run();assert.equal(r.status,0,r.stderr);
  const data=readFileSync(out),report=JSON.parse(r.stdout);
  assert.equal(report.sha256,sha(data));
  const nonOverwrite=run();assert.equal(nonOverwrite.status,1);assert.match(nonOverwrite.stderr,/EEXIST/);
  sameData(readFileSync(out),data);
  spec.witnesses[0].baseColor=[254,137,180];save();const wrong=join(dir,'wrong.glb');
  const refusal=run(wrong);assert.equal(refusal.status,2,refusal.stderr);assert.ok(!existsSync(wrong));
  assert.equal(JSON.parse(refusal.stdout).reason,'witness-mismatch');
  files.baseColor='../else.png';save();
  assert.match(run(wrong).stderr,/simple PNG path/);assert.ok(!existsSync(wrong));
  writeFileSync(py,blender);
  const importer=spawnSync('blender',['-b','--factory-startup','-t','1','--python-exit-code','1','--python',py,'--',out],
    {encoding:'utf8',env:{...process.env,HOME:dir},timeout:300000});
  if(importer.error?.code==='ENOENT')return t.diagnostic('Blender unavailable; independent import skipped');
  assert.equal(importer.status,0,importer.stdout+'\n'+importer.stderr);
  const line=importer.stdout.split('\n').find(x=>x.startsWith('AUTEUR_RESULT '));
  assert.ok(line,importer.stdout);
  const p=JSON.parse(line.slice('AUTEUR_RESULT '.length));
  const {normalPixel,...attrs}=p;
  assert.deepEqual(attrs,{named:'Wet ceramic panel',baseSpace:'sRGB',ormSpace:'Non-Color',normalSpace:'Non-Color',
    roughChan:'Green',metalChan:'Blue',aoChan:'Red',sharedORM:true,normalNode:'NORMAL_MAP',normalSpaceMode:'TANGENT',
    imageSize:[W,H],packed:true,meshUv:1});
  assert.deepEqual(normalPixel.map(x=>Math.round(x*255)),[128,127,255,255]);
});

test('actual disconnected MCP discovers material intake, accepts honest plan, rejects absent witnesses; zero game calls',
  {timeout:300000},async t=>{
  const id='auteur-texture-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'texturePack.plan'});
  assert.match(h.content[0].text,/editable glTF PBR material/);
  const {spec}=fixture();
  const code='const s='+JSON.stringify(spec)+';';
  const r=await client.call('run',{code:code+'const p=texturePack.plan(s);return [p.state,p.witnessCount,p.output.normal,p.gameVerified,p.renderVerified];'});
  const txt=r.content.find(v=>v.type==='text').text;
  assert.equal(!!r.isError,false,txt);assert.equal(r._meta.requests,0);
  assert.match(txt,/=> \["planned",3,"linear-RGB8 \+Y",null,null\]/);
  const n=await client.call('run',{code:code+'s.witnesses=[];return texturePack.plan(s);'});
  assert.equal(n._meta.requests,0);
  assert.equal(!!n.isError,true,n.content.find(v=>v.type==='text').text);
});
