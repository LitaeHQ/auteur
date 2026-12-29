// Purpose-built positive check for the compiled simulator only. No live target.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { candidate, checkSdk } from '../preflight.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const profile = 'stage-motion-v1';
export const fixtureModel = '0x53494D50524F5031';
const version = 'auteur-stage-motion-sim/1';
const usage = `node tools/bench/stage-motion-sim.mjs --windows --profile ${profile} --expect FULL_SHA [--sdk-from LOCAL_VICEHOOK_REPO]
Runs the real addon's timeline through MCP, on a fresh isolated Windows simulator.
The named profile provides synthetic test geometry, not a game asset or visual evidence.
Does not connect to, launch, install into or send commands to GTA VI.`;

export function options(args, platform = process.platform) {
  const {values:opt} = parseArgs({args,options:{
    windows:{type:'boolean'}, profile:{type:'string'}, expect:{type:'string'},
    'sdk-from':{type:'string'}, help:{type:'boolean'}, version:{type:'boolean'},
  }});
  if (opt.help || opt.version) return opt;
  if (!opt.windows || opt.profile !== profile || !/^[\da-f]{40}$/.test(opt.expect) || opt['sdk-from'] === '')
    throw Error('Explicit Windows mode, exact profile and full candidate SHA are required.\n' + usage);
  if (platform !== 'win32') throw Error('The compiled simulator requires Windows.');
  return opt;
}

export function verifyTake(take, origin, headingDeg) {
  const need = (condition, label) => { if (!condition) throw Error('stage take: ' + label); };
  const clean = take?.cleanup;
  need(headingDeg === 0 || headingDeg === 90, 'unknown fixture heading');
  need(take?.source === 'simulator' && take.state === 'observed' && take.ok === true &&
    take.visualConfirmed === null, take?.reason || 'not observed in isolated simulation');
  need(/^timeline-[1-9]\d*$/.test(take.timeline), 'no scoped timeline ID');
  need(clean?.ok === true && clean.status === 'checked' && clean.cameraIdle === true &&
    clean.timelineStopped === true && clean.baselineRestored === true && clean.uncertain?.length === 0 &&
    clean.removed?.length === 2 && new Set(clean.removed).size === 2 &&
    clean.removed.every(id=>/^obj:[1-9]\d*$/.test(id)), 'scoped restoration/removal not verified');
  const wrap = d => ((d % 360) + 360) % 360;
  const signedTurn = d => wrap(d+180)-180;
  const round = n => Number(n.toFixed(3)) || 0;
  const close = (p,q,tol) => Array.isArray(p) && p.length === q.length &&
    p.every((v,i)=>Number.isFinite(v) && Math.abs(v-q[i]) < tol);
  const mark = (p,pos,yaw,tolM, tolDeg) => close(p?.pos,pos,tolM) && Array.isArray(p.rotDeg) &&
    p.rotDeg.length === 3 && p.rotDeg.every(Number.isFinite) &&
    p.rotDeg.slice(0,2).every(d=>Math.abs(signedTurn(d))<tolDeg) &&
    Math.abs(signedTurn(p.rotDeg[2]-yaw))<tolDeg;
  const twin = headingDeg === 0 ? [origin[0],origin[1]+3,origin[2]] : [origin[0]-3,origin[1],origin[2]];
  const slide = headingDeg === 0 ? [origin[0]+2,origin[1],origin[2]] : [origin[0],origin[1]+2,origin[2]];
  const lift = [slide[0],slide[1],slide[2]+1.25];
  const baseline = take.baseline?.poses;
  need(take.baseline?.ok === true && mark(baseline?.panel,origin,headingDeg,.15,3) &&
    mark(baseline?.twin,twin,headingDeg,.15,3), 'wrong starting poses');
  need(Array.isArray(take.beats) && take.beats.length === 2, 'missing timed hold samples');
  const points = [slide,lift], yaws = [headingDeg+45,headingDeg-45];
  const holds = take.beats.map((b,i)=>{
    const start = i*2.35 + .85, end = (i+1)*2.35;
    need(b.beat === i+1 && b.ok === true && b.firstS >= start+.088 && b.lastS > b.firstS &&
      b.lastS <= end-.028, 'hold sample not bracketed by advancing playhead');
    need(mark(b.poses?.panel,points[i],yaws[i],.15,3), 'wrong slide, lift or turn');
    need(mark(b.poses?.twin,twin,headingDeg,.15,3), 'stationary twin moved');
    return [b.firstS,b.lastS];
  });
  need(mark(clean.restoration?.panel,origin,headingDeg,.08,2) &&
    mark(clean.restoration?.twin,twin,headingDeg,.08,2), 'starting poses were not independently observed after stop');
  // Compare identical choreography across two world orientations. Use the same
  // independently sampled poses the gate consumed, not the timeline's written keys.
  const local = (pos,yaw) => {
    const [x,y,z] = pos.map((v,i)=>v-origin[i]);
    return [...(headingDeg === 0 ? [x,y,z] : [y,-x,z]), signedTurn(yaw-headingDeg)].map(round);
  };
  const pair = (row,pos,yaw) => ({ target:local(pos,yaw), observed:local(row.pos,row.rotDeg[2]) });
  const sample = (phase,rows,wantedPos,wantedYaw) => ({
    phase, panel:pair(rows.panel,wantedPos,wantedYaw), twin:pair(rows.twin,twin,headingDeg),
  });
  const delta = (a,b) => ({
    positionM:round(Math.hypot(...a.pos.map((v,i)=>v-b.pos[i]))),
    yawDeg:round(Math.abs(signedTurn(a.rotDeg[2]-b.rotDeg[2]))),
  });
  const poseEvidence = {
    format:'stage-local-xyzyaw/1',
    samples:[
      sample('start',baseline,origin,headingDeg),
      ...take.beats.map((b,i)=>sample('hold-'+(i+1),b.poses,points[i],yaws[i])),
      sample('restored',clean.restoration,origin,headingDeg),
    ],
    twinVsStart:take.beats.map(b=>delta(b.poses.twin,baseline.twin)),
    restoredVsStart:{panel:delta(clean.restoration.panel,baseline.panel),twin:delta(clean.restoration.twin,baseline.twin)},
  };
  return { headingDeg, timeline:take.timeline, holds, removed:clean.removed, poseEvidence };
}

// Strings below are ordinary Auteur run scripts, not a replacement driver.
async function exercise(instance, model, proof) {
  const status = async () => {
    const s = await game.status();
    if (!instance || s.simulator !== true || s.build !== 1 || s.protocol !== 4 || s.instance !== instance)
      throw Error('Not the expected simulator instance; no stage writes.');
  };
  await status();
  const [dimensions] = await native.batch([['GET_MODEL_DIMENSIONS',model,{buf:32},{buf:32}]]);
  const bounds = dimensions?.bufs?.map(b=>b.floats.slice(0,3));
  if (JSON.stringify(bounds) !== '[[-0.25,-0.3,0],[0.25,0.3,0.4]]')
    throw Error('Synthetic model geometry was not independently read back.');
  const p = await me.pos();
  const takeAt = (headingDeg,radiusM) => ({
    origin:[p[0]+(headingDeg === 0 ? 12 : -12),p[1],p[2]+.5], headingDeg,
    props:{ panel:{model,offset:[0,0,0],radiusM}, twin:{model,offset:[0,3,0],radiusM} },
    beats:[
      {moveS:.85,holdS:1.5,poses:{panel:{offset:[2,0,0],yawDeg:45},twin:{offset:[0,3,0]}}},
      {moveS:.85,holdS:1.5,poses:{panel:{offset:[2,0,1.25],yawDeg:-45},twin:{offset:[0,3,0]}}},
    ],
  });
  const denied = await stage.motionTake(takeAt(0,.15),{confirmClearStage:true});
  if (denied.source !== 'simulator' || denied.ok !== false || denied.timeline ||
      denied.beats.length !== 0 || !denied.reason?.includes('declared prop radius does not cover the model box') ||
      denied.cleanup?.ok !== true || denied.cleanup.removed.length !== 2)
    throw Error('Undersized model guard did not refuse and clean up: ' + JSON.stringify({reason:denied.reason,cleanup:denied.cleanup}));
  const receipts = [];
  for (const heading of [0,90]) {
    await status();
    const sheet = takeAt(heading,.65);
    const r = await stage.motionTake(sheet,{confirmClearStage:true});
    try { receipts.push(proof(r,sheet.origin,heading)); }
    catch (e) { throw Error(e.message + ' at heading ' + heading + '; cleanup: ' + JSON.stringify(r.cleanup)); }
  }
  await status();
  const after = await me.pos();
  const playerDeltaM = Math.hypot(...p.map((x,i)=>x-after[i]));
  if (!Number.isFinite(playerDeltaM) || playerDeltaM > .01) throw Error('The player pose changed or was unreadable.');
  if (receipts[0].timeline === receipts[1].timeline ||
      new Set([...denied.cleanup.removed,...receipts.flatMap(r=>r.removed)]).size !== 6)
    throw Error('Trial receipts were not distinct.');
  return { bounds, receipts, undersized:'refused-and-cleaned', undersizedRemoved:denied.cleanup.removed,
    playerDeltaM, playerMoved:false, visualConfirmed:null };
}

export function stageCode(instance) {
  if (typeof instance !== 'string' || !instance) throw Error('Missing simulator instance.');
  return `return await (${exercise})(${JSON.stringify(instance)},${JSON.stringify(fixtureModel)},${verifyTake})`;
}

// The MCP display may shorten deeply nested JSON or return less than was produced.
export function requirePoseEvidence(receipt) {
  const values = (v,n) => Array.isArray(v) && v.length === n && [...v].every(Number.isFinite);
  const delta = d => Number.isFinite(d?.positionM) && Number.isFinite(d?.yawDeg);
  const phases = ['start','hold-1','hold-2','restored'];
  const takes = receipt?.receipts;
  if (!Array.isArray(takes) || takes.length !== 2 ||
      [...takes].some((take,i) => {
        const e = take?.poseEvidence;
        return take?.headingDeg !== i*90 || e?.format !== 'stage-local-xyzyaw/1' ||
          !Array.isArray(e.samples) || e.samples.length !== phases.length || !phases.every((phase,j)=>{
            const s=e.samples[j];
            return s?.phase === phase && ['panel','twin'].every(role=>
              values(s[role]?.observed,4) && values(s[role]?.target,4));
          }) || !Array.isArray(e.twinVsStart) || e.twinVsStart.length !== 2 || ![...e.twinVsStart].every(delta) ||
          !delta(e.restoredVsStart?.panel) || !delta(e.restoredVsStart?.twin);
      }))
    throw Error('The MCP receipt lacks complete stage pose evidence.');
  return receipt;
}

async function throughMcp(instance) {
  let client, timer;
  const deadline = new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error('MCP stage rehearsal timed out.')),105000);
  });
  try {
    client=await Promise.race([import('../mcp-call.mjs'),deadline]);
    const r=await Promise.race([client.call('run',{code:stageCode(instance),timeout_s:75}),deadline]);
    const text=r?.content?.find(c=>c.type === 'text')?.text;
    if (!text || r.isError || r.content.length !== 1) throw Error(text || 'No MCP result');
    if (!Number.isSafeInteger(r._meta?.requests) || r._meta.requests < 1) throw Error('Missing bridge request meter.');
    const match=/^=> (\{[^\n]*\}|\{\n[\s\S]*?^\})$/m.exec(text);
    if (!match) throw Error('Missing complete MCP JSON receipt.');
    const receipt=JSON.parse(match[1]);
    if (receipt.receipts?.length !== 2 || receipt.undersized !== 'refused-and-cleaned' ||
        receipt.playerMoved !== false || receipt.visualConfirmed !== null)
      throw Error('The MCP receipt lacks required checkpoints.');
    return {requests:r._meta.requests,...requirePoseEvidence(receipt)};
  } finally { clearTimeout(timer); client?.close(); }
}

async function main(args) {
  const opt=options(args);
  if (opt.help) return console.log(usage);
  if (opt.version) return console.log(version);
  const lock=join(tmpdir(),'auteur-preflight.lock');
  const fd=fs.openSync(lock,'wx');
  try {
    fs.writeFileSync(fd,JSON.stringify({pid:process.pid,started:new Date().toISOString()}));
    const sha=candidate(root,opt.expect), sdk=checkSdk(root,opt['sdk-from']);
    for (const k of Object.keys(process.env)) if (/^(AUTEUR_|VICEHOOK_SDK$|NODE_TEST_CONTEXT$)/i.test(k)) delete process.env[k];
    process.env.AUTEUR_SLOT='stage-motion-'+randomBytes(6).toString('hex');
    process.env.AUTEUR_NATIVES=join(root,'upstream/vicehook/data/natives-1794606036.json');
    process.env.AUTEUR_BENCH='1';
    const step=(bin,...args)=>execFileSync(bin,args,{cwd:root,stdio:'inherit'});
    step('cmd.exe','/d','/c','addon\\build.bat');
    step(process.execPath,'tools/check/verify-build.mjs');
    step('cmd.exe','/d','/c','tools\\sim\\build.bat');
    const sim=await (await import('../sim/session.mjs')).startSim({profile});
    let report;
    try {
      const h=sim.bridge.hello;
      if (sim.profile !== profile || h?.simulator !== true || h.protocol !== 4 || h.game_build !== 1 || !h.instance)
        throw Error('Expected the named, synthetic, protocol-4 simulator.');
      report=await throughMcp(h.instance);
    } finally { await sim.stop(); }
    candidate(root,sha);
    console.log(JSON.stringify({version, source:'simulator', profile, syntheticModel:true, sha, sdk, ...report}));
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(process.argv.slice(2)); }
  catch(e) { console.error('Stage motion simulation stopped:',e.message); process.exitCode=1; }
}
