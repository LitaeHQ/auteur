// Exercise focused verification with isolated JavaScript fixtures. No addon, game,
// real simulator or network. A synthetic "game" status is only a parser control.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { checks as paletteChecks } from '../../mcp/lang/modules/palette.mjs';
import { partOf, selectOne, verifyOne, verifyOptions } from '../lib/verify-selection.mjs';

const revision = 'ab'.repeat(20);
const single = ['--one','game','--expect',revision,'--only','test: focus'];
const sample = {name:'test: focus',code:'return await record();',in:['game'],changes:true};
const options = verifyOptions([...single,'--all']);

test('verify: a whole run can go in shares, in the game too, and every check is in exactly one', () => {
  assert.deepEqual(verifyOptions(['--all','--part','3/20']).part,[3,20]);
  assert.deepEqual(verifyOptions(['--sim','--part','1/4']).part,[1,4]);
  for (const flags of [['--part','1/4'],['--all','--part','5/4'],['--all','--part','0/4'],['--all','--part','1/4','--only','x'],
    [...single,'--all','--part','1/4']]) assert.throws(() => verifyOptions(flags));
  const checks = Array.from({ length: 60 }, (_, i) => ({ name: 'c' + i, module: 'm' + i % 13 }));
  const shares = [1,2,3,4,5].map(k => partOf(checks,[k,5],'no such file'));
  assert.equal(shares.reduce((n, s) => n + s.size, 0),60);
  for (const c of checks) assert.equal(shares.filter(s => s.has(c)).length,1);
  for (const s of shares) assert.ok(s.size > 0);
  for (let m = 0; m < 13; m++) assert.equal(shares.filter(s => [...s].some(c => c.module === 'm' + m)).length,1);
});

test('verify: retain normal flags and fragments, never widen a broken selector', () => {
  assert.deepEqual(verifyOptions([]),{ all:false,sim:false,only:null,one:undefined,expect:undefined });
  assert.deepEqual(verifyOptions(['--sim','--only','scan,until']).only,['scan','until']);
  assert.deepEqual(verifyOptions(['--all','--only','pilot a']).only,['pilot a']);
  assert.deepEqual(verifyOptions(['--only','cam: ,space']).only,['cam: ','space']);
  for (const selector of ['',',','x,',' ,x','x, ,y','--all','--sim','--only'])
    assert.throws(() => verifyOptions(['--all','--only',selector]));
  for (const flags of [['--all','--onyl','test: focus'],['--only','a','--only','b'],
    ['--only'],['--all','extra'],['--all','--all'],['--ignore'],['--expect',revision],
    ['--one','sim'],['--one','game','--only','x'],['--one','game','--expect',revision],
    [...single,'--sim'],single.with(3,'abcd'),single.with(1,'fixture'),single.with(5,'a,b')])
    assert.throws(() => verifyOptions(flags));
});

test('one: unambiguous in the full registry before runtime filtering or dispatch', () => {
  assert.equal(selectOne([sample],[],options),sample);
  for (const checks of [[],[sample,{...sample,in:['sim']}],[{...sample,in:['sim']}]])
    assert.throws(() => selectOne(checks,[],options));
  assert.throws(() => selectOne([sample],['registration failed'],options));
  assert.throws(() => selectOne([sample],[],verifyOptions(single)));
  const sim = verifyOptions(['--sim',...single.with(1,'sim')]);
  assert.equal(selectOne([{...sample,in:['sim']}],[],sim).name,sample.name);
});

function fixture(sim=false) {
  const identity = {instance:'private-session',build:123,protocol:4,simulator:sim};
  const ready = {source:sim?'simulator':'game',state:sim?'rehearsal':'observed',executed:false,
    phase:'player-readable',liveWorldObserved:!sim,evidence:{status:{build:123,protocol:4}},issues:[]};
  const data = { globals:{}, identities:[{...identity},{...identity}], reads:[{...ready},{...ready}],
    result:{ok:true,checks:[],images:[],logs:['private-diagnostic']}, dispatched:0, called:0 };
  const host={ async run(code) {
    data.called++;
    const value = await vm.runInNewContext('(async () => {' + code + '})()', {
      ...data.globals, game:{status:()=>data.identities.shift(),readiness:()=>data.reads.shift()},
      record:()=>{ data.dispatched++; return true; }
    });
    return {...data.result,value};
  }};
  return {data,run:(check=sample,instance=identity.instance)=>verifyOne(host,check,
    {...options,one:sim?'sim':'game'},sim?instance:undefined)};
}

test('one: reject simulator, supplied fixture, status-only and contradictory observations before action', async () => {
  for (const change of [
    d=>{d.reads[0].source='simulator';}, d=>{d.reads[0].source='fixture';},
    d=>{d.reads[0].phase='status-only';}, d=>{d.reads[0].state='partial';},
    d=>{d.reads[0].liveWorldObserved=false;}, d=>{d.reads[0].issues=[{}];},
    d=>{d.reads[0].evidence.status.build=456;}, d=>{d.identities[0].simulator=true;},
    d=>{delete d.identities[0].instance;}, d=>{delete d.identities[0].simulator;},
  ]) {
    const {data,run}=fixture(); change(data);
    const r=await run();
    assert.equal(r.stage,'before'); assert.equal(r.passed,false);
    assert.equal(data.dispatched,0); assert.equal(data.called,1);
  }
  const sim=fixture(true);
  assert.equal((await sim.run(sample,'a different simulator')).stage,'before');
  assert.equal(sim.data.dispatched,0);
});

test('one: never credit a lost session, a failed assertion, missing media or a failed worker', async () => {
  for (const change of [
    d=>{d.identities[1].instance='next';}, d=>{d.identities[1].build=456;},
    d=>{d.identities[1].protocol=5;}, d=>{d.reads[1].phase='silent';},
    d=>{d.result.checks=[{ok:false}];}, d=>{d.result.ok=false;}
  ]) {
    const {data,run}=fixture(); change(data);
    const r=await run();
    assert.equal(r.passed,false); assert.equal(data.dispatched,1);
    assert.equal(r.visualConfirmed,null); assert.equal(r.cleanupConfirmed,null);
  }
  for (const images of [[],[{data:''}],[{data:'%%%'}],[{data:'junk!!'}]]) {
    const {data,run}=fixture(); data.result.images=images;
    assert.equal((await run({...sample,image:true})).passed,false);
  }
  assert.equal((await fixture().run({...sample,code:'return "ok";'})).passed,false);
});

test('one: bind this check and exact ordered bytes, not a visual verdict, path, instance or pixels', async () => {
  const {data,run}=fixture();
  const sha=b=>createHash('sha256').update(b).digest('hex');
  data.result.images=['before','change','restored'].map(x=>({data:Buffer.from(x).toString('base64'),note:'private-path'}));
  const r=await run({...sample,image:true});
  assert.equal(r.passed,true); assert.equal(r.runtime,'game'); assert.equal(r.boundariesMatched,true);
  assert.equal(r.scriptSha256,sha(sample.code)); assert.equal(r.revision,revision);
  assert.deepEqual(r.attachments,['before','change','restored'].map(x=>({bytes:x.length,sha256:sha(x)})));
  assert.equal(r.storyModeConfirmed,null); assert.equal(r.visualConfirmed,null); assert.equal(r.cleanupConfirmed,null);
  assert.doesNotMatch(JSON.stringify(r),/private-/);
  const sim=await fixture(true).run();
  assert.equal(sim.runtime,'sim'); assert.equal(sim.passed,true); assert.notEqual(sim.id,r.id);
});

test('one: exercise the registered palette script with synthetic bindings and independent attachment loss', async () => {
  const panel = selectOne(paletteChecks.map(c=>({...c,name:'palette: '+c.name})),[],
    {...options,only:['palette: game:']});
  for (const condition of ['sound','missing-picture','legacy-alias-only','unchecked-framing','contradictory-framing','stale','minimized']) {
    const dropped = condition === 'missing-picture';
    const {data,run}=fixture(), events=[];
    let clock=0;
    data.globals={
      log() {}, me:{pos:()=>[0,0,0],heading:()=>0},
      spawn:{model:()=>({freeze(){},async delete(){ events.push('delete'); return {deleted:true}; }})},
      materials:{
        palette(_,opts) { if (!opts.apply) return {state:'planned'};
          events.push('apply'); return {state:'verified',ok:true,undo:'token',edits:[{changed:true,confirmed:true}],
            isolationConfirmed:true,visualConfirmed:null}; },
        undoPalette() { events.push('undo'); return {state:'verified',ok:true,restored:[1]}; }
      },
      shot({save,fresh}) {
        const phase = /-(before|applied|restored)\.jpg$/.exec(save)[1]; events.push(phase);
        if (!dropped || phase!=='applied') data.result.images.push({data:Buffer.from(phase).toString('base64')});
        return {saved:save,focusVerified:true,via:'helper',freshRequested:fresh,
          window:{minimized:condition==='minimized'},frame:{clockMs:++clock},
          ...(condition==='stale'?{freshNote:'last frame'}:{}),
          ...(condition==='legacy-alias-only'?{}:{ framingVerified:condition==='unchecked-framing'?null:true,
            framingEvidence:{source:'director-projection-and-raycast',synchronizedToCapture:false, aimVerified:true,
              rendering:true, onScreen:true, occlusionChecked:true, occluded:condition==='contradictory-framing'}, opticalFocusVerified:null })};
      },
    };
    const receipt=await run(panel);
    assert.deepEqual(events,['before','apply','applied','undo','restored','delete','delete']);
    assert.equal(receipt.passed,condition==='sound',condition);
    assert.equal(receipt.attachments.length,dropped?2:3);
    assert.equal(receipt.visualConfirmed,null); assert.equal(receipt.cleanupConfirmed,null);
  }
});

// The actual CLI in a clean local Git fixture, with no route to a game. The stub
// runs only our one synthetic check; no language registry or bridge is copied.
test('one: pinned CLI does not consult the cumulative verification file; dirty and moved trees fail closed', t => {
  const dir=fs.mkdtempSync(path.join(tmpdir(),'auteur-focused-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const env={...process.env,GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',
    GIT_CONFIG_NOSYSTEM:'1',GIT_ALLOW_PROTOCOL:'file',GIT_TERMINAL_PROMPT:'0'};
  for (const k of Object.keys(env)) if (/^(GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|CONFIG_COUNT)|NODE_TEST_CONTEXT|AUTEUR_)/i.test(k)) delete env[k];
  const execute=(bin,args)=>spawnSync(bin,args,{cwd:dir,env,encoding:'utf8',timeout:300000});
  const git=(...args)=>{
    const x=execute('git',args);
    assert.equal(x.status,0,x.stderr);
    return x.stdout.trim();
  };
  const put=(p,body)=>{
    fs.mkdirSync(path.join(dir,path.dirname(p)),{recursive:true});
    fs.writeFileSync(path.join(dir,p),body);
  };
  for (const p of ['check/verify.mjs','lib/verify-selection.mjs','lib/coverage.mjs','lib/core-checks.mjs','preflight.mjs'])
    put('tools/'+p,fs.readFileSync(new URL('../'+p,import.meta.url)));
  put('mcp/lang/modules.mjs',`export const MODULE_PROBLEMS=[];
    export const MODULES=[{name:"test",checks:[{name:"focus",in:["game"],changes:true,code:"return true;"}]}];`);
  put('mcp/lang/host.mjs',`import vm from 'node:vm'; import fs from 'node:fs';
    export class LanguageHost {
      async run(code) {
        const status={instance:'private-instance',simulator:false,build:123,protocol:4};
        const ready={source:'game',phase:'player-readable',state:'observed',liveWorldObserved:true,
          executed:false,issues:[],evidence:{status}};
        const value=await vm.runInNewContext('(async()=>{'+code+'})()',{game:{readiness:()=>ready,status:()=>status}});
        if(process.env.TOUCH_AFTER) fs.writeFileSync('post.txt','changed');
        return {ok:true,value,checks:[],logs:['private-diagnostic'],images:[]};
      }
    }`);
  put('mcp/data/verified-123.json','old history');
  git('init','-q'); git('add','.');
  git('-c','user.name=Local','-c','user.email=local@localhost','commit','-qm','fixture');
  const sha=git('rev-parse','HEAD');
  const run=argv=>execute(process.execPath,['tools/check/verify.mjs',...argv]);
  const args=[...single.with(3,sha),'--all'];
  const ok=run(args);
  assert.equal(ok.status,0,ok.stderr);
  const receipt=JSON.parse(ok.stdout);
  assert.equal(receipt.passed,true); assert.equal(receipt.revision,sha);
  assert.equal(receipt.check,'test: focus'); assert.doesNotMatch(ok.stdout,/private-/);
  assert.match(ok.stderr,/private-diagnostic/);
  assert.equal(fs.readFileSync(path.join(dir,'mcp/data/verified-123.json'),'utf8'),'old history');
  for (const bad of [args.with(3,revision),args.with(5,'test: absent'),args.with(5,'test: focus,'),args.slice(0,-1)]) {
    const failure=run(bad); assert.equal(failure.status,2,failure.stderr); assert.equal(failure.stdout,'');
  }
  env.TOUCH_AFTER='1';
  const dirty=run(args); assert.equal(dirty.status,2,dirty.stderr); assert.equal(dirty.stdout,'');
  delete env.TOUCH_AFTER;
  const startDirty=run(args); assert.equal(startDirty.status,2,startDirty.stderr); assert.equal(startDirty.stdout,'');
});
