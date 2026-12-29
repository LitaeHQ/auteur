import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { python } from '../python.mjs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { install } from '../../mcp/lang/modules/edit_time.mjs';
import { encodeStereoPCM16 } from '../post/render-foley.mjs';

const fps=24000/1001,rate='24000/1001',frames=90,preset=(rate=fps,length=frames)=>({fps,
  sources:{native:{fps:rate,frames:240}},
  segments:[{id:'steady',source:'native',outputFrames:frames,pins:[{at:0,frame:4},{at:frames,frame:4+length}]}]});
const hash=x=>createHash('sha256').update(x).digest('hex');
const cli=fileURLToPath(new URL('../post/review-press.mjs',import.meta.url));
function command(bin,args,options={}){
  const r=spawnSync(bin,args,{timeout:300000,maxBuffer:8<<20,...options});
  assert.equal(r.status,0,String(r.error??r.stderr));return r.stdout;
}
test('exact affine clock uses native integer source positions without snapping a real fractional sample',()=>{
  const {editTime}=install({GtaError:Error}).globals;
  const p=editTime.plan(preset()),mixed=editTime.plan(preset(fps*2,frames*2));
  for(let i=0;i<frames;i+=12){
    const span=Array.from({length:Math.min(12,frames-i)},(_,k)=>i+k);
    assert.deepEqual(editTime.sample(p,span).rows.map(r=>r.frames),span.map(f=>[f+4]));
    assert.deepEqual(editTime.sample(mixed,span).rows.map(r=>r.frames),span.map(f=>[2*f+4]));
  }
  assert.deepEqual(editTime.sample(p,[55-1e-10,55,55+1e-10]).rows.map(r=>r.frames),[[58,59],[59],[59,60]]);
  assert.throws(()=>editTime.sample(p,[90]),/half-open edit/);
});

test('native 24000/1001 source trim retains every actual expected picture frame after Review Press mux',
  {timeout:300000},t=>{
  for(const [bin,args] of [['ffmpeg',['-version']],['ffprobe',['-version']],[python(),['--version']]])
    if(spawnSync(bin,args,{timeout:300000}).status!==0)return t.skip(bin+' unavailable');
  const dir=mkdtempSync(join(tmpdir(),'auteur-native-clock-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=key=>join(dir,key),w=64,h=40,n=w*h*3;
  const native=f=>Buffer.from(Array.from({length:n},(_,i)=>(i+13*f)%251));
  command('ffmpeg',['-v','error','-f','rawvideo','-pixel_format','rgb24','-video_size',w+'x'+h,'-framerate',rate,
    '-i','pipe:0','-c:v','png','-threads:v','1','-pix_fmt','rgb24','-video_track_timescale','24000','-f','mov',root('source.mov')],
    {input:Buffer.concat(Array.from({length:96},(_,f)=>native(f)))});
  writeFileSync(root('source.wav'),encodeStereoPCM16(Buffer.alloc(96*2002*4),48000));
  const spec={plan:{format:'auteur.review-press/1',revision:'native-01',rate,transfer:'srgb',turnover:{
      format:'auteur.editorial-turnover/1',name:'Native clock proof',placeholders:true,edit:preset()}},
    sources:{native:{picture:{file:'source.mov',sha256:hash(readFileSync(root('source.mov'))),rate,encoding:'full-rgb'},
      sound:{file:'source.wav',sha256:hash(readFileSync(root('source.wav')))}}}};
  writeFileSync(root('press.json'),JSON.stringify(spec));
  command(process.execPath,[cli,'--spec',root('press.json'),'--out',root('out.tar')]);
  const archiveMovie=command(python(),['-c',
    'import sys,tarfile\nwith tarfile.open(sys.argv[1],"r:") as t: sys.stdout.buffer.write(t.extractfile("data/review.mov").read())',root('out.tar')]);
  writeFileSync(root('review.mov'),archiveMovie);
  const bytes=command('ffmpeg',['-v','error','-i',root('review.mov'),'-map','0:v:0','-fps_mode','passthrough',
    '-pix_fmt','rgb24','-threads:v','1','-f','rawvideo','pipe:1']);
  assert.equal(bytes.length,n*frames);
  for(let i=0;i<frames;i++)assert.equal(hash(bytes.subarray(i*n,(i+1)*n)),hash(native(i+4)),'wrong emitted source frame at '+i);
});
