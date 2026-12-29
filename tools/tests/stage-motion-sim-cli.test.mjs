import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { options, profile, fixtureModel, stageCode, verifyTake, requirePoseEvidence } from '../bench/stage-motion-sim.mjs';
import { ser } from '../../mcp/lang/engine.mjs';
import { requireProfile, simArguments } from '../sim/session.mjs';

const cli = fileURLToPath(new URL('../bench/stage-motion-sim.mjs',import.meta.url));
const sha = '1'.repeat(40);
const win = ['--windows','--profile',profile,'--expect',sha];
const origin = [12,22,6];
const pose = (pos,yaw) => ({pos,rotDeg:[0,0,yaw]});

test('CLI only accepts an explicit named Windows fixture and candidate SHA', () => {
  assert.deepEqual({...options(win,'win32')}, {windows:true,profile,expect:sha});
  for (const bad of [[],['--game'],['--windows','--expect',sha],
    [...win.slice(0,-1),'1234567'],['--windows','--profile','alternate','--expect',sha],
    [...win,'--sdk-from','']]) assert.throws(()=>options(bad,'win32'));
  assert.throws(()=>options(win,'linux'),/requires Windows/);
  const c = arg => spawnSync(process.execPath,[cli,arg],{encoding:'utf8',timeout:300000});
  assert.match(c('--help').stdout,/--profile stage-motion-v1 .*FULL_SHA/);
  assert.match(c('--version').stdout,/auteur-stage-motion-sim\/1/);
  assert.equal(c('--game').status,1);
});

test('profile requires its own slot and exact startup attestation; default launch stays the same', () => {
  assert.deepEqual(simArguments(undefined,''),['900']);
  assert.deepEqual(simArguments(profile,'stage-motion-0123456789ab'),['900','--profile',profile]);
  assert.throws(()=>simArguments(profile,'preflight-12'),/dedicated slot/);
  assert.throws(()=>simArguments('default','stage-motion-0123456789ab'),/Unknown/);
  assert.equal(requireProfile(profile,'Auteur simulator profile: stage-motion-v1 (synthetic)\r\n'),profile);
  for (const wrong of ['simulated game running: 57 entities\n','Auteur simulator profile: stage-motion-v1','profile: stage-motion-v1 (synthetic)'])
    assert.throws(()=>requireProfile(profile,wrong),/did not confirm/);
  assert.throws(()=>stageCode(''),/instance/);
  assert.match(stageCode('isolated-instance'),new RegExp(fixtureModel));
  assert.doesNotThrow(()=>new Function('return async () => { '+stageCode('isolated-instance')+' }'));
});

// Supplied rows validate the proof gate only. They are never emitted as a simulator report.
function evidence() {
  const panel = pose(origin,90), twin = pose([9,22,6],90);
  return {source:'simulator',state:'observed',ok:true,visualConfirmed:null,timeline:'timeline-3',
    baseline:{ok:true,poses:{panel,twin}},
    beats:[
      {beat:1,ok:true,firstS:1,lastS:1.04,poses:{panel:pose([12,24,6],135),twin}},
      {beat:2,ok:true,firstS:3.37,lastS:3.39,poses:{panel:pose([12,24,7.25],45),twin}},
    ],
    cleanup:{ok:true,status:'checked',cameraIdle:true,timelineStopped:true,baselineRestored:true,uncertain:[],
      removed:['obj:3','obj:4'],restoration:{panel,twin}}};
}

test('proof gate requires timing, slide, turn, lift, twin and scoped restoration', () => {
  assert.deepEqual(verifyTake(evidence(),origin,90).holds,[[1,1.04],[3.37,3.39]]);
  for (const [fail,expected] of [
    [e=>e.source='game',/not observed/],
    [e=>e.visualConfirmed=true,/not observed/],
    [e=>e.timeline='active',/timeline ID/],
    [e=>e.beats[0].lastS=1,/advancing playhead/],
    [e=>e.beats[0].poses.panel=pose([12,24,6],90),/turn/],
    [e=>e.beats[1].poses.panel=pose([12,24,6],45),/lift/],
    [e=>e.beats[1].poses.twin=pose([10,22,6],90),/twin moved/],
    [e=>e.cleanup.restoration.panel=pose([12,24,6],90),/not independently observed/],
    [e=>e.cleanup.removed=['obj:3','obj:3'],/removal not verified/],
    [e=>e.cleanup.uncertain.push('unknown'),/removal not verified/],
  ]) {
    const e=evidence();
    fail(e);
    assert.throws(()=>verifyTake(e,origin,90),expected);
  }
});

test('proof summary keeps measured differences separate from stage-local targets', () => {
  const e=evidence();
  // Small real readback differences within the existing gate.
  e.beats[0].poses.panel=pose([12.02,24.04,6],135.4);
  e.beats[0].poses.twin=pose([9.03,22.04,6.01],90.5);
  e.cleanup.restoration.panel=pose([12.01,22.02,6.03],88.5);
  const proof=verifyTake(e,origin,90).poseEvidence;
  assert.equal(proof.format,'stage-local-xyzyaw/1');
  assert.deepEqual(proof.samples[1],{
    phase:'hold-1',
    panel:{target:[2,0,0,45],observed:[2.04,-.02,0,45.4]},
    twin:{target:[0,3,0,0],observed:[.04,2.97,.01,.5]},
  });
  assert.deepEqual(proof.samples[3].panel,{target:[0,0,0,0],observed:[.02,-.01,.03,-1.5]});
  assert.deepEqual(proof.twinVsStart,[{positionM:.051,yawDeg:.5},{positionM:0,yawDeg:0}]);
  assert.deepEqual(proof.restoredVsStart.panel,{positionM:.037,yawDeg:1.5});
  assert.throws(()=>verifyTake(e,origin,180),/unknown fixture heading/);
});

test('both normalized proof summaries survive the MCP serialization budget', () => {
  const e=evidence(), zero=structuredClone(e);
  const stages = [zero.baseline.poses,...zero.beats.map(b=>b.poses),zero.cleanup.restoration];
  for (const row of stages) for (const role of ['panel','twin']) {
    const {pos:[x,y,z],rotDeg:[,,yaw]}=row[role];
    row[role]=pose([origin[0]+y-origin[1],origin[1]+origin[0]-x,z],yaw-90);
  }
  const receipt={receipts:[verifyTake(zero,origin,0),verifyTake(e,origin,90)],visualConfirmed:null};
  const json=JSON.stringify(ser(receipt),null,1);
  assert.ok(json.length<14000);
  assert.doesNotMatch(json,/nested too deep/);
  const received=requirePoseEvidence(JSON.parse(json));
  assert.deepEqual(received.receipts[0].poseEvidence,received.receipts[1].poseEvidence);
  received.receipts[1].poseEvidence.samples[2].panel.observed='[nested too deep]';
  assert.throws(()=>requirePoseEvidence(received),/complete stage pose evidence/);
});
