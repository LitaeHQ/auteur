// A small, reusable prop score. Compile before spawning. Only this take's new objects can move.
import { randomUUID } from 'node:crypto';
import { hex, modelKey } from '../../natives.mjs';

const label = 'stage motion';
const rad = Math.PI / 180;
const wrap = d => ((d % 360) + 360) % 360;
const turn = (a,b) => wrap(a-b+180)-180;
const number = (n,min,max) => Number.isFinite(n) && n >= min && n <= max;
const point = p => Array.isArray(p) && p.length === 3 && [...p].every(n => number(n,-100000,100000));
const dict = x => x && typeof x === 'object' && !Array.isArray(x);
const named = s => /^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(s) && !(s in Object.prototype) && s !== 'then';
const distance = (a,b) => Math.hypot(...a.map((v,i) => v-b[i]));
const difference = (a,b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const rounded = n => Math.round(n*1000)/1000;
const model = m => typeof m === 'string' && (/^0x[\da-f]{1,16}$/i.test(m) ? BigInt(m) !== 0n :
  !/^0x/i.test(m) && /^[a-z\d_-]{1,128}$/i.test(m));
const modelHash = m => {
  try {
    return typeof m === 'bigint' || Number.isSafeInteger(m) || typeof m === 'string' && /^0x[\da-f]{1,16}$/i.test(m)
      ? hex(m) : null;
  } catch { return null; }
};
const entityKey = h => typeof h === 'string' && /^0x[\da-f]{1,16}:0x[\da-f]{1,16}$/i.test(h)
  ? h.split(':').map(hex).join(':') : null;
const detail = e => String(e?.message ?? e).slice(0,240);
const ex = 'const spec={origin:[10,20,2],headingDeg:90,props:{sign:{model:"mint_am_junction_box",offset:[0,0,0],radiusM:1}},beats:[{poses:{sign:{offset:[2,0,0],yawDeg:45}}}]}; ';
const posTol = .15, rotTol = 3;

export const api = [{
  name: 'stage.motionPlan', sig: 'stage.motionPlan({ origin, headingDeg=0, props, beats, keepOut=[] })',
  returns: '{ok,state,source,moves,conflicts,duration,tracks,executed:false,visualConfirmed:null}',
  tags: ['stage','move prop','prop choreography','slide','turn prop','rise','keyframes','animate scenery'],
  summary: 'Compile relative, named prop motion. 1–3 props with exact model, initial offset:[right,forward,up] in metres, radiusM and optional yawDeg, pitch and roll (degrees, as entity.turn takes them; pitch ±80). 1–6 beats with poses for every role, each {offset,yawDeg?,pitch?,roll?}, and optional moveS (0.4–3), holdS (0.8–2). No handles. Tests swept horizontal pivot circles against each other and keepOut:[{pos,radiusM}] in world XYZ, not against the actual map. A blocked score has no tracks. No game calls. See docs/stage-motion.md.',
  example: ex + 'return stage.motionPlan(spec)',
},{
  name: 'stage.motionTake', sig: 'await stage.motionTake(spec, { confirmClearStage:true })',
  returns: '{ok,state,source,plan,baseline,beats,cleanup,reason?,visualConfirmed:null}',
  changes: 'spawns, animates, restores and removes only new trial-owned props',
  required: ['state','source','plan','beats','cleanup','visualConfirmed'],
  tags: ['stage','move prop','prop choreography','slide','turn prop','rise','keyframes','animate scenery'],
  summary: 'Play a reviewed motion score on an empty set in offline Story Mode with sole control. Spawns exact new objects only. One engine timeline moves them together; each hold needs fresh XYZ/rotation checks. No camera, player, actors, vehicles or existing props are changed. Independently checks the starting poses after timeline stop and the removal of its exact spawn receipts. A failed or missing check cannot pass. Not a visual verdict.',
  example: 'return await stage.motionTake(reviewedSpec,{confirmClearStage:true}) // only at the reviewed empty Story Mode set',
}];

export const checks = [{
  name: 'stage motion: a relative slide rebases onto the turned stage without running it',
  code: ex + 'const p=stage.motionPlan(spec); return p.ok && p.moves[0].poses.sign.pos[0]===10 && p.moves[0].poses.sign.pos[1]===22 && p.moves[0].poses.sign.yawDeg===135 && p.executed===false',
}];

function stagePlan(spec, need) {
  const shape = (x, fields, name) => need(dict(x) && Object.keys(x).every(k => fields.includes(k)), 'invalid ' + name);
  shape(spec,['origin','headingDeg','props','beats','keepOut'],'score fields');
  const {origin,headingDeg=0,props,beats,keepOut=[]} = spec;
  need(point(origin) && number(headingDeg,-360,360),'expected a world origin and heading in degrees');
  need(dict(props),'props must be a named object map');
  const names = Object.keys(props);
  need(names.length >= 1 && names.length <= 3 && names.every(named),'need 1–3 distinct named prop roles');
  need(Array.isArray(beats) && beats.length >= 1 && beats.length <= 6,'need 1–6 beats');
  need(Array.isArray(keepOut) && keepOut.length <= 12,'at most 12 keepOut circles');
  const circles = [...keepOut].map((r,i) => {
    shape(r,['pos','radiusM'],'keepOut at ' + i);
    need(point(r.pos) && number(r.radiusM,.05,30),'invalid keepOut pos/radiusM');
    return {pos:[...r.pos],radiusM:r.radiusM};
  });
  const sine = Math.sin(headingDeg*rad), cosine = Math.cos(headingDeg*rad);
  function pose(x, initial=false) {
    shape(x,initial ? ['offset','yawDeg','pitch','roll','model','radiusM'] : ['offset','yawDeg','pitch','roll'],'prop pose');
    const {pitch=0,roll=0} = x;
    need(number(pitch,-80,80) && number(roll,-180,180),'pitch must be in ±80° and roll in ±180°');
    const yaw=x.yawDeg===undefined?0:x.yawDeg;
    need(point(x.offset) && x.offset.every(n => Math.abs(n)<=5) && number(yaw,-180,180),
      'offset components must be in ±5 m and yawDeg in ±180°');
    const [r,f,u] = x.offset;
    const pos = [origin[0]+r*cosine-f*sine,origin[1]+r*sine+f*cosine,origin[2]+u].map(rounded);
    need(point(pos),'world pose out of bounds');
    return {pos,yawDeg:wrap(headingDeg+yaw),...(pitch||roll?{rotDeg:[pitch,roll,wrap(headingDeg+yaw)]}:{})};
  }
  const level = p => p.rotDeg?.slice(0,2) ?? [0,0];
  const radii={}, start={}, models={}, tracks={};
  for (const role of names) {
    const o = props[role];
    start[role] = pose(o,true);
    need(model(o.model) && number(o.radiusM,.1,2),'exact model and radiusM 0.1–2 required for ' + role);
    models[role] = o.model;
    radii[role] = o.radiusM;
    tracks[role] = [{at:0,pos:start[role].pos,rot:[...level(start[role]),start[role].yawDeg]}];
  }
  const distFromZero = (p,q) => {
    const x=q[0]-p[0],y=q[1]-p[1], length=x*x+y*y;
    const f=length>0 ? Math.min(1,Math.max(0,-(p[0]*x+p[1]*y)/length)) : 0;
    return Math.hypot(p[0]+x*f,p[1]+y*f);
  };
  const conflicts=[], moves=[];
  let previous=start, time=0, meaningful=false;
  for (const [i,beat] of [...beats].entries()) {
    shape(beat,['poses','moveS','holdS'],'beat ' + (i+1));
    const {poses,moveS=.75,holdS=1} = beat;
    need(dict(poses) && Object.keys(poses).length === names.length && names.every(k => Object.hasOwn(poses,k)),
      'every beat needs exactly one pose for each prop');
    need(number(moveS,.4,3) && number(holdS,.8,2),'moveS must be 0.4–3 and holdS 0.8–2 seconds');
    const next=Object.fromEntries(names.map(k => [k,pose(poses[k])]));
    const arrival=rounded(time+moveS), until=rounded(arrival+holdS);
    for (const [j,k] of names.entries()) {
      const a=previous[k], b=next[k], d=turn(b.yawDeg,a.yawDeg);
      const yaw=tracks[k].at(-1).rot[2]+d;  // unwrap before interpolation to avoid a 350° turn
      meaningful ||= distance(a.pos,b.pos) >= .5 || Math.abs(d) >= 10 || level(b).some((v,n)=>Math.abs(turn(v,level(a)[n])) >= 10);
      const against = (p,q,r,who) => {
        const gap=distFromZero(p,q)-r-radii[k];
        if (gap < .2) conflicts.push({beat:i+1,role:k,against:who,gapM:rounded(gap)});
      };
      for (const other of names.slice(j+1))
        against(difference(a.pos,previous[other].pos),difference(b.pos,next[other].pos),radii[other],other);
      for (const [n,f] of circles.entries())
        against(difference(a.pos,f.pos),difference(b.pos,f.pos),f.radiusM,'keepOut '+(n+1));
      const lean=level(b).map((v,n)=>{const last=tracks[k].at(-1).rot[n]; return last+turn(v,last);});
      tracks[k].push({at:arrival,pos:b.pos,rot:[...lean,yaw]}, {at:until,pos:b.pos,rot:[...lean,yaw]});
    }
    moves.push({beat:i+1,arrivalS:arrival,untilS:until,poses:next});
    previous=next; time=until;
  }
  const duration=rounded(time+.15); // the end restores props, so keep every evidence window before it
  need(duration <= 15,'score must fit within 15 seconds including all holds');
  need(meaningful,'need at least one move of 0.5 m or one turn of 10°');
  const ok=conflicts.length === 0;
  return {ok,state:ok?'planned':'blocked',source:'offline',executed:false,visualConfirmed:null,
    origin:[...origin],headingDeg,start,models,radii,moves,conflicts,duration,tracks:ok?tracks:null};
}

export function install({E,s,req,calls,Entity,globals,GtaError,sleep}) {
  const need = (condition, msg) => { if (!condition) throw new GtaError(label + ': ' + msg); };
  const motionPlan = spec => stagePlan(spec,need);
  let busy=false, pending=null;
  const sessionKey = h => h && h.protocol >= 4 && Number.isSafeInteger(h.pid) && h.pid > 0 &&
    typeof h.instance === 'string' && h.instance && Number.isSafeInteger(h.game_build) && h.game_build > 0 &&
    typeof h.simulator === 'boolean' ? JSON.stringify([h.pid,h.instance,h.game_build,h.simulator]) : null;
  const cameraIdle = reply => reply?.ok === true && reply.state === 'verified' && reply.value &&
    ['active','exists','rendering','leaseHeld'].every(k => reply.value[k] === false) && reply.value.ownedCamCount === 0;
  const verified = reply => reply?.ok === true && reply.state === 'verified';
  const timelineId = id => typeof id === 'string' && /^timeline-[1-9]\d{0,14}$/.test(id);
  const ownTrack = (r,id) => r?.target === id && r.value?.id === id && timelineId(id);
  const statesClosed = new Set(['completed','stopped','failed']);

  async function motionTake(spec, options={}) {
    const plan=motionPlan(spec), names=Object.keys(plan.models);
    need(plan.ok,'motion conflicts; inspect stage.motionPlan first');
    need(dict(options) && Object.keys(options).length === 1 && options.confirmClearStage === true,
      'requires confirmClearStage:true after checking a clear offline Story Mode set and sole control');
    const session=sessionKey(s.h), player=entityKey(s.player);
    need(session && player && !s.offline,'take requires a current, identified addon and player');
    need(!busy,'another take is running');
    need(pending !== session,'an earlier take has unresolved cleanup in this session');
    const same = () => need(sessionKey(E.bridge.hello) === session && sessionKey(s.h) === session &&
      entityKey(s.player) === player,'game, addon or player changed; no further writes');
    async function wire(op,params={},timeout=1800) {
      // The language's general request checks only the process; this take also pins the addon instance.
      await E.bridge.connect();
      same();
      const result=await req(op,params,{timeout});
      same();
      return result;
    }
    const tag='stage-motion-'+randomUUID();
    const out={ok:false,state:'failed',source:s.h.simulator?'simulator':'game',visualConfirmed:null,
      plan,tag,baseline:null,beats:[],cleanup:{ok:false,status:'not_started',removed:[],uncertain:[]}};
    const receipts=[];
    let spawnUnknown=false, startUnknown=false, stageChanged=false, id=null, confirmedClosed=false, restoredAgainst;
    const goodIdentity = (row,r) => row?.exists === true && row.id === r.id && !row.error &&
      entityKey(row.handle) === r.key && row.owner === 'auteur' && row.source === 'direct_spawn' &&
      row.kind === 'object' && modelHash(row.model) === r.hash && Array.isArray(row.tags) && row.tags.includes(r.tag);
    const gone = (row,r) => row?.exists === false && !row.error && entityKey(row.handle) === r.key &&
      (!row.id || row.id === r.id);
    async function inspect(handles) {
      const r=await wire('entity.inspectMany',{entities:handles});
      const rows=r.value?.entities;
      need(verified(r) && Array.isArray(rows) && rows.length === handles.length,'missing identity readback');
      return rows;
    }
    const currentPlayer = row => row?.exists === true && !row.error && entityKey(row.handle) === player &&
      row.kind === 'ped' && row.isPlayer === true && row.dead === false && !row.vehicle && point(row.pos);
    function playerClear(row) {
      need(currentPlayer(row),'local player is not confirmed on foot');
      clearOfPosition(row.pos);
    }
    function clearOfPosition(pos) {
      // Conservative stage envelope for every sampled frame: distance to a cylinder around the origin.
      const bounds=Math.max(...names.flatMap(k => [plan.start[k], ...plan.moves.map(m=>m.poses[k])]
        .map(p => Math.hypot(p.pos[0]-plan.origin[0],p.pos[1]-plan.origin[1])+plan.radii[k])));
      const d=Math.hypot(pos[0]-plan.origin[0],pos[1]-plan.origin[1]);
      need(d >= bounds+2 && distance(pos,plan.origin) <= 25,'keep the entire stage at least 2 m away and its origin within 25 m');
    }
    async function clearForSpawn() {
      // An ordinary motionTake script need not mention the player, so the language VM
      // can enter with an old handle. Resolve the real local ped and read that same
      // result's pose in one frame, not the pose of the ped from hello or the ledger.
      const [current,exists,dead,vehicle,pos]=await calls([
        {name:'PLAYER_PED_ID',args:[]},
        {name:'DOES_ENTITY_EXIST',args:['$1']},
        {name:'IS_ENTITY_DEAD',args:['$1']},
        {name:'GET_VEHICLE_PED_IS_USING',args:['$1',false]},
        {name:'GET_ENTITY_COORDS',args:['$1',false]},
      ],{stopIfNull:0});
      same();
      need(entityKey(current?.handle ?? current) === player,'current player identity changed or was not confirmed');
      need(exists === true && dead === false && vehicle === null && point(pos),'local player position on foot was not confirmed');
      clearOfPosition(pos);
    }
    async function permit() {
      const camera=await wire('camera.status');
      need(cameraIdle(camera),'camera is busy or unreadable');
      const jobs=await wire('job.list');
      // The key that ends what stays only listens: it moves nothing (docs/resident.md).
      // The list keeps jobs that have ended (done, fired, stopped, failed...): those never run again and don't stand in the way.
      const list=Array.isArray(jobs?.jobs) ? jobs.jobs : null, own=j => j?.name === 'stay:key' && j.client === 'stay:resident', on=(list ?? []).filter(j => j?.state === 'running' && !own(j)).map(j => j.name);
      need(list && list.every(j => typeof j?.state === 'string' && j.state && (j.state !== 'running' || own(j))),
        'other jobs are active or unreadable' + (on.length ? ': ' + on.join(', ').slice(0,120) + ' (game.stopJob(name) ends one)' : ''));
    }
    async function measure() {
      const rows=await inspect([...receipts.map(r=>r.handle),s.player]);
      playerClear(rows.at(-1));
      need(receipts.every((r,i) => goodIdentity(rows[i],r) && rows[i].attached === false),'a prop disappeared, changed or became attached');
      const xs=[];
      for (const r of receipts) {
        const e=new Entity(r.handle);
        xs.push({name:'DOES_ENTITY_EXIST',args:[e]}, {name:'GET_ENTITY_MODEL',args:[e]},
          {name:'GET_ENTITY_COORDS',args:[e,false]}, {name:'GET_ENTITY_ROTATION',args:[e,2]},
          {name:'GET_ENTITY_COLLISION_DISABLED',args:[e]});
      }
      xs.push({name:'PLAYER_PED_ID',args:[]});
      const observed=await calls(xs);
      same();
      need(Array.isArray(observed) && observed.length === xs.length && entityKey(observed.at(-1)?.handle ?? observed.at(-1)) === player,
        'pose batch or player identity was not readable');
      return Object.fromEntries(receipts.map((r,i) => {
        const [exists,m,pos,rot,disabled]=observed.slice(i*5,i*5+5);
        need(exists === true && modelHash(m) === r.hash && point(pos) && point(rot) && disabled === true,
          r.role+' pose, identity or collision status was not confirmed');
        return [r.role,{pos,rotDeg:s.h.simulator?[...rot]:rot.map(v=>v/rad)}];
      }));
    }
    function compare(want,seen,tolM=posTol,tolDeg=rotTol) {
      const checks=Object.fromEntries(names.map(k => {
        const posErrorM=distance(want[k].pos,seen[k].pos);
        const yawErrorDeg=Math.abs(turn(seen[k].rotDeg[2],want[k].yawDeg));
        const levelErrorDeg=Math.max(...seen[k].rotDeg.slice(0,2).map((d,i)=>Math.abs(turn(d,want[k].rotDeg?.[i] ?? 0))));
        return [k,{...seen[k],posErrorM:rounded(posErrorM),yawErrorDeg:rounded(yawErrorDeg),
          levelErrorDeg:rounded(levelErrorDeg),ok:posErrorM<=tolM && yawErrorDeg<=tolDeg && levelErrorDeg<=tolDeg}];
      }));
      return {ok:names.every(k=>checks[k].ok),poses:checks};
    }
    function addReceipts(reply,slots,prior) {
      const rows=reply?.value?.entities;
      need(Array.isArray(rows),'missing spawn receipts');
      spawnUnknown = !['verified','partial','failed'].includes(reply.state) || rows.length !== slots.length;
      for (const row of rows) {
        const i=row?.slot;
        if (!Number.isInteger(i) || !slots[i] || rows.filter(x=>x?.slot === i).length !== 1) { spawnUnknown=true; continue; }
        if (row.exists === false && row.error && !row.handle && !row.id) continue;
        const want=slots[i], r={role:names[i],id:row.id,handle:row.handle,key:entityKey(row.handle),
          hash:hex(/^0x/i.test(want.model)?want.model:modelKey(want.model)),tag:want.tags[0]};
        if (!r.key || r.key === player || !/^obj:[1-9]\d{0,18}$/.test(r.id) || prior.has(r.key) || prior.has(r.id) ||
            !goodIdentity(row,r) || rows.some(x=>x !== row && (x?.id === r.id || entityKey(x?.handle) === r.key))) {
          spawnUnknown=true; continue;
        }
        receipts.push(r);
      }
      spawnUnknown ||= reply.value.spawned !== receipts.length;
      need(!spawnUnknown && verified(reply) && receipts.length === names.length, reply.reason || 'incomplete or untrusted spawn receipts');
    }
    function running(r) {
      const v=r?.value;
      need(verified(r) && ownTrack(r,id) && v.ok === true && v.playback === 'playing' && number(v.seconds,0,plan.duration+.02) &&
        Number.isFinite(v.clock?.playingMs) && Array.isArray(v.tracks) && v.tracks.length === names.length &&
        names.every(name => v.tracks.some(t=>t.name===name && t.kind==='entity' && t.failed===false &&
          t.effect?.measured===true && t.effect.held===true && t.writes>0)),
        'timeline writes or playback are not confirmed');
      return v;
    }
    async function monitor(initial) {
      const deadline=performance.now()+plan.duration*1000+1000;
      let v=running(initial), polls=0;
      const clock=v.clock.playingMs;
      for (const move of plan.moves) {
        while (v.seconds < move.arrivalS+.09 && polls++ < 280 && performance.now()<deadline) {
          await sleep(55);
          v=running(await wire('timeline.control',{timelineId:id,action:'status'}));
          need(v.clock.playingMs===clock,'timeline clock changed before a hold');
        }
        need(v.seconds >= move.arrivalS+.09 && v.seconds <= move.untilS-.08,'missed the pose window for beat '+move.beat);
        const first=v.seconds;
        const p=await measure();
        v=running(await wire('timeline.control',{timelineId:id,action:'status'}));
        need(v.clock.playingMs===clock && v.seconds>first && v.seconds <= move.untilS-.03,
          'pose read is not bracketed by advancing playback in beat '+move.beat);
        const r=compare(move.poses,p);
        out.beats.push({beat:move.beat,firstS:first,lastS:v.seconds,...r});
        need(r.ok,'measured pose did not match beat '+move.beat);
      }
      // The last pose is held as long as the score says, too: the caller stops the timeline, and that puts the props back.
      const left=plan.moves.at(-1).untilS-v.seconds;
      if (left > 0) await sleep(left*1000);
    }
    async function remove(r) {
      const [before]=await inspect([r.handle]);
      if (gone(before,r)) return;
      need(goodIdentity(before,r) && before.attached === false,'identity uncertain; kept '+r.id);
      const del=await wire('entity.delete',{entity:r.handle,ownedOnly:true,force:false});
      need(verified(del) && del.value?.deleted === true,'deletion not confirmed for '+r.id);
      const [after]=await inspect([r.handle]);
      need(gone(after,r),'absence not confirmed for '+r.id);
    }

    busy=true;
    try {
      await permit();
      const ledger=await wire('ledger.list',{includeGone:true});
      need(Array.isArray(ledger?.entities) && ledger.truncated !== true && ledger.entities.every(x=>x?.id && entityKey(x.handle)),
        'pre-existing ledger was not completely read');
      const prior=new Set(ledger.entities.flatMap(x=>[x.id,entityKey(x.handle)]));
      const slots=names.map((k,i)=>({model:plan.models[k],pos:plan.start[k].pos,heading:plan.start[k].yawDeg,tags:[tag+'-'+i]}));
      await clearForSpawn();
      spawnUnknown=true;
      stageChanged=true;
      addReceipts(await wire('spawn.many',{kind:'object',slots,persistent:true,groundSnap:false},30000),slots,prior);
      for (const r of receipts) {
        const [fresh]=await inspect([r.handle]);
        need(goodIdentity(fresh,r) && fresh.attached===false,'prop is not the expected detached new object');
        const reply=await wire('entity.appearance',{entity:r.handle,collision:false,frozen:true});
        const setting=reply.value?.settings?.collision;
        need(['partial','verified'].includes(reply.state) && setting?.confirmed===true && setting.read===false &&
          entityKey(reply.value.entity)===r.key && reply.value.kind==='object','prop collision off was not confirmed');
        const b=await globals.spatial.box(new Entity(r.handle));
        same();
        need(b?.kind === 'object' && point(b.min) && point(b.max) && b.min.every((v,i)=>v < b.max[i]) &&
          Math.hypot(...b.min.map((v,i)=>Math.max(Math.abs(v),Math.abs(b.max[i]))))+.01 <= plan.radii[r.role],
          'declared prop radius does not cover the model box for '+r.role);
        const lean=plan.start[r.role].rotDeg;
        if (lean) await globals.native.call('SET_ENTITY_ROTATION',[r.handle,lean.map(v=>v*rad),2,true]);
      }
      const before=await measure();
      out.baseline=compare(plan.start,before);
      restoredAgainst=Object.fromEntries(names.map(k=>[k,{...before[k],yawDeg:before[k].rotDeg[2]}]));
      need(out.baseline.ok,'initial poses did not settle on the planned marks');
      await permit();
      const tracks=receipts.map(r=>({
        name:r.role,kind:'entity',entity:r.handle,keys:plan.tracks[r.role].map(k=>({
          at:k.at,x:k.pos[0],y:k.pos[1],z:k.pos[2],pitch:k.rot[0],roll:k.rot[1],yaw:k.rot[2],
        })),
      }));
      // Use the ordinary timeline wire envelope directly: an unsuccessful start can still own an ID.
      startUnknown=true;
      const start=await wire('timeline.start',{duration:plan.duration,tracks,loop:false,hold:false});
      if (ownTrack(start,start.value?.id)) { id=start.value.id; startUnknown=false; }
      else if (start.state==='refused' && !start.value?.id) startUnknown=false;
      need(id, start.reason || 'timeline start has no confirmed scoped ID');
      out.timeline=id;
      await monitor(start);
    } catch (e) { out.reason=detail(e); }
    finally {
      if (!stageChanged) out.cleanup={ok:true,status:'no_changes',removed:[],uncertain:[]};
      else {
        const c=out.cleanup;
        c.status='checked';
        if (startUnknown) c.uncertain.push('timeline start receipt missing; retained temporary props');
        if (spawnUnknown) c.uncertain.push('one or more spawn receipts missing');
        if (id) {
          try {
            const stop=await wire('timeline.control',{timelineId:id,action:'stop'});
            confirmedClosed=ownTrack(stop,id) && statesClosed.has(stop.value.playback) &&
              stop.value.holding===false && ['verified','partial'].includes(stop.state);
            need(confirmedClosed,'scoped timeline stop not confirmed');
            c.timelineStopped=true;
            const onStop=compare(restoredAgainst,await measure(),.08,2);
            c.baselineRestored=onStop.ok;
            c.restoration=onStop.poses;
            if (!onStop.ok) out.reason ??= 'starting poses were not restored';
          } catch (e) { c.baselineRestored=false; c.uncertain.push(detail(e)); }
        }
        if (!startUnknown && (!id || confirmedClosed)) {
          for (const r of [...receipts].reverse()) {
            try { await remove(r); c.removed.push(r.id); }
            catch (e) { c.uncertain.push(detail(e)); }
          }
        }
        try { c.cameraIdle=cameraIdle(await wire('camera.status')); }
        catch (e) { c.uncertain.push(detail(e)); }
        if (!c.cameraIdle) c.uncertain.push('camera idle baseline not confirmed');
        c.ok=c.uncertain.length===0 && c.removed.length===receipts.length &&
          (!id || c.timelineStopped===true && c.baselineRestored===true);
        if (!c.ok) { c.status='incomplete'; pending=session; }
        if (!c.ok && !out.reason) out.reason='scoped cleanup did not verify';
      }
      busy=false;
    }
    out.ok=!out.reason && out.beats.length===plan.moves.length && out.cleanup.ok;
    out.state=out.ok?'observed':'failed';
    return out;
  }

  return {globals:{stage:{motionPlan,motionTake}}};
}
