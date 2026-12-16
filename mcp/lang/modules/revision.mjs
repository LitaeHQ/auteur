// Compare named marks, not entity handles. Nothing here resolves a subject or writes a pose.
const example = 'const plan = x => blocking.plan({origin:[0,0,0],marks:{left:{offset:[-2,0,0]},right:{offset:[2,0,0]},lead:{offset:[0,x,0]}}}); ' +
  'const r = revision.compare(plan(4),plan(2),{anchors:["left","right"]}); ';
export const api = [{
  name: 'revision.compare', sig: 'revision.compare(reference, candidate, {anchors?, tolM=0.1, tolDeg=3, pairStart=0}={})',
  returns: '{state:"compared"|"partial", source:"provided", alignment, roles, spacing, beforeEdit, executed:false, visualConfirmed:null}',
  tags: ['revision','compare layouts','cast change','staging','spacing','formation','blocking','correction','shifted','shrunk','restage','offline'],
  summary: 'Compare two blocking.plan or blocking.check results, or {marks:{role:{pos:[x,y,z],headingDeg?,radiusM?}}}. World axes by default. To compare across sets, name 2+ stable anchors to remove shared translation and yaw, NOT scale. Optionally add cast:{role:stableLabel} to each input to flag switched or ambiguous roles. Handles are ignored. Inspect spacing and roles; restore suggestions are signed offsets from candidate back to reference in candidate world axes, not commands. No game calls, identity or visual proof. See docs/revision.md.',
  example: example + 'return r',
}];

export const checks = [{
  name: 'revision: distinguish tighter spacing from a stage shift',
  code: example + 'return r.state==="compared" && r.roles.lead.restore.offsetM[1]===2 && r.spacing.changed===2 && !r.executed',
}];

const rad = Math.PI / 180;
const subtract = (a,b) => a.map((n,i) => n-b[i]);
const distance = (a,b) => Math.hypot(...subtract(a,b));
const signed = degrees => ((degrees % 360 + 540) % 360) - 180;
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const number = x => Number.isFinite(x) && Math.abs(x) <= 1e6;
const over = (x,tol) => Math.abs(x) > tol + 1e-9;

// All anchors must agree. Don't silently refit to a convenient subset, rescale,
// mirror, or fall back to world coordinates if registration fails.
function register(a,b,anchors,tolM) {
  if (!anchors.length) return {mode:'world', yawDeg:0, shiftM:[0,0,0]};
  const refused = reason => ({mode:'unresolved',anchors,reason});
  for (const role of anchors) {
    if (!a[role]?.pos || !b[role]?.pos || binding(a,b,role)) return refused('unresolved anchor: '+role);
  }
  const center = rows => [0,1,2].map(i => anchors.reduce((n,k) => n+rows[k].pos[i],0)/anchors.length);
  const old = center(a), now = center(b);
  let dot=0, cross=0, span=0;
  for (const [i,k] of anchors.entries()) {
    const [x,y] = subtract(a[k].pos,old), [u,v] = subtract(b[k].pos,now);
    dot += x*u+y*v;
    cross += x*v-y*u;
    for (const j of anchors.slice(i+1)) {
      const d = rows => distance(rows[k].pos.slice(0,2),rows[j].pos.slice(0,2));
      const p=d(a), q=d(b);
      if (over(p-q,tolM)) return refused('anchor spacing changed: '+k+' / '+j);
      span = Math.max(span,Math.min(p,q));
    }
  }
  if (span < Math.max(.25,4*tolM) || Math.hypot(dot,cross) < 1e-9)
    return refused('anchors too close or yaw indeterminate');
  const yawDeg = Math.atan2(cross,dot)/rad;
  const shiftM = subtract(now,rotate(old,yawDeg));
  const transform = {mode:'anchors',anchors,yawDeg,shiftM};
  const maxErrorM = Math.max(...anchors.map(k => distance(project(a[k].pos,transform),b[k].pos)));
  if (over(maxErrorM,tolM)) return refused('anchor positions inconsistent with one rigid stage');
  return {...transform,maxErrorM};
}
function rotate([x,y,z],yawDeg) {
  const c=Math.cos(yawDeg*rad), s=Math.sin(yawDeg*rad);
  return [x*c-y*s,x*s+y*c,z];
}
const project = (pos,t) => rotate(pos,t.yawDeg).map((v,i) => v+t.shiftM[i]);

// The caller can supply stable cast labels but never establish identity by proximity,
// an identical model or the reuse of a handle. Missing labels matter in BOTH directions.
function binding(a,b,role) {
  const before = a[role]?.label, after = b[role]?.label;
  const owners = (rows,label) => Object.keys(rows).filter(k => rows[k].label===label);
  if (a[role]?.missingLabel || b[role]?.missingLabel) return {reason:'missing cast label'};
  if (!before && !after) return null;
  for (const actor of [before,after]) {
    if (actor && (owners(a,actor).length>1 || owners(b,actor).length>1)) return {reason:'ambiguous cast label'};
  }
  if (!after) return {previousNowAt:owners(b,before)[0]??null};
  if (!before) return {replacementFrom:owners(a,after)[0]??null};
  if (before===after) return null;
  return {reason:'cast changed', previousNowAt:owners(b,before)[0]??null, replacementFrom:owners(a,after)[0]??null};
}

// Pair distances are meaningful even if the global coordinate frames cannot be aligned.
function pairs(a,b,roles,tolM,pairStart) {
  const common = roles.filter(k => a[k]?.pos && b[k]?.pos);
  const changes = [];
  for (const [i,left] of common.entries()) {
    for (const right of common.slice(i+1)) {
      const beforeM=distance(a[left].pos,a[right].pos), afterM=distance(b[left].pos,b[right].pos);
      const deltaM=afterM-beforeM;
      if (over(deltaM,tolM)) changes.push({roles:[left,right], beforeM,afterM,deltaM});
    }
  }
  changes.sort((x,y) => Math.abs(y.deltaM)-Math.abs(x.deltaM));
  return {compared:common.length*(common.length-1)/2, changed:changes.length,
    rows:changes.slice(pairStart,pairStart+6), next:pairStart+6<changes.length ? pairStart+6 : null};
}

export function install({GtaError}) {
  const need = (condition,message) => { if (!condition) throw new GtaError('revision.compare: '+message); };
  function layout(input,label,checkCast) {
    need(record(input) && (Object.hasOwn(input,'marks') !== Object.hasOwn(input,'roles')),label+' needs either marks or roles');
    const plan = Object.hasOwn(input,'marks'), map = plan ? input.marks : input.roles;
    const states = plan ? ['planned','blocked'] : ['verified','partial'];
    need(input.state===undefined || states.includes(input.state),label+' needs a blocking plan, check or plain marks');
    need(input.ok===undefined || typeof input.ok==='boolean',label+' invalid ok flag');
    need(record(map) && Object.keys(map).length>=1 && Object.keys(map).length<=16,label+' needs 1–16 roles');
    if (input.cast!==undefined) {
      need(record(input.cast) && Object.keys(input.cast).every(k => Object.hasOwn(map,k)),label+' cast needs known roles');
    }
    const rows = Object.create(null);
    for (const [k,row] of Object.entries(map)) {
      need(/^[A-Za-z][\w-]{0,47}$/.test(k) && !(k in Object.prototype) && k!=='then' && record(row),'invalid role '+k);
      const {pos,headingDeg,radiusM} = row;
      // A real blocking.check can report ok:false for a readable but displaced actor.
      // Other failed observations must not contribute stale coordinates to the fit.
      const offMark = !plan && row.reason===undefined && number(row.posErrorM) &&
        row.posErrorM>=0 && number(row.headingErrorDeg) && row.headingErrorDeg>=0;
      const missing = (row.ok===false && !offMark) || row.exists===false || !!row.error;
      need(missing || (Array.isArray(pos) && pos.length===3 && [...pos].every(number)),
        label+'.'+k+' needs pos [x,y,z]; use blocking.plan(spec) first');
      need(headingDeg===undefined || number(headingDeg),'expected finite headingDeg');
      need(radiusM===undefined || (number(radiusM) && radiusM>0),'expected positive radiusM');
      const actor = input.cast && Object.hasOwn(input.cast,k) ? input.cast[k] : undefined;
      need(actor===undefined || (typeof actor==='string' && actor.trim()===actor && actor.length>=1 && actor.length<=64),
        'cast labels must be nonempty strings up to 64 characters');
      rows[k]={pos:missing ? null : [...pos], headingDeg,radiusM,label:actor};
      if (checkCast && !actor) rows[k].missingLabel = true;
    }
    return rows;
  }

  function compare(reference,candidate,opts={}) {
    need(record(opts) && Object.keys(opts).every(k => ['anchors','tolM','tolDeg','pairStart'].includes(k)),'invalid options');
    const {anchors,tolM=.1,tolDeg=3,pairStart=0} = opts;
    need(number(tolM) && tolM>=0 && tolM<=2 && number(tolDeg) && tolDeg>=0 && tolDeg<=45,
      'use tolM in 0..2 and tolDeg in 0..45');
    need(Number.isInteger(pairStart) && pairStart>=0 && pairStart<120,'pairStart must be 0..119');
    const checkCast = reference?.cast!==undefined || candidate?.cast!==undefined;
    const a=layout(reference,'reference',checkCast), b=layout(candidate,'candidate',checkCast);
    const names = [...new Set([...Object.keys(a),...Object.keys(b)])].sort();
    need(anchors===undefined || (Array.isArray(anchors) && anchors.length>=2 && anchors.length<=16 &&
      new Set(anchors).size===anchors.length && [...anchors].every(k => names.includes(k))),
      'choose at least two distinct named anchors or omit anchors for world coordinates');
    const alignment = register(a,b,[...(anchors??[])],tolM);
    const beforeEdit = new Set(), roles={};
    const unresolved = alignment.mode==='unresolved';
    if (unresolved) beforeEdit.add('Resample stable, widely separated anchor roles and confirm their labels.');
    const unsafeReference = reference.ok===false || ['partial','blocked'].includes(reference.state);
    if (unsafeReference) beforeEdit.add('Resolve the reference conflicts or incomplete checks before nominating corrections.');
    if (candidate.ok===false || ['partial','blocked'].includes(candidate.state))
      beforeEdit.add('Inspect the candidate problems and clearance conflicts; these offsets do not solve them.');
    for (const role of names) {
      const old=a[role], now=b[role];
      const row = roles[role] = {};
      const issue = binding(a,b,role);
      if (issue) {
        Object.assign(row,issue);
        beforeEdit.add('Confirm who occupies each mark and supply distinct cast labels in both layouts.');
      }
      if (!old || !now || !old.pos || !now.pos) {
        row.unpaired = !old ? 'candidate only' : !now ? 'reference only' : 'unreadable pose';
        beforeEdit.add('Collect both poses for each unmatched role; absence does not prove deletion.');
        continue;
      }
      if (old.radiusM!==undefined && now.radiusM!==undefined && over(now.radiusM-old.radiusM,tolM))
        row.radiusDeltaM = now.radiusM-old.radiusM;
      if (unresolved) continue;
      const delta = subtract(project(old.pos,alignment),now.pos);
      row.errorM = Math.hypot(...delta);
      const proposal = {};
      if (over(row.errorM,tolM) && !anchors?.includes(role)) proposal.offsetM=delta;
      if (old.headingDeg!==undefined) {
        if (now.headingDeg===undefined) {
          row.headingUnknown=true;
          beforeEdit.add('Read the missing headings before proposing turns.');
        } else {
          const turn=signed(old.headingDeg+alignment.yawDeg-now.headingDeg);
          row.errorDeg=Math.abs(turn);
          if (over(turn,tolDeg)) proposal.turnDeg=turn;
        }
      }
      if (!unsafeReference && !issue && Object.keys(proposal).length) row.restore=proposal;
    }
    const state=beforeEdit.size?'partial':'compared';
    beforeEdit.add('Recheck live identities and poses with blocking.check; inspect clearance and ownership, journal any edit, then verify again with fresh images.');
    return {state,source:'provided',executed:false,visualConfirmed:null,cast:checkCast?'labels':'roles only',
      alignment,roles,spacing:pairs(a,b,names,tolM,pairStart),beforeEdit:[...beforeEdit]};
  }
  return {globals:{revision:{compare}}};
}
