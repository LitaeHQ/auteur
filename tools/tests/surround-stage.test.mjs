import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { install } from '../../mcp/lang/modules/surround_stage.mjs';
import { encodeStereoPCM16 } from '../render-foley.mjs';
import { sha } from '../read-review-bag.mjs';

const cli=fileURLToPath(new URL('../surround-stage.mjs',import.meta.url));
const json=o=>Buffer.from(JSON.stringify(o,null,2)+'\n');
const hz=48000,total=192000,ceil=8388608;
function command(binary,args,opts={}){
  const r=spawnSync(binary,args,{timeout:40000,maxBuffer:18<<20,...opts});
  assert.equal(r.status,0,String(r.error??r.stderr));return r.stdout;
}
function optional(c,a=['-version']){return spawnSync(c,a,{timeout:6000}).status===0;}
function sine(i,f,a){return a*Math.sin(2*Math.PI*f*i/hz);}
function mono(samples,fn){
  const b=Buffer.alloc(44+2*samples);
  b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(hz,24);b.writeUInt32LE(hz*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(2*samples,40);
  for(let i=0;i<samples;i++)b.writeInt16LE(Math.round(fn(i)),44+2*i);
  return b;
}
function asset(dir,id,buf,samples,from=0){
  const name=id+'.wav';writeFileSync(join(dir,name),buf);
  return {file:name,sha256:sha(buf),samples,...(from?{from}:{})};
}
function ready(t){
  if(!optional('ffmpeg')||!optional('ffprobe')){t.skip('FFmpeg unavailable');return false;}
  return true;
}
function input(dir){
  const p=Buffer.alloc(9600*4);
  for(let i=0;i<9600;i++){
    p.writeInt16LE(Math.round(sine(i,240,850)),i*4);p.writeInt16LE(Math.round(sine(i,321,1350)),i*4+2);
  }
  return {format:'auteur.surround-stage/1',title:'Night left to right',clock:{rate:'24/1',frames:96},foldGainDb:-6,
    stems:[
      {id:'ambience',role:'front-bed',asset:asset(dir,'bed',encodeStereoPCM16(p,hz),9600),at:0},
      {id:'voice',role:'speaker',speaker:'FC',asset:asset(dir,'voice',mono(32000,i=>sine(i,440,7000)),30000,2000),at:12000,gainDb:-2},
      {id:'steps',role:'object',asset:asset(dir,'steps',mono(62400,i=>sine(i,527,9000)),62400),at:48000,
        keys:[{at:0,azimuth:-30},{at:12000,azimuth:-30},{at:24000,azimuth:-110},{at:36000,azimuth:-110},
          {at:48000,azimuth:110},{at:62400,azimuth:110}]},
      {id:'bass',role:'lfe',asset:asset(dir,'bass',mono(34000,i=>sine(i,60,6500)+sine(i,600,3500)),34000),at:120000,lfeHz:120}
    ],
    checks:[
      {id:'center-line',from:14000,to:30000,channels:['FC'],minShare:.99,minFoldDb:-1,minMonoDb:-1},
      {id:'front-left-steps',from:50000,to:58000,channels:['FL'],minShare:.99},
      {id:'left-surround-steps',from:75000,to:83000,channels:['SL'],minShare:.99,minFoldDb:-1},
      {id:'right-surround-steps',from:101000,to:108000,channels:['SR'],minShare:.99},
      {id:'bass-only',from:126000,to:151000,channels:['LFE'],minShare:.99},
    ]};
}
function run(dir,spec,out){
  const p=join(dir,'surround.json');writeFileSync(p,json(spec));
  return spawnSync(process.execPath,[cli,'--spec',p,'--out',join(dir,out)],{encoding:'utf8',timeout:85000,maxBuffer:4<<20});
}
function raw(file){
  return command('ffmpeg',['-hide_banner','-v','error','-nostdin','-i',file,'-map','0:a:0','-c:a','pcm_s24le','-f','s24le','pipe:1']);
}
function spectrum(buf,at,end,j,f,n=6){
  let re=0,im=0;
  for(let i=at;i<end;i++){
    const x=buf.readIntLE(3*(i*n+j),3)/ceil,t=2*Math.PI*f*(i-at)/hz;
    re+=x*Math.cos(t);im+=x*Math.sin(t);
  }
  return 2*Math.hypot(re,im)/(end-at);
}

test('actual decoded 5.1(side) follows authored channel movement, filters dedicated bass and makes exact stereo fold',
  {timeout:100000},t=>{
  if(!ready(t))return;
  const dir=mkdtempSync(join(tmpdir(),'auteur-surround-stage-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const spec=input(dir),r=run(dir,spec,'out');
  assert.equal(r.status,0,r.stdout+r.stderr);
  const x=JSON.parse(r.stdout),p=join(dir,'out','surround.wav'),s=join(dir,'out','stereo.wav');
  assert.equal(x.state,'verified-digital-mix');assert.equal(x.gameVerified,null);assert.equal(x.listeningVerified,null);
  assert.deepEqual(x.channelOrder,['FL','FR','FC','LFE','SL','SR']);assert.equal(x.channelMaskHex,'0x60f');
  assert.ok(x.checks.every(c=>c.state==='verified'&&c.channelEnergyShare>=.99));
  for(const a of x.artifacts)assert.equal(sha(readFileSync(join(dir,'out',a.path))),a.sha256);
  const meta=JSON.parse(command('ffprobe',['-v','error','-show_entries','stream=codec_name,channel_layout,channels,bits_per_sample,duration_ts','-of','json',p]));
  assert.deepEqual(meta.streams,[{codec_name:'pcm_s24le',channels:6,channel_layout:'5.1(side)',bits_per_sample:24,duration_ts:total}]);
  const m=raw(p),d=raw(s);
  assert.equal(m.length,total*18);assert.equal(d.length,total*6);
  assert.equal(sha(m),x.decodedSurroundPCMSha256);assert.equal(sha(d),x.decodedFoldPCMSha256);
  const k=10**(-6/20),c=Math.SQRT1_2;
  for(let i=0;i<total;i+=131){
    const j=i*18,fc=m.readIntLE(j+6,3),fl=m.readIntLE(j,3),fr=m.readIntLE(j+3,3),sl=m.readIntLE(j+12,3),sr=m.readIntLE(j+15,3);
    assert.ok(Math.abs(d.readIntLE(i*6,3)-Math.round(k*(fl+c*(fc+sl))))<=1);
    assert.ok(Math.abs(d.readIntLE(i*6+3,3)-Math.round(k*(fr+c*(fc+sr))))<=1);
  }
  const bbox=[spectrum(m,126000,150000,3,60),spectrum(m,126000,150000,3,600)];
  assert.ok(bbox[0]>.17&&bbox[0]/bbox[1]>200,'independent LFE spectrum '+bbox);
  assert.ok(d.subarray(126000*6,150000*6).every(x=>x===0),'LFE-only work must be kept separate from stereo playback bass management');
  const actual=[0,1,2,3,4,5].map(ch=>spectrum(m,15000,39000,ch,440));
  assert.ok(actual[2]>.14&&actual.every((v,i)=>i===2||v<1e-10),'center stem leaked into other delivered channels');
  const face=[0,4].map(ch=>spectrum(m,65600,66400,ch,527));
  assert.ok(face.every(a=>a>.1)&&Math.abs(face[0]-face[1])<.03,'decoded motion did not pass through equal-gain adjacent speakers');
  const rear=[4,5].map(ch=>spectrum(m,89600,90400,ch,527));
  assert.ok(rear.every(a=>a>.1)&&Math.abs(rear[0]-rear[1])<.03,'rear transition took long way through the center');
  const overwrite=run(dir,spec,'out');assert.equal(overwrite.status,1);assert.match(overwrite.stderr,/new local surround directory/);
});
test('a technically correct surround stem assignment may still fail destructive stereo fold, and no files ship',
  {timeout:100000},t=>{
  if(!ready(t))return;
  const dir=mkdtempSync(join(tmpdir(),'auteur-surround-refuse-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const a=asset(dir,'left',mono(18000,i=>sine(i,431,7000)),18000),
    b=asset(dir,'surround-left',mono(18000,i=>sine(i,431,-7000*Math.SQRT2)),18000);
  const spec={format:'auteur.surround-stage/1',title:'Stereo collapse',clock:{rate:'24/1',frames:24},stems:[
    {id:'l',role:'speaker',speaker:'FL',asset:a,at:0},{id:'sl',role:'speaker',speaker:'SL',asset:b,at:0}],
    checks:[{id:'avoid-cancel',from:1000,to:17000,channels:['FL','SL'],minShare:.99,minFoldDb:-8}]};
  const r=run(dir,spec,'blocked');
  assert.equal(r.status,2,r.stdout+r.stderr);
  const p=JSON.parse(r.stdout);
  assert.equal(p.failed[0].channelEnergyShare,1);
  assert.ok(p.failed[0].foldRetentionDb<-65);
  assert.deepEqual(p.failed[0].reasons,['destructive-stereo-fold']);
  assert.ok(!existsSync(join(dir,'blocked')));
  const stale=structuredClone(spec);stale.stems[0].asset.sha256='f'.repeat(64);
  const bad=run(dir,stale,'stale');assert.equal(bad.status,1);assert.match(bad.stderr,/expected digest differs/);
  const bass=asset(dir,'bass-tail',mono(4800,i=>sine(i+20,60,15000)),4800);
  const truncated={...spec,stems:[{id:'lf',role:'lfe',asset:bass,at:43200,lfeHz:120}],
    checks:[{id:'bass-control',from:43800,to:47500,channels:['LFE'],minShare:.9}]};
  const stop=run(dir,truncated,'truncated');assert.equal(stop.status,2,stop.stdout+stop.stderr);
  assert.equal(JSON.parse(stop.stdout).reason,'LFE-tail-does-not-decay-before-delivery-end');
  assert.ok(!existsSync(join(dir,'truncated')));
});
test('real disconnected MCP plans circular authored movement without opening a WAV, speaker or game',{timeout:30000},async t=>{
  const id='auteur-surround-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+id:join(tmpdir(),id);
  process.env.AUTEUR_DATA=join(tmpdir(),id+'-no-game');process.env.AUTEUR_BENCH='1';
  const client=await import('../mcp-call.mjs');
  t.after(()=>client.close());
  const h=await client.call('help',{goal:'surroundStage.plan'});assert.match(h.content[0].text,/5\.1\(side\) and stereo fold/);
  const r=await client.call('run',{code:'const p=surroundStage.plan({format:"auteur.surround-stage/1",title:"Night arrival",clock:{rate:"24/1",frames:72},'+
    'stems:[{id:"steps",role:"object",asset:{file:"steps.wav",sha256:"a".repeat(64),samples:96000},at:0,keys:[{at:0,azimuth:-30},{at:96000,azimuth:-110}]}],'+
    'checks:[{id:"start",from:0,to:8000,channels:["FL"],minShare:.7}]});const q=surroundStage.at(p,"steps",48000);'+
    'return [p.state,q.speakerGains.FL.toFixed(7),q.speakerGains.SL.toFixed(7),q.speakerGains.LFE,p.filesRead,p.gameVerified];'});
  assert.equal(!!r.isError,false,r.content[0].text);assert.equal(r._meta.requests,0);
  assert.match(r.content[0].text,/=> \["planned","0\.7071068","0\.7071068",0,false,null\]/);
});
