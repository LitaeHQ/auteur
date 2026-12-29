import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { api,install } from '../../mcp/lang/modules/caption_transmission.mjs';

const ready=['ffmpeg','ffprobe'].every(c=>spawnSync(c,['-version']).status===0);
const sha=x=>createHash('sha256').update(x).digest('hex');
const spec=()=>({format:'auteur.caption-transmission/1',title:'Night arrival',origin:'00:00:59;17',frames:260,
  cues:[
    {id:'gate',fromFrame:26,toFrame:87,slot:'lower',lines:['Don’t open the gate.']},
    {id:'reply',fromFrame:87,toFrame:157,slot:'upper',lines:['No one’s here.','The room is empty.']},
    {id:'cafe',fromFrame:170,toFrame:233,slot:'lower',indent:8,lines:['Let’s get café.']},
  ],transmissionHoles:[[74,76],[160,166]]});
function exec(c,args){
  const r=spawnSync(c,args,{encoding:'utf8',timeout:300000,maxBuffer:5<<20});
  if(r.error)throw r.error;return r;
}
function cli(dir,s,out,mode='--out'){
  const p=join(dir,'spec.json');
  writeFileSync(p,JSON.stringify(s));
  const result=exec(process.execPath,['tools/post/caption-transmission.mjs','--spec',p,mode,out]);
  return result;
}
function frame(code){
  // Independent receiving-side 29.97 DF count: omit two addresses except each tenth minute.
  const [h,m,s,f]=code.split(/[:;]/).map(Number),minutes=h*60+m;
  return ((minutes*60+s)*30+f)-2*(minutes-Math.floor(minutes/10));
}
function textRows(x){return x.replaceAll('\r','').trim().split('\n\n').map(y=>y.split('\n').slice(2).join('\n'));}
function inputCaption(path,fmt='scc'){
  const q=exec('ffmpeg',['-hide_banner','-v','error','-f',fmt,'-i',path,'-map','0:s:0','-c:s','srt','-f','srt','pipe:1']);
  assert.equal(q.status,0,q.stderr||q.stdout);
  return q.stdout;
}
function expectedRefusal(result,reason,code=2){
  assert.equal(result.status,code,result.stderr||result.stdout);
  if(code===2){const r=JSON.parse(result.stdout);assert.equal(r.reason,reason);assert.equal(r.carrier,null);assert.equal(r.review,null);}
  else assert.match(result.stderr,reason);
}
const toRows=x=>x.replaceAll('\r','').trim().split('\n').slice(2).map(y=>y.split('\t'));
test('real SCC loads while an earlier caption is visible and survives exact dropped addresses; separate decoder sees the actual text',
  {skip:!ready},t=>{
    const dir=mkdtempSync(join(tmpdir(),'caption-transmit-ok-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const s=spec(),out=join(dir,'master'),q=cli(dir,s,out);
    assert.equal(q.status,0,q.stderr||q.stdout);
    const file=join(out,'captions.scc'),bytes=readFileSync(file),vr=join(out,'captions-review.vtt'),
      r=JSON.parse(readFileSync(join(out,'caption-transmission-proof.json'),'utf8'));
    assert.equal(r.carrier.sha256,sha(bytes));assert.equal(r.review.sha256,sha(readFileSync(vr)));
    assert.equal(r.carrier.bytes,bytes.length);assert.equal(r.receipt.independentSCCTextCues,3);
    const rows=toRows(bytes.toString('ascii')),a=frame(s.origin);
    assert.equal(rows.length,r.receipt.independentFFmpegPayloadWords);assert.equal(rows.length,r.carrier.packets);
    const f=rows.map(([t,h])=>[frame(t)-a,h]);
    assert.deepEqual(f.filter(row=>row[1]==='942f').map(x=>x[0]),[26,27,87,88,170,171]);
    assert.deepEqual(f.filter(row=>row[1]==='942c').map(x=>x[0]),[0,1,157,158,233,234],
      'back-to-back caption replaces display without a blank pulse; later gaps do clear');
    assert.ok(f.some(([at,h])=>at>26&&at<87&&h==='9420'),'later text loads on hidden screen while old caption still shows');
    assert.ok(!f.some(([at])=>s.transmissionHoles.some(([x,y])=>at>=x&&at<y)));
    assert.ok(rows.some(x=>x[0]==='00:00:59;29')&&rows.some(x=>x[0]==='00:01:00;02'),'physical packets cross the real DF boundary');
    assert.ok(!rows.some(x=>/^00:01:00;0[01]$/.test(x[0])));
    assert.ok(r.receipt.emptyAtEnd);
    assert.deepEqual(r.receipt.visibleTransitions.map(z=>[z.frame,z.lines.map(l=>[l.row,l.column])]),
      [[26,[[15,4]]],[87,[[2,4],[3,4]]],[157,[]],[170,[[15,8]]],[233,[]]]);
    const actualText=textRows(inputCaption(file)).map(x=>x.replace(/^<font face="Monospace">\{\\an7\}([\s\S]*?)<\/font>$/,'$1'));
    assert.deepEqual(actualText,['Don’t open the gate.','No one’s here.\nThe room is empty.','Let’s get café.']);
    assert.deepEqual(textRows(inputCaption(vr,'webvtt')),actualText);
    assert.match(readFileSync(vr,'utf8'),/00:00:00\.868 --> 00:00:02\.903 line:90% position:20% align:start/);
    const verified=cli(dir,s,file,'--verify');assert.equal(verified.status,0,verified.stderr||verified.stdout);
    assert.equal(JSON.parse(verified.stdout).carrier.sha256,r.carrier.sha256);
    assert.equal(cli(dir,s,out).status,1,'must not overwrite accepted output');
  });

test('parity-valid text and one-frame show edits each defeat independent receiving replay, even when ordinary renderer still opens the file',
  {skip:!ready},t=>{
    const dir=mkdtempSync(join(tmpdir(),'caption-transmit-refuse-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const s=spec(),out=join(dir,'master'),q=cli(dir,s,out);
    assert.equal(q.status,0,q.stderr||q.stdout);
    const carrier=readFileSync(join(out,'captions.scc'),'ascii'),basic=join(dir,'altered.scc');
    assert.match(carrier,/\tc4ef\r\n/,'real transmitted Do');
    // Payload still has odd parity, yet a different received letter must not be approved.
    writeFileSync(basic,carrier.replace('\tc4ef\r\n','\tceef\r\n'));
    assert.match(inputCaption(basic),/Non’t open the gate/);
    expectedRefusal(cli(dir,s,basic,'--verify'),'received-display-transitions-do-not-match-approved-exact-cues');
    const changed=carrier.replace('00:01:00;16\t942f','00:01:00;17\t942f').replace('00:01:00;15\t942f','00:01:00;16\t942f');
    assert.notEqual(changed,carrier);
    writeFileSync(basic,changed);
    assert.match(inputCaption(basic),/Don’t open the gate/);
    expectedRefusal(cli(dir,s,basic,'--verify'),'received-display-transitions-do-not-match-approved-exact-cues');

    writeFileSync(basic,carrier.replace('00:01:00;02','00:01:00;00'));
    expectedRefusal(cli(dir,s,basic,'--verify'),'carrier-has-illegal-drop-frame-address');
    writeFileSync(basic,carrier.replace('\tc4ef\r\n','\t44ef\r\n'));
    expectedRefusal(cli(dir,s,basic,'--verify'),'carrier-word-bad-odd-parity');
  });
test('untransmittable text, blocked redundancy and out-of-profile glyphs never become a deliverable',t=>{
  const dir=mkdtempSync(join(tmpdir(),'caption-transmit-fit-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const s=spec(),out=join(dir,'blocked');
  s.cues[0].fromFrame=12;s.cues[0].lines=['The full first line is long','as is the second line here.'];
  expectedRefusal(cli(dir,s,out),'not-enough-hidden-memory-transmission-time');
  assert.equal(existsSync(out),false);
  s.cues[0].lines=['Go.'];s.cues[1].fromFrame=88;
  expectedRefusal(cli(dir,s,out),'display-transition-has-no-packet-space');
  assert.equal(existsSync(out),false);
  s.cues[0].lines=['It is 23° in Utrecht.'];
  expectedRefusal(cli(dir,s,out),/explicitly revise instead/,1);
  assert.equal(existsSync(out),false);
  const x=spec();x.frames=180;x.cues.splice(2,1);x.cues[1].toFrame=177;
  expectedRefusal(cli(dir,x,out),'terminal-hidden-memory-clear-has-no-packet-space');
  assert.equal(existsSync(out),false);
});
test('public disconnected MCP plans immutable exact display and potential pre-roll; no local media reads or output',t=>{
  const dir=mkdtempSync(join(tmpdir(),'caption-transmit-mcp-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const code=api[0].example.replace('return captionTransmission.plan','const a=captionTransmission.plan')+
    'return [a.state,a.clock.rate,a.preview.map(l=>l.display),a.filesWritten,a.decoded,a.gameVerified];';
  const bridge="import {call,close} from './tools/mcp-call.mjs';const r=await call('run',{code:process.argv[1]});console.log(JSON.stringify(r));close();";
  const pipe='caption-transmission-disconnected-'+process.pid;
  const r=spawnSync(process.execPath,['--input-type=module','-e',bridge,code],
    {env:{...process.env,AUTEUR_PIPE:process.platform==='win32'?'\\\\.\\pipe\\'+pipe:join(dir,pipe),
      AUTEUR_DATA:join(dir,'missing'),AUTEUR_BENCH:'1'},encoding:'utf8',timeout:300000});
  assert.equal(r.status,0,r.stderr||r.stdout);
  const a=JSON.parse(r.stdout);
  assert.equal(!!a.isError,false,JSON.stringify(a));assert.equal(a._meta.requests,0);
  assert.match(a.content[0].text,/=> \["planned","30000\/1001",\[\[26,87\],\[87,157\]\],false,null,null\]/);
  const direct=install({GtaError:Error}).globals.captionTransmission;
  const scattered=spec();scattered.cues=[{id:'one',fromFrame:26,toFrame:87,lines:['Go.']}];
  scattered.transmissionHoles=Array.from({length:12},(_,i)=>[3+2*i,4+2*i]);
  const blocked=direct.plan(scattered);
  assert.equal(blocked.state,'blocked');
  assert.equal(blocked.reason,'not-enough-hidden-memory-transmission-time');
  assert.ok(blocked.details.availableFrames>=blocked.details.packetFramesRequired,
    'count alone cannot schedule adjacent duplicate control packets');
  assert.throws(()=>direct.plan({...spec(),origin:'23:59:58;15'}),/crossing midnight/);
});
