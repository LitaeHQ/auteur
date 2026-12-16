// Read-only discovery. Keep the planner independent of api.mjs: modules are loaded while that registry is built.
// These are complementary paths, not a script, a claim of support, or permission to change the scene.
const registry = new WeakMap();
function commands(api) {
  if (registry.has(api)) return registry.get(api);
  const names = new Map(), lower = new Map();
  for (const entry of api) {
    if (entry.dynamic) continue; // a startup snapshot is not the current ext.list()
    for (const method of entry.contract?.methods || []) names.set(method, entry);
    if (/^(Entity|Ped|Vehicle|Group|Assembly)$/.test(entry.name))
      for (const [, method] of entry.sig.matchAll(/(?:^|\s)\.(\w+)\(/g)) names.set(entry.name + '.' + method, entry);
  }
  // An entry dedicated to a method takes precedence over a namespace or class listing it.
  for (const entry of api) if (!entry.dynamic) names.set(entry.name, entry);
  for (const [name, entry] of names) lower.set(name.toLowerCase(), entry);
  registry.set(api, { names, lower });
  return registry.get(api);
}

export function commandEntry(api, query) {
  const name = query.trim().replace(/\(.*$/, '');
  const { names, lower } = commands(api);
  return names.get(name) || lower.get(name.toLowerCase());
}

export function sceneRoutes(goal, plan, api) {
  const paths = [], gaps = [], replaced = new Set();
  const { names } = commands(api);
  const has = key => names.has(key);
  const tag = name => plan.tags.includes(name);
  // A native identifier isn't a sentence; e.g. GET_ENTITY_ROTATION should not suggest directing a camera.
  if (/^[A-Z0-9]+(?:_[A-Z0-9]+)+$/.test(goal.trim()) || commandEntry(api, goal))
    return { paths, gaps, replaced };
  const q = goal.toLowerCase().replace(/[-_]/g, ' ');
  const noRecording = /\b(?:without|never|avoid|do not|don['’]t|no) (?:film\w*|record\w*|video)\b/.test(q);
  const noPaint = /\b(?:without|never|avoid|do not|don['’]t|no) (?:paint\w*|recolou?r\w*|tint\w*|chang\w* (?:the |any )?(?:colou?r|material|glass|window)\w*)\b/.test(q);
  if (noRecording) { replaced.add('record'); gaps.push('Recording excluded by the request.'); }
  if (noPaint) { replaced.add('paint'); gaps.push('Recolouring excluded by the request.'); }
  function add(topic, use, { before = [], verify = [], undo, note, replaces = [] }) {
    for (const t of replaces) replaced.add(t);
    if (!has(use)) {
      gaps.push(topic + ': no matching command in this installation.');
      return;
    }
    const path = { topic, before: before.filter(has), use, verify: verify.filter(has), note };
    if (undo && has(undo)) path.undo = undo;
    else if (undo) gaps.push(topic + ': recovery call unavailable; do not assume reversibility.');
    if (verify.length && !path.verify.length) gaps.push(topic + ': no read-back command found.');
    paths.push(path);
  }

  const shell = /\b(?:shell|clad(?:ding)?|wrap(?:ped|ping)?|enclos(?:e|ing)|surround)\b/.test(q) &&
      /\b(?:panels?|walls?|buildings?|props?|objects?|sides?|pieces?|facades?)\b/.test(q) ||
    /\b(?:made (?:out )?of|out of|built from|made from|using|from)\b/.test(q) &&
      /\b(?:cars?|vehicles?|trucks?|vans?|boats?|bikes?|buses?|drivable|driveable)\b/.test(q) &&
      /\b(?:buildings?|houses?|panels?|skyscrapers?|walls?|facades?|towers?|bricks?)\b/.test(q);
  const panes = /\b(?:windows?|glass|panes?)\b/.test(q);
  const materialWords = /\b(?:materials?|shaders?|emissive|textures?|swatches?|palette)\b/.test(q);
  const material = materialWords || tag('paint') && (shell || /\b(?:facades?|kiosks?|props?|buildings?|walls?|panels?|houses?|instances?|copies|towers?)\b/.test(q) ||
    panes && plan.constraints.subject !== 'vehicle');
  const applyPaint = !noPaint && (tag('paint') || /\b(?:palette|chang\w*|swap\w*|replace|apply|set)\b/.test(q));
  const angles = /\b(?:angles|multiple views|multi angle|turntable|storyboard|all sides|each side|shot list|several views)\b/.test(q);
  const frame = angles || /\b(?:occlu\w+|obstruct\w*|visible|visibility|on screen|in (?:the )?(?:shot|frame|view)|framing|silhouette|coverage|clipping|line of sight)\b/.test(q);
  const cast = /\b(?:rehears\w*|choreograph\w*|cues?|checkpoints?|dancers?|synchroni[sz]\w*)\b/.test(q) ||
    (tag('activity') && (tag('sequence') || /\b(?:cast|actors|together)\b/.test(q)));
  const engineScene = /\b(?:anim(?:ation)? ?scene|engine scene|scene roles?|role bindings?|cast bindings?)\b/.test(q) || tag('scene') && !cast;
  const film = /\b(?:film\w*|video|mp4|movie|footage|record(?:ing)? (?:the |a )?(?:clip|scene|sequence|action|it|result))\b/.test(q);

  const compareFrames = /\b(?:pixel\w*|before and after|screen changes?|tones?|luma|brightness|shadows?|fresh frames?|image diff\w*|exposure)\b/.test(q);
  const parts = /\b(?:parts?|pieces?|panels?|props?|models?|buildings?)\b/.test(q) &&
    /\b(?:find|choose|pick|source|catalog\w*|match\w*|search|suitable|select)\b/.test(q);

  // A route preview and an observation are not permission to give the driver a new task.
  const trip = /\b(?:journey|road trip|waypoints?|cars?|vans?|trucks?|vehicles?|drive|drives|driving|driver|chauffeur|taxi|cab|passenger)\b/.test(q) &&
    /\b(?:journey|road trip|route|waypoints?|stops?|arriv\w*|destination|drop off|drive me|drive us|via|checkpoints?)\b/.test(q);
  if (trip && !shell) {
    const observe = /\b(?:watch|observe|monitor|track|check (?:if|whether)|follow my|time my|my drive|i drive|i am driving|i['’]m driving|without driving|do not drive|don['’]t drive|read only)\b/.test(q);
    const order = /\b(?:drive me|drive us|npc|chauffeur|taxi|cab|(?:have|tell|ask) (?:the |my )?driver)\b/.test(q);
    const use = observe ? 'journey.watch' : !order || /\b(?:plan|preview|offline|preflight)\b/.test(q) ? 'journey.plan' : 'journey.drive';
    add('Journey', use, use === 'journey.plan' ? { note: 'Validate stops in order. A valid plan does not establish road access or arrival.' } :
      { before: ['journey.plan', 'Vehicle.driver'], verify: ['Entity.pos', 'Entity.speed'],
        note: (observe ? 'Read only; no driving orders.' : 'NPC already at the wheel. Replaces its task; no position or task undo.') +
          ' Check arrived, reached and the final dwell; speed alone is not arrival.' });
  }
  const lighting = /\b(?:lighting|time of day|golden hour|dawn|sunrise|sunset|dusk|twilight|day and night|day vs night|neon rain)\b/.test(q);
  if (lighting) {
    const preview = /\b(?:plan|list|preview|offline|without changing|do not change|don['’]t change|read only)\b/.test(q);
    add('Lighting', preview ? 'game.lightPlan' : 'game.lightStudy', preview ?
      { note: 'Preview times and weather without changing the scene.' } :
      { before: ['game.lightPlan'], verify: ['game.clock', 'game.weather', 'capture.observe'],
        note: 'Keep the camera fixed. Check restore.state and review the pictures. Omit weather to preserve overrides.' });
  } else if (/\b(?:weather|rain(?:ing|y)?|fog(?:gy)?|thunder(?:storm)?|sunny|overcast|drizzle|hail)\b/.test(q))
    add('Weather', 'game.weather', { before: ['game.snapshot'], verify: ['game.weather'], undo: 'game.restore',
      note: 'Read the shown variant after the transition. Restore only weather.' });
  if (shell) {
    add('Shell', 'place.around', { before: ['spatial.box', has('prefab.parts') ? 'prefab.parts' : 'facts.query', 'spawn.model'],
      verify: ['spatial.relation', 'shot'], undo: 'place.undo', replaces: ['build', 'placement', 'spatial'],
      note: 'One entity per face. Recheck after moving and turning. Undo in the same script.' });
  } else if (/\b(?:flush|align\w*|snap(?:s|ped|ping)?|scale to fit|fit against|fit onto)\b/.test(q) || tag('placement') && !/\b(?:camera|pan|orbit|film|circle)\b/.test(q)) {
    const point = /\b(?:bones?|joints?|points?|coordinates?|anchors?)\b/.test(q);
    add('Placement', point ? 'place.snap' : 'place.fit', { before: [point ? 'spatial.points' : 'spatial.box'],
      verify: ['spatial.relation', 'shot'], undo: 'place.undo', replaces: ['placement', 'spatial'],
      note: point ? 'Snap to a point or a named parent bone. Check position error.' : 'Use face, not region. Check measured gap, overlap and rotation.' });
  }
  if (parts && !shell && has('prefab.parts'))
    add('Parts', 'prefab.parts', { verify: ['spatial.box', 'shot'],
      note: 'Match target metres and material first. Verify streamed parts; closest is not a match.' });
  if (material && !applyPaint) {
    add('Inspect materials', 'Entity.materials', { verify: ['shot'], replaces: ['paint'],
      note: 'Inspect shader roles and instance scope. Parameters alone do not prove visible colour.' });
  } else if (material) {
    const palette = has('materials.palette') && has('materials.undoPalette');
    add('Material', palette ? 'materials.palette' : 'Entity.setMaterial', { before: ['Entity.materials'],
      verify: ['Entity.materials', 'capture.observe', 'shot'], undo: palette ? 'materials.undoPalette' : 'Entity.restoreMaterials', replaces: ['paint'],
      note: palette ? 'Preview first; compare an untouched instance. Inspect pixels for colour.' :
        'Require scope: "instance". Check another copy and inspect pixels for colour.' });
  } else if (!noPaint && panes && tag('paint') && plan.constraints.subject === 'vehicle') {
    add('Window tint', 'Vehicle.windowTint', { before: ['Vehicle.snapshot'], verify: ['Vehicle.customs', 'shot'],
      undo: 'Vehicle.restore', replaces: ['paint'], note: 'Catalogue tints only; inspect the actual colour.' });
  }
  if (shell && /\b(?:drive\w*|driving|drivable|driveable|steer\w*)\b/.test(q))
    add('Drive test', 'me.enter', { verify: ['Vehicle.driver', 'Entity.pos', 'Entity.heading', 'journey.watch'], undo: 'me.leave',
      note: 'A driver seat is not motion. Compare positions and headings over the turn.' });

  if (engineScene) {
    const checkCast = has('anim.scene.planCast');
    add('Engine scene', 'anim.scene.play', { before: ['anim.scene.recipe', 'anim.scene.planCast'], verify: ['capture.sheet'],
      replaces: ['scene', 'activity'], note: checkCast ? 'Pass roles and checkCast: true. Read cast.state; bindings do not prove visible interaction.' :
        'Bind by roles, not cast. Inspect origin, warnings and playback; review the pictures.' });
  } else if (cast) {
    add('Choreography', 'anim.sequence', { before: ['anim.resolve', 'anim.rehearse'], verify: ['capture.sheet'],
      replaces: ['activity', 'sequence'], note: 'Use named actors and timed cues. Check playback at checkAt, then inspect cleanup.' });
  }
  if (tag('layer') && /\b(?:body|blend\w*|animation|anim|wave|clip|gesture|walking|running|secondary|additive)\b/.test(q)) {
    add('Layer', 'anim.layer', { before: ['anim.clips'], verify: ['anim.layers', 'capture.sheet'], undo: 'anim.stopLayer',
      replaces: ['layer', 'activity'], note: 'Supply dict, clip and layer; read back named pairs. Playback does not prove a partial-body effect.' });
  }

  const move = /\b(?:orbit\w*|circle around|spin around|360|turntable)\b/.test(q) ? 'cam.orbit' :
    /\b(?:push in|dolly|pull out|zoom in)\b/.test(q) ? 'cam.push' :
    /\b(?:fly ?(?:over|by|past)|aerial pass|crane shot)\b/.test(q) ? 'cam.flyover' :
    /\b(?:establishing shot|wide shot|skyline)\b/.test(q) ? 'cam.establish' :
    /\b(?:timeline|keyframes?|camera (?:move|path|sweep)|tracking shot|pan around|pan across)\b/.test(q) ? 'timeline.start' : null;
  if (move)
    add('Camera', move, { before: move === 'timeline.start' ? ['timeline.probe'] : [], verify: ['capture.sheet'],
      replaces: ['camera', 'sequence', 'placement'], note: 'Review the full path, not just its endpoints. Stop any running timeline in finally.' });
  if (compareFrames && has('capture.observe'))
    add('Pixels', 'capture.observe', { before: ['capture.status'], verify: ['shot'],
      note: 'Compare fresh frames with the same camera pose and region. A delta cannot identify its cause.' });
  if (frame || shell || material) {
    const inspect = has('cam.inspect') && (angles || shell || material);
    add('Framing', inspect ? 'cam.inspect' : 'spatial.inShot', { verify: inspect ? ['spatial.inShot', 'shot'] : ['shot'],
      replaces: ['camera', 'spatial'], note: inspect ? 'For stationary subjects request pictures: true. Inspect every angle; projections are estimates.' :
        'Check occlusion and inspect actual frames; bounds alone do not prove visibility.' });
  }
  if (film && !noRecording)
    add('Recording', 'capture.start', { verify: ['capture.stop'], replaces: ['record', 'camera'],
      note: 'Start before the action; stop in finally. Review the saved clip and its contact sheet.' });
  const fix = /\b(?:correct\w*|retry|fix|try again|adjust\w*)\b/.test(q);
  if (fix)
    add('Correction', 'intent.correct', { before: ['intent.journal', 'intent.expect'], verify: ['intent.expect', 'shot'],
      undo: 'intent.undo', replaces: ['verify', 'undo'], note: names.get('intent.correct')?.sig.includes('keepBest') ?
        'Journal each change before making it. Use keepBest: true and inspect rollback failures.' :
        'Record before fixing. Bound retries, inspect remaining failures and verify restoration.' });
  else if (tag('verify') || /\b(?:readback|before and after|confirm|compare)\b/.test(q))
    add('Check', 'intent.expect', { verify: ['shot'], replaces: ['verify'],
      note: 'Supply readings and explicit expectations. Report unconfirmed effects separately.' });
  if (!fix && (tag('undo') || /\b(?:restore|rollback|clean ?up|reset the scene)\b/.test(q)))
    add('Recovery', 'intent.journals', { verify: ['intent.expect'], undo: 'intent.undo', replaces: ['undo'],
      note: 'Only journalled changes can be replayed. Keep each operation’s own token and check for failures.' });
  if (/\b(?:reus\w*|teach|macro|next time|save (?:a |the |this )?(?:recipe|routine|command|call))\b/.test(q) || !engineScene && /\brecipes?\b/.test(q))
    add('Reuse', 'ext.define', { before: ['ext.list', 'ext.source'], verify: ['ext.list'],
      note: 'Inspect trusted code before reuse. Save only with a check that exercises the call.' });
  return { paths, gaps, replaced };
}

// Keep the first view short and complete. game.routes exposes the entire structured list.
export function routeLines({ paths, gaps }) {
  const lines = [...gaps];
  for (const { topic, use, before, verify, undo, note } of paths)
    lines.push(topic + ': ' + [...before, use].join(' → ') +
      (verify.length ? '; inspect ' + verify.join(', ') : '') + (undo ? '; undo ' + undo : '') + '. ' + note);
  return lines;
}
