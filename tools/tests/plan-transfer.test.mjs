// Reviewed transfer handoffs over a real local worker on an absent pipe.
// No game assets, native task, prefab build, camera or capture is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const name = 'auteur-plan-transferred-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const { planScene } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (brief, options = {}, api = API) => planScene(brief, options, api);
const sequence = [
  'Reuse the brass arch and pedestal layout in the next gallery, rotated 60 degrees around the entry anchor 🐚',
  'export the result',
  'check whether the props are on the destination marks using independent pose readbacks.',
  'Cut from the wide shot to frame the emblem on the left when the trolley passes and confirm it is actually visible during the pass.',
];
const mixed = sequence.slice(0,2).join('; ') + '; then ' + sequence.slice(2).join(' ');
const staticNeed = 'static-set-authoring', transfer = 'set-transfer', mark = 'set-mark-evidence';
const frame = 'framing-window', picture = 'appearance-window';
const rebase = 'setLayout.rebase', check = 'setLayout.check', exportSpec = 'setLayout.export';
const compose = ['composition.plan','composition.audit'], cuts = ['coverage.edit','coverage.audit'];
const relevant = [rebase,exportSpec,check,...compose,'capture.observe',...cuts];
const intent = 'Move the same props to another stage and turn the set by a quarter turn. Check against the destination marks.';
const graphic = 'Make the crest appear in the upper-right corner of the picture as the rower passes.';
const ordinary = 'Film an orbit around the tower then push in';
const activity = 'Film a parcel cart rolling behind a porcelain gull display while keeping the gull stationary on the left of the frame throughout.';
const policy = {readOnly:true, requireUndo:true};

function blocked(p) {
  assert.equal(p.state,'blocked');
  assert.equal(p.executed,false);
  for (const key of ['preflight','steps','recheck','finally']) assert.deepEqual(p[key], []);
}

test('rotated reuse, explicit destination marks and visual timing remain separate source spans', () => {
  const p = plan(mixed);
  blocked(p);
  assert.deepEqual(p.review.map(r=>mixed.slice(...r.span)),sequence);
  assert.deepEqual(p.review.map(r=>r.unmet),[[transfer],[staticNeed],[mark],[frame,picture]]);
  assert.deepEqual(p.review.map(r=>r.leads),[[rebase],[exportSpec],[check],[...compose,'capture.observe',...cuts]]);
  assert.deepEqual(Object.keys(p.contractLeads),relevant);
  assert.match(p.contractLeads[rebase],/world-fixed keep-outs.*not an observed set/);
  assert.match(p.contractLeads[check],/independently bound.*not live or visible/);
  assert.match(p.blockers.at(-1),/manual review/);
  assert.doesNotMatch(JSON.stringify(p),/brass arch|🐚|trolley|emblem|prefab\.build|stage\.motionTake/);
  const contextual = plan(intent);
  blocked(contextual);
  assert.deepEqual(contextual.review.map(r=>r.leads),[[rebase],[check]]);
  assert.deepEqual(contextual.review.map(r=>r.unmet),[[transfer],[mark]]);
  const noExport = plan('Reuse the static set on another stage, but do not export the result.');
  blocked(noExport);
  assert.deepEqual(Object.keys(noExport.contractLeads),[rebase]);
});

test('one frame at an event is not a continuous hold, and a layout is not a camera move', () => {
  const at = plan('At 2.5 seconds, frame the station badge left of center on screen.');
  blocked(at);
  assert.deepEqual(at.review[0].unmet,[frame]);
  assert.deepEqual(at.review[0].leads,compose);
  const p = plan(graphic);
  blocked(p);
  assert.deepEqual(p.review[0].unmet,[frame,picture]);
  assert.deepEqual(p.review[0].leads,[...compose,'capture.observe']);
  const held = plan(activity);
  blocked(held);
  assert.deepEqual(held.review[0].unmet,['simultaneous-action','screen-hold','pose-hold']);
  assert.ok(!plan('Rotate the camera around the floor layout.').review[0].unmet?.includes(transfer));
  assert.ok(!plan('Restage the actors in the same layout.').review[0].unmet?.includes(transfer));
  assert.ok(!plan('Check the actor’s destination mark.').review[0].unmet?.includes(mark));
  const saved = plan('Compare saved footage to see whether the puppet is actually visible when the book drops.');
  blocked(saved);
  assert.ok(saved.review[0].unmet.includes(picture));
  assert.doesNotMatch(JSON.stringify(saved.contractLeads),/capture\.observe/);
  const old = plan(ordinary);
  assert.equal(old.state,'draft');
  assert.deepEqual(old.steps.map(s=>s.use),['capture.start','cam.orbit','cam.push']);
});

test('transfer input references use the intended rebase, never an export, plain plan or stale check', () => {
  const p = plan(['setLayout.plan',rebase,exportSpec,check,...cuts,...compose],policy);
  assert.equal(p.state,'draft');
  assert.ok(p.steps.every(s=>s.effect === 'offline'));
  assert.deepEqual(p.preflight,[]);
  assert.deepEqual(p.finally,[]);
  assert.deepEqual(p.steps.map(s=>s.inputSteps ?? null),[null,null,[2],[2],null,[5],null,[7]]);
  assert.match(p.steps[2].need,/plan\.ok.*\.spec, not its marks/);
  assert.match(p.steps[3].need,/independently bound object IDs\/handles.*same-sample/);
  assert.match(p.steps[4].need,/step 2’s plan\.marks\[role\]\.box.*supplied geometry only/);
  const q = plan([rebase,'setLayout.plan',exportSpec,check],policy);
  assert.deepEqual(q.steps.map(s=>s.inputSteps ?? null),[null,null,null,null]);
  assert.equal(plan([exportSpec,check],policy).steps[1].inputSteps,undefined);

  const missing = new Set([rebase,check,'composition.plan']);
  const sparse = [...API.filter(x=>!missing.has(x.name)), ...[...missing].map(name=>({name,dynamic:true})), {name:'setLayout.REBASE'}];
  const r = plan(mixed,{},sparse);
  blocked(r);
  assert.deepEqual(r.blockers,plan(mixed).blockers);
  assert.deepEqual(r.review.map(x=>x.unmet),plan(mixed).review.map(x=>x.unmet));
  assert.deepEqual(Object.keys(r.contractLeads),[exportSpec,'capture.observe',...cuts]);
});

test('real MCP: exact leads, old drafts, and rebased versus independently displaced prop', {timeout:300000}, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  async function run(code) {
    const response = await call('run', {code});
    const msg = response.content.find(c=>c.type === 'text').text;
    assert.ok(!response.isError,msg);
    assert.equal(response._meta.requests,0);
    assert.match(msg,/0 request\(s\) to the game carrying 0 native call\(s\)/);
    assert.doesNotMatch(msg,/\(cut:|nested too deep|brass arch|🐚|trolley|emblem/);
    return JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
  }
  try {
    const results = await run([
      'const results = [];',
      'for (const brief of ' + JSON.stringify([mixed,activity,ordinary]) + ') {',
      ' const p = await game.plan(brief);',
      ' const r = p.state === "blocked" ? await game.readiness(brief) : null;',
      ' const names = Object.keys(p.contractLeads ?? {});',
      ' const c = names.length ? await game.contracts(names) : null;',
      ' results.push([p.state,p.executed,p.steps.map(s=>s.use),p.review.map(x=>x.unmet ?? []),',
      '  r?.phase,r?.probes,c?.available.map(x=>x.name),c?.unresolved]);',
      '}',
      'return results;',
    ].join('\n'));
    assert.deepEqual(results,[
      ['blocked',false,[],[[transfer],[staticNeed],[mark],[frame,picture]],'not-probed',[],relevant,[]],
      ['blocked',false,[],[['simultaneous-action','screen-hold','pose-hold']],'not-probed',[],[...compose,'capture.observe','continuity.analyse'],[]],
      ['draft',false,['capture.start','cam.orbit','cam.push'],[[],[]],null,null,null,null],
    ]);

    // A compact supplied readback for an explicitly rebased set. The export
    // remains ready, but a real placed set can't be inferred from that export.
    const proof = await run(
      'const box={min:[-.25,-.25,0],max:[.25,.25,1]};' +
      'const source={anchors:{deck:{pos:[0,0,1]}},assets:{plinth:{model:"stand_model",source:"model",box}},props:{base:{asset:"plinth",anchor:"deck",offset:[2,0,0]}}};' +
      'const r=setLayout.rebase(source,{anchor:"deck",at:[10,20,1],yawDeg:90});' +
      'const x=setLayout.export(r.spec,{anchor:"deck"});' +
      'const ev={bindings:{session:"fixture",roles:{base:{handle:"0xC:0x9",id:"obj:8"}}},observation:{session:"fixture",sample:"start",rows:[{' +
      'handle:"0xC:0x9",id:"obj:8",kind:"object",model:"stand_model",exists:true,pos:[10.25,22,1],rotDeg:[0,0,90],baseBox:{model:"stand_model",...box},' +
      'scaleEvidence:{method:"collision-top",sample:"start",hit:"0xC:0x9",point:[10.25,22,2]}}]}};' +
      'const c=setLayout.check(r.spec,ev);' +
      'return [r.plan.state,r.plan.marks.base.pos,x.state,c.state,c.source,c.roles.base.mark,c.visualConfirmed,c.worldClearance];'
    );
    assert.deepEqual(proof,['planned',[10,22,1],'ready','contradicted','supplied','mismatch',null,null]);
  } finally { close(); }
});
