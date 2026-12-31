// An existing game prop with an authored emitter. This does not create an aimable light.
import { randomUUID } from 'node:crypto';
import { hex, modelKey } from '../../natives.mjs';

const MODEL = 'mint_light_hangingbulb_01b';
const HASH = hex(modelKey(MODEL));
const PART = 'lamp';
const BLACK = [0,0,0];
const fields = ['at','camera','colour','target','control','settleMs','storyMode'];
const example = 'const spec={at:[5,9,3],camera:12,colour:[255,0,128],target:[.2,.3,.4,.7],control:[.6,.3,.8,.7]}; ';
export const api = [{
  name: 'practical.plan', sig: 'practical.plan({at,camera: number,colour,target: list,control: list,settleMs=600,storyMode?})',
  returns: '{state:"planned",fixture,at,camera,emitterRgb,sequence,limitations}', tags: ['practical','prop lamp','lighting','lamp','off-on-off'],
  summary: 'Offline plan for one temporary practical lamp with a built-in emitter. at is world XYZ; camera is the ID of an explicitly held static camera. colour is non-grey [r,g,b] integers 0–255 (the smallest channel becomes 0, the largest 255). target and control are disjoint normalized [left,top,right,bottom] rectangles on stationary matte surfaces, excluding the fixture. A plan does not check the site, render, or alter anything.',
  example: example + 'return practical.plan(spec)',
}, {
  name: 'practical.take', sig: 'await practical.take({at,camera: number,colour,target: list,control: list,storyMode:true,settleMs=600})',
  returns: '{ok,state,source,fixture,stage?,frames,measurement?,cleanup,reason?,visualConfirmed:null}',
  required: ['state','cleanup','visualConfirmed'], changes: 'temporarily places and recolours one new prop lamp, attaches at most three pictures, then removes that lamp',
  tags: ['practical','prop lamp','set dressing','local lighting','before and after','cleanup','lamp'],
  summary: 'Stage a temporary real lamp prop at a clear, loaded site in offline Story Mode at night. Hold and lease a static camera first. Before staging, confirm a usable capture window, stable conditions and the same held camera. Three fresh images use that same window and camera and off → colour → off commands; compare independent target and control patches. Placement is read back, emitter colour has no getter, and missed/reset-inconclusive or cleanup failure cannot be a pass. No clock/weather/player/previous fixtures are changed. This does not aim a beam, set shadows, or certify visible illumination. No live pictures in the simulator.',
  example: example + 'return await practical.take({...spec,storyMode:true})',
}];

const finite = (n,l,h) => Number.isFinite(n) && n >= l && n <= h;
const vec = (v,len,l,h) => Array.isArray(v) && v.length === len && Array.from(v).every(n => finite(n,l,h));
const xyz = v => vec(v,3,-1e6,1e6);
const crop = b => vec(b,4,0,1) && b[0] < b[2] && b[1] < b[3];
const intersects = (a,b) => a[0]<b[2] && b[0]<a[2] && a[1]<b[3] && b[1]<a[3];
const distance = (a,b) => Math.hypot(...a.map((v,i)=>v-b[i]));
const handle = h => typeof h === 'string' && /^0x[\da-f]{1,16}:0x[\da-f]{1,16}$/i.test(h) &&
  h.split(':').some(v=>BigInt(v)!==0n) ? h.split(':').map(hex).join(':') : null;
const equal = (a,b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((n,i)=>n===b[i]);
const samePose = (a,b) => a.camId === b.camId && equal(a.pos,b.pos) && equal(a.rot,b.rot) && a.fov === b.fov;
const buildScope = h => h?.protocol >= 4 && Number.isSafeInteger(h.pid) && h.pid > 0 &&
  Number.isSafeInteger(h.game_build) && typeof h.instance === 'string' && h.instance &&
  typeof h.simulator === 'boolean' ? [h.pid,h.instance,h.game_build,h.simulator] : null;
const hour = ({hours,minutes}) => Number.isInteger(hours) && Number.isInteger(minutes) &&
  finite(hours,0,23) && finite(minutes,0,59) ? hours*60+minutes : -1;
const night = n => n >= 21*60 || (n >= 0 && n < 5*60);
const verified = r => r?.ok === true && r.state === 'verified';
const rendered = c => c?.rendering === true && c?.exists === true && Number.isSafeInteger(c.camId) &&
  c.camId >= 0 && xyz(c.pos) && xyz(c.rot) && finite(c.fov,1,179);
const usableWindow = w => w?.exists === true && w.visible === true && w.minimized === false && w.cloaked === false &&
  typeof w.hwnd === 'string' && /^0x[\da-f]{1,16}$/i.test(w.hwnd) && BigInt(w.hwnd) !== 0n &&
  [w.width,w.height].every(n=>Number.isSafeInteger(n) && n > 0);
const sameWindow = (a,b) => a.hwnd === b.hwnd && a.width === b.width && a.height === b.height;

export function install({E,s,req,globals,sleep,GtaError,log=()=>{}}) {
  const fail = why => { throw new GtaError('practical: ' + why); };
  const require = (ok,why) => { if (!ok) fail(why); };
  let busy = false;

  function plan(spec) {
    require(spec && typeof spec === 'object' && !Array.isArray(spec) && Object.keys(spec).every(k=>fields.includes(k)),
      'expected at, camera, colour, target, control and optional settleMs/storyMode');
    const {at,camera,colour,target,control,settleMs=600,storyMode} = spec;
    require(xyz(at) && Number.isSafeInteger(camera) && camera >= 0, 'use world XYZ and a nonnegative camera ID');
    require(vec(colour,3,0,255) && Array.from(colour).every(Number.isInteger) && Math.min(...colour)<Math.max(...colour),
      'use three non-grey integer RGB channels from 0 to 255');
    require(crop(target) && crop(control) && !intersects(target,control),'use two non-overlapping normalized rectangles');
    require(Number.isInteger(settleMs) && finite(settleMs,250,1250), 'settleMs must be 250–1250');
    require(storyMode === undefined || storyMode === true, 'this operation is restricted to offline Story Mode');
    const min = Math.min(...colour), max = Math.max(...colour);
    return {state:'planned',fixture:MODEL,at:[...at],camera,emitterRgb:colour.map(x=>Math.round((x-min)*255/(max-min))),
      target:[...target],control:[...control],settleMs,sequence:['off','colour','off'],
      limitations:'Loaded night-time site and fixed camera required. This fixture has no emitter getter or beam control.'};
  }

  async function take(spec) {
    const p = plan(spec);
    const scope = buildScope(s.h);
    require(!s.offline && scope, 'a connected protocol-4 addon with a known session is required');
    require(s.h.simulator || spec.storyMode === true, 'confirm offline Story Mode explicitly');
    require(!busy,'another practical take is active');
    busy = true;
    const source = s.h.simulator ? 'simulator' : 'game';
    const out = {ok:false,state:'blocked',source,fixture:MODEL,frames:[],cleanup:{state:'not-needed',ok:true},visualConfirmed:null};
    const name = 'practical-' + randomUUID();
    let candidate, journal, cleanupLabel, attempted = false;
    let referenceView, referenceWindow, referenceClock, referenceWeather;
    let phase = 'preflight';
    function session() {
      require(equal(scope,buildScope(s.h)) && equal(scope,buildScope(E.bridge.hello)), 'addon instance changed');
    }
    async function read(op,params={}) {
      session();
      const r = await req(op,params,{timeout:3500});
      session();
      return r;
    }
    async function fixed() {
      const r = await read('camera.status');
      const c = r?.value;
      require(verified(r) && rendered(c) && c.camId === p.camera && c.leaseHeld === true &&
        typeof c.leaseOwner === 'string' && c.leaseOwner.length, 'the nominated camera must be leased and rendering');
      if (referenceView) require(samePose(c,referenceView) && c.leaseOwner === referenceView.leaseOwner, 'camera pose or owner changed');
      else referenceView = {camId:c.camId,pos:[...c.pos],rot:[...c.rot],fov:c.fov,leaseOwner:c.leaseOwner};
      require(distance(p.at,c.pos) <= 35, 'the lamp must be within 35 m of the fixed camera');
    }
    async function conditions() {
      const t = await globals.game.clock(), w = await globals.game.weather();
      session();
      const n = hour(t ?? {});
      require(night(n),'use an already loaded night-time site (21:00–04:59); no clock change was requested');
      require(w?.state === 'verified' && w.transitioning === false && Number.isInteger(w.hash) &&
        w.hash !== 0 && w.hash === w.nextHash, 'stable weather could not be read');
      if (referenceClock !== undefined) require((n-referenceClock+1440)%1440 <= 4 && w.hash === referenceWeather, 'clock or weather drifted during the take');
      else { referenceClock = n; referenceWeather = w.hash; }
    }
    async function inspect(h) {
      const r = await read('entity.inspectMany',{entities:[h]});
      const rows = r?.value?.entities;
      require(verified(r) && Array.isArray(rows) && rows.length === 1 && !rows[0]?.error &&
        handle(rows[0]?.handle) === h, 'could not read the exact fixture identity');
      return rows[0];
    }
    function matches(x,r) {
      return x.exists === true && x.id === r.id && x.model === HASH && x.kind === 'object' &&
        x.owner === 'auteur' && x.source === 'assembly' && Array.isArray(x.tags) &&
        ['assembly:'+r.assembly,'assemblyName:'+name,'assemblyRoot','part:'+PART].every(t=>x.tags.includes(t));
    }
    function absent(x,r) {
      return x.exists === false && (x.id === r.id || handle(x.id) === r.h);
    }
    async function remove(r) {
      const x = await inspect(r.h);
      if (absent(x,r)) return true;
      require(matches(x,r), 'fixture identity no longer matches; nothing deleted');
      await read('entity.delete',{entity:r.h,force:false,ownedOnly:true});
      require(absent(await inspect(r.h),r),'fixture removal not confirmed');
      return true;
    }
    async function onMark() {
      const x = await inspect(candidate.h);
      require(matches(x,candidate) && xyz(x.pos) && distance(x.pos,p.at) <= .15 && x.attached === false,
        'the owned fixture is missing, moved, attached or changed');
      return {id:x.id,pos:[...x.pos],positionRead:true};
    }
    function sent(settings,want) {
      const l = settings?.lights;
      // An addon that reads the lamps back says confirmed; an older one only what it sent.
      const readBack = l?.confirmed === true && Array.isArray(l.read) && l.read.length > 0 && equal(l.asked,want);
      require(readBack || l?.confirmed === null && equal(l.asked,want) && vec(l.sent,3,0,1) &&
        l.sent.every((n,i)=>Math.abs(n-want[i]/255)<=.001), 'emitter dispatch receipt missing or different');
    }
    async function set(rgb) {
      await conditions();
      await onMark();
      await fixed();
      const r = await read('assembly.part',{assembly:candidate.assembly,part:PART,lights:rgb});
      const x = r?.value;
      require(r?.ok === true && ['partial','verified'].includes(r.state) &&
        x?.assembly === candidate.assembly && x.part === PART && handle(x.handle) === candidate.h,
        'emitter dispatch did not refer to this fixture');
      sent(x.settings,rgb);
    }
    async function observe(phase,previous) {
      await sleep(p.settleMs);
      await conditions();
      await onMark();
      await fixed();
      const report = await globals.capture.observe({frames:1,overlay:false,...(previous?{previous}:{})});
      const f = report?.frames?.[0];
      require(report?.state === 'captured' && report.via === 'helper' && report.attached === 1 && f?.fresh === true &&
        (previous ? f.repeated === false : f.repeated === null) && Array.isArray(f.issues) && f.issues.length === 0 && f.overlay?.included === false &&
        f.camera?.status === 'verified' && rendered(f.camera) && samePose(f.camera,referenceView) &&
        usableWindow(f.window) && sameWindow(f.window,referenceWindow) &&
        Number.isSafeInteger(f.image) && Number.isFinite(f.clockMs) &&
        (!previous || (f.delta?.poseChanged === false && !f.delta.skipped &&
          f.clockMs > previous.frames[0].clockMs && f.image > previous.frames[0].image)),
        'fresh fixed-camera capture not confirmed');
      await fixed();
      await onMark();
      await conditions();
      if (!previous) {
        const toPixels = ([l,t,r,b]) => [Math.floor(l*f.width),Math.floor(t*f.height),Math.ceil(r*f.width),Math.ceil(b*f.height)];
        const boxes = [p.target,p.control].map(toPixels);
        require(Number.isInteger(f.width) && Number.isInteger(f.height) && !intersects(...boxes) &&
          boxes.every(([l,t,r,b])=>(r-l)*(b-t)>=16),'target and control need separate usable image regions');
      }
      out.frames.push({phase,image:f.image,clockMs:f.clockMs});
      return report;
    }
    try {
      session();
      await fixed();
      // Simulator can stage prop entities, but can't contribute pictures of the live game.
      if (source !== 'game') { out.reason = 'simulator cannot supply live practical-light evidence'; return out; }
      await conditions();
      require((await globals.capture.status())?.built === true, 'capture helper is not built');
      session();
      const prior = await read('ledger.list',{includeGone:true});
      require(Array.isArray(prior?.entities) && prior.entities.length <= 8192 &&
        !prior.truncated && prior.entities.every(x=>typeof x.id === 'string' && handle(x.handle)),
        'could not establish prior entity identities');
      const ids = new Set(prior.entities.flatMap(x=>[handle(x.handle),x.id]));
      // Being installed is not proof the helper can currently see a usable game window.
      // This metadata check attaches nothing; the off/on/off stills remain independent evidence.
      let window;
      try { window = (await globals.capture.windows())?.window; }
      catch { fail('capture helper could not read the game window'); }
      session();
      require(usableWindow(window),'a visible, unminimized game window is required');
      referenceWindow = {hwnd:window.hwnd,width:window.width,height:window.height};
      await conditions();
      await fixed(); // Last read before staging: the nominated lease and pose must still match.
      phase = 'stage';
      attempted = true;
      out.cleanup = {ok:false,state:'uncertain',take:name};
      log('practical.take: staging ' + name + '; reconcile if the build reply is lost');
      const response = await req('assembly.build',{name,at:p.at,root:{name:PART,kind:'object',model:MODEL,
        lights:BLACK,collision:false,frozen:true},parts:[]},{timeout:20000});
      session();
      const v = response?.value;
      const item = v?.parts?.[0];
      const h = handle(item?.handle);
      require(response?.ok === true && ['partial','verified'].includes(response.state) && v?.name === name &&
        /^asm\d+$/.test(v.assembly) && v.ofParts === 1 && v.parts?.length === 1 && item?.name === PART &&
        item.model === MODEL && item.kind === 'object' && item.made === true && item.exists === true && h &&
        h === handle(v.root) && /^obj:\d+$/.test(item.id) && !ids.has(item.id) && !ids.has(h),'fresh fixture receipt could not be proven');
      candidate = {h,id:item.id,assembly:v.assembly};
      const j = globals.intent.journal(name);
      cleanupLabel = 'remove temporary lamp ' + candidate.id;
      j.add(cleanupLabel,()=>remove(candidate));
      journal = j;
      log('practical.take: ' + name + ' scoped cleanup ' + journal.token);
      out.cleanup = {ok:false,state:'pending',take:name,receipt:{assembly:candidate.assembly,id:candidate.id},undo:journal.token};
      out.stage = await onMark();
      require(item.settings?.collision?.confirmed === true && item.settings.collision.read === false,
        'collision setting not confirmed; stop before lighting');
      sent(item.settings,BLACK);
      phase = 'baseline';
      const before = await observe('off',null);
      phase = 'colour';
      await set(p.emitterRgb);
      const after = await observe('colour',before);
      phase = 'return';
      await set(BLACK);
      const restored = await observe('off',after);
      phase = 'measurement';
      const m = globals.capture.colourChange({before,after,restored,target:p.target,control:p.control,
        colour:p.emitterRgb.map(n=>n/255)});
      out.measurement = {state:m?.state ?? 'partial',score:Number.isFinite(m?.score)?m.score:null,
        isolatedGain:m?.isolatedGain === true,backToBaseline:m?.backToBaseline === true};
      require(m?.state === 'measured' && m.isolatedGain === true && m.backToBaseline === true &&
        Number.isFinite(m.score) && Array.isArray(m.issues) && m.issues.length === 0,
        'target-only hue gain and return to baseline not both measured');
    } catch (e) {
      out.reason = e instanceof GtaError && e.message.startsWith('practical: ') ? e.message.slice(11) : phase + ' unavailable';
    } finally {
      if (candidate) {
        try {
          if (journal) {
            const result = await globals.intent.undo(journal.token);
            require(result?.ok === true && result.undone?.includes(cleanupLabel),'retry scoped cleanup; removal not confirmed');
          } else await remove(candidate);
          out.cleanup = {ok:true,state:'verified-absent'};
        } catch { out.cleanup = {...out.cleanup,take:name,ok:false,state:'unconfirmed'}; }
      }
      busy = false;
    }
    if (attempted) out.state = 'partial';
    if (!out.cleanup.ok) out.reason ??= 'fixture cleanup not confirmed';
    if (!out.reason && out.cleanup.ok && out.measurement?.isolatedGain) {
      out.ok = true;
      out.state = 'measured';
    }
    return out;
  }

  return {globals:{practical:{plan,take}}};
}
