// Talk to the real MCP worker, on a private absent pipe. All scene geometry
// below is supplied; none of these checks launches a take or simulates one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const name = 'auteur-plan-parallel-' + randomUUID();
process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
process.env.AUTEUR_BENCH = '1';
const { API } = await import('../../mcp/lang/api.mjs');
const { planScene } = await import('../../mcp/lang/modules/plan.mjs');
const plan = (brief, options = {}, api = API) => planScene(brief, options, api);
const original = 'Film two performers while keeping a third performer fixed in the frame';
const sculpture = 'Slide the camera away from a stationary glass sculpture 🪞 while keeping its projected size unchanged in the frame';
const dancer = 'Orbit the dancer while keeping her projected height and screen position steady through the whole take';
const choir = 'Have the puppeteers bow in unison on two cues then push in';
const violin = 'Have one violinist pivot and another strike a note at the same time and keep the conductor’s heading fixed on her mark throughout.';
const sequential = 'Film an orbit around the tower then push in';
const reportOnly = 'Review saved footage to see if the dancer is visible through the whole take';
const overlap = 'simultaneous-action', screen = 'screen-hold', pose = 'pose-hold', camera = 'camera-hold';
const coordinated = ['composition.plan','composition.audit'];
const visualLead = 'capture.observe', poseLead = 'continuity.analyse', dollyLead = 'dolly.plan';

function blocked(p) {
  assert.equal(p.state,'blocked');
  assert.equal(p.executed,false);
  for (const key of ['preflight','steps','recheck','finally']) assert.deepEqual(p[key], []);
}

function check(p, codes, leads, clause = 0) {
  blocked(p);
  assert.deepEqual(p.review[clause].unmet, codes);
  assert.deepEqual(p.review[clause].leads, leads);
}

test('overlap, screen hold, actor hold and camera hold are separate obligations', () => {
  const p = plan(original);
  check(p, [overlap,screen], [...coordinated,visualLead]);
  assert.match(p.blockers.join(' '), /shared clock.*screen-space hold/);
  assert.match(p.contractLeads[visualLead], /camera readbacks.*cannot establish continuous/);
  assert.deepEqual(p.review[0].span, [0,original.length]);

  check(plan(violin), [overlap,pose], [...coordinated,poseLead]);
  check(plan('Record a juggling act while holding the camera still'), [overlap,camera], [...coordinated,visualLead]);
  check(plan('Film a lantern; hold it in the same part of frame for the whole shot.'), [screen], [visualLead], 1);
  check(plan('Film acrobatics while someone stays on the marked footprint by the rail.'), [overlap,pose], [...coordinated,poseLead,'blocking.plan']);
  check(plan(choir), [overlap], ['anim.rehearse']);
  check(plan('Zoom in on the lead throughout the take and keep its screen size fixed and the other actor on the marked footprint.'), [screen,pose], [visualLead,poseLead,'blocking.plan']);
});

test('stationary-box lens solver is a partial lead, never a tracker for a moving subject', () => {
  const p = plan(sculpture);
  check(p, [overlap,screen], [...coordinated,dollyLead,visualLead]);
  assert.match(p.contractLeads[dollyLead], /stationary.*height band.*not a fixed pixel position/);
  assert.doesNotMatch(JSON.stringify(p), /sculpture|🪞/);
  check(plan(dancer), [overlap,screen], [...coordinated,visualLead]);
  const absent = new Set([...coordinated,dollyLead,visualLead]);
  const sparse = [...API.filter(x => !absent.has(x.name)), ...[...absent].map(name => ({name,dynamic:true}))];
  const q = plan(sculpture, {}, sparse);
  check(q, [overlap,screen], undefined);
  assert.deepEqual(q.blockers, p.blockers);
  assert.equal(q.contractLeads, undefined);
  const d = plan([dollyLead], {readOnly:true, requireUndo:true});
  assert.equal(d.state,'draft');
  assert.equal(d.steps[0].effect,'offline');
  assert.deepEqual(d.preflight, []);
  assert.equal(d.review, undefined);
});

test('simple serial camera work, independently driven observations and earlier refusals still behave', () => {
  for (const [brief, uses] of [
    [sequential,['capture.start','cam.orbit','cam.push']],
    ['Watch my trip via two waypoints without driving',['journey.watch']],
    ['Orbit the gazebo while observing the trees.',['cam.orbit']],
    ['Check the brightness of clouds while I drive',['capture.observe']],
  ]) {
    const p = plan(brief);
    assert.equal(p.state, 'draft');
    assert.deepEqual(p.steps.map(s => s.use), uses);
    assert.ok(p.review.every(r => !r.unmet));
  }
  check(plan(reportOnly),['continuous-visibility'],undefined);
  check(plan('Inspect earlier saved footage and measure whether the head stayed fixed in the frame throughout.'),
    [screen],undefined);
  const long = Array(8).fill('Orbit a stationary statue while holding projected height fixed.').join(' ');
  const p = plan(long);
  blocked(p);
  assert.equal(p.review.length,8);
  for (const row of p.review) {
    assert.deepEqual(row.unmet,[overlap,screen]);
    assert.deepEqual(row.leads,[...coordinated,dollyLead,visualLead]);
  }
  assert.ok(JSON.stringify(p,null,1).length < 14000);
});

test('real MCP: compound hold hints and original scope alongside measurable offline lens and pose samples', {timeout:300000}, async () => {
  const { call, close } = await import('../mcp-call.mjs');
  async function run(code) {
    const response = await call('run', {code});
    const msg = response.content.find(c=>c.type === 'text').text;
    assert.ok(!response.isError,msg);
    assert.equal(response._meta.requests,0);
    assert.doesNotMatch(msg, /\(cut:|nested too deep|sculpture|violinist|🪞/);
    return JSON.parse(msg.slice(msg.indexOf('=> ')+3,msg.lastIndexOf('\n(')));
  }
  try {
    const cases = [original,sculpture,violin,sequential,reportOnly];
    const out = await run([
      'const results = [];',
      'for (const brief of ' + JSON.stringify(cases) + ') {',
      '  const p = await game.plan(brief);',
      '  const calls = Object.keys(p.contractLeads ?? {});',
      '  const c = calls.length ? await game.contracts(calls) : null;',
      '  const r = p.state === "blocked" ? await game.readiness(brief) : null;',
      '  results.push([p.state, p.review.map(x=>x.unmet ?? []), p.steps.map(x=>x.use),',
      '    c?.available.map(x=>x.name), c?.unresolved, r?.phase, r?.probes]);',
      '}',
      'return results;',
    ].join('\n'));
    assert.deepEqual(out, [
      ['blocked',[[overlap,screen]],[],[...coordinated,visualLead],[],'not-probed',[]],
      ['blocked',[[overlap,screen]],[],[...coordinated,dollyLead,visualLead],[],'not-probed',[]],
      ['blocked',[[overlap,pose]],[],[...coordinated,poseLead],[],'not-probed',[]],
      ['draft',[[],[]],['capture.start','cam.orbit','cam.push'],null,null,null,null],
      ['blocked',[['continuous-visibility']],[],null,null,'not-probed',[]],
    ]);

    // One static box has a feasible lens band under this authored track. A
    // separate held subject visibly hasn't been observed: the provided poses
    // even refute the proposed 0.1 m drift bound, despite matching endpoints.
    const replays = await run(
      'const pose = (t,x) => ({startMs:t,endMs:t+1,poses:{lead:{pos:[x,0,0],rotDeg:[0,0,0]}}});' +
      'const a = continuity.analyse([pose(100,0),pose(200,.2),pose(300,0)],{always:[{role:"lead",metric:"travelM",max:.1}],maxGapMs:150});' +
      'const b = dolly.plan({boxes:{subject:{min:[-.25,-.25,0],max:[.25,.25,2],frame:{pos:[0,0,0],rot:[0,0,0]}}},' +
      'keys:[{at:0,pos:[0,-6,1],target:[0,0,1]},{at:2,pos:[0,-5,1],target:[0,0,1]}],minHeight:.35,maxHeight:.65});' +
      'return [a.state,a.source,a.semanticVerdict,b.state,b.executed,b.semanticVerdict];'
    );
    assert.deepEqual(replays, ['contradicted','provided',null,'planned',false,null]);
  } finally { close(); }
});
