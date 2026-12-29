import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {API} from '../../mcp/lang/api.mjs';
import {suppliedReview, suppliedSourceKinds} from '../../mcp/lang/supplied-review.mjs';

const u=(goal,sources)=>suppliedReview({goal,sources},API);
const first=(goal,sources)=>u(goal,sources).stages[0];
test('source catalog and exact offline help list only registered reviewed calls; no files or effects',()=>{
  const q=u();
  assert.equal(q.state,'source-catalog');
  assert.ok(q.lanes.length>=9);
  assert.ok(q.lanes.some(p=>p.method==='editionGuard.plan'));
  assert.ok(q.lanes.some(p=>p.method==='cadenceReview.plan'));
  assert.deepEqual(Object.keys(q.sourceKinds),suppliedSourceKinds);
  assert.ok(q.lanes.every(p=>!p.method||API.some(e=>e.name===p.method)));
  assert.deepEqual([q.filesRead,q.gameContacted,q.executed,q.approval],[false,false,false,null]);
  const m=u('TAKEWITNESS.plan');
  assert.equal(m.state,'exact-supplied-method');assert.match(m.example,/takeWitness\.plan/);
  assert.equal(u('native.call').state,'outside-reviewed-supplied-guide');
  assert.equal(u('capture.start').state,'outside-reviewed-supplied-guide');
  assert.throws(()=>u('hi',['../../private.mov']),/listed supplied evidence kinds/);
  assert.throws(()=>u('hi',['original-video','original-video']),/distinct/);
  assert.throws(()=>u('x'.repeat(1001)),/1000/);
});
test('withheld plain prose gives source-specific blocker, not live capture or an optimistic pass',()=>{
  const q=first('Can we prove that the hoist travels past the stripe in the old clip, with a second quiet patch for comparison?',['original-video']);
  assert.equal(q.state,'needs-declared-inputs');assert.equal(q.route.method,'takeWitness.plan');
  assert.deepEqual(q.route.missing,['fixed-reference-regions']);
  const fromDeclaration=first('Whether the carriage slides past the stanchion', ['original-video']);
  assert.equal(fromDeclaration.route.method,'takeWitness.plan');
  assert.equal(q.route.sourceIntake.length,1);assert.match(q.route.sourceIntake[0].what,/stationary textured controls/);
  const a=first('How does the lens performance change in this art direction reference?', ['original-video']);
  assert.equal(a.state,'need-a-supplied-evidence-goal');assert.equal(a.route,undefined);
  assert.doesNotMatch(JSON.stringify(q),/capture\.start|native\.call|verified=true/);
});
test('two plausible creative outputs remain separate, not whichever tool scored first',()=>{
  const a=first('Compare the motion in the two clips and find where the same turn direction matches at the cut.', ['original-video','marker-plates','fixed-reference-regions','planar-control-map']);
  assert.equal(a.state,'choose-one-reviewed-result');assert.equal(a.route,undefined);
  assert.deepEqual(a.options.map(x=>x.method),['takeWitness.plan','plateMatch.plan']);
  const b=first('Find a match at the cut between two fixed rehearsal views, with the moving markers.', ['marker-plates','planar-control-map']);
  assert.equal(b.state,'contract-offered');assert.equal(b.route.method,'plateMatch.plan');
  const c=first('Package an editable native cut with the motion proof, original footage and WAV that were already approved.', ['approved-take-witness','native-stereo-wav','fixed-reference-regions','original-video']);
  assert.equal(c.state,'contract-offered');assert.equal(c.route.method,'witnessedCut.plan');
});
test('explicit live commands stay outside supplied scope; negation and historical provenance are not authorization',()=>{
  const p=u('Verify the recorded clip visibly shifts and settles; then record a new movie in Story Mode.', ['original-video','fixed-reference-regions']);
  assert.deepEqual(p.stages.map(x=>x.state),['contract-offered','outside-supplied-scope']);
  assert.equal(p.stages[1].route,undefined);
  assert.equal(first('Restart the game and move its actual camera.',[]).state,'outside-supplied-scope');
  assert.equal(first('Open my offline save to verify the box.',[]).state,'outside-supplied-scope');
  assert.equal(first("Check movement in the video recorded last night in Story Mode, don't record a new video.", ['original-video','fixed-reference-regions']).state,'contract-offered');
  assert.equal(first('Check shifts in the original footage, but record a new clip now.', ['original-video']).state,'outside-supplied-scope');
});
test('source-only request looks at exact producer/recipient lanes without forwarding claims',()=>{
  const a=u('Check where subtitles cover the indicator; then verify the review archive before giving it to the editor.', ['sdr-stills','caption-layout','glyph-masks','review-archive']);
  assert.deepEqual(a.stages.map(x=>[x.state,x.route.id]),[['contract-offered','proof-captions'],['needs-declared-inputs','reopen-review-archive']]);
  assert.deepEqual(a.stages[1].route.missing,['archive-acceptance']);
  assert.equal(a.gameContacted,false);assert.equal(a.approval,null);assert.match(a.limit,/independent/);
  const b=u('Rehearse a proxy view of the authored set, and repair the blocked prop if possible.', ['authored-scene','offered-camera-views']);
  assert.equal(b.stages[0].route.method,'firstTake.rehearse');assert.match(b.stages[0].route.localCommandTemplate,/--expect ATTEMPT_SHA256/);
  const c=first('Check the grade against the held-out swatches after fitting.', ['sdr-stills','grade-correspondences']);
  assert.equal(c.route.method,'gradeDailies.plan');
});
test('real MCP supplied mode is discoverable, returns JSON, leaves packets disconnected, and can continue into an inert exact plan',{timeout:300000},async t=>{
  const nonce='offline-supplied-review-'+randomUUID();
  process.env.AUTEUR_PIPE=process.platform==='win32'?'\\\\.\\pipe\\'+nonce:join(tmpdir(),nonce);
  process.env.AUTEUR_DATA=join(tmpdir(),nonce+'-missing');process.env.AUTEUR_BENCH='1';
  const {call,close,rpc}=await import('../mcp-call.mjs');
  t.after(()=>close());
  const tools=await rpc('tools/list',{}),h=tools.result.tools.find(t=>t.name==='help');
  assert.deepEqual(h.inputSchema.properties.scope.enum,['supplied']);
  const demand=async args=>{
    const v=await call('help',{scope:'supplied',...args});
    assert.equal(v._meta.requests,0);assert.ok(!v.isError,v.content[0].text);
    return JSON.parse(v.content[0].text);
  };
  const b=await demand({goal:'The words keep vanishing against the scoreboard; do a legibility proof on the caption.'});
  assert.equal(b.stages[0].state,'need-a-supplied-evidence-goal');
  assert.equal(b.stages[1].route.method,'captionDesk.plan');assert.equal(b.stages[1].route.missing.length,3);
  const f=await demand({goal:'Check the authored proxy rehearsal where this prop is hidden, using only the two allowed camera views.',
    sources:['authored-scene','offered-camera-views']});
  assert.equal(f.stages[0].state,'contract-offered');assert.equal(f.stages[0].route.method,'firstTake.rehearse');
  const c=await demand({goal:'firstTake.schema'});assert.match(c.signature,/firstTake\.schema/);
  const e=await call('run',{code:'const c=firstTake.schema();return {has:!!c,format:c.format};'});
  assert.equal(e._meta.requests,0);assert.ok(!e.isError,e.content[0].text);assert.match(e.content[0].text,/0 native call\(s\)/);
  const nope=await demand({goal:'Verify our original video shows the prop move; then start the game and record a new clip.'});
  assert.equal(nope.stages[1].state,'outside-supplied-scope');assert.equal(nope.gameContacted,false);
  const odd=await call('help',{scope:'remote',goal:'read now'});assert.equal(odd.isError,true);assert.equal(odd._meta.requests,0);
});
