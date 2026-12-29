// Read-only discovery. Keep the planner independent of api.mjs: modules are loaded while that registry is built.
// These are complementary paths, not a script, a claim of support, or permission to change the scene.
import { planFor } from "../knowledge/intents.mjs";
import { productionClauses } from "./production-leads.mjs";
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

// Pick a source before a measurement. A pair of snapshots is not a continuous
// track; checking existing poses is not an instruction to place or animate.
function surveyLeads(q, { add, has, gaps, replaced }, saved) {
  const survey = /\b(?:surveys?|surroundings|scene graph|what(?:'s| is) around|who(?:'s| is) around)\b/.test(q);
  const nearby = /\b(?:nearby|nearest|closest|around me|near me|in the vicinity|within \d+ ?(?:m|metres?|meters?))\b/.test(q);
  const ask = /\b(?:which|who|what|where|how many|find|pick|identify|report|list|scan|locate|search|filter|select|show me)\b/.test(q);
  const delta = /\b(?:compare|diff|changed|moved|turned|disappeared|appeared|missing|newly seen)\b/.test(q);
  const subjects = /\b(?:pedestrians?|peds?|people|drivers?|cars?|vehicles?|objects?|props?|actors?|entities|npcs?)\b/.test(q);
  const relative = /\b(?:ahead of|in front of|beside|behind|left of|right of|driven|with (?:a )?drivers?)\b/.test(q);
  const snapshot = (delta || /\bbefore and after\b/.test(q)) && (survey || nearby);
  if (survey || nearby && (ask || delta || !/\b(?:spawn|create|place|build|put|move|remove)\b/.test(q)) || ask && relative && subjects) {
    if (snapshot) {
      add('Scene changes', 'world.changes', { before: saved ? [] : ['world.survey'],
        note: 'Supply two full surveys in order from one session. Check ambiguous identities. Not resampled is not removal; endpoints do not prove a path.' });
      if (!saved && !has('world.survey')) gaps.push('Need two compatible surveys; a scan is not a survey.');
    } else if (saved && survey) {
      add('Filter survey', 'world.select', { note: 'Use the full saved survey. Side follows the anchor, not the camera. Matches can be stale.' });
    } else if (has('world.survey')) {
      add('Surroundings', 'world.survey', { verify: ['world.select', 'Entity.inspect'],
        note: 'Check coverage and links. Filter by anchor heading, not camera. Recheck identities; a shortlist cannot prove absence or visibility.' });
      if (!has('world.select')) gaps.push('No survey filter installed. Inspect the returned links and shortlist directly.');
    } else {
      add('Nearby sample', 'world.scan', { note: 'Check truncation. No survey receipt: do not infer relationships or feed this into survey filters.' });
      gaps.push('Survey unavailable. A scan is a weaker sample, not a relationship query.');
    }
    if (/\b(?:empty|vacant|unoccupied|passenger seats?)\b/.test(q))
      gaps.push('A missing driver link does not establish an empty vehicle. Check the actual seats.');
    replaced.add('everyone');
  }
  return snapshot;
}

function motionLeads(q, { add, has, gaps, replaced }, { saved, snapshot, trip, shell }) {
  const crossing = /\b(?:cross(?:ing|es)? (?:paths|each other|in front)|pass(?:ing)? (?:one another|each other)|overtak\w*|pull(?:s|ing)? away|collid\w*|avoid (?:a )?collision)\b/.test(q);
  const metric = /\b(?:track|follow)(?:ing|s)? (?:\w+ ){0,2}(?:distance|spacing|movement|drift|speed|heading|formation|gap|separation)\b/.test(q);
  const follow = !metric && /\b(?:follow(?:ing|s)?|track(?:ing|s)?)\b/.test(q) &&
    /\b(?:camera|past|through|behind|around|out of sight|reappear\w*|other side|pick up|without cut\w*|one take|continuous\w*|occlu\w*)\b/.test(q);
  const stay = /\b(?:keep\w*|maintain\w*|stay\w*|remain\w*|hold\w*|lose|lost|break\w*) (?:in |the |their |a |its ){0,2}(?:formation|spacing|distance|gap|pace|offset|stationary|fixed|together)\b/.test(q);
  const measure = /\b(?:measure|monitor|track|watch|analyse|analyze|sample|observe|compare|verify|check|make sure|did|does|how far|how much)\b/.test(q);
  const motion = /\b(?:motion|movement|mov(?:e[ds]?|ing)|displacement|distance|drift\w*|twist\w*|turn\w*|separation|trajectory|travel\w*|spacing|formation|poses?|continuity)\b/.test(q);
  const existing = /\b(?:continuity|(?:original|previous|saved|motion|recorded) take|pose (?:samples?|history|intervals?|rows?)|trajectory)\b/.test(q);
  const align = existing && /\b(?:timestamp|clockms|host time|time stamp)\b/.test(q);
  const window = existing && /\b(?:extract|retrieve|page|slice|show|list)\b/.test(q) && /\b(?:samples?|frames?|rows?)\b/.test(q);
  if (!trip && !shell && (crossing || follow || stay || metric || measure && motion && !snapshot || existing && (saved || align || window))) {
    if (align || window || saved && existing) {
      const use = align ? 'continuity.at' : window ? 'continuity.frames' : 'continuity.analyse';
      add('Review motion', use, { note: align ? 'Same-script watch receipt and host time only. Reject gaps and outside samples; alignment is not a rendered pose.' :
        window ? 'Use the original same-script watch result. Exported samples only count as supplied data on replay.' :
          'Supply pose intervals or the original watch result. Inspect gaps and source; replay is not a live observation.' });
      if ((align || window) && saved) gaps.push('A saved copy cannot recover a watch receipt. Use the original in the same script.');
    } else {
      add('Motion evidence', 'continuity.watch', { before: ['Entity.inspect'], verify: ['continuity.analyse', 'continuity.frames', 'continuity.at'],
        note: 'Bind distinct roles. Test travel separately from relative drift or distance. Inspect sample gaps; align fresh frames by host time. Poses do not prove appearance.' });
      if (!has('continuity.analyse')) gaps.push('No continuity analyser. Pose sampling alone cannot verify a timed constraint.');
    }
    if (crossing) gaps.push('Pose samples cannot direct paths or guarantee collision-free movement. Design the action separately and review footage between samples.');
    if (follow) gaps.push('Tracking needs a timed view and a continuous identity check. Match the same subject in fresh frames before and after; poses alone cannot prove it.');
  }
  const gaze = /\b(?:look back|turn to look|eye contact|eye line)\b/.test(q);
  if (gaze) {
    replaced.add('looks'); // not a wardrobe change
    gaps.push('Heading does not establish gaze. Check the head and eyes in actual frames.');
  }

  return { crossing, follow, stay, gaze, review: align || window || saved && existing };
}

function stageLeads(q, { add, gaps }, shell, stay) {
  const site = /\b(?:scout|staging (?:site|area|patch|location)|level (?:patch(?:es)?|ground|spots?)|flat (?:ground|areas?|spots?|patch(?:es)?)|floor (?:paths?|grid|routes?)|walkable|clear path|floor heights?)\b/.test(q);
  if (site) {
    const grid = /\b(?:grid|heights?|heightmap)\b/.test(q) && /\b(?:plan|supplied|offline|provided|saved|from|using)\b/.test(q);
    add('Location', grid ? 'scout.plan' : 'scout.scan', { note: grid ?
      'Use supplied world heights. A candidate floor path does not check obstacles, clearance or sight.' :
      'Use a loaded XYZ centre. Check sampled coverage and route state. No movement or guarantee of passage.' });
  }
  const layout = /\b(?:blocking|marks|layout|formation|row|stagger\w*|depths|side by side|each other|spaced|line up|spacing)\b/.test(q);
  const stage = /\b(?:arrange|stage|restage|lay out|position|place|line up|stagger|set up|build|plan|space out)\b/.test(q);
  const position = /\b(?:arrange|restage|stage) (?:an?|the|two|three|four|five|some|several|both|my|our|these|those|\d+)\b/.test(q) ||
    /\b(?:place|position|arrange|stage) (?:\w+ ){0,3}(?:cast|performers?|dancers?|actors?|peds?)\b/.test(q);
  const copy = layout && /\b(?:copy|recreate|learn|capture|reproduce)\b/.test(q);
  const check = layout && /\b(?:on (?:their |the )?marks|check (?:the )?blocking|verify (?:the )?layout)\b/.test(q);
  const marks = !shell && !stay && (copy || check || stage && layout || position);
  if (marks) {
    const fit = /\b(?:avoid|fit|shift|clearance|keep out|obstacles?|restage)\b/.test(q);
    const use = copy ? 'blocking.copy' : check ? 'blocking.check' : fit ? 'blocking.fit' : 'blocking.plan';
    add('Stage marks', use, { verify: copy ? ['blocking.plan'] : check ? ['shot'] : ['blocking.check'],
      replaces: ['formation'], note: copy ? 'Recover offsets and yaw from named entities, not models, tasks or movement. Check conflicts before reuse.' :
        check ? 'Compare an existing cast with named marks. Heading is not gaze; one frame is not continuity.' :
          'Plan named offsets and footprint radii offline. Check actual positions separately; planned marks do not place anything.' });
    if (!copy && !check && !/\b(?:plan|preview|offline)\b/.test(q))
      gaps.push('Layout is not staging. Resolve models and safe placements separately; declared footprints are not measured geometry.');
  }
  return { site, marks };
}

export function sceneRoutes(goal, plan, api) {
  const paths = [], gaps = [], replaced = new Set();
  const { names } = commands(api);
  const has = key => names.has(key);
  const tag = name => plan.tags.includes(name);
  // A native identifier isn't a sentence; e.g. GET_ENTITY_ROTATION should not suggest directing a camera.
  if (/^[A-Z0-9]+(?:_[A-Z0-9]+)+$/.test(goal.trim()) || commandEntry(api, goal))
    return { paths, gaps, replaced };
  // Recognized production clauses bind supplied models or media. Keep generic
  // live heuristics for the separate remaining clauses, not for incidental
  // words inside the production clause (e.g. "angle tracks" or "sliding").
  const production = productionClauses(goal);
  if (production.length) {
    const remainder = production.filter(p => !p.specs.length).map(p => p.text).join('; ');
    const restPlan = remainder ? planFor(remainder) : null;
    const rest = restPlan && sceneRoutes(remainder, restPlan, api);
    const used = new Set();
    for (const { specs } of production) for (const { topic, use, before = [], verify, proof } of specs) {
      if (used.has(use)) continue;
      used.add(use);
      const note = 'Supplied inputs only. ' + proof;
      if (has(use)) paths.push({ topic, scope: 'offline', use, before: before.filter(has), verify: verify.filter(has), note });
      else gaps.push(topic + ': exact offline command unavailable. No live substitute. ' + note);
    }
    for (const name of plan.tags) if (!restPlan?.tags.includes(name)) replaced.add(name);
    if (rest) {
      paths.push(...rest.paths);
      gaps.push(...rest.gaps);
      for (const name of rest.replaced) replaced.add(name);
    }
    return { paths, gaps, replaced, offlineOnly: !remainder };
  }
  const q = goal.toLowerCase().replace(/[-_]/g, ' ').replace(/\s+/g, ' ');
  const noRecording = /\b(?:without|never|avoid|do not|don['’]t|no) (?:film\w*|record\w*|video)\b/.test(q);
  const readOnly = /\b(?:read only|without (?:making )?changes|just (?:look|inspect|read|check)|only (?:inspect|read|check))\b/.test(q);
  const noPaint = /\b(?:without|never|avoid|do not|don['’]t|no) (?:paint\w*|recolou?r\w*|tint\w*|chang\w* (?:the |any )?(?:colou?r|material|glass|window)\w*)\b/.test(q);
  if (noRecording) { replaced.add('record'); gaps.push('Recording excluded by the request.'); }
  if (noPaint) { replaced.add('paint'); gaps.push('Recolouring excluded by the request.'); }
  function add(topic, use, { before = [], verify = [], undo, note, replaces = [] }) {
    for (const t of replaces) replaced.add(t);
    if (!has(use)) {
      gaps.push(topic + ': no matching command in this installation. ' + note);
      return;
    }
    const path = { topic, before: before.filter(has), use, verify: verify.filter(has), note };
    if (undo && has(undo)) path.undo = undo;
    else if (undo) gaps.push(topic + ': recovery call unavailable; do not assume reversibility.');
    if (verify.length && !path.verify.length) gaps.push(topic + ': no read-back command found.');
    paths.push(path);
  }

  // Read only the frozen source when the user asks for an existing page.
  // Never turn a description like "material edits" into a fresh edit here.
  const next = /\b(?:next page|page \d+|continue (?:the )?pagination)\b/.test(q);
  const frozen = /\b(?:frozen|saved|stored|paged) (?:snapshot|observation|report|result)\b/.test(q);
  if (next || frozen && /\b(?:query|read|filter|aggregate|inspect|search)\b/.test(q)) {
    add('Saved evidence', next ? 'observations.page' : 'observations.read', { replaces: plan.tags,
      note: next ? 'Use the previous cursor on the same worker. Check page numbers and snapshot ID; never splice snapshots.' :
        'Use the snapshot ID in the same worker. Filter locally. This is historical input, not a fresh read or a recovery token.' });
    if (/\b(?:then|and)\b|;/.test(q)) gaps.push('Only the saved evidence request was routed. Check other actions separately.');
    return { paths, gaps, replaced };
  }
  // Do not mistake a later motion request for a comparison of surveys.
  const leads = { add, has, gaps, replaced };
  const clauses = q.split(/;|\b(?:and then|then)\b/, 8);
  const historical = /\b(?:saved|provided|supplied|previous|recorded|stored|offline|replay|reanalyse|reanalyze|existing take)\b/;
  const surveyScope = clauses.find(s => /\b(?:surveys?|surroundings|scene graph|nearby|nearest|closest|near me|around me)\b/.test(s)) || q;
  const snapshot = surveyLeads(surveyScope, leads, historical.test(surveyScope));
  const surveying = replaced.has('everyone');
  if (clauses.length === 1 && (snapshot || surveying && historical.test(surveyScope))) {
    for (const tag of plan.tags) replaced.add(tag);
    return { paths, gaps, replaced };
  }

  const shell = /\b(?:shell|clad(?:ding)?|wrap(?:ped|ping)?|enclos(?:e|ing)|surround)\b/.test(q) &&
      /\b(?:panels?|walls?|buildings?|props?|objects?|sides?|pieces?|facades?)\b/.test(q) ||
    /\b(?:made (?:out )?of|out of|built from|made from|using|from)\b/.test(q) &&
      /\b(?:cars?|vehicles?|trucks?|vans?|boats?|bikes?|buses?|drivable|driveable)\b/.test(q) &&
      /\b(?:buildings?|houses?|panels?|skyscrapers?|walls?|facades?|towers?|bricks?)\b/.test(q);
  const panes = /\b(?:windows?|glass|panes?)\b/.test(q);
  const materialWords = /\b(?:materials?|shaders?|emissive|textures?|swatches?|palette)\b/.test(q);
  const scoped = /\b(?:only|just|one half|part of|section|individually|untouched|unchanged|without affecting)\b/.test(q);
  const explicitEdit = /\b(?:recolou?r|tint|paint|dye)\b/.test(q) || /\b(?:change|turn|make|set)\b/.test(q) &&
    /\b(?:colou?r|yellow|orange|green|red|pink|blue|purple|violet|teal|cyan|magenta|black|white|gold|silver|grey|gray)\b/.test(q);
  const isolate = scoped && explicitEdit && plan.constraints.subject !== 'vehicle';
  const material = isolate || materialWords || tag('paint') && (shell || /\b(?:facades?|kiosks?|props?|buildings?|walls?|panels?|houses?|instances?|copies|towers?)\b/.test(q) ||
    panes && plan.constraints.subject !== 'vehicle');
  const inspectOnly = readOnly || surveying && clauses.length === 1 && !explicitEdit;
  const applyPaint = !inspectOnly && !noPaint && (isolate || tag('paint') || /\b(?:palette|chang\w*|swap\w*|replace|apply|set)\b/.test(q));
  const angles = /\b(?:angles|multiple views|multi angle|turntable|storyboard|all sides|each side|shot list|several views)\b/.test(q);
  const fixedView = inspectOnly || /\b(?:(?:fixed|locked|static|stationary) (?:camera|view)|(?:without|never|avoid|do not|don['’]t) mov(?:e|ing) (?:the )?camera)\b/.test(q);
  const continuous = /\b(?:without cut\w*|no cuts|one continuous (?:shot|take)|single take|one take)\b/.test(q);
  const frame = angles || /\b(?:frame (?:a|an|the|both)|of the frame|unobstructed|clear view|seen through|readable|legible)\b/.test(q) ||
    /\b(?:occlu\w+|obstruct\w*|visible|visibility|on screen|in (?:the )?(?:shot|frame|view)|framing|silhouette|coverage|clipping|line of sight)\b/.test(q);
  const cast = /\b(?:rehears\w*|choreograph\w*|cues?|checkpoints?|synchroni[sz]\w*)\b/.test(q) ||
    /\bdancers?\b/.test(q) && /\b(?:dance|dancing|routine|beats?|gestures?|perform\w*|steps?)\b/.test(q) ||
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
  const { crossing, follow, stay, gaze, review } = motionLeads(q, leads, {
    saved: historical.test(q), snapshot: snapshot && clauses.length === 1, trip, shell,
  });
  if (review && !trip && !shell && clauses.length === 1) {
    for (const tag of plan.tags) replaced.add(tag);
    return { paths, gaps, replaced };
  }
  const { site, marks } = stageLeads(q, leads, shell, stay);
  // A floor path for a dolly is not a request to operate the camera. A cast
  // mark and a mount point on the side of another entity are different tasks.
  if (site && clauses.length === 1) {
    for (const tag of plan.tags) replaced.add(tag);
    return { paths, gaps, replaced };
  }
  const directedLight = /\b(?:side lit|backlit|backlight|side light\w*|spotlight|light\w* (?:\w+ ){0,3}from (?:the )?(?:side|above|below|behind|left|right))\b/.test(q);
  if (directedLight || /\bshadows?\b/.test(q) && /\b(?:shape|form|cast|overlap|join|merge|intersect|fall)\b/.test(q))
    gaps.push('Time and weather cannot aim a lamp or prescribe shadow shapes. Compare fixed-view pictures; brightness alone is not shadow geometry.');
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
  // A car made of buildings: whole ones as body and cabin read as a car, flat pieces round its sides as a cage.
  if (shell && has('prefab.car') && /\b(?:cars?|vehicles?|trucks?|vans?|drivable|driveable)\b/.test(q) && /\b(?:buildings?|houses?|skyscrapers?|towers?)\b/.test(q)) {
    add('Shell', 'prefab.car', { before: ['prefab.pieces'], verify: ['me.seat', 'shot'], replaces: ['build', 'placement', 'spatial'],
      note: 'One call: body, cabin, wheels, window colour, player at the wheel. Then look at it. Assembly.delete({ includeRoot: true }) removes it. For pieces of your own on each face: place.around.' });
  } else if (shell) {
    add('Shell', 'place.around', { before: ['spatial.box', has('prefab.parts') ? 'prefab.parts' : 'facts.query', 'spawn.model'],
      verify: ['spatial.relation', 'shot'], undo: 'place.undo', replaces: ['build', 'placement', 'spatial'],
      note: 'One entity per face. Recheck after moving and turning. Undo in the same script.' });
  } else if (!marks && (/\b(?:flush|align\w*|snap(?:s|ped|ping)?|scale to fit|fit against|fit onto)\b/.test(q) || tag('placement') && !surveying && !follow && !/\b(?:camera|pan|orbit|film|circle)\b/.test(q))) {
    const point = /\b(?:bones?|joints?|points?|coordinates?|anchors?)\b/.test(q);
    add('Placement', point ? 'place.snap' : 'place.fit', { before: [point ? 'spatial.points' : 'spatial.box'],
      verify: ['spatial.relation', 'shot'], undo: 'place.undo', replaces: ['placement', 'spatial'],
      note: point ? 'Snap to a point or a named parent bone. Check position error.' : 'Use face, not region. Check measured gap, overlap and rotation.' });
  }
  if (parts && !shell && !surveying && has('prefab.parts'))
    add('Parts', 'prefab.parts', { verify: ['spatial.box', 'shot'],
      note: 'Match target metres and material first. Verify streamed parts; closest is not a match.' });
  if (isolate && applyPaint)
    gaps.push('A named part may share a shader. Require a distinct target binding and untouched controls before applying; inspect both regions after undo.');
  if (material && !applyPaint) {
    add('Inspect materials', 'Entity.materials', { verify: ['shot'], replaces: ['paint'],
      note: 'Inspect shader roles and instance scope. Parameters alone do not prove visible colour.' });
  } else if (material && !isolate && !materialWords && !shell && (!panes || /\b(?:see-?through|transparent|stained|keep\w*)\b/.test(q)) && has('Entity.color')) {
    add('Another colour', 'Entity.color', { verify: ['shot'], undo: 'Entity.restoreMaterials',
      note: 'Grain, weave, holes and see-through stay; the answer says how for each material. Several things at once with a check on untouched copies: materials.palette.' });
  } else if (material) {
    const palette = has('materials.palette') && has('materials.undoPalette');
    add('Material', palette ? 'materials.palette' : 'Entity.setMaterial', { before: ['Entity.materials'],
      verify: ['Entity.materials', 'capture.observe', 'shot'], undo: palette ? 'materials.undoPalette' : 'Entity.restoreMaterials', replaces: ['paint'],
      note: palette ? 'Preview first; compare an untouched instance. Inspect pixels for colour.' :
        'Require scope: "instance". Check another copy and inspect pixels for colour.' });
  } else if (!inspectOnly && !noPaint && panes && tag('paint') && plan.constraints.subject === 'vehicle') {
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
  } else if (cast && !readOnly) {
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
  if (move && !fixedView)
    add('Camera', move, { before: move === 'timeline.start' ? ['timeline.probe'] : [], verify: ['capture.sheet'],
      replaces: ['camera', 'sequence', 'placement'], note: 'Review the full path, not just its endpoints. Stop any running timeline in finally.' });
  if (move && fixedView) gaps.push('Check the camera constraint before choosing a move; use an explicit list of permitted actions.');
  if (follow && !move && !fixedView && (continuous || /\b(?:camera|tracking shot|film|movie)\b/.test(q)))
    add('Camera follow', 'timeline.start', { before: ['timeline.probe'], verify: ['timeline.status', 'capture.sheet'], replaces: ['sequence', 'camera'],
      note: 'Use a bounded camera-only track with follow and aim. Check effects during playback and stop the handle in finally.' });
  const hasMetrics = paths.some(p => ['world.changes', 'continuity.watch', 'continuity.analyse', 'blocking.check'].includes(p.use));
  if (directedLight || compareFrames && (!hasMetrics || /\b(?:pixels?|frames?|shadows?|brightness|exposure)\b/.test(q)))
    add('Pixels', 'capture.observe', { before: ['capture.status'], verify: ['shot'],
      note: 'Compare fresh frames with the same camera pose and region. A delta cannot identify its cause.' });
  if (frame || shell || material || crossing || follow || gaze) {
    const inspect = !fixedView && !continuous && !crossing && !follow && has('cam.inspect') && (angles || shell || material);
    add('Framing', inspect ? 'cam.inspect' : 'spatial.inShot', { verify: inspect ? ['spatial.inShot', 'shot'] : crossing || follow ? ['capture.sheet', 'shot'] : ['shot'],
      replaces: ['camera', 'spatial'], note: inspect ? 'For stationary subjects request pictures: true. Inspect every angle; projections are estimates.' :
        'Check the centre ray and actual frames. Bounds cannot prove visibility, legibility or identity.' });
  }
  if (film && !noRecording && !readOnly)
    add('Recording', 'capture.start', { verify: ['capture.stop'], replaces: ['record', 'camera'],
      note: 'Start before the action; stop in finally. Review the saved clip and its contact sheet.' });
  const fix = /\b(?:correct\w*|retry|fix|try again|adjust\w*)\b/.test(q);
  if (fix)
    add('Correction', 'intent.correct', { before: ['intent.journal', 'intent.expect'], verify: ['intent.expect', 'shot'],
      undo: 'intent.undo', replaces: ['verify', 'undo'], note: names.get('intent.correct')?.sig.includes('keepBest') ?
        'Journal each change before making it. Use keepBest: true and inspect rollback failures.' :
        'Record before fixing. Bound retries, inspect remaining failures and verify restoration.' });
  else if (!hasMetrics &&
      (tag('verify') || /\b(?:readback|before and after|confirm|compare)\b/.test(q)))
    add('Check', 'intent.expect', { verify: ['shot'], replaces: ['verify'],
      note: 'Supply readings and explicit expectations. Report unconfirmed effects separately.' });
  if (!fix && (tag('undo') || /\b(?:restore|rollback|clean ?up|reset the scene)\b/.test(q)))
    add('Recovery', 'intent.journals', { verify: ['intent.expect'], undo: 'intent.undo', replaces: ['undo'],
      note: 'Only journalled changes can be replayed. Keep each operation’s own token and check for failures.' });
  if (/\b(?:reus\w*|teach|macro|next time|save (?:a |the |this )?(?:recipe|routine|command|call))\b/.test(q) || !engineScene && /\brecipes?\b/.test(q))
    add('Reuse', 'ext.define', { before: ['ext.list', 'ext.source'], verify: ['ext.list'],
      note: 'Inspect trusted code before reuse. Save only with a check that exercises the call.' });
  if (/\b(?:page|paginate|paging|untruncated|truncated|cut off|without truncation)\b/.test(q) &&
      /\b(?:json|results?|report|output|observations?|rows|evidence|inventory)\b/.test(q))
    add('Page results', 'observations.open', { verify: ['observations.page', 'observations.read'],
      note: 'Open plain JSON before output is cut. Return one page at a time. Complete pages cover the supplied input, not the whole world.' });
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
