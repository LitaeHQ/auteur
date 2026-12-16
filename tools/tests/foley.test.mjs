import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {install} from '../../mcp/lang/modules/foley.mjs';

const {foley:{plan,at}}=install(new Proxy({GtaError:Error},{get(o,k){
  assert.equal(k,'GtaError');
  return o[k];
}})).globals;
const still=(x,y,z=1)=>[{atMs:0,pos:[x,y,z]}];
const cue=(fromMs=0,toMs=2000,bodyDb=-20,peakDb=-12)=>({fromMs,toMs,bodyDb,peakDb});
const source=(id,path=still(1,0),maxTrimDb=0,cues=[cue()])=>({id,path,maxTrimDb,cues});
const score=(sources,extra={})=>({durationMs:2000,listener:still(0,0),sources,...extra});

test('pick the least trim that protects a directional foreground cue without quieting the lead',()=>{
  const moving=[{atMs:0,pos:[1,2,1]},{atMs:2000,pos:[3,2,1]}];
  const r=plan(score([
    source('guide',still(-2,2),0,[cue(200,1800,-24,-18)]),
    source('trolley',moving,18,[cue(0,2000,-21,-12)]),
  ],{focus:[{id:'guide',fromMs:300,toMs:1500,minBodyDb:-36,advantageDb:6,pan:[-1,-.2]}]}));
  assert.equal(r.state,'planned');
  assert.deepEqual(r.trim,{guide:0,trolley:12});
  assert.equal(r.audioVerified,null);
  assert.equal(r.semanticVerdict,null);
  assert.equal(r.executed,false);
  const mid=at(r,950);
  assert.equal(mid.gains,'proposed-static-trims');
  assert.equal(mid.sounds.guide.pan,-.70711);
  assert.equal(mid.sounds.trolley.pan,.6981);
  assert.deepEqual(mid.checks.violations,[]);
});

test('coherent peak envelope exposes competition even when all emitters separately fit',()=>{
  const s=score([
    source('bell',still(1,0),0,[cue(0,2000,-12,-4)]),
    source('track',still(1,0),12,[cue(0,2000,-12,-4)])
  ],{peakCeilingDb:-2});
  const r=plan(s);
  assert.deepEqual(r.trim,{bell:0,track:12});
  assert.ok(at(r,100).earPeakDb[1]<-2);
  assert.equal(at(r,100).earPeakDb[0],null);
  s.sources[1].maxTrimDb=6;
  const bad=plan(s);
  assert.equal(bad.state,'blocked');
  assert.equal(bad.failure.finding.kind,'headroom');
  assert.equal(bad.failure.finding.ear,'right');
  assert.equal(at(bad,100).gains,'untrimmed-blocked');
});

test('fixed source gains can be globally incompatible even if each focus turn could work alone',()=>{
  const sources=[source('guide',still(1,0),12),source('guest',still(-1,0),12)];
  const focus=[
    {id:'guide',fromMs:0,toMs:999,advantageDb:6},
    {id:'guest',fromMs:999,toMs:2000,advantageDb:6}
  ];
  for(const f of focus) assert.equal(plan(score(sources,{focus:[f]})).state,'planned');
  const r=plan(score(sources,{focus}));
  assert.equal(r.state,'blocked');
  assert.equal(r.failure.reason,'incompatible-fixed-trims');
  assert.equal(r.failure.untrimmedFinding.kind,'focus-advantage');
  assert.equal(r.trim,undefined);
});

test('compare the lead to the total of both competitors and distribute minimum cuts deterministically',()=>{
  const front=still(0,1);
  const a=source('lead',front,0,[cue(0,2000,-22,-12)]);
  const b=source('taps',front,18,[cue(0,2000,-25,-15)]);
  const c=source('drum',front,18,[cue(0,2000,-25,-15)]);
  const r=plan(score([a,b,c],{focus:[{id:'lead',fromMs:200,toMs:1800,advantageDb:3}]}));
  assert.equal(r.state,'planned');
  // Each rival separately is already 3dB down; their summed bodies are not.
  assert.deepEqual(r.trim,{lead:0,taps:6,drum:9});
});

test('quiet windows use conservative per-ear peak, not the quieter body level',()=>{
  const cues=[cue(100,300,-40,-12)];
  const s=score([source('drawer',still(1,0),24,cues)],{quiet:[{fromMs:120,toMs:180,maxPeakDb:-34}]});
  const r=plan(s);
  assert.deepEqual(r.trim,{drawer:24});
  assert.ok(at(r,150).earPeakDb[1]<=-34);
  assert.equal(at(r,310).sounds.drawer.peakDb[1],null);
  const q=at(r,180);
  assert.equal(q.checks.applicable,2); // Quiet interval is half-open.
});

test('a short cue and a short focus window remain represented between coarse grid times',()=>{
  const s=score([source('keys',still(0,2),0,[cue(455,470,-20,-12)])],
    {stepMs:500,focus:[{id:'keys',fromMs:450,toMs:455,minBodyDb:-45}]});
  const r=plan(s);
  assert.equal(r.state,'blocked');
  assert.equal(r.failure.finding.kind,'focus-body');
  assert.equal(r.failure.finding.atMs,450);
  assert.equal(r.failure.finding.modeledDb,null);
  s.focus[0]={id:'keys',fromMs:455,toMs:470,minBodyDb:-45};
  const shifted=plan(s);
  assert.equal(shifted.state,'planned');
  assert.equal(at(shifted,470).sounds.keys.active,false);
});

test('easing the audio envelope through declared quiet and focus timing changes the numerical plan',()=>{
  const s=score([source('softBell',still(1,0),0,[{...cue(300,900,-15,-9),attackMs:100,releaseMs:200}])],
    {focus:[{id:'softBell',fromMs:400,toMs:700,minBodyDb:-16}]});
  const r=plan(s);
  assert.equal(r.state,'planned');
  assert.equal(at(r,300).sounds.softBell.active,false);
  assert.equal(at(r,350).sounds.softBell.bodyDb[0],-21.0206);
  assert.equal(at(r,800).sounds.softBell.bodyDb[0],-21.0206);
  assert.equal(at(r,900).sounds.softBell.active,false);
});

test('compare clear, screened interior, grazing, and screened behind for the same fixed emitter',()=>{
  const s=score([source('radio',still(4,0),0,[cue(0,2000,-20,-10)])]);
  const wall={id:'screen',a:[2,-1],b:[2,2],z:[0,2],lossDb:12};
  let r=at(plan({...s,screens:[wall]}),500).sounds.radio;
  assert.deepEqual(r.screeningLossDb,[12,12]);
  assert.deepEqual(r.bodyDb,[-44.0412,-44.0412]);
  r=at(plan({...s,screens:[{...wall,a:[2,0]}]}),500).sounds.radio;
  assert.deepEqual(r.screeningLossDb,[0,12]);
  assert.deepEqual(r.bodyDb,[-44.0412,-32.0412]);
  r=at(plan({...s,screens:[{...wall,a:[8,-1],b:[8,2]}]}),500).sounds.radio;
  assert.deepEqual(r.screeningLossDb,[0,0]);
  r=at(plan({...s,screens:[{...wall,a:[2,0],b:[3,0]}]}),500).sounds.radio;
  assert.deepEqual(r.screeningLossDb,[0,12]);
  const bad=plan({...s,screens:[{...wall,a:[2,0]}],focus:[{id:'radio',fromMs:0,toMs:2000,minBodyDb:-36}]});
  assert.equal(bad.failure.finding.kind,'focus-body');
});

test('listener direction affects pan; a colocated source cannot certify an authored direction',()=>{
  const s=score([source('cart')],{listener:[
    {atMs:0,pos:[0,0,1],headingDeg:0},{atMs:1000,pos:[0,0,1],headingDeg:90},
    {atMs:2000,pos:[0,0,1],headingDeg:178}
  ]});
  const q=plan(s);
  assert.equal(at(q,0).sounds.cart.pan,1);
  assert.equal(at(q,1000).sounds.cart.pan,0);
  assert.ok(at(q,1900).sounds.cart.pan<-.97);
  const r=plan(score([source('cart',still(0,0))],{focus:[{id:'cart',fromMs:0,toMs:2000,pan:[-.2,.2]}]}));
  assert.equal(r.failure.finding.kind,'focus-pan');
  assert.equal(r.failure.finding.pan,null);
  assert.deepEqual(at(r,200).earPeakDb,[-12,-12]);
});

test('planned sampled result does not clear an off-grid narrow screening failure',()=>{
  const s=score([source('radio',[
    {atMs:0,pos:[3,1,1]},{atMs:2000,pos:[3,-1,1]}
  ])],{stepMs:500,
    screens:[{id:'thinScreen',a:[1.5,.105],b:[1.5,.17],z:[0,2],lossDb:30}],
    focus:[{id:'radio',fromMs:0,toMs:2000,minBodyDb:-40}]});
  const r=plan(s);
  assert.equal(r.state,'planned');
  const check=at(r,735);
  assert.equal(check.sounds.radio.screeningLossDb[0],30);
  assert.equal(check.checks.violations[0].kind,'focus-body');
});

test('strict finite schemas, budgets and plan identity require no callbacks',()=>{
  let called=0;
  const s=score([source('asset')]);
  Object.defineProperty(s.sources[0],'path',{get(){called++;throw Error('not accessible')}});
  assert.throws(()=>plan(s),/plain value/);assert.equal(called,0);
  const dense=score([source('c',still(1,0),0,[cue(0,12000)])],{durationMs:12000,stepMs:20});
  assert.throws(()=>plan(dense),/sample budget/);
  const v=score([source('literal')],{listener:[{atMs:0,pos:[0,0,1]},{atMs:2000,pos:[0,0,1],headingDeg:180}]});
  assert.throws(()=>plan(v),/half-turn/);
  assert.throws(()=>at({state:'planned'},0),/original Foley plan/);
  assert.throws(()=>at(plan(score([source('literal')])),2000),/half-open/);
});

function wave(ms,start,end) {
  const hz=8000,n=ms*hz/1000,b=Buffer.alloc(44+2*n);
  b.write('RIFF',0);b.writeUInt32LE(36+2*n,4);b.write('WAVEfmt ',8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(hz,24);b.writeUInt32LE(hz*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write('data',36);b.writeUInt32LE(2*n,40);
  for(let i=0;i<n;i++) if(i/8>=start&&i/8<end) b.writeInt16LE(i%2?-3800:3800,44+2*i);
  return b.toString('base64');
}

test('real disconnected cross-tool check: move a Foley emitter with a reusable score, but independently catch its late WAV cue',async()=>{
  const name='auteur-foley-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name);
  process.env.AUTEUR_DATA=join(tmpdir(),name+'-absent');
  process.env.AUTEUR_BENCH='1';
  const {call,close}=await import('../mcp-call.mjs?foley');
  try {
    const help=await call('help',{goal:'foley.plan'});
    assert.match(help.content[0].text,/direct-path stereo rehearsal/);
    const result=await call('run',{code:`
      const fit=motionScore.fit({roles:[{id:"cart",radiusM:.2}],anchor:{origin:[0,0,0]},
        frames:[0,200,400,600,800].map(t=>({startMs:t,endMs:t+4,
          poses:{cart:{pos:[1+t/400,2,1],rotDeg:[0,0,0]}}}))});
      const show=motionScore.place(fit.draft,{anchor:{origin:[5,9,0],headingDeg:90}});
      const path=[0,400,800].map(t=>({atMs:t,pos:motionScore.at(show,t).poses.cart.pos}));
      const plan=foley.plan({durationMs:800,listener:[{atMs:0,pos:[3.1,10.5,1]}],
        sources:[{id:"cart",path,cues:[{fromMs:200,toMs:400,bodyDb:-24,peakDb:-18}]}],
        focus:[{id:"cart",fromMs:250,toMs:350,advantageDb:6,minBodyDb:-30}],
        quiet:[{fromMs:500,toMs:700,maxPeakDb:-45}]});
      const expected=foley.at(plan,300);
      const actual=audioEvidence.audit(${JSON.stringify(wave(800,540,640))},{
        windows:[{id:"cart",expect:"activity",fromMs:200,toMs:400,minActiveMs:40},
          {id:"after",expect:"quiet",fromMs:500,toMs:700}],
        continuity:{fromProcessMs:800,silenceFilledMs:0,lateTrimmedMs:0}
      });
      return [show.state,plan.state,expected.sounds.cart.active,expected.audioVerified,
        actual.windows.map(w=>w.state)];`});
    const text=result.content.find(c=>c.type==='text').text;
    assert.ok(!result.isError,text);
    assert.equal(result._meta.requests,0);
    assert.match(text,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.deepEqual(JSON.parse(text.slice(text.indexOf('=> ')+3,text.lastIndexOf('\n('))),
      ['modeled','planned',true,null,['not-observed','contradicted']]);
  } finally { close(); }
});
