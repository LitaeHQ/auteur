// Plan a fixed viewpoint relative to an anchored prop score, not a runnable take.
const ex = `const score={props:{sign:{model:"mint_am_junction_box",offset:[0,0,0],radiusM:1}},beats:[{poses:{sign:{offset:[2,0,0],yawDeg:45}}}]};
const view={offset:[2,-6,3],yawDeg:-15,pitchDeg:-12,fovDeg:52};
const sets={first:{origin:[10,0,2]},turned:{origin:[40,50,5],headingDeg:90}};`;
const call = 'stage.fixedViewPlan({score,view,sets})';
export const api = [{
  name: 'stage.fixedViewPlan',
  sig: call,
  returns: '{ok,state:"planned"|"blocked",source:"offline",executed:false,visualConfirmed:null,sets,evidence}',
  required: ['state','executed','sets','evidence','visualConfirmed'],
  tags: ['fixed view','prop motion','prop score','stage','rotated set','camera','lens','timed evidence','proof schedule'],
  summary: 'Plan the same constant camera and prop score on one or two named sets. score:{props,beats} uses stage.motionPlan. view:{offset:[right,forward,up],yawDeg,pitchDeg,fovDeg} is stage-local, upright roll; the named sets give {origin,headingDeg?,keepOut?} in world space. Returns world camera and prop poses plus bounded, ordered readback windows for a 1.25 s starting hold and every beat. No timeline commands, capture, game read, lease, map or visibility checks. Cannot be passed to stage.motionTake. See docs/stage-fixed-view.md.',
  example: ex + '\nreturn ' + call,
}];

export const checks = [{
  name:'the fixed camera and timed prop marks rotate together, with no game calls',
  code:ex + '\nconst p='+call+'; return p.ok && p.executed===false && p.sets.turned.camera.rotDeg[2]===75 && p.sets.turned.windows[1].expected.sign.pos[1]===52 && p.evidence.pictures.status==="not_taken"',
}];

const intro = 1.25;
const pi = Math.PI / 180;
const wrap = n => ((n%360)+360)%360;
const r3 = n => Math.round(n*1000)/1000 || 0;
const finite = (n,l,h) => Number.isFinite(n) && n>=l && n<=h;
const vector = (p,max) => Array.isArray(p) && p.length===3 && [...p].every(n=>finite(n,-max,max));
const rec = o => o!==null && typeof o==='object' && !Array.isArray(o);
const name = s => /^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(s) && !(s in Object.prototype) && s!=='then';

function evidence() {
  return {
    status:'not_collected',
    clock:'seconds since the same timeline began playing; compare strictly advancing timestamps from the same clock',
    opening:['Read the exact timeline ID and playing time. Check that the expected camera ID is rendering under that timeline owner.',
      'Read the camera position, orientation and vertical FOV independently of the timeline writes.'],
    observations:['Read fresh XYZ and orientation of the same freshly owned props against the named marks. Include the stationary control if one was authored.',
      'If a future visual claim needs a picture, place a fresh, overlay-free sample of the same window and camera here.'],
    closing:['Independently re-read the same rendered camera and advancing time for that exact timeline.',
      'A missing, repeated, out-of-order, out-of-window or wrong-owner sample cannot count.'],
    tolerances:{ prop:{positionM:.15,rotationDeg:3},camera:{positionM:.05,rotationDeg:1,fovDeg:.5} },
    pictures:{status:'not_taken',visualConfirmed:null},
    cleanup:{status:'not_run',checks:['Stop the exact timeline only.','Independently verify idle camera and restore against the measured starting prop poses.',
      'Remove only the verified spawn receipts and confirm absence.']},
  };
}

export function install({globals,GtaError}) {
  const expect = (ok,why) => { if (!ok) throw new GtaError('stage fixed view: '+why); };
  const exact = (obj,keys,where) =>
    expect(rec(obj) && Object.keys(obj).every(k=>keys.includes(k)),'unexpected '+where+' fields');

  function fixedViewPlan(input) {
    exact(input,['score','view','sets'],'plan');
    const {score,view,sets}=input;
    exact(score,['props','beats'],'score');
    exact(view,['offset','yawDeg','pitchDeg','fovDeg'],'view');
    const {offset,yawDeg,pitchDeg,fovDeg}=view;
    expect(vector(offset,20) && finite(Math.hypot(...offset),1,20),
      'view offset must be 1–20 m from the stage origin');
    expect(finite(yawDeg,-180,180) && finite(pitchDeg,-60,60) && finite(fovDeg,15,115),
      'view needs yaw ±180°, pitch ±60° and vertical FOV 15–115°');
    expect(rec(sets),'sets must be a named object map');
    const names=Object.keys(sets);
    expect(names.length>=1 && names.length<=2 && names.every(name),'need one or two named sets');

    const results=Object.fromEntries(names.map(k=>{
      const set=sets[k];
      exact(set,['origin','headingDeg','keepOut'],'set '+k);
      // Reuse the actual prop planning rules, not a second approximation.
      const motion=globals.stage.motionPlan({...score,...set});
      const {origin,headingDeg}=motion, a=headingDeg*pi;
      const [r,f,u]=offset;
      const pos=[origin[0]+r*Math.cos(a)-f*Math.sin(a),origin[1]+r*Math.sin(a)+f*Math.cos(a),origin[2]+u].map(r3);
      expect(vector(pos,100000),'world camera position out of bounds');
      const camera={pos,rotDeg:[pitchDeg,0,wrap(headingDeg+yawDeg)],fovDeg};
      if (!motion.ok) return [k,{state:'blocked',origin,headingDeg,camera,conflicts:motion.conflicts,windows:[]}];
      const durationS=r3(motion.duration+intro);
      function hold(phase,at,until,expected,beat) {
        return {phase,...(beat===undefined?{}:{beat}),holdS:[at,until],openS:[r3(at+.10),r3(at+.25)],
          observeS:[r3(at+.30),r3(until-.30)],closeS:[r3(until-.25),r3(until-.10)],expected};
      }
      const windows=[hold('start',0,intro,motion.start),
        ...motion.moves.map(m=>hold('beat',r3(m.arrivalS+intro),r3(m.untilS+intro),m.poses,m.beat))];
      return [k,{state:'planned',origin,headingDeg,camera,durationS,windows}];
    }));
    const ok=Object.values(results).every(set=>set.state==='planned');
    return {ok,state:ok?'planned':'blocked',source:'offline',executed:false,visualConfirmed:null,
      sets:results,evidence:evidence(),
      limits:['Only a proof schedule. No dispatchable timeline, game state, camera lease, clearance or footage.',
        'One constant view per set. Samples would not establish continuous visibility or camera stability.',
        'The starting hold extends the original motion by 1.25 s. Evidence ends before completion can restore the props.'],
    };
  }
  return {into:{stage:{fixedViewPlan}}};
}
