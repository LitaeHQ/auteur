// Real module, clocks and game readbacks supplied by the fixture. The last test uses
// the unmodified MCP stdio server with no native data or game connection.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { install } from '../../mcp/lang/modules/continuity.mjs';

const pose = (x, y=0, angle=0) => ({ pos:[x,y,0], rotDeg:[0,0,angle] });
const row = (startMs, lead, partner, endMs=startMs) => ({ startMs, endMs, poses:{ lead, ...(partner && { partner }) } });
const series = xs => xs.map((x,i) => row(100*i, pose(x)));
const { analyse } = install({ GtaError:Error }).globals.continuity;
const travel = { role:'lead', metric:'travelM', min:2 };
const back = { role:'lead', metric:'travelM', max:0.1 };
const drift = { role:'partner', metric:'driftM', relativeTo:'lead', max:0.01 };
const twist = { role:'partner', metric:'twistDeg', relativeTo:'lead', max:0.1 };
const near = { role:'partner', metric:'distanceM', relativeTo:'lead', max:1.1 };
const hold = { all:[travel], holdMs:200 };

test('constant distance can conceal a wrong side or turn; track both in a moving parent frame', () => {
  const rows = [row(100,pose(0),pose(1)), row(200,pose(5,1,90),pose(5,2,90)), row(300,pose(4,4,180),pose(3,4,180))];
  const query = { always:[drift, twist, near], sequence:[travel] };
  assert.equal(analyse(rows,query).state,'observed');
  rows[1].poses.partner = pose(5,0,0);
  const check = analyse(rows,query);
  assert.equal(check.state,'contradicted');
  assert.equal(check.always[0].at,1);
  assert.equal(check.always[0].value,2);
  assert.ok(Math.abs(check.always[1].value - 90) < 1e-8);
  assert.equal(check.always[2].state,'observed');
  assert.equal(check.semanticVerdict,null);
  assert.equal(check.source,'provided');
});

test('turnDeg measures shortest 3D turn across wrap, not Euler component subtraction', () => {
  const q = { always:[{ role:'lead', metric:'turnDeg', max:2.1 }] };
  const rows = [row(0,pose(0,0,359)),row(100,pose(0,0,1))];
  assert.ok(Math.abs(analyse(rows,q).always[0].range[1]-2) < 1e-8);
  rows[1].poses.lead.rotDeg = [90,0,359];
  assert.ok(Math.abs(analyse(rows,q).always[0].value - 90) < 1e-8);
});

test('returning to the start is not staying still; ordered beats, dwell, longest run and independent witnesses', () => {
  const query = { sequence:[hold, back] };
  const r = analyse(series([0,2,3,2,0]), query);
  assert.equal(r.state, 'observed');
  assert.deepEqual(r.sequence.map(b => [b.witness.from,b.witness.to]), [[1,3],[4,4]]);
  const miss = analyse(series([0,2,0,2,2]), query);
  assert.equal(miss.state,'not_observed');
  assert.deepEqual(miss.sequence[0].longest,{ from:3,to:4,spanMs:{ min:100,max:100 } });
  assert.equal(miss.sequence[1].state,'blocked');
  assert.equal(analyse(series([0,3]), { sequence:[travel,travel] }).state,'not_observed');
  assert.equal(analyse(series([0,0]), query).state,'not_observed');
});

test('simultaneous beats cannot mix different frames or infer unsampled crossings', () => {
  const zone = { role:'lead', metric:'distanceM', relativeTo:[3,0,0], max:0.1 };
  const together = { sequence:[{ all:[zone, near] }] };
  const rows = [row(0,pose(0),pose(0)), row(100,pose(3),pose(5))];
  assert.equal(analyse(rows,together).state,'not_observed');
  rows.push(row(200,pose(3),pose(3.2)));
  assert.equal(analyse(rows,together).sequence[0].witness.from, 2);
  assert.equal(analyse(series([0,6]),{ sequence:[zone] }).state,'not_observed');
});

test('gaps split holds, preserve direct counterexamples and invalidate a clean overall pass', () => {
  const rows = series([0,2,3,4]);
  rows[3].startMs = rows[3].endMs = 1000;
  const r = analyse(rows,{ sequence:[hold,back] });
  assert.deepEqual(r.gaps,[3]);
  assert.equal(r.state,'inconclusive');
  assert.equal(r.sequence[0].longest.spanMs.max,100);
  assert.equal(analyse(rows,{ sequence:[travel] }).state,'inconclusive');
  assert.equal(analyse(rows,{ always:[back] }).state,'contradicted');
});

test('transport latency is not credited as dwell, and uncertainty can propagate across beats', () => {
  const rows = [row(0,pose(0)), row(90,pose(2),null,140), row(280,pose(2),null,320)];
  const query = { sequence:[hold] };
  const uncertain = analyse(rows,query);
  assert.equal(uncertain.state,'inconclusive');
  assert.deepEqual(uncertain.sequence[0].longest.spanMs,{ min:140,max:230 });
  rows.push(row(400,pose(3)));
  assert.equal(analyse(rows,query).state,'observed');
  assert.equal(analyse(rows,{ sequence:[hold,travel] }).state,'inconclusive');
  assert.equal(analyse(rows,{ sequence:[hold,back] }).state,'not_observed');
});

test('bad query fields, role names, mismatched poses and stale timestamps cannot pass', () => {
  for (const q of [{}, { sequence:[,] }, { always:[{ ...drift, relativeTo:'partner' }] },
    { sequence:[{ ...travel, min:null }] }, { always:[{ ...travel, max:Infinity }] }, { always:[{ ...travel, typo:1 }] },
    { sequence:[{ all:[travel], holdMs:-1 }] }, { sequence:[{ all:[] }] }, { sequence:[{ ...travel, metric:'driftM' }] },
    { always:[{ ...travel, role:'nobody' }] }, { always:[{ ...travel, relativeTo:'lead' }] }])
    assert.throws(() => analyse(series([0,1]),q), /continuity:/);
  const good = row(0,pose(0));
  for (const end of [good, row(1,pose(NaN)), row(1,pose(1),pose(2)), row(1,{pos:[1,2,3], rotDeg:[1,2,,]}),
    row(10,pose(0),null,5), { startMs:100,endMs:110,poses:{ constructor:pose(1) } }])
    assert.throws(() => analyse([good,end],{ sequence:[travel] }), /continuity:/);
  assert.throws(() => analyse(new Array(121), { always:[back] }),/frame count/);
});

class Entity { constructor(handle) { this.handle = handle; } }
const roles = { lead:new Entity('player'), partner:new Entity('0x2:0xB') };
const read = { samples:3, everyMs:100 };
function fixture(change, simulator=false) {
  const h = { instance:'A', pid:40, game_build:9, simulator };
  const ctx = { GtaError:Error, Entity, E:{ bridge:{hello:{...h}} }, s:{h,controller:{}},
    handleOf:async e => e.handle === 'player' ? '0x1:0xA' : e.handle };
  const io = { n:0, t:0, batch:null, ctx };
  ctx.sleep = async ms => { io.t += ms; };
  ctx.calls = async batch => {
    io.batch = batch;
    const i = io.n++;
    io.t += 10;
    const angle = i * (simulator ? 90 : Math.PI/2);
    const raw = [true,123,[i,0,0],[0,0,angle], true,'0x1F',[i+[1,0,-1][i],[0,1,0][i],0],[0,0,angle],new Entity('0x1:0xA')];
    if (i===1 && change) change(raw,io);
    return raw;
  };
  return { io, ...install(ctx, () => io.t).globals.continuity };
}
test('watch reads one batch per sample; re-querying copies makes no calls or live claims', async () => {
  for (const sim of [false,true]) {
    const { io, watch, frames, analyse } = fixture(null,sim);
    const t = await watch(roles,read);
    assert.equal(t.state,'sampled');
    assert.equal(t.source,sim?'simulator':'game');
    assert.deepEqual(t.spanMs,{ min:210,max:230 });
    assert.deepEqual(io.batch.map(c => c.name),[...Array(2).fill(['DOES_ENTITY_EXIST','GET_ENTITY_MODEL','GET_ENTITY_COORDS','GET_ENTITY_ROTATION']).flat(),'PLAYER_PED_ID']);
    assert.equal(io.batch[0].args[0].handle,'0x1:0xA');
    const copy = frames(t);
    assert.deepEqual(copy[1].poses.lead.rotDeg,[0,0,90]);
    assert.deepEqual(frames(t,{ start:1,limit:1 }),[copy[1]]);
    const query = { always:[drift,twist] };
    copy[1].poses.partner.pos[2] = 100;
    t.state='forged';
    t.roles.pop();
    const r = analyse(t,query);
    assert.equal(r.state,'observed');
    assert.equal(r.roles.length,2);
    assert.equal(analyse(copy,query).source,'provided');
    assert.equal(analyse(copy,query).state,'contradicted');
    assert.throws(() => analyse({ ...t },query),/original/);
    io.ctx.s.controller = {};
    assert.throws(() => frames(t),/original/);
    assert.equal(io.n,3);
  }
});
test('correlate image clock stamps with requests without inventing exact poses', async () => {
  const { at, watch } = fixture();
  const t = await watch(roles,read);
  assert.equal(at(t,9).state,'overlap');
  assert.deepEqual(at(t,10).indices,[0]);
  assert.equal(at(t,45).state,'bracketed');
  assert.deepEqual(at(t,45).indices,[0,1]);
  assert.equal(at(t,231).state,'outside');
  assert.throws(() => at(t,null), /clockMs/);
  const slow = fixture((_,io) => { io.t += 500; });
  const sparse = await slow.watch(roles,read);
  assert.equal(sparse.state,'partial');
  assert.equal(slow.at(sparse,80).state,'gap');
  assert.equal(slow.at(sparse,180).state,'gap');
  assert.throws(() => slow.analyse(sparse,{ sequence:[travel], maxGapMs:1000 }), /maxGapMs/);
});
test('a failed batch ends the take, drops the entire frame and does not launder a prefix as a successful run', async () => {
  for (const [change,why] of [
    [v => { v[4]=false; },'missing'], [v => { v[1]=0; },'invalid_readback'], [v => { v[5]='0x1E'; },'model_changed'],
    [v => { v[8]=new Entity('0x3:0xC'); },'player_changed'], [v => { v[6]=[0,null,0]; },'invalid_readback'],
    [(_,io) => { io.ctx.E.bridge.hello.instance='B'; },'session_changed'],
    [() => { throw Error('lost'); },'read_error'], [(_,io) => { io.t=0; },'clock_error'],
  ]) {
    const { io, watch, analyse, frames } = fixture(change);
    const t = await watch(roles,read);
    assert.equal(t.state,'partial');
    assert.ok(t.reason.includes(why), t.reason);
    assert.equal(io.n,2);
    assert.equal(frames(t).length,1);
    assert.equal(analyse(t,{ always:[back] }).state,'inconclusive');
  }
});
test('malformed reads and aliases fail before sampling; offline produces no evidence', async () => {
  const { io, watch, analyse } = fixture();
  for (const opts of [{ samples:1 },{ everyMs:0 },{ maxGapMs:10 },{ every:50 }])
    await assert.rejects(watch(roles,opts),/continuity:/);
  await assert.rejects(watch({ lead:roles.lead, alias:new Entity('0x01:0x0a') }),/distinct/);
  const alias = await watch({ car:new Entity('vehicle') });
  assert.equal(alias.reason,'use_fixed_handles');
  io.ctx.s.offline = true;
  const t = await watch(roles);
  assert.equal(t.source,'unavailable');
  assert.equal(analyse(t,{ always:[back] }).state,'inconclusive');
  assert.equal(io.n,0);
});
test('real MCP run: re-evaluate a provided take without game requests', {timeout:300000}, async () => {
  const name = 'auteur-continuity-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
  process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
  process.env.AUTEUR_BENCH = '1';
  const { call, close } = await import('../mcp-call.mjs');
  try {
    const code = 'const r = continuity.analyse(' + JSON.stringify(series([0,2,3,2,0])) + ',' + JSON.stringify({sequence:[hold,back]}) +
      '); return [r.state, r.source, r.sequence[0].witness.spanMs.min, r.semanticVerdict]';
    const result = await call('run', { code });
    const output = result.content.find(c => c.type === 'text').text;
    assert.equal(!!result.isError,false,output);
    assert.equal(result._meta.requests,0);
    assert.deepEqual(JSON.parse(output.slice(output.indexOf('=> ')+3,output.lastIndexOf('\n('))), ['observed','provided',200,null]);
  } finally { close(); }
});
