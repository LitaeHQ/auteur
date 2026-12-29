import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/lens_warp.mjs';
import { exportLensSTMap } from '../export/export-lens-stmap.mjs';
import { sameData } from '../lib/same-data.mjs';

const cli=fileURLToPath(new URL('../export/export-lens-stmap.mjs',import.meta.url));
const lens=install({GtaError:Error}).globals.lensWarp;
const view={pos:[0,0,0],rotDeg:[0,0,0],fov:90,size:[128,96]};
const pts=[[-.78,-.72],[.61,-.77],[-.25,.25],[-.8,.65],[.42,.51],[-.56,0],[.75,.8],[-.8,.34]];
const k=[-.18,.04],near=(a,b,t=1e-8)=>assert.ok(Math.abs(a-b)<t,a+' != '+b);
const equal=(a,b,t)=>a.forEach((v,i)=>near(v,b[i],t));
function optical([x,y],coeff=k,v=view) {
  const [w,h]=v.size,[cx,cy]=(v.opticalCenter??[.5,.5]).map((u,i)=>u*v.size[i]);
  const s=((x-cx)**2+(y-cy)**2)*4/(w*w+h*h);
  const a=1+coeff[0]*s+coeff[1]*s*s;
  return [cx+a*(x-cx),cy+a*(y-cy)];
}
function setup(coeff=k,v=view) {
  const [w,h]=v.size,[cx,cy]=(v.opticalCenter??[.5,.5]).map((u,i)=>u*v.size[i]);
  const marks=pts.map(([u,z],i)=>{
    const x=u*w/2,y=z*h/2;
    return {id:'m'+i,view:'shot',world:[20*x/h,10,-20*y/h],pixel:optical([cx+x,cy+y],coeff,v),use:i<6?'fit':'check'};
  });
  return {format:'auteur.lens-stmap/1',viewId:'shot',calibration:{views:{shot:v},marks,maxFitPx:.004,maxCheckPx:.004}};
}

test('destination-to-source directions match independent distorted coordinates, exact optical center, and legacy rectify',()=>{
  const p=lens.fit(setup().calibration);
  assert.equal(p.state,'fitted',JSON.stringify(p));
  const xy=[79.5,62.5],want=optical(xy);
  const a=lens.sampleST(p,view,'undistort',[xy,[64,48]]).rows;
  equal(a[0].sourcePixel,want);
  equal(a[0].uv,[want[0]/128,1-want[1]/96]);
  equal(a[1].uv,[.5,.5]);
  const b=lens.sampleST(p,view,'redistort',[want,[64,48]]).rows;
  equal(b[0].sourcePixel,xy);
  equal(b[0].sourcePixel,lens.rectify(p,view,[want]).rows[0].ideal);
  equal(b[1].sourcePixel,[64,48]);
  assert.equal(a[0].blue,1);
  assert.equal(a[0].coverage,'within-witness-radius');
  const corner=lens.sampleST(p,view,'undistort',[[.5,.5]]).rows[0];
  assert.equal(corner.blue,.5);assert.equal(corner.coverage,'beyond-witness-radius');
  const edge=lens.sampleST(p,view,'redistort',[[.5,.5]]).rows[0];
  assert.equal(edge.blue,0);assert.equal(edge.coverage,'outside-model');assert.equal(edge.uv,null);
  assert.throws(()=>lens.sampleST({...p},view,'undistort',[xy]),/original fitted/);
  assert.throws(()=>lens.sampleST(p,{...view,size:[100,100]},'undistort',[xy]),/aspect/);
  assert.throws(()=>lens.sampleST(p,view,'clamp',[xy]),/choose/);
});

test('out-of-source modeled pixels retain out-of-image UV but never gain evidence; offset principal point works',()=>{
  const v={...view,opticalCenter:[.54,.46]},s=setup([.12,0],v),p=lens.fit(s.calibration);
  assert.equal(p.state,'fitted',JSON.stringify(p));
  const check=[.5,.5],r=lens.sampleST(p,v,'undistort',[check]).rows[0];
  assert.ok(r.uv[0]<0&&r.uv[1]>1);
  equal(r.sourcePixel,optical(check,[.12,0],v));
  assert.equal(r.blue,0);assert.equal(r.coverage,'outside-sample-centers');
  const x=exportLensSTMap(s,'undistort');
  assert.ok(x.report.coverage.outsideSampleCenters>0);
  assert.equal(x.report.coverage.outsideModel,0);
});

function maps(bytes,w,h) {
  const plane=w*h*4;
  assert.equal(bytes.length,plane*3);
  return (x,y)=>{const i=4*(y*w+x);return [bytes.readFloatLE(i+2*plane),bytes.readFloatLE(i),bytes.readFloatLE(i+plane)];};
}

test('CLI makes real EXR maps; independent FFmpeg decodes both axes, RGB evidence and unsupported corners',{timeout:300000},t=>{
  const d=mkdtempSync(join(tmpdir(),'auteur-lens-stmap-'));t.after(()=>rmSync(d,{recursive:true,force:true}));
  const spec=join(d,'lens.json'),u=join(d,'undistort.exr'),r=join(d,'redistort.exr'),blocked=join(d,'refused.exr');
  const run=(mode,out)=>spawnSync(process.execPath,[cli,'--spec',spec,'--mode',mode,'--out',out],{encoding:'utf8'});
  const s=setup();s.calibration.marks.at(-1).pixel[0]+=2;
  writeFileSync(spec,JSON.stringify(s));
  const reject=run('undistort',blocked);
  assert.equal(reject.status,2,reject.stdout+reject.stderr);
  assert.equal(existsSync(blocked),false);
  assert.match(reject.stdout,/withheld-pixel-mismatch/);
  writeFileSync(spec,JSON.stringify(setup()));
  const up=run('undistort',u),rp=run('redistort',r);
  assert.equal(up.status,0,up.stderr);assert.equal(rp.status,0,rp.stderr);
  const saved=readFileSync(u);
  assert.equal(saved.readUInt32LE(0),20000630);assert.equal(saved.readUInt32LE(4),2);
  assert.equal(JSON.parse(up.stdout).sha256,createHash('sha256').update(saved).digest('hex'));
  assert.equal(run('undistort',u).status,1);sameData(readFileSync(u),saved);
  const files=[u,r];
  const dec=files.map(f=>spawnSync('ffmpeg',['-v','error','-i',f,'-frames:v','1','-pix_fmt','gbrpf32le','-f','rawvideo','-'],{timeout:300000}));
  if(dec[0].error?.code==='ENOENT') return t.diagnostic('FFmpeg not installed; CLI write and withheld veto exercised');
  const [w,h]=view.size;
  const [a,b]=dec.map(x=>{assert.equal(x.status,0,String(x.stderr));return maps(x.stdout,w,h);});
  const expect=[JSON.parse(up.stdout).coverage,JSON.parse(rp.stdout).coverage];
  const counts=[{good:0,maybe:0,none:0},{good:0,maybe:0,none:0}];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const uv=a(x,y),dv=b(x,y),ideal=[x+.5,y+.5],want=optical(ideal);
    equal(uv.slice(0,2),[want[0]/w,1-want[1]/h],1e-7);
    if(dv[2]>0) {
      const implicit=[dv[0]*w,(1-dv[1])*h];
      equal(optical(implicit),ideal,1e-5);
    }
    for(const [mode,q] of [uv,dv].entries()) {
      assert.ok([0,.5,1].includes(q[2]));
      counts[mode][q[2]===1?'good':q[2]===.5?'maybe':'none']++;
    }
  }
  for(const [i,n] of counts.entries()) {
    assert.equal(n.good,expect[i].withinWitnessRadius);
    assert.equal(n.maybe,expect[i].beyondWitnessRadius);
    assert.equal(n.none,expect[i].outsideSampleCenters+expect[i].outsideModel);
  }
  assert.ok(counts[0].maybe>0&&counts[1].none>0);
  assert.deepEqual(b(0,0),[-1,-1,0]);
  assert.ok(a(0,0)[1]>.8&&a(0,h-1)[1]<.2);
});

test('real disconnected MCP discovers STMaps and samples both ways without game or image I/O',{timeout:300000},async t=>{
  const id='auteur-stmap-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  assert.match((await client.call('help',{goal:'lensWarp.sampleST'})).content[0].text,/destination-to-source STMap/);
  const s=setup(),result=await client.call('run',{code:
    'const input='+JSON.stringify(s.calibration)+';const p=lensWarp.fit(input);'+
    'const a=lensWarp.sampleST(p,input.views.shot,"undistort",[[79.5,62.5]]);'+
    'const b=lensWarp.sampleST(p,input.views.shot,"redistort",[a.rows[0].sourcePixel]);'+
    'return [p.state,a.rows[0].blue,b.rows[0].blue,+b.rows[0].sourcePixel[0].toFixed(3),b.visualConfirmed];'});
  const txt=result.content.find(x=>x.type==='text').text;
  assert.equal(!!result.isError,false,txt);assert.equal(result._meta.requests,0);
  assert.match(txt,/=> \["fitted",1,1,79\.5,null\]/);
});
